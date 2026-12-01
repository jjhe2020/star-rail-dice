"use strict";
// node tests/resource-value.cjs --workers=16 --out=dist/calibration/resource-value.json
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {Worker,isMainThread,parentPort}=require("node:worker_threads");
const modules=["levels","difficulty","shop-goods","relic-balance","physics","combat-rules","engine","tactician","journey"];
const valuesFile=path.resolve(__dirname,"../station/resource-values.js");
for(const name of modules)require("../station/"+name+".js");
if(fs.existsSync(valuesFile))require(valuesFile);
const S=globalThis.Station,J=S.Journey,spend=require("./fixtures/resource-spending.cjs");
const currencies=["jade","fragments","power"];
const contexts=[
  {id:"early-clear",stage:"early",batch:2,board:"清2",level:6},
  {id:"early-elite",stage:"early",batch:2,board:"精2",level:16},
  {id:"middle-rescue",stage:"middle",batch:6,board:"舱3",level:10},
  {id:"middle-escort",stage:"middle",batch:7,board:"车3",level:16},
  {id:"late-stations",stage:"late",batch:11,board:"站5",level:12},
  {id:"late-boss",stage:"late",batch:12,board:"首3",level:18}
];
const budgets={
  early:{jade:240,fragments:180,power:30},
  middle:{jade:2400,fragments:1800,power:300},
  late:{jade:6400,fragments:4800,power:800}
};
const fitDoses=[1,2,4,8],comparisonDoses=[2,4];
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
function signature(){
  const files=[...modules.map(n=>path.resolve(__dirname,"../station",n+".js")),
    path.resolve(__dirname,"../station/vendor/cannon.min.js"),require.resolve("./fixtures/resource-spending.cjs"),__filename];
  return hash(files.map(file=>path.basename(file)+":"+hash(fs.readFileSync(file))).join("\n"));
}
function seedFor(phase,index){
  let x=(index+(phase==="fit"?0x26400000:0xa3710000))>>>0;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return (x^(x>>>16))>>>0;
}
function referenceBudget(phase,stage,index){
  const block=Math.floor(index/16),pair=Math.floor(index%16/2),result={};
  for(const currency of currencies){
    const key=phase+"/"+stage+"/"+currency;
    const mix=J.pathSeed(block,"budget/"+key),bin=(((mix&3)*2+1)*pair+(mix>>>4&7))%8;
    const sub=(block+J.pathSeed(0,key)%4)%4;
    const distance=Math.round((bin+(sub+.5)/4)*(currency==="power"?40:160)/16);
    const flip=(index%2)^(J.pathSeed(block*16+pair,key)&1);
    result[currency]=budgets[stage][currency]+(flip?distance:-distance);
  }
  return result;
}
function fight(cfg){
  const e=new S.Engine({...cfg,recordFrames:false});
  while(!e.result&&e.throwCount<350){
    const shot=S.Tactician.plan(e);
    if(!shot)throw Error("AI 未给出有效投掷");
    e.shot(shot);
  }
  if(!e.result)throw Error("350 投仍未结案，不能将其当作失败");
  const team=e.units.filter(u=>u.kind==="die"&&u.side===0);
  const aliveHp=team.reduce((a,u)=>a+Math.max(0,u.hp),0),maxHp=team.reduce((a,u)=>a+u.maxHp,0);
  const hpRatio=Math.min(1,Math.max(0,aliveHp/maxHp)),win=!!e.result.win,throws=e.throwCount;
  return {win,throws,aliveHp,maxHp,reason:e.result.reason,score:win?0.70+0.20/(1+throws/20)+0.10*hpRatio:0};
}
function doses(phase,units,fitted){
  const list=[{currency:null,amount:0}];
  for(const currency of currencies){
    const amounts=phase==="fit"?fitDoses.map(n=>n*units[currency]):
      comparisonDoses.flatMap(n=>[n*units[currency],n*fitted[currency]]);
    for(const amount of [...new Set(amounts)].sort((a,b)=>a-b))list.push({currency,amount});
  }
  return list;
}
function evaluate({phase,index,contextIndex,units,fitted}){
  const c=contexts[contextIndex],seed=seedFor(phase,index);
  const inventorySeed=J.pathSeed(seed,"reference/"+c.stage),boardSeed=J.pathSeed(seed,"battle/"+c.id);
  const formationSeed=J.pathSeed(seed,"formation/"+c.id);
  const base=J.initial(inventorySeed,"resource-value",c.level);
  const budget=referenceBudget(phase,c.stage,index);
  base.batch=c.batch;Object.assign(base.wallet,budget);spend(base);
  const reference={budget,wallet:{...base.wallet},members:base.members.length,cones:Object.keys(base.cones).length,
    goods:Object.values(base.teamGoods).reduce((n,v)=>n+v,0),relics:base.relics.length,hash:hash(JSON.stringify(J.hand(base)))};
  const outcomes=new Map();
  const variants=doses(phase,units,fitted).map(({currency,amount})=>{
    const s=structuredClone(base);
    if(currency)s.wallet[currency]+=amount;
    const starting={...s.wallet};spend(s);
    const roster=J.hand(s),rosterHash=hash(JSON.stringify(roster));
    if(!outcomes.has(rosterHash))outcomes.set(rosterHash,fight({boardId:c.board,roster,seed:boardSeed,
      strengthSeed:formationSeed,curveVersion:S.Difficulty.currentVersion,batch:c.batch,difficulty:c.level}));
    const netSpent=Object.fromEntries(currencies.map(k=>[k,starting[k]-s.wallet[k]]));
    return {currency,amount,netSpent,rosterHash,...outcomes.get(rosterHash)};
  });
  return {phase,index,seed,context:c.id,inventorySeed,boardSeed,formationSeed,reference,battles:outcomes.size,variants};
}
function parse(args){
  const d=J.shareUnits||{jade:80,fragments:60,power:10}, opts={fit:"64",validation:"48",workers:String(Math.min(16,os.availableParallelism())),
    units:currencies.map(k=>d[k]).join(","),out:"dist/calibration/resource-value.json"};
  for(const arg of args){
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if(!m||!Object.hasOwn(opts,m[1]))throw Error("参数须为 --fit/--validation/--workers/--units/--out=值");
    opts[m[1]]=m[2];
  }
  for(const key of ["fit","validation","workers"]){
    if(!/^\d+$/.test(opts[key]))throw Error(key+" 需要整数");
    opts[key]=Number(opts[key]);
  }
  const unitValues=opts.units.split(",").map(Number);
  if(unitValues.length!==3||unitValues.some(v=>!Number.isSafeInteger(v)||v<1||v>100000))throw Error("units 需要三个正整数");
  if(opts.fit<2||opts.validation===1||opts.fit>10000||opts.validation>10000||opts.workers<1||opts.workers>64)throw Error("种子数或线程数越界");
  opts.units=Object.fromEntries(currencies.map((k,i)=>[k,unitValues[i]]));
  return opts;
}
function createPool(count,expected){
  const workers=[],queue=[];
  let failure;
  function dispatch(slot){
    if(!slot.ready||slot.job||!queue.length||failure)return;
    slot.job=queue.shift();slot.worker.postMessage(slot.job.data);
  }
  function fail(error){
    failure=error;
    for(const slot of workers){if(slot.job)slot.job.reject(error)}
    for(const job of queue.splice(0))job.reject(error);
  }
  for(let i=0;i<count;i++){
    const slot={worker:new Worker(__filename),ready:false,job:null};workers.push(slot);
    slot.worker.on("error",fail);
    slot.worker.on("message",msg=>{
      if(msg.signature){if(msg.signature!==expected)return fail(Error("工作线程启动时源文件已变更，请重跑"));slot.ready=true}
      else if(msg.error)return fail(Error(msg.error));
      else {slot.job.resolve(msg.row);slot.job=null}
      dispatch(slot);
    });
  }
  return {run(data){if(failure)return Promise.reject(failure);return new Promise((resolve,reject)=>{
    queue.push({data,resolve,reject});for(const s of workers)dispatch(s);
  })},close:()=>Promise.all(workers.map(s=>s.worker.terminate()))};
}
async function main(){
  const opts=parse(process.argv.slice(2)),sig=signature(),pool=createPool(opts.workers,sig);
  const logfile=opts.out+".jsonl",cache=new Map(),started=Date.now();
  fs.mkdirSync(path.dirname(path.resolve(opts.out)),{recursive:true});
  const key=(phase,context,index,fitted)=>[sig,JSON.stringify(opts.units),phase,context,index,JSON.stringify(fitted)].join("|");
  if(fs.existsSync(logfile)){
    let body=fs.readFileSync(logfile,"utf8");
    if(body&&!body.endsWith("\n")){
      const e=body.lastIndexOf("\n")+1;
      try{JSON.parse(body.slice(e));fs.appendFileSync(logfile,"\n")}catch{body=body.slice(0,e);fs.truncateSync(logfile,Buffer.byteLength(body))}
    }
    for(const line of body.trim().split("\n").filter(Boolean)){const item=JSON.parse(line);cache.set(item.key,item.row)}
  }
  async function collect(phase,count,fitted=null){
    const jobs=[];let finished=0;
    for(let index=0;index<count;index++)for(const [contextIndex,ctx] of contexts.entries()){
      const id=key(phase,ctx.id,index,fitted);
      jobs.push((async()=>{
        let row=cache.get(id);
        if(!row){
          row=await pool.run({phase,index,contextIndex,units:opts.units,fitted});
          fs.appendFileSync(logfile,JSON.stringify({key:id,row})+"\n");
        }
        finished++;
        if(finished%48===0||finished===count*contexts.length)console.log(phase,finished+"/"+(count*contexts.length),"contexts",Math.round((Date.now()-started)/1000)+"s");
        return row;
      })());
    }
    return Promise.all(jobs);
  }
  try{
    const fit=await collect("fit",opts.fit);
    const estimate=require("./fixtures/resource-estimation.cjs");
    const training=estimate.fit(fit,opts.units,contexts);
    console.log("fittedUnits",JSON.stringify(training.units));
    const validation=await collect("validation",opts.validation,training.units);
    const verified=validation.length?estimate.validate(validation,opts.units,training.units,contexts):null;
    const out={schema:1,signature:sig,estimatorSignature:hash(fs.readFileSync(require.resolve("./fixtures/resource-estimation.cjs"))),
      configuration:{fitSeeds:opts.fit,validationSeeds:opts.validation,contexts,budgets,fitDoses,comparisonDoses,
        score:"胜利×(0.70+0.20/(1+主动投数/20)+0.10×幸存队伍总生命/初始队伍总生命)。失败为零。单盘无重试。",
        reference:"每阶段购置预算以表中金额为均值，各币分别分层覆盖160/160/40宽的余额窗口。每16种子由8对等距正负扰动组成，均值准确等于锚点；4个区块错开细分位置。同一种子的各干预复制相同的实际队伍、商店、背包、余额及随机流。",
        spending:"确定性买手按面板战力、物理属性的较低权重、首次奇物小额奖励择优；每人约三件遗器前先紫后金，剩余开拓力立即兑紫。战场和触发机制由真实 AI 物理结算，买手没有逐战场预知。",
        analysis:estimate.method},
      baselineUnits:opts.units,fittedUnits:training.units,recommendedUnits:verified?.units??training.units,
      training,validation:verified,rows:{fit,validation}};
    const temp=opts.out+".tmp";fs.writeFileSync(temp,JSON.stringify(out)+"\n");fs.renameSync(temp,opts.out);
    console.log("recommendedUnits",JSON.stringify(out.recommendedUnits),opts.out);
  }finally{await pool.close()}
}
if(isMainThread){if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})}
else {
  parentPort.on("message",data=>{try{parentPort.postMessage({row:evaluate(data)})}catch(e){parentPort.postMessage({error:e.stack})}});
  parentPort.postMessage({signature:signature()});
}
module.exports={contexts,budgets,referenceBudget,seedFor,evaluate,parse,doses};
