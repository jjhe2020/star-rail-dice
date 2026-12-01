"use strict";

// Replay public purchasing actions only; outcomes are joined from the independent combat sample.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {createHash,randomUUID}=require("node:crypto");
const {Worker,isMainThread,parentPort,workerData}=require("node:worker_threads");
const {panel}=require("./fixtures/resource-panel.cjs");
const {purchaseSeedAt,simulationSignature}=require("./resource-panel-run.cjs");
const {grants}=require("./hundred-value.cjs");
const spend=require("./fixtures/resource-spending.cjs");
const J=globalThis.Station.Journey, arms=["base","jade","fragments","power"];
const offset=224000,count=2240;
const file=path.join(__dirname,"../dist/hundred/thresholds.json");
const hash=x=>createHash("sha256").update(x).digest("hex");
function sourceKey(){
  return hash(JSON.stringify([simulationSignature(panel),hash(fs.readFileSync(__filename)),
    hash(fs.readFileSync(require.resolve("./hundred-value.cjs"))),offset,count]));
}
function purchase(seed,budget){
  const state=J.initial(seed,"resource-panel"), initialMembers=state.members.length, basket=[];
  Object.assign(state.wallet,budget);
  let warps=0;
  state.wallet=new Proxy(state.wallet,{set(wallet,k,value){
    if(k==="jade" && value<wallet[k]){assert.equal(wallet[k]-value,J.warpCost);warps++;}
    wallet[k]=value;return true;
  }});
  const received=spend(state,{onBuy:name=>basket.push(name)});
  const quantities=Object.values(state.teamGoods).reduce((s,n)=>s+n,0);
  assert.equal(quantities,basket.length);assert.equal(received.farms*40,budget.power-state.wallet.power);
  return {metrics:[warps,state.members.length-initialMembers,quantities,received.farms,received.upgradeActions],
    basket,roster:JSON.stringify(J.hand(state))};
}
function sample(index){
  const budget=grants("dose",index), seed=purchaseSeedAt(index);
  const [base,jade,fragments,power]=arms.map(k=>purchase(seed,budget[k]));
  const sameContents=JSON.stringify([...base.basket].sort())===JSON.stringify([...fragments.basket].sort());
  return [base.metrics,jade.metrics,fragments.metrics,power.metrics,+sameContents,
    ...[jade,fragments,power].map(a=>+(a.roster===base.roster))];
}
function validate(d,dose){
  assert.equal(d.schema,1);assert.equal(d.count,count);assert.equal(d.offset,offset);assert.equal(d.rows.length,count);
  assert.equal(hash(JSON.stringify(d.rows)),d.rowsHash);
  if(dose){assert.equal(d.count,dose.count);assert.equal(d.offset,dose.offset);assert.equal(d.signature,dose.signature);}
  for(const [i,row] of d.rows.entries()){
    const [base,jade,frags,power,same,...sameRoster]=row,budgets=grants("dose",offset+i);
    assert.equal(row.length,8);assert.ok(row.slice(4).every(k=>k===0||k===1));
    for(const [j,k] of arms.entries()){
      const m=row[j];assert.equal(m.length,5);assert.ok(m.every(x=>Number.isSafeInteger(x)&&x>=0));
      assert.equal(m[0],Math.floor(budgets[k].jade/J.warpCost));assert.ok(m[1]<=m[0]);
      assert.equal(m[3],Math.floor(budgets[k].power/40));
    }
    assert.ok([0,1].includes(jade[1]-base[1]));assert.ok([2,3].includes(power[3]-base[3]));
    if(same)assert.equal(frags[2],base[2]);
    if(dose)for(const [j,eq] of sameRoster.entries())if(eq)assert.equal(dose.rows[i][3+j],dose.rows[i][2],"相同出战阵容必须同胜负");
  }
}
async function readOrRun(workers=4){
  const key=sourceKey();
  if(fs.existsSync(file)){
    const data=JSON.parse(fs.readFileSync(file,"utf8"));
    if(data.key===key){validate(data);return data;}
  }
  assert.ok(Number.isInteger(workers)&&workers>=1&&workers<=32);
  const pool=[],rows=new Array(count);
  try {
    await Promise.all(Array.from({length:workers},(_,rank)=>new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:{rank,workers}});pool.push(worker);let done=false;
      worker.on("error",reject);worker.on("message",batch=>{
        for(const [i,row] of batch)rows[i]=row;
        done=true;
      });
      worker.on("exit",code=>code===0&&done?resolve():reject(Error("采购重放未完成")));
    })));
  }finally{await Promise.all(pool.map(w=>w.terminate()));}
  assert.equal(sourceKey(),key,"采购规则在重放中发生变化");
  const d={schema:1,signature:simulationSignature(panel),key,offset,count,
    columns:["base","jade","fragments","power","fragmentsSameGoodsAndCounts","jadeSameRoster","fragmentsSameRoster","powerSameRoster"],
    budgetColumns:["warps","newMembers","shopGoods","relicFarms","upgrades"],rowsHash:hash(JSON.stringify(rows)),rows};
  validate(d);fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+"."+randomUUID()+".tmp";
  try{fs.writeFileSync(tmp,JSON.stringify(d)+"\n");fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}
  return d;
}
function summarize(d,dose){
  validate(d,dose);
  const means=Object.fromEntries(arms.map((k,j)=>[k,d.budgetColumns.map((_,col)=>d.rows.reduce((s,r)=>s+r[j][col],0)/d.count)]));
  const groups=[
    ["jade","recruit",r=>r[1][1]>r[0][1]],["jade","noRecruit",r=>r[1][1]===r[0][1]],
    ["jade","warp",r=>r[1][0]>r[0][0]],["jade","noWarp",r=>r[1][0]===r[0][0]],
    ["fragments","more",r=>r[2][2]>r[0][2]],["fragments","noMore",r=>r[2][2]<=r[0][2]],
    ["fragments","changed",r=>r[2][2]<=r[0][2]&&!r[4]],["fragments","same",r=>r[4]===1],
    ["power","farm2",r=>r[3][3]-r[0][3]===2],["power","farm3",r=>r[3][3]-r[0][3]===3]
  ];
  const bucket={};
  for(const [arm,category,check] of groups){
    const col=2+arms.indexOf(arm),part=bucket[category]={n:0,base:0,treated:0,extraUpgrades:0};
    d.rows.forEach((r,i)=>{
      if(!check(r))return;
      part.n++;part.extraUpgrades+=r[arms.indexOf(arm)][4]-r[0][4];
      if(dose){part.base+=dose.rows[i][2];part.treated+=dose.rows[i][col];}
    });
  }
  return {means,bucket};
}
module.exports={file,sourceKey,validate,readOrRun,summarize};
if(!isMainThread && require.main===module){
  const batch=[];for(let i=workerData.rank;i<count;i+=workerData.workers)batch.push([i,sample(offset+i)]);
  parentPort.postMessage(batch);
}else if(require.main===module){
  readOrRun(Number(process.argv[2]??4)).then(d=>{
    const doseFile=path.join(path.dirname(file),"dose-final.json");
    console.log(JSON.stringify(summarize(d,fs.existsSync(doseFile)?JSON.parse(fs.readFileSync(doseFile,"utf8")):null)));
  }).catch(e=>{console.error(e);process.exitCode=1;});
}
