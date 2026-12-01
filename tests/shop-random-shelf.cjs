"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {createHash,randomUUID}=require("node:crypto");
const {parseArgs}=require("node:util");
const {Worker,isMainThread,workerData,parentPort}=require("node:worker_threads");
const sampler=require("./shop-sample.cjs");
const panelRun=require("./resource-panel-run.cjs");
const {panel}=require("./fixtures/resource-panel.cjs");
const spend=require("./fixtures/resource-spending.cjs");
const J=globalThis.Station.Journey;

function sample(index) {
  const state=J.initial(panelRun.purchaseSeedAt(index),"resource-panel");
  Object.assign(state.wallet,sampler.grant);
  while(state.wallet.jade>=J.warpCost)J.warp(state);
  const shown=new Set(),basket=[];
  while(true){
    for(const name of state.shop.offers)shown.add(name);
    const name=state.shop.offers.find(n=>J.goods[n].price<=state.wallet.fragments);
    if(name===undefined)break;
    basket.push(name);
    J.buy(state,name);
  }
  // Jade has been spent and the current shelf is unaffordable. The official
  // budget buyer now farms relics and equips the party exactly as in the other arms.
  spend(state);
  const {entry,key}=sampler.assignment(index);
  const {win}=panelRun.fight(entry,panel,key,J.hand(state));
  return {index,boardId:key.boardId,replicate:key.replicate,win,basket,shown:[...shown]};
}

function summarize(rows,prices) {
  const items=Object.fromEntries(Object.keys(prices).map(n=>[n,{shown:0,shownWins:0,held:0,wins:0,first:0,firstWins:0}]));
  let wins=0;
  for(const row of rows){
    const victory=Number(row.win);
    wins+=victory;
    for(const n of row.shown){items[n].shown++;items[n].shownWins+=victory;}
    for(const n of new Set(row.basket)){items[n].held++;items[n].wins+=victory;}
    if(row.basket.length){
      const item=items[row.basket[0]];
      item.first++;item.firstWins+=victory;
    }
  }
  return {total:{count:rows.length,wins},items};
}

const signature=()=>createHash("sha256").update(sampler.simulationSignature()).update(fs.readFileSync(__filename)).digest("hex");
async function run({offset=56000,count=1680,workers=4,prices={},onProgress}={}){
  const blockSize=panel.boards.length*2;
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(count)||count<1||offset+count>2**32||
    offset%blockSize||count%blockSize)throw Error("offset 和 count 必须是 "+blockSize+" 的整倍数，并落在有效种子范围。");
  if(!Number.isSafeInteger(workers)||workers<1||workers>64)throw Error("workers 须为 1 至 64 的整数。");
  prices=sampler.priceTable(prices);
  const sourceSignature=signature(),active=[],rows=new Array(count);
  const stride=Math.min(workers,count);
  const tasks=Array.from({length:stride},(_,rank)=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{prices,offset,count,stride,rank,sourceSignature}});
    active.push(worker);
    worker.on("error",reject);
    let received=false;
    worker.on("message",msg=>{
      if(msg.progress){onProgress?.(msg.progress);return;}
      for(const row of msg.rows)rows[row.index-offset]=row;
      received=true;
    });
    worker.on("exit",code=>code===0&&received?resolve():reject(Error("货架采样线程异常结束 "+code)));
  }));
  try {await Promise.all(tasks);}
  finally {await Promise.all(active.map(w=>w.terminate()));}
  const names=Object.keys(prices),ids=new Map(names.map((n,i)=>[n,i]));
  return {schema:1,policy:"first-affordable-on-random-shelf",signature:sourceSignature,offset,count,
    units:sampler.units,grant:sampler.grant,panel:panel.version,layoutSignature:panel.layoutSignature,
    prices,...summarize(rows,prices),names,columns:["boardId","replicate","win","basket","shown"],
    rows:rows.map(r=>[r.boardId,r.replicate,+r.win,r.basket.map(n=>ids.get(n)),r.shown.map(n=>ids.get(n))])};
}

async function main(){
  const {values}=parseArgs({options:{prices:{type:"string"},output:{type:"string"},offset:{type:"string"},
    count:{type:"string"},workers:{type:"string"}}});
  if(!values.output)throw Error("请用 --output 指定 JSON 报告路径。");
  const numbers=Object.fromEntries(["offset","count","workers"].filter(k=>values[k]!==undefined).map(k=>[k,Number(values[k])]));
  let completed=0;
  const doc=await run({...numbers,prices:values.prices?JSON.parse(fs.readFileSync(values.prices,"utf8")):undefined,
    onProgress:n=>{completed+=n;if(completed%350===0)console.error("随机货架已完成",completed);}});
  const output=path.resolve(values.output),temporary=output+"."+randomUUID()+".tmp";
  fs.mkdirSync(path.dirname(output),{recursive:true});
  try {fs.writeFileSync(temporary,JSON.stringify(doc)+"\n");fs.renameSync(temporary,output);}
  finally {fs.rmSync(temporary,{force:true});}
  console.log(JSON.stringify(doc.total),output);
}

if(require.main===module){
  if(isMainThread)main().catch(error=>{console.error(error);process.exitCode=1;});
  else{
    const {prices,offset,count,stride,rank,sourceSignature}=workerData;
    if(signature()!==sourceSignature)throw Error("采样源文件在启动时有变化。");
    for(const [name,price] of Object.entries(prices))J.goods[name].price=price;
    const rows=[];
    for(let i=rank;i<count;i+=stride){
      rows.push(sample(offset+i));
      if(rows.length%50===0)parentPort.postMessage({progress:50});
    }
    parentPort.postMessage({rows});
  }
}
module.exports={run,summarize};
