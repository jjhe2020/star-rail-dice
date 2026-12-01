"use strict";
// Example: node tests/calibrate.cjs --levels=1,10,20 --seeds=148,357,743 --workers=4 --retries=2 --out=results.json
const {Worker,isMainThread,parentPort,workerData}=require("node:worker_threads");
const fs=require("node:fs");
const os=require("node:os");
for(const file of ["levels","difficulty","physics","combat-rules","engine","tactician","journey"])require("../station/"+file+".js");
const S=globalThis.Station,J=S.Journey;
const currentTactician=S.Tactician,currentPlan=S.Engine.prototype.plan;
let baselineTactician,baselinePlan;
function usePolicy(policy="current"){
  if(policy==="baseline"){
    // The archive fixture installs the exact release policy, including its mirror opponent.
    if(!baselineTactician){
      require("./fixtures/tactician-v1.cjs");
      baselineTactician=S.Tactician;baselinePlan=S.Engine.prototype.plan;
    }
    S.Tactician=baselineTactician;S.Engine.prototype.plan=baselinePlan;
  }else if(policy==="current"){
    S.Tactician=currentTactician;S.Engine.prototype.plan=currentPlan;
  }else throw Error("未知策略 "+policy);
}
const standardRoute=["01A","02C","03A","04B","05B","06C","07C","08B","09B","10B","11D","12A"];
const sum=a=>a.reduce((s,v)=>s+v,0);
const mean=a=>a.length?sum(a)/a.length:null;
function quantile(items,p){
  if(!items.length)return null;
  const a=items.slice().sort((x,y)=>x-y);return a[Math.round((a.length-1)*p)];
}
function rig(s){
  if(s.batch===1){J.recruit(s,"娜塔莎");J.claim(s,"博士之袍");J.equip(s,"博士之袍","娜塔莎")}
  if(s.batch===2)J.etch(s,"三月七");
  if(s.batch===3)J.equip(s,"天倾","丹恒");
  if(s.batch===5)J.recruit(s,"开拓者");
  if(s.batch===9)J.recruit(s,"艾丝妲");
  if(s.pending){J.takeRelic(s,"圣骑的沉默誓环");J.equip(s,"圣骑的沉默誓环","三月七")}
  if(s.batch===11){J.claim(s,"人造陨石球");J.equip(s,"人造陨石球","开拓者")}
}
function board(e,limit){
  const times=[];
  let blocked=0,spFloor=e.sp[0],hits=0;
  while(!e.result&&e.throwCount<limit){
    const begin=performance.now(),shot=S.Tactician.plan(e);
    times.push(performance.now()-begin);
    if(!shot)throw Error("行动轴缺少投手 "+e.boardId);
    const turn=e.shot(shot);
    blocked+=turn.events.filter(v=>v.type==="blocked"&&e.index.get(v.actor)?.side===0).length;
    hits+=turn.events.filter(v=>v.type==="hit"&&e.index.get(v.target)?.side===0).length;
    spFloor=Math.min(spFloor,e.sp[0]);
  }
  const squad=e.units.filter(v=>v.kind==="die"&&v.side===0);
  const pod=e.units.find(v=>v.kind==="pod");
  const hp=sum(squad.map(v=>v.hp)),maxHp=sum(squad.map(v=>v.maxHp));
  const survivors=squad.filter(v=>v.hp>0).length,hpRatio=hp/maxHp,podRatio=pod?pod.hp/pod.maxHp:null;
  const win=e.result?.win===true;
  return {times,result:{board:e.boardId,mode:e.mode,attempt:e.attempt,win,reason:e.result?.reason??"超过投掷上限",capped:!e.result,
    throws:e.throwCount,time:e.time,hp,maxHp,hpRatio,survivors,party:squad.length,podHp:pod?.hp??null,podMaxHp:pod?.maxHp??null,
    score:e.progress.score,car:e.progress.car,points:[...e.progress.points],sp:e.sp[0],spFloor,blockedSkills:blocked,partyHits:hits,
    close:win&&(hpRatio<=.35||survivors<=Math.ceil(squad.length/2)||podRatio!==null&&podRatio<=.30)}};
}
function campaign(job){
  const {level,seed,route,retries,limit}=job;
  usePolicy(job.policy);
  const s=J.initial(seed,"calibration-"+seed,level),attempts=[],times=[];
  if(job.curveversion!=null)s.difficultyCurve=job.curveversion;
  for(const card of route){
    rig(s);J.accept(s,card);
    while(s.phase==="playing"){
      const config=J.config(s),e=new S.Engine({...config,recordFrames:false});
      if(e.difficulty!==level)throw Error("正式难度未传入引擎");
      let evaluation;
      try {evaluation=board(e,limit)}
      catch(err){throw Error(`Lv${level} seed=${seed} ${card}/${e.boardId} 重试${e.attempt} 第${e.throwCount+1}投：${err.message}`,{cause:err})}
      const {result,times:timing}=evaluation;
      times.push(...timing);attempts.push({card,position:s.lock.index+1,boardSeed:config.seed,
        ...(e.curveVersion===2?{enemyProfile:e.challenge}:{}),...result});
      if(!e.result)break;
      J.outcome(s,J.fightKey(s),e.result);
      if(s.phase==="lost"&&e.attempt>=retries)break;
      if(s.phase==="lost"||s.phase==="between")J.startNext(s);
    }
    if(s.phase==="receipt")J.nextBatch(s);
    else break;
  }
  const won=attempts.filter(a=>a.win);
  return {level,seed,curveVersion:J.curveOf(s),profile:S.Difficulty.profile(level,{curveVersion:J.curveOf(s)}),complete:s.phase==="complete",receipts:s.receipts.length,
    boards:won.length,attempts,retries:attempts.filter(a=>a.attempt>0).length,throws:sum(attempts.map(a=>a.throws)),
    close:won.filter(a=>a.close).length,planMs:{p50:quantile(times,.50),p95:quantile(times,.95),max:Math.max(...times)}};
}
function summary(rows){
  const byLevel=[];
  for(const level of [...new Set(rows.map(r=>r.level))]){
    const games=rows.filter(r=>r.level===level),all=games.flatMap(g=>g.attempts),wins=all.filter(a=>a.win),opening=all.filter(a=>!a.attempt);
    byLevel.push({level,runs:games.length,complete:games.filter(g=>g.complete).length,
      boards:sum(games.map(g=>g.boards)),attempts:all.length,firstWins:opening.filter(a=>a.win).length,firstAttempts:opening.length,
      close:wins.filter(a=>a.close).length,retries:sum(games.map(g=>g.retries)),capped:all.filter(a=>a.capped).length,
      winHpMedian:quantile(wins.map(w=>w.hpRatio),.5),winHpLow:quantile(wins.map(w=>w.hpRatio),.1),
      winPodHpMedian:quantile(wins.filter(w=>w.podHp!==null).map(w=>w.podHp),.5),
      winSpAverage:mean(wins.map(w=>w.sp)),throws:sum(games.map(g=>g.throws))});
  }
  return byLevel;
}
function range(text,min,max,label){
  const values=[];
  for(const word of text.split(",")){
    const match=/^(\d+)(?:-(\d+))?$/.exec(word);
    if(!match)throw Error("无效 "+label+": "+word);
    const a=Number(match[1]),b=Number(match[2]??match[1]);if(a<min||b>max||b<a||b-a>1000)throw Error(label+" 超出范围");
    for(let n=a;n<=b;n++)if(!values.includes(n))values.push(n);
  }
  return values;
}
function parse(){
  const options={levels:"1,10,20",seeds:"148",workers:String(Math.min(4,os.availableParallelism())),retries:"2",limit:"350",route:standardRoute.join(","),out:"",policy:"current",curveversion:"2"};
  for(const arg of process.argv.slice(2)){
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if(!m||!(m[1] in options))throw Error("参数格式 --levels=1-20 --seeds=148,357 --workers=4 --retries=2 --limit=350 --route=01A,...,12A --out=result.json");
    options[m[1]]=m[2];
  }
  const {levels,seeds,workers,retries,limit,out,policy,curveversion}=options,route=options.route.split(",");
  if(!["1","2"].includes(curveversion))throw Error("曲线版本须为 --curveversion=1 或 --curveversion=2");
  if(!["baseline","current"].includes(policy))throw Error("策略须为 --policy=baseline 或 --policy=current");
  if(route.length!==12||route.some((c,i)=>J.byCard.get(c)?.batch!==i+1))throw Error("路线须为按批次顺序的12张有效委托");
  if(![workers,retries,limit].every(v=>/^\d+$/.test(v))||+workers<1||+workers>64||+limit<1||+limit>10000||+retries>99)throw Error("工作线程、重试或投掷上限超出范围");
  return {levels:range(levels,1,20,"难度"),seeds:range(seeds,0,0xffffffff,"种子"),workers:+workers,retries:+retries,limit:+limit,route,out,policy,curveversion:Number(curveversion)};
}
async function main(){
  const options=parse(),jobs=options.levels.flatMap(level=>options.seeds.map(seed=>({...options,level,seed}))),rows=[];
  let next=0;
  await Promise.all(Array.from({length:Math.min(options.workers,jobs.length)},async()=>{
    while(next<jobs.length){
      const job=jobs[next++];
      const r=await new Promise((ok,bad)=>{
        const w=new Worker(__filename,{workerData:job});w.once("message",ok);w.once("error",bad);w.once("exit",code=>{if(code!==0)bad(Error("线程异常退出 "+code))});
      });
      rows.push(r);
      console.log(`Lv${r.level} seed=${r.seed} ${r.complete?"完成":"未过"} ${r.receipts}/12 委托 ${r.boards}/30 盘 ${r.retries} 次重试 ${r.close} 盘险胜 · ${r.throws} 掷 · 规划 P95 ${r.planMs.p95.toFixed(2)} ms`);
    }
  }));
  rows.sort((a,b)=>a.level-b.level||a.seed-b.seed);
  const totals=summary(rows);console.table(totals);
  if(options.out)fs.writeFileSync(options.out,JSON.stringify({policy:options.policy,curveVersion:options.curveversion,route:options.route,seeds:options.seeds,levels:options.levels,
    maxRetries:options.retries,throwLimit:options.limit,closeWin:"胜利且全队剩余生命≤35%，或存活人数≤队伍人数的一半（向上取整），或舱剩余生命≤30%",totals,runs:rows},null,2)+"\n");
}
if(require.main===module){
  if(isMainThread)main().catch(err=>{console.error(err);process.exitCode=1});
  else parentPort.postMessage(campaign(workerData));
}
module.exports={campaign,summary,usePolicy,rig,board,standardRoute};
