"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {createHash,randomUUID}=require("node:crypto");
const {parseArgs}=require("node:util");
const {Worker,isMainThread,parentPort,workerData}=require("node:worker_threads");
const {grants,pairedSummaries}=require("./hundred-value.cjs");
const {assignment}=require("./shop-sample.cjs");
const {panel}=require("./fixtures/resource-panel.cjs");
const runner=require("./resource-panel-run.cjs");
const spend=require("./fixtures/resource-spending.cjs");
const J=globalThis.Station.Journey, balance=globalThis.Station.relicBalance;
const hash=data=>createHash("sha256").update(data).digest("hex");
function publish(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+"."+randomUUID()+".tmp";
  try{fs.writeFileSync(tmp,JSON.stringify(data)+"\n");fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
}
function quotes(specs){
  const list=specs.split(",").map(x=>{
    const pct=/^(\d+)%$/.exec(x),add=/^\+(\d+)$/.exec(x);
    if(!pct&&!add)throw Error("统一涨价例子：105%,110%,+35");
    const price=pct?Number(pct[1]):100, extra=add?Number(add[1]):0;
    const name=pct?"pct-"+price:"add-"+extra;
    const prices=Object.fromEntries(Object.entries(J.goods).map(([k,v])=>{
      const out=Math.round(v.referencePrice*price/100)+extra;
      if(!Number.isSafeInteger(out)||out<=v.referencePrice||out>500)throw Error("超出统一涨价范围 "+k+" / "+name);
      return [k,out];
    }));
    return {name,price,add:extra,prices};
  });
  if(!list.length||new Set(list.map(x=>x.name)).size!==list.length)throw Error("价格清单为空或出现重复规则");
  return list;
}
function applyShape(shape){
  delete balance.stages;
  delete balance.repeatMain;
  Object.assign(balance,shape);
}
function prepareShape(input,scale){
  // Base ranges may be omitted in short CLI specs. Optional staged mechanics are opt-in.
  const shape={positive:balance.positive,negative:balance.negative,bonus:balance.bonus,
    weights:balance.weights??{},...input,scale};
  const weights=Object.entries(shape.weights??{});
  if(!weights.every(([stat,n])=>Object.hasOwn(J.statNames,stat)&&Number.isSafeInteger(n)&&n>0)||
    !Number.isSafeInteger(weights.reduce((sum,[,n])=>sum+n-1,Object.keys(J.statNames).length)))
    throw Error("无效的遗器属性权重");
  const saved={...balance};
  try{
    applyShape(shape);
    // Game rounds each generated percentage independently, including each of the five stages.
    const maxPositive=J.maxRelicPositive();
    if(maxPositive>=14)throw Error("满级遗器正向属性上限 "+maxPositive+"% 必须低于 14%");
    return {shape,maxPositive};
  }finally{applyShape(saved);}
}
function sample(i,cfg){
  const wallets=Object.values(grants(cfg.mode,i)),{entry,key}=assignment(i);
  const seed=runner.purchaseSeedAt(i), seen=new Map(), rows=[];
  for(const candidate of cfg.candidates){
    for(const [k,p] of Object.entries(candidate.prices))J.goods[k].price=p;
    const bits=[];
    for(const budget of wallets){
      const state=J.initial(seed,"resource-panel");
      Object.assign(state.wallet,budget);spend(state);
      const roster=J.hand(state);
      // One map represents exactly this inventory seed, board and both dice/formation seeds.
      // The serialized complete ordered roster includes all equipped rolls and acquired goods.
      const fingerprint=JSON.stringify(roster);
      if(!seen.has(fingerprint))seen.set(fingerprint,Number(runner.fight(entry,panel,key,roster).win));
      bits.push(seen.get(fingerprint));
    }
    rows.push([key.boardId,key.replicate,...bits]);
  }
  return {index:i,rows,computed:seen.size};
}
async function run(options){
  const {offset,count,mode,workers,out,scale}=options,candidates=quotes(options.prices);
  if(!Number.isSafeInteger(offset)||offset%14||offset<0||!Number.isSafeInteger(count)||count<28||count%14||
    !["mix","dose"].includes(mode)||!Number.isInteger(workers)||workers<1||workers>64)throw Error("种子或线程数无效");
  const {shape,maxPositive}=prepareShape(options.shape??balance,scale);
  const suffix=options.customShape?"-shape-"+hash(JSON.stringify(shape)).slice(0,12):"";
  const runKey=hash(fs.readFileSync(__filename));
  const signature=runner.simulationSignature(panel);
  const cfg={mode,candidates,shape,scale,signature,runKey};
  const cacheKey=hash(JSON.stringify(cfg)),cacheDir=path.join(out,"cache",cacheKey);
  const all=candidates.map(()=>new Array(count)), pending=[];
  let computed=0, done=0;
  function accept(row){
    const {index,rows}=row;
    if(index<offset||index>=offset+count||rows.length!==candidates.length||rows.some(r=>r.length!==(mode==="dose"?6:5)))
      throw Error("价格扫描回复的采购种子或分组不一致");
    for(let k=0;k<rows.length;k++)all[k][index-offset]=rows[k];
    computed+=row.computed;done++;
    if(done%Math.max(14,Math.floor(count/10/14)*14)===0 || done===count)
      console.log(done+"/"+count,"战场-阵容实际结算",computed,new Date().toISOString());
  }
  for(let i=offset;i<offset+count;i++){
    const file=path.join(cacheDir,i+".json");
    if(fs.existsSync(file)){
      const cached=JSON.parse(fs.readFileSync(file,"utf8"));
      if(cached.key!==cacheKey||cached.row.index!==i||cached.digest!==hash(JSON.stringify(cached.row)))throw Error("采购种子缓存校验失败 "+i);
      accept(cached.row);
    }else pending.push(i);
  }
  const pool=[];let cursor=0;
  function start(){
    return new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:cfg});pool.push(worker);
      let expected,finished=false;
      worker.on("error",reject);
      worker.on("exit",code=>{if(!finished)reject(Error("价格扫描线程提前退出 "+code));});
      worker.on("message",reply=>{
        try{
          if(reply.error)throw Error(reply.error);
          if(!reply.ready){
            if(reply.index!==expected)throw Error("采购种子次序不符");
            publish(path.join(cacheDir,expected+".json"),{key:cacheKey,digest:hash(JSON.stringify(reply)),row:reply});
            accept(reply);
          }
          if(cursor===pending.length){finished=true;resolve();return;}
          expected=pending[cursor++];worker.postMessage(expected);
        }catch(e){reject(e);}
      });
    });
  }
  try{await Promise.all(Array.from({length:Math.min(workers,pending.length)},start));}
  finally{await Promise.all(pool.map(w=>w.terminate()));}
  const referencePrices=Object.fromEntries(Object.entries(J.goods).map(([n,v])=>[n,v.referencePrice]));
  for(const [k,c] of candidates.entries()){
    const rows=all[k],d={schema:1,panel:panel.version,layout:panel.layoutSignature,signature,runKey,mode,
      offset,count,price:c.price,add:c.add,scale,shape,maxPositive,referencePrices,prices:c.prices,rows,...pairedSummaries(rows,mode)};
    const file=path.join(out,mode+"-"+offset+"-"+count+"-"+c.name+suffix+".json");
    publish(file,d);console.log(c.name,JSON.stringify(d.wins),"gap",d.gap.toFixed(4));
  }
}
async function main(){
  const {values}=parseArgs({options:Object.fromEntries(["offset","count","mode","prices","shape","scale","workers","out"].map(k=>[k,{type:"string"}]))});
  const spec=values.shape?.trim(),shape=spec?JSON.parse(spec.startsWith("{")?spec:fs.readFileSync(spec,"utf8")):structuredClone(balance);
  return run({offset:Number(values.offset??145600),count:Number(values.count??1120),mode:values.mode??"dose",prices:values.prices??"105%,110%,120%,125%,+35",
    workers:Number(values.workers??Math.min(24,os.availableParallelism())),scale:Number(values.scale??shape.scale??balance.scale),
    shape,customShape:!!spec||values.scale!==undefined,out:path.resolve(values.out??"dist/hundred/strict")});
}
if(!isMainThread && require.main===module){
  if(workerData.signature!==runner.simulationSignature(panel))throw Error("采样期间规则已变更");
  applyShape(workerData.shape);
  parentPort.on("message",i=>{try{parentPort.postMessage(sample(i,workerData));}catch(e){parentPort.postMessage({error:e.stack});}});
  parentPort.postMessage({ready:true});
}else if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={run,quotes};
