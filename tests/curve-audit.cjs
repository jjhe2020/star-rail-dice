"use strict";
// node tests/curve-audit.cjs --levels=10,15,20 --count=64 --ordered=8 --workers=8 --stream=validation --route=standard --out=curve.json
// node tests/curve-audit.cjs --preset=release --workers=8 --out=validation.json
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {Worker,isMainThread,parentPort}=require("node:worker_threads");
const {campaign,rig,board,standardRoute}=require("./calibrate.cjs");
const S=globalThis.Station,J=S.Journey;
const routes={
  standard:standardRoute,
  alternative:["01B","02B","03B","04C","05D","06D","07C","08A","09B","10B","11D","12C"]
};
const streamBases={discovery:0x54c72d11,validation:0xe98421c3,alternative:0x9f3a0065};
const retries=2,limit=350;
// A bijection of the 32-bit integers. Disjoint counter ranges give disjoint seed sets.
function seedFor(stream,index){
  let x=(streamBases[stream]+index)>>>0;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return (x^(x>>>16))>>>0;
}
function wilson(wins,n){
  if(!n)return null;
  const z=1.95996398454,p=wins/n,d=1+z*z/n;
  const center=(p+z*z/(2*n))/d,half=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
  return [Math.max(0,center-half),Math.min(1,center+half)];
}
function median(values){
  if(!values.length)return null;
  const a=values.slice().sort((x,y)=>x-y),m=Math.floor(a.length/2);
  return a.length%2?a[m]:(a[m-1]+a[m])/2;
}
function compact(a){
  if(a.capped)throw Error("投掷上限前未分出胜负，无法给这趟判定通关或失败");
  return {win:a.win,reason:a.reason,throws:a.throws,hp:a.hp,maxHp:a.maxHp,
    survivors:a.survivors,party:a.party,sp:a.sp,podHp:a.podHp,podMaxHp:a.podMaxHp,close:a.close};
}
// All board resources reset. In a prescribed route, card/board order and permanent
// growth depend on which cards were won, never on last board's HP, roll count or retries.
// Build the states conditional on reaching each board. Synthetic passes here open
// the next roster; none is counted in the actual result.
function schedule(seed,level,route,curveVersion){
  const s=J.initial(seed,"curve-"+seed,level),specs=[];
  delete s.offerVersion;
  if(curveVersion!=null)s.difficultyCurve=curveVersion;
  for(const id of route){
    rig(s);J.accept(s,id);
    while(s.phase==="playing"){
      const config=J.config(s);
      specs.push({index:specs.length+1,card:id,position:s.lock.index+1,board:config.boardId,state:structuredClone(s)});
      J.outcome(s,J.fightKey(s),{win:true});
      if(s.phase==="between")J.startNext(s);
    }
    if(s.phase==="receipt")J.nextBatch(s);
  }
  if(specs.length!==30||s.phase!=="complete")throw Error("整备或路线生成异常");
  return specs;
}
function priority(spec,route){
  // Independent of this sample's seed/outcomes. Early pod missions were the
  // strongest failure gates in the *prior* release. Ordering cannot change the verdict.
  if(route==="standard"){
    const late=[23,22,26].indexOf(spec.index);
    if(late>=0)return late-3;
  }
  const rank={舱:0,精:1,首:2,站:3,会:4,车:5,清:6};
  return rank[spec.board[0]]*35+spec.index;
}
function evaluateBoard(spec){
  const {state:s}=spec,attempts=[];
  const roster=JSON.stringify(J.config(s).roster);
  for(let i=0;i<=retries;i++){
    const cfg=J.config(s),e=new S.Engine({...cfg,recordFrames:false});
    let result;
    try{({result}=board(e,limit))}
    catch(error){
      throw Error(spec.card+"/"+spec.board+" (盘 "+spec.index+"，seed="+cfg.seed+"，重试 "+i+"，第 "+(e.throwCount+1)+" 投) "+error.message,{cause:error});
    }
    attempts.push({seed:cfg.seed,enemyProfile:e.challenge,...compact(result)});
    if(result.win||i===retries)break;
    J.outcome(s,J.fightKey(s),e.result);J.startNext(s);
  }
  return {index:spec.index,card:spec.card,position:spec.position,board:spec.board,
    rosterHash:crypto.createHash("sha256").update(roster).digest("hex"),attempts};
}
function verifyCompletedRoute(job,boards){
  const s=J.initial(job.seed,"curve-"+job.seed,job.level);
  delete s.offerVersion;
  if(job.curveVersion!=null)s.difficultyCurve=job.curveVersion;
  const sorted=boards.slice().sort((a,b)=>a.index-b.index);
  let k=0;
  for(const id of routes[job.route]){
    rig(s);J.accept(s,id);
    while(s.phase==="playing"){
      const row=sorted[k++];
      if(!row||row.card!==id||row.position!==s.lock.index+1)throw Error("盘次无法按正式顺序复现");
      for(const a of row.attempts){
        const cfg=J.config(s);
        if(row.board!==cfg.boardId||a.seed!==cfg.seed)throw Error("盘面或重试种子不一致");
        if(crypto.createHash("sha256").update(JSON.stringify(cfg.roster)).digest("hex")!==row.rosterHash)throw Error("实际结算后的阵容不同，无法使用乱序评估");
        J.outcome(s,J.fightKey(s),a);
        if(s.phase==="lost")J.startNext(s);
      }
      if(s.phase==="between")J.startNext(s);
    }
    if(s.phase==="receipt")J.nextBatch(s);
  }
  if(s.phase!=="complete"||k!==30)throw Error("没有正式撤离结算");
}
function exactRun(job){
  let boards=[],complete=false;
  if(job.ordered){
    const run=campaign({seed:job.seed,level:job.level,route:routes[job.route],limit,retries,policy:"current",curveversion:job.curveVersion});
    for(const a of run.attempts){
      if(a.attempt===0)boards.push({index:boards.length+1,card:a.card,position:a.position,board:a.board,attempts:[]});
      boards.at(-1).attempts.push({seed:a.boardSeed,enemyProfile:a.enemyProfile,...compact(a)});
    }
    complete=run.complete;
  }else{
    const specs=schedule(job.seed,job.level,routes[job.route],job.curveVersion);
    for(const spec of specs.sort((a,b)=>priority(a,job.route)-priority(b,job.route))){
      const result=evaluateBoard(spec);boards.push(result);
      if(!result.attempts.at(-1).win)break;
    }
    complete=boards.length===30&&boards.every(r=>r.attempts.at(-1).win);
    if(complete)verifyCompletedRoute(job,boards);
  }
  return {...job,complete,boards};
}
function summary(rows){
  const won=rows.filter(r=>r.complete),ordered=rows.filter(r=>r.ordered);
  const last=ordered.map(r=>r.complete?30:r.boards.at(-1).index-1);
  const retriesIn=r=>r.boards.reduce((s,b)=>s+b.attempts.length-1,0);
  const worstHp=r=>Math.min(...r.boards.map(b=>{const a=b.attempts.at(-1);return a.hp/a.maxHp}));
  return {runs:rows.length,wins:won.length,rate:won.length/rows.length,ci95:wilson(won.length,rows.length),
    orderedRuns:ordered.length,orderedWins:ordered.filter(r=>r.complete).length,
    orderedBoardsClearedMedian:median(last),orderedBoardsCleared:last,
    passWithRetries:won.filter(r=>retriesIn(r)>0).length,passWithCloseBoard:won.filter(r=>r.boards.some(b=>b.attempts.at(-1).close)).length,
    winnerWorstHpMedian:median(won.map(worstHp)),winnerThrowsMedian:median(won.map(r=>r.boards.reduce((n,b)=>n+b.attempts.reduce((a,s)=>a+s.throws,0),0))),
    evaluatedBoards:rows.reduce((n,r)=>n+r.boards.length,0),evaluatedAttempts:rows.reduce((n,r)=>n+r.boards.reduce((m,b)=>m+b.attempts.length,0),0)};
}
function levelsOf(s){
  const values=new Set();
  for(const term of s.split(",")){
    const m=/^(\d+)(?:-(\d+))?$/.exec(term);
    if(!m)throw Error("无效的档位范围");
    const lo=Number(m[1]),hi=Number(m[2]??m[1]);
    if(lo<1||hi>20||lo>hi)throw Error("档位须在1–20范围内");
    for(let n=lo;n<=hi;n++)values.add(n);
  }
  return [...values].sort((a,b)=>a-b);
}
function fingerprint(){
  const hash=crypto.createHash("sha256");
  for(const name of ["../station/levels.js","../station/difficulty.js","../station/shop-goods.js","../station/relic-balance.js","../station/physics.js","../station/vendor/cannon.min.js",
    "../station/combat-rules.js","../station/engine.js","../station/tactician.js","../station/journey.js","calibrate.cjs","fixtures/spend-rewards.cjs","fixtures/resource-spending.cjs","curve-audit.cjs"]){
    hash.update(name);hash.update(fs.readFileSync(path.join(__dirname,name)));
  }
  return hash.digest("hex");
}
async function main(){
  const options={levels:"10,15,20",count:"64",offset:"0",ordered:"8",workers:"8",route:"standard",stream:"validation",out:"",preset:"custom",curveversion:String(S.Difficulty.currentVersion||2)};
  for(const arg of process.argv.slice(2)){
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if(!m||!Object.hasOwn(options,m[1]))throw Error("参数须为 --levels/--count/--offset/--ordered/--workers/--stream/--route/--out=值");
    options[m[1]]=m[2];
  }
  if(!Object.hasOwn(routes,options.route)||!Object.hasOwn(streamBases,options.stream)||!options.out||!["custom","release"].includes(options.preset))throw Error("须指定有效 route、stream、preset 与输出 --out");
  for(const k of ["count","offset","ordered","workers"]){
    if(!/^\d+$/.test(options[k]))throw Error(k+" 需要非负整数");
    options[k]=Number(options[k]);
  }
  if(!options.count||options.offset+options.count>1e7||options.workers<1||options.workers>64)throw Error("样本数或线程数超限");
  const curveVersion=Number(options.curveversion);
  if(![1,2,3].includes(curveVersion))throw Error("未知的难度曲线版本");
  const levels=levelsOf(options.levels),signature=fingerprint(),logfile=options.out+".jsonl",cache=new Map();
  const key=j=>[j.curveVersion,j.route,j.level,j.seed,j.ordered].join(":");
  if(fs.existsSync(logfile)){
    let raw=fs.readFileSync(logfile,"utf8");
    if(raw&&!raw.endsWith("\n")){
      const last=raw.lastIndexOf("\n")+1;
      try{JSON.parse(raw.slice(last));fs.appendFileSync(logfile,"\n")}
      catch{raw=raw.slice(0,last);fs.truncateSync(logfile,Buffer.byteLength(raw))}
    }
    for(const line of raw.trim().split("\n").filter(Boolean)){
      const entry=JSON.parse(line);
      if(entry.signature===signature)cache.set(key(entry.row),entry.row);
    }
  }
  const rows=[],jobs=[],design=[];
  if(options.preset==="release"){
    for(let level=1;level<=20;level++)design.push({route:"standard",stream:"validation",level,count:level<10?8:64});
    for(const level of [10,20])design.push({route:"alternative",stream:"alternative",level,count:8});
  }else{
    for(const level of levels)design.push({route:options.route,stream:options.stream,level,count:options.count});
  }
  const total=design.reduce((n,g)=>n+g.count,0);
  for(let i=0;i<Math.max(...design.map(g=>g.count));i++)for(const group of design){
    if(i>=group.count)continue;
    const idx=options.offset+i;
    const endpoint=options.preset==="release"&&group.route==="standard"&&[10,20].includes(group.level);
    const orderedCount=endpoint?Math.max(24,options.ordered):options.ordered;
    const j={curveVersion,route:group.route,level:group.level,seed:seedFor(group.stream,idx),sample:idx,ordered:i<orderedCount};
    const saved=cache.get(key(j));if(saved)rows.push(saved);else jobs.push(j);
  }
  let next=0;
  const start=Date.now(),workers=Math.min(options.workers,jobs.length);
  const pool=[];
  try{
    await Promise.all(Array.from({length:workers},()=>new Promise((resolve,reject)=>{
      const w=new Worker(__filename);pool.push(w);
      w.on("error",reject);
      w.on("exit",code=>{if(code)reject(Error("采样线程异常退出 "+code))});
      function dispatch(){
        if(next<jobs.length)w.postMessage(jobs[next++]);
        else {w.postMessage(null);resolve()}
      }
      w.on("message",msg=>{
        if(msg.error){reject(Error(msg.error));return}
        rows.push(msg.row);
        fs.appendFileSync(logfile,JSON.stringify({signature,row:msg.row})+"\n");
        if(rows.length%16===0||rows.length===total)console.log(rows.length+"/"+total+" 趟完成");
        dispatch();
      });
      dispatch();
    })));
  }finally{await Promise.all(pool.map(w=>w.terminate()))}
  rows.sort((a,b)=>a.level-b.level||a.sample-b.sample);
  const byRoute={};
  for(const g of design){
    byRoute[g.route]||={};
    byRoute[g.route][g.level]=summary(rows.filter(r=>r.level===g.level&&r.route===g.route));
  }
  const byLevel=byRoute[options.preset==="release"?"standard":options.route];
  const adjacent=[];
  for(const name of Object.keys(byRoute)){
    const look=new Map(rows.filter(r=>r.route===name).map(r=>[r.level+"/"+r.seed,r]));
    for(let lo=1;lo<20;lo++){
      if(!byRoute[name][lo]||!byRoute[name][lo+1])continue;
      const pairs=rows.filter(r=>r.route===name&&r.level===lo).map(a=>[a,look.get((lo+1)+"/"+a.seed)]).filter(([,b])=>b);
      adjacent.push({route:name,lower:lo,higher:lo+1,sameSeeds:pairs.length,
        lowerOnly:pairs.filter(([a,b])=>a.complete&&!b.complete).length,higherOnly:pairs.filter(([a,b])=>!a.complete&&b.complete).length});
    }
  }
  const report={signature,method:"Exact deterministic 30-board conjunction; cap 2 retries per board. The first ordered samples run production campaign chronologically; remaining samples check known high-risk boards first and stop on three losses. All positive verdicts play and verify all 30 boards. Failure gate is not chronological progress.",options,design,byLevel,byRoute,adjacent,runMs:Date.now()-start,rows};
  const temp=options.out+".tmp";fs.writeFileSync(temp,JSON.stringify(report));fs.renameSync(temp,options.out);
  for(const [k,v] of Object.entries(byLevel))console.log("Lv"+k,v.wins+"/"+v.runs,"95% Wilson",v.ci95.map(x=>(100*x).toFixed(1)+"%").join("–"));
}
if(require.main===module){
  if(isMainThread)main().catch(e=>{console.error(e);process.exitCode=1});
  else parentPort.on("message",j=>{
    if(j===null){parentPort.close();return}
    try{parentPort.postMessage({row:exactRun(j)})}catch(e){parentPort.postMessage({error:"Lv"+j.level+" seed="+j.seed+" "+(e.stack||e)})}
  });
}
module.exports={exactRun,seedFor,wilson,summary};
