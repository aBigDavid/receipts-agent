'use strict';
const test=require('node:test'); const assert=require('node:assert/strict');
const {fetchGithubSignals,executeAction}=require('../lib/github');
const BASE='http://sprite.internal/v1/gateway/github/abc';
function fakeFetch(calls){ return async(url,opts={})=>{ calls.push({url,opts});
  const json=async()=> url.includes('/search/issues')
    ? {items:[{id:1,number:7,title:'Fix it',html_url:'https://github.com/aBigDavid/x/issues/7',repository_url:'https://api.github.com/repos/aBigDavid/x',labels:[],comments:0,created_at:new Date().toISOString()}]}
    : [{id:2,full_name:'aBigDavid/y',open_issues_count:3,html_url:'https://github.com/aBigDavid/y'}];
  return {ok:true,status:200,json}; }; }
test('gateway fetch hits search+repos, normalizes repo+number',async()=>{
  const calls=[]; const s=await fetchGithubSignals(BASE,fakeFetch(calls));
  assert.ok(calls[0].url.startsWith(BASE+'/search/issues?q='));
  assert.ok(decodeURIComponent(calls[0].url).includes('assignee:aBigDavid'));
  assert.ok(calls.some(c=>c.url.includes('/user/repos?sort=updated')));
  assert.equal(s[0].repo,'aBigDavid/x'); assert.equal(s[0].number,7);
  assert.equal(s[1].repo,'aBigDavid/y'); assert.equal(s[1].kind,'repo');
  assert.equal(s[1].title,'aBigDavid/y'); assert.equal(s[1].openIssues,3);
});
test('no issue signals: top recent repos surface as live repo signals',async()=>{
  const pushed=new Date(Date.now()-48*36e5).toISOString();
  const repos=Array.from({length:12},(_,i)=>({id:100+i,full_name:`aBigDavid/repo-${i}`,
    open_issues_count:0,html_url:`https://github.com/aBigDavid/repo-${i}`,pushed_at:pushed}));
  const fetchFn=async(url)=>({ok:true,status:200,
    json:async()=>url.includes('/search/issues')?{items:[]}:repos});
  const s=await fetchGithubSignals(BASE,fetchFn);
  assert.equal(s.length,10); // top 10 recent repos, even with 0 open issues
  assert.ok(s.every(x=>x.kind==='repo'&&x.number===null&&x.openIssues===0));
  assert.equal(s[0].title,'aBigDavid/repo-0'); assert.equal(s[0].repo,'aBigDavid/repo-0');
  assert.equal(s[0].url,'https://github.com/aBigDavid/repo-0');
  assert.ok(s[0].ageHours>47&&s[0].ageHours<49,`age from pushed_at, got ${s[0].ageHours}`);
  const {proposeActions}=require('../lib/agent');
  const a=proposeActions(s);
  assert.ok(a.every(x=>x.type==='weekly_review'&&x.risk==='low'));
  assert.match(a[0].title,/Weekly review \/ archive check/);
});
test('execute simulated unless RECEIPTS_EXECUTE=1 and target present',async()=>{
  delete process.env.RECEIPTS_EXECUTE;
  assert.match(await executeAction(BASE,{repo:'a/b',number:1,type:'draft_reply',title:'t'},fakeFetch([])),/simulated/);
  process.env.RECEIPTS_EXECUTE='1';
  assert.match(await executeAction(BASE,{repo:'a/b',number:null,type:'draft_reply',title:'t'},fakeFetch([])),/simulated/);
  const calls=[]; const out=await executeAction(BASE,{repo:'aBigDavid/x',number:7,type:'add_triage_label',title:'t'},fakeFetch(calls));
  assert.match(out,/executed/); assert.ok(calls[0].url.endsWith('/repos/aBigDavid/x/issues/7/labels'));
  delete process.env.RECEIPTS_EXECUTE;
});
