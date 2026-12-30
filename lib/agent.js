'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEMO_SIGNALS = [
  { id:'demo-pr-42', kind:'pull_request', repo:'you/receipts-demo', title:'Fix holiday export timezone', url:'https://github.com/', ageHours:52, checks:'passing', comments:3, labels:['bug'] },
  { id:'demo-issue-17', kind:'issue', repo:'you/receipts-demo', title:'Add printable weekly summary', url:'https://github.com/', ageHours:96, checks:null, comments:1, labels:[] },
  { id:'demo-ci-9', kind:'workflow', repo:'you/night-crew', title:'CI failed on main: test (node 20)', url:'https://github.com/', ageHours:5, checks:'failing', comments:0, labels:[] },
  { id:'demo-issue-23', kind:'issue', repo:'you/night-crew', title:'Question: how are receipts verified?', url:'https://github.com/', ageHours:30, checks:null, comments:0, labels:['question'] },
];

function sha256(s){ return crypto.createHash('sha256').update(s).digest('hex'); }
function nowISO(clock){ return (clock ? clock() : new Date()).toISOString(); }

function normalizeSignals(raw){
  const list = Array.isArray(raw) ? raw : (raw && (raw.items || raw.issues || raw.signals || raw.results)) || [];
  return list.slice(0,50).map((x,i)=>({
    id: String(x.id ?? x.number ?? `signal-${i+1}`), number: x.number ?? null,
    kind: String(x.kind || x.type || (x.pull_request ? 'pull_request' : 'issue')),
    repo: String(x.repo || x.repository?.full_name || x.repository || 'unknown/repo'),
    title: String(x.title || x.name || 'Untitled signal'),
    url: String(x.url || x.html_url || ''),
    ageHours: Number(x.ageHours ?? (x.created_at ? Math.max(0,(Date.now()-Date.parse(x.created_at))/36e5) : 0)),
    checks: x.checks || x.conclusion || null,
    comments: Number(x.comments || 0),
    openIssues: x.openIssues ?? x.open_issues_count ?? null,
    pushedAt: x.pushedAt || x.pushed_at || null,
    labels: Array.isArray(x.labels) ? x.labels.map(l=>String(l.name||l)) : [],
  }));
}

function proposeActions(signals){
  const actions=[];
  for(const s of signals){
    if(s.checks==='failing') actions.push(mk(s,'open_fix_issue','Open a fix issue with the failing check attached',95,12));
    else if(s.kind==='pull_request' && s.ageHours>=24) actions.push(mk(s,'draft_review','Draft a review summary and nudge the author',88,9));
    else if(s.kind==='issue' && s.labels.length===0) actions.push(mk(s,'add_triage_label','Add triage label and a first-response draft',76,6));
    else if(s.kind==='issue' && s.comments===0 && s.ageHours>=24) actions.push(mk(s,'draft_reply','Draft a reply for your approval',72,7));
    else if(s.kind==='repo') actions.push(mk(s,'weekly_review',
      s.openIssues>0 ? `Weekly review: triage ${s.openIssues} open issue(s) and archive-check ${s.repo}`
                     : `Weekly review / archive check for ${s.repo}`,
      s.openIssues>0?68:58,3));
    else actions.push(mk(s,'archive_receipt','Archive a receipt of this signal for the weekly ledger',55,2));
  }
  return actions.sort((a,b)=>b.priority-a.priority);
}
function mk(signal,type,title,priority,minutesSaved){
  return { id:'act-'+sha256(signal.id+':'+type).slice(0,12), signalId:signal.id, repo:signal.repo, number:signal.number ?? null,
    signalTitle:signal.title, url:signal.url, type, title, priority, minutesSaved,
    risk: (type==='archive_receipt'||type==='weekly_review') ? 'low' : 'medium', status:'pending', createdAt:new Date().toISOString() };
}

function briefing(signals, actions, receipts, source){
  const pending=actions.filter(a=>a.status==='pending');
  const done=receipts.filter(r=>r.outcome==='approved');
  return {
    date:new Date().toISOString().slice(0,10), source,
    headline: pending.length ? `${pending.length} decision${pending.length>1?'s':''} waiting — nothing runs without your tap.` : 'All clear. Nothing is waiting on you.',
    signals:signals.length, pending:pending.length, approved:done.length,
    minutesSaved:done.reduce((n,r)=>n+(r.minutesSaved||0),0),
    costUsd:0,
    top:pending.slice(0,3).map(a=>({title:a.title, repo:a.repo, priority:a.priority})),
  };
}

class Ledger{
  constructor(file){ this.file=file; this.state={actions:[],receipts:[],signals:[],source:'demo',scannedAt:null}; this.load(); }
  load(){ try{ this.state={...this.state,...JSON.parse(fs.readFileSync(this.file,'utf8'))}; }catch{} }
  save(){
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    const tmp=this.file+'.tmp'; fs.writeFileSync(tmp,JSON.stringify(this.state,null,2)); fs.renameSync(tmp,this.file);
  }
  scan(signals,source){
    this.state.signals=signals; this.state.source=source; this.state.scannedAt=new Date().toISOString();
    const known=new Map(this.state.actions.map(a=>[a.id,a]));
    for(const a of proposeActions(signals)) if(!known.has(a.id)) known.set(a.id,a);
    this.state.actions=[...known.values()].sort((a,b)=>b.priority-a.priority);
    this.save(); return this.state.actions;
  }
  decide(id,outcome,approver='you',clock,execution){
    const action=this.state.actions.find(a=>a.id===id);
    if(!action) throw Object.assign(new Error('action not found'),{status:404});
    const existing=this.state.receipts.find(r=>r.actionId===id);
    if(existing) return {action,receipt:existing,idempotent:true};
    if(action.status!=='pending') throw Object.assign(new Error('action already decided'),{status:409});
    action.status=outcome; action.decidedAt=nowISO(clock);
    const prev=this.state.receipts.at(-1)?.hash || 'GENESIS';
    const body={ id:'rcpt-'+sha256(id+outcome+action.decidedAt).slice(0,12), actionId:id, outcome,
      title:action.title, repo:action.repo, signalTitle:action.signalTitle, approver,
      at:action.decidedAt, minutesSaved:outcome==='approved'?action.minutesSaved:0, costUsd:0,
      execution: outcome==='approved' ? (execution||'simulated — no executor configured') : 'none',
      prevHash:prev };
    body.hash=sha256(JSON.stringify(body));
    this.state.receipts.push(body); this.save();
    return {action,receipt:body,idempotent:false};
  }
  verify(){
    let prev='GENESIS';
    for(const r of this.state.receipts){ const {hash,...body}=r; if(r.prevHash!==prev||sha256(JSON.stringify(body))!==hash) return false; prev=hash; }
    return true;
  }
}
module.exports={DEMO_SIGNALS,normalizeSignals,proposeActions,briefing,Ledger,sha256};
