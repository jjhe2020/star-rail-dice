"use strict";
// campaigns baseline.json current.json [other-baseline.json other-current.json] [--out=paired.json]
// positions [--out=positions.json]     latency [--out=latency.json]
const fs=require("node:fs");
const assert=require("node:assert/strict");
const {usePolicy}=require("./calibrate.cjs");
const S=globalThis.Station;
const mean=a=>a.length?a.reduce((n,x)=>n+x,0)/a.length:null;
function percentile(values,p){
  const sorted=values.slice().sort((a,b)=>a-b);
  return sorted.length?sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]:null;
}
function compareRows(pairs){
  const winners=pairs.filter(([a,b])=>a.win&&b.win);
  const resource=(field,index)=>mean(winners.map(pair=>pair[index][field]).filter(Number.isFinite));
  const summarize=(rows)=>({count:rows.length,oldWins:rows.filter(([a])=>a.win).length,
    newWins:rows.filter(([,b])=>b.win).length,
    newOnly:rows.filter(([a,b])=>!a.win&&b.win).length,oldOnly:rows.filter(([a,b])=>a.win&&!b.win).length});
  return {...summarize(pairs),bothWin:winners.length,
    oldThrows:resource("throws",0),newThrows:resource("throws",1),
    oldHp:resource("hpRatio",0),newHp:resource("hpRatio",1),
    oldSp:resource("sp",0),newSp:resource("sp",1),oldPodHp:resource("podHp",0),newPodHp:resource("podHp",1)};
}
function campaignPairs(paths){
  assert.ok(paths.length>0&&paths.length%2===0,"输入成对的基线、新版 JSON");
  const jobs=[];
  for(let i=0;i<paths.length;i+=2){
    const [old,fresh]=paths.slice(i,i+2).map(f=>JSON.parse(fs.readFileSync(f,"utf8")));
    assert.equal(old.policy,"baseline");assert.equal(fresh.policy,"current");
    assert.equal(old.curveVersion??1,fresh.curveVersion??1,"配对数据必须采用相同的敌人曲线");
    for(const k of ["seeds","levels","maxRetries","throwLimit","route"])assert.deepEqual(old[k],fresh[k],k);
    assert.equal(old.runs.length,fresh.runs.length);
    const route=old.route.join(",");
    for(const a of old.runs){
      const b=fresh.runs.find(r=>r.seed===a.seed&&r.level===a.level);assert.ok(b);assert.deepEqual(a.profile,b.profile);
      jobs.push({a,b,route});
    }
  }
  const key=r=>r.card+"/"+r.position;
  const progress=r=>({complete:r.complete,boards:r.boards,retries:r.retries,throws:r.throws});
  function group(rows){
    const first=[],bothComplete=rows.filter(({a,b})=>a.complete&&b.complete);
    for(const {a,b} of rows){
      const openings=new Map(b.attempts.filter(x=>x.attempt===0).map(x=>[key(x),x]));
      for(const x of a.attempts.filter(x=>x.attempt===0)){
        const y=openings.get(key(x));
        if(!y)continue;
        assert.equal(x.boardSeed,y.boardSeed);assert.equal(x.board,y.board);
        first.push([x,y]);
      }
    }
    const totals=side=>rows.reduce((s,pair)=>{
      const r=pair[side];
      s.clears+=Number(r.complete);s.boards+=r.boards;s.retries+=r.retries;
      s.capped+=r.attempts.filter(a=>a.capped).length;return s;
    },{clears:0,boards:0,retries:0,capped:0});
    return {runs:rows.length,baseline:totals("a"),current:totals("b"),sameOpening:compareRows(first),
      byMode:Object.fromEntries([...new Set(first.map(([a])=>a.mode))].map(m=>[m,compareRows(first.filter(([a])=>a.mode===m))])),
      bothComplete:bothComplete.length,oldThrowsWhenBothComplete:mean(bothComplete.map(({a})=>a.throws)),
      newThrowsWhenBothComplete:mean(bothComplete.map(({b})=>b.throws))};
  }
  const levels=[...new Set(jobs.map(j=>j.a.level))];
  return {method:"First attempts paired by route, seed, level, card, position and board seed. Resource and throw means use only shared first-attempt wins. Complete-run throws include retries.",
    byLevel:Object.fromEntries(levels.map(l=>[l,group(jobs.filter(j=>j.a.level===l))])),
    byRoute:[...new Set(jobs.map(j=>j.route))].map(route=>({route,byLevel:Object.fromEntries(levels.map(l=>[l,group(jobs.filter(j=>j.a.level===l&&j.route===route))])),
      runs:jobs.filter(j=>j.route===route).map(({a,b})=>({level:a.level,seed:a.seed,baseline:progress(a),current:progress(b)}))}))};
}
// Repeat identical non-terminal prefixes through the official throw path. No restored
// or edited HP, enemy intents, stopped clocks or future rolls are supplied to a policy.
const layouts=["清2","精3","首2","舱2","车2","站2","会1"];
function fixture(boardId,seed,level,prefix){
  usePolicy("baseline");
  const e=new S.Engine({boardId,seed,difficulty:level,curveVersion:1,recordFrames:false});
  for(let t=0;t<prefix&&!e.result;t++)e.shot(S.Tactician.plan(e));
  return e;
}
function positions(){
  const samples=[];
  for(const level of [10,14])for(const seed of [18013,18041])for(const boardId of layouts){
    const prefix=3,sides=[],signatures=[];
    for(const policy of ["baseline","current"]){
      const e=fixture(boardId,seed,level,prefix);
      if(e.result)break;
      const checkpoint=e.checkpoint();
      signatures.push(JSON.stringify(checkpoint));
      usePolicy(policy);
      while(!e.result&&e.throwCount<350)e.shot(S.Tactician.plan(e));
      const crew=e.units.filter(u=>u.kind==="die"&&u.side===0),pod=e.units.find(u=>u.kind==="pod");
      sides.push({boardId,mode:e.mode,win:!!e.result?.win,capped:!e.result,throws:e.throwCount-prefix,
        hpRatio:crew.reduce((v,u)=>v+u.hp,0)/crew.reduce((v,u)=>v+u.maxHp,0),sp:e.sp[0],podHp:pod?.hp??null});
    }
    if(!sides.length){samples.push({level,seed,boardId,prefix,alreadyResolved:true});continue}
    assert.equal(signatures[0],signatures[1],"同一前缀的两边必须具有完全相同的初始状态、行动条和随机流");
    samples.push({level,seed,boardId,prefix,baseline:sides[0],current:sides[1]});
  }
  const pairs=samples.filter(x=>x.baseline).map(x=>[x.baseline,x.current]);
  return {method:"Four fixed difficulty/seed combinations times seven main campaign modes. Start after three actual baseline throws using the official practice roster. Both policies get the same checked position; positions already resolved are omitted explicitly.",
    result:compareRows(pairs),byMode:Object.fromEntries(layouts.map(id=>[id,compareRows(pairs.filter(([a])=>a.boardId===id))])),samples};
}
function latency(){
  const times={baseline:[],current:[]};
  let count=0;
  for(const seed of [18013,18041])for(const boardId of layouts)for(const prefix of [0,3,6]){
    const e=fixture(boardId,seed,10,prefix);
    if(e.result)continue;
    // Discard the first pair, then alternate AB/BA on independently reconstructed
    // positions. A planner cache must not turn repeated hint lookups into fake timings.
    for(const p of count%2?["baseline","current"]:["current","baseline"]){
      const trial=fixture(boardId,seed,10,prefix);usePolicy(p);
      const start=performance.now();S.Tactician.plan(trial);
      if(count)times[p].push(performance.now()-start);
    }
    count++;
  }
  const report=a=>({count:a.length,medianMs:percentile(a,.5),p95Ms:percentile(a,.95),maxMs:Math.max(...a)});
  return {method:"Single Node process, official seven arena layouts, reconstructed matched positions, alternating policy order, excluding first warm-up pair; timings include the planner only.",
    runtime:process.version,baseline:report(times.baseline),current:report(times.current)};
}
const args=process.argv.slice(2),out=args.find(a=>a.startsWith("--out="))?.slice(6),op=args.shift();
let report;
if(op==="campaigns")report=campaignPairs(args.filter(a=>!a.startsWith("--out=")));
else if(op==="positions")report=positions();
else if(op==="latency")report=latency();
else throw Error("使用 campaigns baseline.json current.json [第二对文件]、positions 或 latency；可选 --out=out.json");
if(out)fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report.byLevel||report.result||report,null,2));
