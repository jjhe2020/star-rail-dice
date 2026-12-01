"use strict";
// Compare common wallets or one extra 100-unit grant with the same store, relic and battle rules.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {Worker,isMainThread,parentPort,workerData}=require("node:worker_threads");
const {parseArgs}=require("node:util");
const {createHash,randomUUID}=require("node:crypto");
const {panel}=require("./fixtures/resource-panel.cjs");
const runner=require("./resource-panel-run.cjs"),spend=require("./fixtures/resource-spending.cjs");
const {assignment}=require("./shop-sample.cjs");
const S=globalThis.Station,J=S.Journey,arms=["jade","fragments","power"];
const live={price:S.fragmentPricePercent,scale:S.relicBalance.scale};
const cells=2*panel.boards.length;
function install({price,add,scale,shape}){
  if(!Number.isInteger(price)||price<100||!Number.isSafeInteger(add)||add<0||!Number.isFinite(scale)||scale<=0)throw Error("无效的调价或遗器强度");
  for(const good of Object.values(J.goods)){
    good.price=Math.round(good.referencePrice*price/100)+add;
    if(good.price<=good.referencePrice||good.price>500)throw Error("商品价格越界");
  }
  delete S.relicBalance.stages;
  delete S.relicBalance.repeatMain;
  Object.assign(S.relicBalance,shape,{scale});
  if(J.maxRelicPositive()>=14)throw Error("满级遗器超过旧紫色的最低正向数值");
}
function grants(mode,index){
  if(mode==="mix")return Object.fromEntries(arms.map(arm=>[arm,Object.fromEntries(arms.map(k=>[k,arm===k?600:200]))]));
  // Rotate a full 160-unit interval, including all 40-power and 160-jade spending thresholds.
  // Each currency covers every residue once in 160 seeds, in a different permutation.
  const base=Object.fromEntries(arms.map((arm,i)=>[arm,200+(index*[53,71,97][i]+[19,37,113][i])%160]));
  return {base,...Object.fromEntries(arms.map(arm=>[arm,{...base,[arm]:base[arm]+100}]))};
}
function sample(index,mode){
  const seed=runner.purchaseSeedAt(index),{entry,key}=assignment(index),row=[];
  const seen=new Map();
  for(const budget of Object.values(grants(mode,index))){
    const state=J.initial(seed,"resource-panel");Object.assign(state.wallet,budget);spend(state);
    const roster=J.hand(state), rosterKey=JSON.stringify(roster);
    let win=seen.get(rosterKey);
    if(win===undefined){
      win=Number(runner.fight(entry,panel,key,roster).win);
      seen.set(rosterKey,win);
    }
    row.push(win);
  }
  return [key.boardId,key.replicate,...row];
}
function pairedSummaries(rows,mode){
  const keys=mode==="mix"?arms:["base",...arms], wins=Object.fromEntries(keys.map((k,i)=>[k,rows.reduce((s,r)=>s+r[2+i],0)]));
  // Paired standard errors are conditional on the fixed board/encounter panel.
  const strata=Map.groupBy(rows,r=>r[0]+"/"+r[1]), pairs=[];
  for(let a=0;a<keys.length;a++)for(let b=a+1;b<keys.length;b++){
    let variance=0;
    for(const rr of strata.values()){
      const diffs=rr.map(r=>r[2+a]-r[2+b]), mean=diffs.reduce((s,d)=>s+d,0)/rr.length;
      const ss=diffs.reduce((s,d)=>s+(d-mean)**2,0);
      variance+=rr.length*ss/Math.max(1,rr.length-1);
    }
    const diff=(wins[keys[a]]-wins[keys[b]])/rows.length,err=1.96*Math.sqrt(variance)/rows.length;
    pairs.push({a:keys[a],b:keys[b],diff,ci:[diff-err,diff+err]});
  }
  const rates=arms.map(k=>wins[k]/rows.length);
  return {wins,gap:Math.max(...rates)-Math.min(...rates),pairs};
}
async function run({offset,count,mode,price,scale,workers,add=S.fragmentPriceAdd??0,shape=structuredClone(S.relicBalance)}){
  if(!Number.isSafeInteger(offset)||offset<0||offset%cells||!Number.isSafeInteger(count)||count<cells*2||count%cells||
     !["mix","dose"].includes(mode)||!Number.isSafeInteger(workers)||workers<1||workers>64)throw Error("采样数及起点须覆盖七图的完整双复本区组，至少两组");
  const signature=runner.simulationSignature(panel),runKey=createHash("sha256").update(fs.readFileSync(__filename)).digest("hex");
  const cfg={mode,price,add,scale,shape,signature}, rows=[], pool=[];
  let cursor=offset;
  try {
    await Promise.all(Array.from({length:Math.min(workers,count)},()=>new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:cfg});pool.push(worker);
      let index,finished=false;
      worker.on("error",reject);
      worker.on("exit",code=>{if(!finished)reject(Error("线程退出 "+code));});
      worker.on("message",v=>{
        if(v.error){reject(Error(v.error));return;}
        if(v.row)rows[index-offset]=v.row;
        if(cursor===offset+count){finished=true;resolve();return;}
        index=cursor++;worker.postMessage(index);
      });
    })));
  }finally{await Promise.all(pool.map(w=>w.terminate()));}
  return {schema:1,panel:panel.version,layout:panel.layoutSignature,signature,runKey,mode,offset,count,price,add,scale,shape,rows,...pairedSummaries(rows,mode)};
}
if(!isMainThread && require.main===module){
  if(workerData.signature!==runner.simulationSignature(panel))throw Error("采样期间规则发生变化");
  install(workerData);
  parentPort.on("message",i=>{
    try{parentPort.postMessage({row:sample(i,workerData.mode)});}
    catch(e){parentPort.postMessage({error:e.stack});}
  });
  parentPort.postMessage({ready:true});
}
async function main(){
  const {values}=parseArgs({options:Object.fromEntries(["count","offset","workers","mode","price","add","scale","shape","out"].map(k=>[k,{type:"string"}]))});
  const options={count:Number(values.count??560),offset:Number(values.offset??112000),workers:Number(values.workers??Math.min(24,os.availableParallelism())),
    mode:values.mode??"mix",price:Number(values.price??live.price),add:Number(values.add??S.fragmentPriceAdd??0),scale:Number(values.scale??live.scale)};
  if(values.shape)options.shape=JSON.parse(fs.readFileSync(values.shape,"utf8"));
  const data=await run(options);
  const file=path.resolve(values.out??("dist/hundred/"+options.mode+"-"+options.offset+"-"+options.count+"-"+options.price+"-"+options.scale+".json"));
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+"."+randomUUID()+".tmp";
  try{fs.writeFileSync(tmp,JSON.stringify(data)+"\n");fs.renameSync(tmp,file);}
  finally{fs.rmSync(tmp,{force:true});}
  console.log(file,JSON.stringify(data.wins), "gap="+(100*data.gap).toFixed(1));
}
module.exports={run,pairedSummaries,grants};
if(isMainThread&&require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
