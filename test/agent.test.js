'use strict';
const test=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {DEMO_SIGNALS,normalizeSignals,proposeActions,briefing,Ledger}=require('../lib/agent');
function tmpLedger(){ return new Ledger(path.join(fs.mkdtempSync(path.join(os.tmpdir(),'rcpt-')),'ledger.json')); }

test('demo signals produce prioritized approval-gated proposals',()=>{
  const a=proposeActions(DEMO_SIGNALS);
  assert.equal(a.length,4); assert.ok(a.every(x=>x.status==='pending'));
  assert.equal(a[0].type,'open_fix_issue'); // failing CI first
});
test('repo signals propose weekly review / archive check',()=>{
  const quiet=proposeActions([{id:'repo-1',kind:'repo',repo:'aBigDavid/quiet',number:null,
    title:'aBigDavid/quiet',url:'https://github.com/aBigDavid/quiet',ageHours:200,checks:null,comments:0,labels:[],openIssues:0}])[0];
  assert.equal(quiet.type,'weekly_review'); assert.equal(quiet.risk,'low');
  assert.match(quiet.title,/Weekly review \/ archive check for aBigDavid\/quiet/);
  const busy=proposeActions([{id:'repo-2',kind:'repo',repo:'aBigDavid/busy',number:null,
    title:'aBigDavid/busy',url:'',ageHours:5,checks:null,comments:0,labels:[],openIssues:4}])[0];
  assert.equal(busy.type,'weekly_review'); assert.match(busy.title,/triage 4 open issue/);
  assert.ok(busy.priority>quiet.priority);
});
test('normalize gateway payloads (array and wrapped)',()=>{
  assert.equal(normalizeSignals([{id:1,title:'x',repository:{full_name:'a/b'}}])[0].repo,'a/b');
  assert.equal(normalizeSignals({items:[{number:7,title:'y'}]})[0].id,'7');
  assert.deepEqual(normalizeSignals(null),[]);
});
test('approve writes a hash-chained receipt, idempotently, persisted',()=>{
  const l=tmpLedger(); l.scan(DEMO_SIGNALS,'demo');
  const id=l.state.actions[0].id;
  const first=l.decide(id,'approved'); const again=l.decide(id,'approved');
  assert.equal(first.idempotent,false); assert.equal(again.idempotent,true);
  assert.equal(l.state.receipts.length,1); assert.equal(l.verify(),true);
  const reloaded=new Ledger(l.file); assert.equal(reloaded.state.receipts.length,1); assert.equal(reloaded.verify(),true);
});
test('reject saves no time; unknown action 404s; tampering breaks chain',()=>{
  const l=tmpLedger(); l.scan(DEMO_SIGNALS,'demo');
  const r=l.decide(l.state.actions[1].id,'rejected').receipt;
  assert.equal(r.minutesSaved,0);
  assert.throws(()=>l.decide('act-nope','approved'),/not found/);
  l.state.receipts[0].title='forged'; assert.equal(l.verify(),false);
});
test('briefing counts pending, savings, zero cost, demo source',()=>{
  const l=tmpLedger(); l.scan(DEMO_SIGNALS,'demo'); l.decide(l.state.actions[0].id,'approved');
  const b=briefing(l.state.signals,l.state.actions,l.state.receipts,l.state.source);
  assert.equal(b.source,'demo'); assert.equal(b.pending,3); assert.equal(b.costUsd,0); assert.ok(b.minutesSaved>0);
});
test('rescan does not duplicate or resurrect decided actions',()=>{
  const l=tmpLedger(); l.scan(DEMO_SIGNALS,'demo'); const id=l.state.actions[0].id;
  l.decide(id,'approved'); l.scan(DEMO_SIGNALS,'demo');
  assert.equal(l.state.actions.filter(a=>a.id===id).length,1);
  assert.equal(l.state.actions.find(a=>a.id===id).status,'approved');
});
