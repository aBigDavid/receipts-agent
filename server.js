'use strict';
const http=require('node:http'); const fs=require('node:fs'); const path=require('node:path');
const {DEMO_SIGNALS,briefing,Ledger}=require('./lib/agent');
const {fetchGithubSignals,executeAction}=require('./lib/github');
const {archiveToBox}=require('./lib/box');
const PORT=Number(process.env.PORT||8080);
const DATA_DIR=process.env.DATA_DIR||path.join(__dirname,'data');
const ledger=new Ledger(path.join(DATA_DIR,'ledger.json'));
const GATEWAY=process.env.RECEIPTS_GITHUB_GATEWAY_URL||process.env.SPRITES_GITHUB_GATEWAY_URL||'';
const BOX_GATEWAY=process.env.RECEIPTS_BOX_GATEWAY_URL||'';
const boxArchive={configured:!!BOX_GATEWAY,lastArchivedAt:null,fileId:null,error:null};
async function archiveLedger(){
  if(!BOX_GATEWAY) return boxArchive;
  try{
    const out=await archiveToBox(BOX_GATEWAY,{archivedAt:new Date().toISOString(),source:ledger.state.source,
      scannedAt:ledger.state.scannedAt,chainValid:ledger.verify(),receipts:ledger.state.receipts,
      actions:ledger.state.actions});
    if(out.archived){ boxArchive.lastArchivedAt=new Date().toISOString(); boxArchive.fileId=out.fileId; boxArchive.error=null; }
    else boxArchive.error=out.error;
  }catch(e){ boxArchive.error=e.message; }
  return boxArchive;
}

async function scan(){
  if(GATEWAY){
    try{
      const signals=await fetchGithubSignals(GATEWAY,fetch,process.env.RECEIPTS_GITHUB_GATEWAY_TOKEN);
      if(signals.length){ ledger.scan(signals,'github-connector-gateway'); return; }
      console.error('gateway returned no signals, using labeled demo data');
    }catch(e){ console.error('gateway scan failed, using labeled demo data:',e.message); }
  }
  ledger.scan(DEMO_SIGNALS,'demo');
}
function json(res,code,obj){ const b=JSON.stringify(obj); res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}); res.end(b); }
function state(){ return {source:ledger.state.source,demo:ledger.state.source==='demo',scannedAt:ledger.state.scannedAt,
  signals:ledger.state.signals,actions:ledger.state.actions,receipts:[...ledger.state.receipts].reverse(),
  chainValid:ledger.verify(),boxArchive,briefing:briefing(ledger.state.signals,ledger.state.actions,ledger.state.receipts,ledger.state.source)}; }

const server=http.createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://x');
    if(u.pathname==='/healthz') return json(res,200,{ok:true,source:ledger.state.source,boxConfigured:boxArchive.configured,boxArchivedAt:boxArchive.lastArchivedAt});
    if(u.pathname==='/api/state') return json(res,200,state());
    if(u.pathname==='/api/briefing') return json(res,200,state().briefing);
    if(u.pathname==='/api/receipts') return json(res,200,{chainValid:ledger.verify(),receipts:state().receipts});
    if(req.method==='POST'&&u.pathname==='/api/scan'){ await scan(); return json(res,200,state()); }
    if(req.method==='POST'&&u.pathname==='/api/archive-box'){ await archiveLedger(); return json(res,200,{boxArchive,state:state()}); }
    const m=u.pathname.match(/^\/api\/actions\/([\w-]+)\/(approve|reject)$/);
    if(req.method==='POST'&&m){
      let execution;
      if(m[2]==='approve'){
        const act=ledger.state.actions.find(a=>a.id===m[1]);
        if(act&&act.status==='pending'&&GATEWAY){
          try{ execution=await executeAction(GATEWAY,act,fetch,process.env.RECEIPTS_GITHUB_GATEWAY_TOKEN); }
          catch(e){ execution='execution failed: '+e.message; }
        } else execution='simulated — no gateway configured';
      }
      const out=ledger.decide(m[1],m[2]==='approve'?'approved':'rejected','you',null,execution);
      await archiveLedger(); // Box archival is best-effort; failure never blocks the receipt
      return json(res,200,{...out,state:state()});
    }
    if(u.pathname==='/'||u.pathname==='/index.html'){
      res.writeHead(200,{'content-type':'text/html; charset=utf-8'}); return res.end(fs.readFileSync(path.join(__dirname,'public','index.html')));
    }
    json(res,404,{error:'not found'});
  }catch(e){ json(res,e.status||500,{error:e.message}); }
});
if(require.main===module) scan().then(()=>server.listen(PORT,()=>console.log(`Receipts on :${PORT} source=${ledger.state.source}`)));
module.exports={server,ledger,scan};
