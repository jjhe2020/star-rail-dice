"use strict";

// node tests/resource-packages.cjs --units=80,60,10 --variants=candidate:80,70,15 --count=96 --workers=3 --out=dist/resource-balance/packages.json
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {Worker,isMainThread,parentPort,workerData} = require("node:worker_threads");
const {board} = require("./calibrate.cjs");
const spend = require("./fixtures/resource-spending.cjs");
const S = globalThis.Station, J = S.Journey;
const currencies = ["jade","fragments","power"];
const packages = [
  ["jade",[5,0,0]], ["fragments",[0,5,0]], ["power",[0,0,5]],
  ["jade+fragments",[2,2,0]], ["jade+power",[2,0,2]], ["fragments+power",[0,2,2]]
];
const contexts = [10,15].flatMap(level => [{boardId:"舱1",batch:2,level},{boardId:"精3",batch:3,level}]);
const average = xs => xs.reduce((sum,v) => sum+v,0)/xs.length;
const hash = data => crypto.createHash("sha256").update(data).digest("hex");

function signature(runnerHash) {
  const files = ["levels","difficulty","shop-goods","relic-balance","journey","combat-rules","physics","engine","tactician","vendor/cannon.min"]
    .map(name => require.resolve("../station/"+name+".js"));
  files.push(require.resolve("./calibrate.cjs"),require.resolve("./fixtures/resource-spending.cjs"),__filename);
  return hash(files.map(file => path.basename(file)+":"+
    (file===__filename && runnerHash ? runnerHash : hash(fs.readFileSync(file)))).join("\n"));
}

function evaluate(index, variants, previous) {
  const {boardId,batch,level} = contexts[index%contexts.length];
  const seed = J.pathSeed(index,"resource-package-v1");
  const inventorySeed = J.pathSeed(seed,"inventory"), battleSeed = J.pathSeed(seed,"battle");
  const formationSeed = J.pathSeed(seed,"formation");
  const base = J.initial(inventorySeed,"package-study",level);
  base.batch = batch;
  const initial = {wallet:{...base.wallet},offers:[...base.shop.offers],party:base.members.map(m=>({...m}))};
  const curveVersion = J.curveOf(base), solved = new Map(), arms = {};
  const profile = S.Difficulty.profile(level,{batch,curveVersion,strengthSeed:formationSeed,singleCurrency:false});
  const reusable = new Map();
  if (previous) {
    const same = {index,seed,inventorySeed,battleSeed,formationSeed,boardId,batch,level,curveVersion,profile,initial};
    for (const [k,v] of Object.entries(same)) {
      if (JSON.stringify(previous[k])!==JSON.stringify(v)) throw Error("复用缓存的战斗条件不一致 "+index+"/"+k);
    }
    for (const a of Object.values(previous.arms)) {
      const {win,throws,aliveHp,maxHp,reason,score}=a;
      const expected=win ? .70+.20/(1+throws/20)+.10*Math.max(0,Math.min(1,aliveHp/maxHp)) : 0;
      if (typeof win!=="boolean" || !Number.isSafeInteger(throws) || throws<0 || maxHp<=0 ||
          !Number.isFinite(aliveHp) || !Number.isFinite(maxHp) || expected!==score) throw Error("复用战果记录无效");
      reusable.set(a.rosterHash,{win,throws,reason,aliveHp,maxHp,score});
    }
  }
  let reusedBattles=0;
  function play(label, reward) {
    const state = structuredClone(base);
    for (const key of currencies) state.wallet[key] += reward[key];
    spend(state);
    const roster = J.hand(state), rosterHash = hash(JSON.stringify(roster));
    if (!solved.has(rosterHash) && reusable.has(rosterHash)) {
      reusedBattles++;
      solved.set(rosterHash,reusable.get(rosterHash));
    }
    if (!solved.has(rosterHash)) {
      const engine = new S.Engine({roster,boardId,batch,difficulty:level,curveVersion,
        seed:battleSeed,strengthSeed:formationSeed,singleCurrency:false,recordFrames:false});
      const {result} = board(engine,350);
      if (result.capped || !engine.result) throw Error("实战超过 350 投，种子 "+seed);
      const allies = engine.units.filter(u => u.side===0 && u.kind==="die");
      const aliveHp = allies.reduce((sum,u)=>sum+Math.max(0,u.hp),0);
      const maxHp = allies.reduce((sum,u)=>sum+u.maxHp,0);
      const hpRatio = Math.max(0,Math.min(1,aliveHp/maxHp));
      const score = result.win ? .70+.20/(1+result.throws/20)+.10*hpRatio : 0;
      solved.set(rosterHash,{win:result.win,throws:result.throws,reason:result.reason,aliveHp,maxHp,score});
    }
    arms[label] = {reward,wallet:{...state.wallet},rosterHash,party:state.members.map(m=>m.name),...solved.get(rosterHash)};
  }
  play("control",{jade:0,fragments:0,power:0});
  const scale = J.shareScale("01A",0);
  for (const [variant,units] of Object.entries(variants)) {
    for (const [name,shares] of packages) {
      const reward = Object.fromEntries(currencies.map((k,i) => [k,shares[i]*Math.round(units[k]*scale)]));
      play(variant+"/"+name,reward);
    }
  }
  return {index,seed,inventorySeed,battleSeed,formationSeed,boardId,batch,level,curveVersion,profile,initial,
    battles:solved.size,reusedBattles,computedBattles:solved.size-reusedBattles,arms};
}

// For independent bounded [0,1] samples, Jensen's inequality bounds each MGF by
// a Bernoulli MGF and AM–GM bounds their product by that for the average mean.
function bounds(mean, n, oneSidedError) {
  const cutoff = -Math.log(oneSidedError)/n;
  function solve(outside) {
    let inside = mean;
    for (let i=0; i<60; i++) {
      const p = (inside+outside)/2;
      if (p===outside || p===inside) break;
      let kl = 0;
      if (mean>0) kl += mean*Math.log(mean/p);
      if (mean<1) kl += (1-mean)*(Math.log1p(-mean)-Math.log1p(-p));
      if (kl>cutoff) outside=p;
      else inside=p;
    }
    return outside;
  }
  return [solve(0),solve(1)];
}
function paired(rows, a, b, family) {
  const outcomes = rows.map(r => [r.arms[a],r.arms[b]]);
  function metric(key) {
    const differences = outcomes.map(([left,right]) => Number(left[key])-Number(right[key]));
    const positive = average(differences.map(v=>Math.max(0,v)));
    const negative = average(differences.map(v=>Math.max(0,-v)));
    function interval(m) {
      const left = bounds(positive,rows.length,.05/(4*m)), right = bounds(negative,rows.length,.05/(4*m));
      return [left[0]-right[1],left[1]-right[0]];
    }
    return {difference:average(differences),ci95:interval(1),ciFamily95:interval(family)};
  }
  return {a,b,n:rows.length,onlyA:outcomes.filter(([l,r])=>l.win&&!r.win).length,
    onlyB:outcomes.filter(([l,r])=>!l.win&&r.win).length,win:metric("win"),score:metric("score")};
}

function summarize(rows,variants) {
  const arms = Object.keys(rows[0].arms), pairs = [];
  for (const name of Object.keys(variants)) {
    const labels = packages.map(([p])=>name+"/"+p);
    for (const [i,a] of labels.entries()) {
      pairs.push([a,"control"]);
      for (const b of labels.slice(i+1)) pairs.push([a,b]);
    }
    if (name!=="baseline") for (const [p] of packages) pairs.push([name+"/"+p,"baseline/"+p]);
  }
  function describe(selected,arm) {
    const xs=selected.map(r=>r.arms[arm]);
    return {n:xs.length,wins:xs.filter(r=>r.win).length,rate:average(xs.map(r=>Number(r.win))),
      meanScore:average(xs.map(r=>r.score)),meanThrows:average(xs.map(r=>r.throws))};
  }
  return {
    arms:Object.fromEntries(arms.map(a=>[a,describe(rows,a)])),
    byContext:contexts.map(c=>({...c,arms:Object.fromEntries(arms.map(a=>[a,
      describe(rows.filter(r=>r.boardId===c.boardId && r.level===c.level),a)]))})),
    paired:pairs.map(([a,b])=>paired(rows,a,b,2*pairs.length))
  };
}

function parse(args) {
  const opts = {count:"96",offset:"0",workers:"3",units:currencies.map(k=>J.shareUnits[k]).join(","),
    variants:"",reuse:"",out:"dist/resource-balance/packages.json"};
  for (const arg of args) {
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if (!m || !Object.hasOwn(opts,m[1])) throw Error("参数为 --units=80,60,10 --variants=candidate:80,70,15 --count=96 --offset=0 --workers=3 --out=结果.json");
    opts[m[1]]=m[2];
  }
  for (const k of ["count","offset","workers"]) {
    if (!/^\d+$/.test(opts[k])) throw Error("无效整数 "+k);
    opts[k]=Number(opts[k]);
  }
  if (opts.count<4 || opts.count%4 || opts.count+opts.offset>1e6 || opts.workers<1 || opts.workers>64)
    throw Error("样本数须为4的倍数，线程数为1–64");
  function units(text) {
    const xs=text.split(",").map(Number);
    if (xs.length!==3 || xs.some(n=>!Number.isSafeInteger(n)||n<1||n>100000)) throw Error("份额应为三个正整数");
    return Object.fromEntries(currencies.map((k,i)=>[k,xs[i]]));
  }
  const variants={baseline:units(opts.units)};
  if (opts.variants) for (const [i,spec] of opts.variants.split("/").entries()) {
    const match=/^(?:([A-Za-z][\w-]*):)?(\d+,\d+,\d+)$/.exec(spec);
    if (!match) throw Error("候选格式为 --variants=名称:80,70,15/名称2:80,60,20");
    const name=match[1]||"variant"+(i+1);
    if (Object.hasOwn(variants,name)) throw Error("候选名称重复");
    variants[name]=units(match[2]);
  }
  return {variants,count:opts.count,offset:opts.offset,workers:opts.workers,out:opts.out,reuse:opts.reuse};
}

async function run(options) {
  const {variants,count,offset,workers,out}=options, sig=signature();
  const destination=path.resolve(out), logfile=destination+".jsonl";
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const key=hash(sig+JSON.stringify(variants)), stored=new Map();
  let priorSignature=null;
  const priorRows=new Map();
  if (options.reuse) {
    const prior=JSON.parse(fs.readFileSync(options.reuse,"utf8"));
    // The original discovery runner has the same battle, buyer and score definition
    // but predates cross-run reuse. Its exact source digest must match alongside
    // every current engine and spending dependency for that archive to be eligible.
    const firstRunner="1f3724c7c05c4b029230bb4b52fe598556dd269466d58ee0e017b6f742c15030";
    if (prior.signature!==sig && prior.signature!==signature(firstRunner)) throw Error("复用缓存的战斗或消费版本不符");
    priorSignature=prior.signature;
    for (const row of prior.rows) {
      if (priorRows.has(row.index)) throw Error("复用缓存的种子索引重复");
      priorRows.set(row.index,row);
    }
  }
  if (fs.existsSync(logfile)) {
    const body=fs.readFileSync(logfile,"utf8"), end=body.lastIndexOf("\n")+1;
    if (end!==body.length) fs.truncateSync(logfile,Buffer.byteLength(body.slice(0,end)));
    for (const line of body.slice(0,end).split("\n").filter(Boolean)) {
      const item=JSON.parse(line);
      if (item.key===key) stored.set(item.row.index,item.row);
    }
  }
  const indices=Array.from({length:count},(_,i)=>offset+i);
  const pending=indices.filter(i=>!stored.has(i)), threads=[];
  let next=0, completed=count-pending.length;
  try {
    await Promise.all(Array.from({length:Math.min(workers,pending.length)},()=>new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:{variants,sig}});
      threads.push(worker);
      let active;
      function dispatch() {
        if (next===pending.length) {resolve();return}
        active=pending[next++];
        worker.postMessage({index:active,previous:priorRows.get(active)});
      }
      worker.on("error",reject);
      worker.on("exit",code=>{if (code) reject(Error("工作线程退出 "+code))});
      worker.on("message",msg=>{
        try {
          if (msg.error) throw Error(msg.error);
          if (msg.ready) {dispatch();return}
          if (msg.row.index!==active) throw Error("返回的样本索引不符");
          fs.appendFileSync(logfile,JSON.stringify({key,row:msg.row})+"\n");
          stored.set(active,msg.row);
          if (++completed%8===0 || completed===count) console.log(completed+"/"+count+" 个配对种子");
          dispatch();
        } catch (e) {reject(e)}
      });
    })));
  } finally {await Promise.all(threads.map(w=>w.terminate()))}
  const rows=indices.map(i=>stored.get(i));
  const report={schema:1,signature:sig,priorSignature,variants,contexts,packages:Object.fromEntries(packages),
    method:{initial:"初始三人、空背包、零余额。同一独立种子的所有礼包共用商店、购置随机流、战场和战斗随机流。按序轮换四种后续情境，每种等权。首盘每份增长系数为1。",
      board:"所有干预和对照的下盘均使用标准强度，各打一次。单币加难属于获取礼包的上一盘。记录逐臂阵容、胜负、投数及余血；同种子相同阵容复用战果。",
      score:"胜利×(0.70+0.20/(1+投数/20)+0.10×幸存生命/初始生命)。",
      intervals:"每行 A−B 按同种子配对，将胜负差或得分差分为正、负两项，反演有界独立样本 KL-Chernoff 界。ci95 为逐项 95% 区间，ciFamily95 同时覆盖报告中所有成对胜率差与得分差。固定的四个难度与战场组合等权。"},
    n:rows.length,battles:rows.reduce((sum,row)=>sum+row.battles,0),
    reusedBattles:rows.reduce((sum,row)=>sum+row.reusedBattles,0),
    computedBattles:rows.reduce((sum,row)=>sum+row.computedBattles,0),...summarize(rows,variants),rows};
  fs.writeFileSync(destination+".tmp",JSON.stringify(report)+"\n");
  fs.renameSync(destination+".tmp",destination);
  console.table(report.arms);
  return report;
}

if (require.main===module) {
  if (isMainThread) run(parse(process.argv.slice(2))).catch(e=>{console.error(e);process.exitCode=1});
  else if (signature()!==workerData.sig) throw Error("启动时测试或战斗代码已变更");
  else {
    parentPort.on("message",({index,previous})=>{
      try {parentPort.postMessage({row:evaluate(index,workerData.variants,previous)})}
      catch (e) {parentPort.postMessage({error:"种子索引 "+index+": "+e.stack})}
    });
    parentPort.postMessage({ready:true});
  }
}
module.exports={parse,evaluate,summarize,run};
