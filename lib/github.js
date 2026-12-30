'use strict';
const {normalizeSignals}=require('./agent');
function repoFromUrl(u){ const m=String(u||'').match(/\/repos\/([^/]+\/[^/]+)$/); return m?m[1]:null; }
function ageHoursFrom(iso){ const t=Date.parse(iso||''); return Number.isFinite(t)?Math.max(0,(Date.now()-t)/36e5):0; }
function repoSignal(r){
  return {id:'repo-'+r.id,kind:'repo',repo:r.full_name,number:null,title:r.full_name,url:r.html_url||'',
    ageHours:ageHoursFrom(r.pushed_at||r.updated_at),pushedAt:r.pushed_at||null,
    openIssues:Number(r.open_issues_count||0),checks:null,comments:0,labels:[]};
}
async function fetchGithubSignals(base,fetchFn=fetch,token){
  base=String(base).replace(/\/$/,'');
  const headers={accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'};
  if(token) headers.authorization='Bearer '+token;
  const get=async p=>{ const r=await fetchFn(base+p,{headers,signal:AbortSignal.timeout(8000)}); if(!r.ok) throw new Error('gateway '+r.status+' '+p); return r.json(); };
  const [search,repos]=await Promise.all([
    get('/search/issues?q='+encodeURIComponent('assignee:aBigDavid state:open')),
    get('/user/repos?sort=updated&per_page=20'),
  ]);
  const issues=(search.items||[]).map(x=>({...x,repo:repoFromUrl(x.repository_url)||x.repository?.full_name,number:x.number}));
  const signals=normalizeSignals(issues);
  const repoList=(Array.isArray(repos)?repos:[]).filter(r=>r&&r.full_name);
  if(signals.length===0){
    // No assigned/open issue signals: surface top recent repos as honest live
    // signals (real names, push age, open-issue count) instead of demo data.
    for(const r of repoList.slice(0,10)) signals.push(repoSignal(r));
  }else{
    // enrich: recently-updated repos with open issues but no assigned item still surface
    const seen=new Set(signals.map(s=>s.repo));
    for(const r of repoList.slice(0,10)){
      if(r.open_issues_count>0 && !seen.has(r.full_name)) signals.push(repoSignal(r));
    }
  }
  return signals.slice(0,50);
}
async function executeAction(base,action,fetchFn=fetch,token){
  if(process.env.RECEIPTS_EXECUTE!=='1') return 'simulated — RECEIPTS_EXECUTE not set to 1';
  if(!action.repo||!action.number) return 'simulated — action has no repo+number target';
  base=String(base).replace(/\/$/,'');
  const headers={accept:'application/vnd.github+json','content-type':'application/json','x-github-api-version':'2022-11-28'};
  if(token) headers.authorization='Bearer '+token;
  const post=async(p,body)=>{ const r=await fetchFn(base+p,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    if(!r.ok) throw new Error('gateway write '+r.status); return r.json().catch(()=>({})); };
  if(action.type==='add_triage_label'){
    await post(`/repos/${action.repo}/issues/${action.number}/labels`,{labels:['triaged']});
    return `executed — added 'triaged' label to ${action.repo}#${action.number} via GitHub connector`;
  }
  const c=await post(`/repos/${action.repo}/issues/${action.number}/comments`,
    {body:`🧾 Receipts agent (approved by owner): ${action.title}\n\nThis action was approved in the Receipts ledger before execution.`});
  return `executed — commented on ${action.repo}#${action.number} via GitHub connector${c.html_url?' ('+c.html_url+')':''}`;
}
module.exports={fetchGithubSignals,executeAction,repoFromUrl,repoSignal};
