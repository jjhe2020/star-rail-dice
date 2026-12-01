"use strict";

// Play complete journeys through the three offers actually shown for this seed.
// All four policies see identical offers and use identical auto-battle and spending.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const {board} = require("./calibrate.cjs");
const {wilson} = require("./curve-audit.cjs");
const {Journey:J} = globalThis.Station;
const currencies = ["jade","fragments","power"];
const policies = [...currencies,"neutral"];
const levels = [6,10,15];

function mix(value) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}
function seedAt(index) { return mix(0x371fae00 + index); }
function zeroWallet() { return {jade:0,fragments:0,power:0}; }

function choose(state, policy) {
  const offers = J.offers(state);
  if (offers.length !== 3) throw Error("本批没有三份正式委托");
  const ranked = offers.map(card => {
    const deal = J.rewardPreview(card.id, state);
    const shares = policy === "neutral" ? 0 : deal.shares[policy];
    const tie = mix(J.pathSeed(state.seed, "tie/"+state.batch+"/"+card.id));
    return {card,shares,tie};
  });
  ranked.sort((a,b) => b.shares-a.shares || a.tie-b.tie || a.card.id.localeCompare(b.card.id));
  return ranked[0].card;
}

function play(index, policy) {
  const spend = require("./fixtures/resource-spending.cjs");
  const seed = seedAt(index);
  const level = levels[index%levels.length];
  const state = J.initial(seed, "resource-study-"+seed, level);
  const earned = zeroWallet(), sharePicks = zeroWallet();
  const trace = [];
  let wonBoards = 0, attempts = 0, throws = 0;
  while (state.phase === "board") {
    spend(state);
    const card = choose(state, policy);
    const quote = J.rewardPreview(card.id, state);
    const decisions = [];
    trace.push([card.id, quote.focus, decisions]);
    for (const key of currencies) sharePicks[key] += quote.shares[key];
    J.accept(state, card.id);
    while (state.phase === "playing") {
      const cfg = J.config(state), engine = new globalThis.Station.Engine({...cfg,recordFrames:false});
      const result = board(engine,350).result;
      if (result.capped || !engine.result) throw Error("物理战斗未分出胜负，种子 "+seed);
      attempts++;
      throws += result.throws;
      if (cfg.attempt === 0) decisions.push([]);
      decisions.at(-1).push((result.win ? 1 : -1) * (result.throws+1));
      const before = {...state.wallet};
      if (!J.outcome(state,J.fightKey(state),engine.result)) throw Error("结算失败");
      if (result.win) {
        wonBoards++;
        const expected = quote.boards[decisions.length-1];
        for (const key of currencies) {
          if (state.wallet[key]-before[key] !== expected[key]) throw Error("奖励预览与实收不同");
          earned[key] += expected[key];
        }
      }
      if (state.phase === "lost" && cfg.attempt >= 2) break;
      if (state.phase === "between" || state.phase === "lost") J.startNext(state);
    }
    if (state.phase === "receipt") J.nextBatch(state);
  }
  const won = state.phase === "complete";
  if (won !== (wonBoards===30) || (!won && state.phase!=="lost")) throw Error("整趟战果错误");
  return {index,seed,level,policy,won,wonBoards,attempts,throws,earned,sharePicks,trace};
}

function summarize(rows) {
  const out = {};
  for (const strategy of policies) {
    const selected = rows.filter(r=>r.policy===strategy);
    const wins = selected.filter(r=>r.won).length;
    const n = selected.length;
    out[strategy] = {n,wins,rate:wins/n,ci95:wilson(wins,n),
      meanBoards:selected.reduce((s,r)=>s+r.wonBoards,0)/n,
      byLevel:levels.map(level=>{
        const group=selected.filter(r=>r.level===level);
        return {level,n:group.length,wins:group.filter(r=>r.won).length};
      })};
  }
  return out;
}

function compare(rows) { return require("./fixtures/resource-pair-stats.cjs").compare(rows); }

function parse(args) {
  const options = {count:"96",offset:"0",workers:String(Math.min(8,os.availableParallelism())),units:"",out:""};
  for (const arg of args) {
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if (!m || !Object.hasOwn(options,m[1])) throw Error("用法 --count=96 --offset=0 --units=80,60,10 --workers=8 --out=结果.json");
    options[m[1]]=m[2];
  }
  for(const k of ["count","offset","workers"]) {
    if(!/^\d+$/.test(options[k]))throw Error("无效整数 "+k);
    options[k]=Number(options[k]);
  }
  if(options.count<3 || options.count%3!==0 || options.offset+options.count>1e6 ||
    options.workers<1 || options.workers>64 || !options.out) throw Error("样本应为3的倍数，需指定 --out，线程数 1–64");
  const numbers=options.units ? options.units.split(",").map(Number) : currencies.map(k=>J.shareUnits[k]);
  if(numbers.length!==3 || numbers.some(n=>!Number.isSafeInteger(n)||n<1||n>1e6)) throw Error("三种份额必须为正整数");
  options.units=Object.fromEntries(currencies.map((k,i)=>[k,numbers[i]]));
  return options;
}

function fingerprint() {
  const names=["../station/levels.js","../station/difficulty.js","../station/shop-goods.js","../station/relic-balance.js","../station/journey.js","../station/physics.js",
    "../station/vendor/cannon.min.js","../station/combat-rules.js","../station/engine.js","../station/tactician.js",
    "fixtures/resource-spending.cjs","calibrate.cjs","resource-routes.cjs"];
  const hash=crypto.createHash("sha256");
  for(const name of names)hash.update(name).update(fs.readFileSync(path.resolve(__dirname,name)));
  return hash.digest("hex");
}

async function run(options) {
  const signature=fingerprint();
  const output=path.resolve(options.out), cache=output+".jsonl";
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const key=crypto.createHash("sha256").update(signature+JSON.stringify(options.units)).digest("hex");
  const byIndex=new Map();
  if (fs.existsSync(cache)) {
    const lines=fs.readFileSync(cache,"utf8").split("\n");
    if(lines.at(-1)!=="") {
      // The last worker response may have been interrupted partway through writing.
      lines.pop();
      fs.truncateSync(cache,Buffer.byteLength(lines.join("\n")+(lines.length?"\n":"")));
    }
    for(const line of lines.filter(Boolean)){
      const item=JSON.parse(line);
      if(item.key===key) byIndex.set(item.index,item.runs);
    }
  }
  const indices=Array.from({length:options.count},(_,i)=>options.offset+i);
  const remaining=indices.filter(i=>!byIndex.has(i));
  const pool=[];
  let next=0,done=indices.length-remaining.length;
  try {
    await Promise.all(Array.from({length:Math.min(options.workers,remaining.length)},()=>new Promise((resolve,reject)=>{
      const w=new Worker(__filename,{workerData:{units:options.units}}); pool.push(w);
      function dispatch(){
        if(next>=remaining.length){resolve();return;}
        w.postMessage(remaining[next++]);
      }
      w.on("error",reject);
      w.on("exit",code=>{if(code)reject(Error("测试线程退出 "+code));});
      w.on("message",item=>{
        if(item.error){reject(Error(item.error));return;}
        try {
          fs.appendFileSync(cache,JSON.stringify({key,...item})+"\n");
          byIndex.set(item.index,item.runs);
          if(++done%6===0 || done===indices.length) console.log(done+"/"+indices.length+" 组配对种子");
          dispatch();
        } catch(e){reject(e);}
      });
      dispatch();
    })));
  } finally { await Promise.all(pool.map(w=>w.terminate())); }
  const rows=indices.flatMap(i=>byIndex.get(i));
  const report={schema:1,signature,units:options.units,levels,seeds:indices.map(seedAt),policies,
    summary:summarize(rows),paired:compare(rows),rows};
  fs.writeFileSync(output+".tmp",JSON.stringify(report)+"\n");fs.renameSync(output+".tmp",output);
  console.table(report.summary);
  return report;
}

if (require.main===module) {
  if(isMainThread) run(parse(process.argv.slice(2))).catch(e=>{console.error(e);process.exitCode=1;});
  else {
    globalThis.Station.resourceValues = Object.freeze(workerData.units);
    parentPort.on("message",index=>{
      try { parentPort.postMessage({index,runs:policies.map(p=>play(index,p))}); }
      catch(e){parentPort.postMessage({error:"样本 "+index+": "+e.stack});}
    });
  }
}
module.exports={parse,run,choose,summarize,compare,seedAt};

