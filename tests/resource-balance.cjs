"use strict";

// One offline run measures resource value, then compares actual player-visible routes.
const fs = require("node:fs");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const {spawnSync} = require("node:child_process");

const keys = ["jade","fragments","power"];
const unitsText = units => keys.map(k=>units[k]).join(",");
function parse(args) {
  const options = {fit:"64",validation:"48",routes:"96",packages:"64",workers:String(Math.min(12,os.availableParallelism())),
    units:"",offset:"0",apply:"false",out:"dist/resource-balance"};
  for(const arg of args) {
    const m=/^--([a-z]+)=(.+)$/.exec(arg);
    if(!m || !Object.hasOwn(options,m[1])) throw Error("参数为 --fit=64 --validation=48 --routes=96 --workers=12 --offset=0 --units=80,60,10 --out=目录");
    options[m[1]]=m[2];
  }
  for(const name of ["fit","validation","routes","packages","offset","workers"]){
    if(!/^\d+$/.test(options[name]))throw Error("无效整数 "+name);
    options[name]=Number(options[name]);
  }
  if(options.fit<2 || options.validation<2 || options.routes<3 || options.routes%3 || options.workers<1 || options.workers>64)
    throw Error("拟合和复测至少2种子，路线样本为3的倍数，线程数1–64");
  if(options.packages<4 || options.packages%4 || options.packages>4096)throw Error("首单种子数应为 4–4096 内的 4 的倍数");
  if(options.units && !/^[1-9]\d*,[1-9]\d*,[1-9]\d*$/.test(options.units))throw Error("--units 须按星琼、碎片、开拓力给出三个正整数");
  if(!["true","false"].includes(options.apply))throw Error("--apply=true 或 --apply=false");
  return options;
}
function invoke(file,args) {
  const p=spawnSync(process.execPath,[path.join(__dirname,file),...args],{stdio:"inherit"});
  if(p.error)throw p.error;
  if(p.status!==0)throw Error(file+" 未完成，退出状态 "+p.status);
}
const readJson=file=>JSON.parse(fs.readFileSync(file,"utf8"));
function runPackages(dir,file,baseline,variants,count,offset,workers,reuse) {
  const out=path.join(dir,file);
  const choices=Object.entries(variants).map(([name,u])=>name+":"+unitsText(u)).join("/");
  invoke("resource-packages.cjs",["--units="+unitsText(baseline),"--variants="+choices,"--count="+count,
    "--offset="+offset,"--workers="+workers,"--out="+out,...(reuse?["--reuse="+path.join(dir,reuse)]:[])]);
  return readJson(out);
}
function measureOpening(primary,o,dir) {
  const f=require("./fixtures/resource-opening-fit.cjs"), baseline=primary.baselineUnits;
  const discovery=runPackages(dir,"packages-discovery.json",baseline,f.trialPrices(baseline),o.packages,0,o.workers);
  const fit=f.fitOpening(primary,discovery);
  const holdout=runPackages(dir,"packages-validation.json",baseline,{candidate:fit.units},o.packages,4096,o.workers);
  const checked=f.validateOpening(primary,fit,discovery,holdout);
  const prices=f.refinementPrices(primary,checked);
  let refinedTraining=null,refinedHoldout=null;
  if(Object.keys(prices).length>1) {
    refinedTraining=runPackages(dir,"packages-refine-training.json",baseline,prices,o.packages,0,o.workers,"packages-discovery.json");
    refinedHoldout=runPackages(dir,"packages-refine-validation.json",baseline,prices,o.packages,4096,o.workers,"packages-validation.json");
  }
  const refinement=f.selectRefinement(primary,checked,discovery,holdout,refinedTraining,refinedHoldout);
  const final=unitsText(refinement.units)===unitsText(fit.units) ? holdout :
    runPackages(dir,"packages-release.json",baseline,{candidate:refinement.units},o.packages,4096,o.workers,
      refinedHoldout?"packages-refine-validation.json":"packages-validation.json");
  return {fit,validation:checked,refinement,discovery,holdout,final};
}
async function calibrateOpening(primary,o,dir) {
  const opening=measureOpening(primary,o,dir), selected=opening.refinement.units;
  const {confirm}=require("./resource-confirm.cjs");
  const hash=crypto.createHash("sha256");
  // The complete input, actual selected units and reconfirmation implementation govern reuse.
  hash.update(JSON.stringify(primary)).update(unitsText(selected)).update(fs.readFileSync(require.resolve("./resource-confirm.cjs")));
  const key=hash.digest("hex"), cache=path.join(dir,"confirmed.json");
  const previous=fs.existsSync(cache)?readJson(cache):null;
  let tested;
  if(previous?.key===key)tested=previous.report;
  else {
    tested=await confirm(primary,selected,{workers:o.workers});
    fs.writeFileSync(cache+".tmp",JSON.stringify({key,report:tested})+"\n");
    fs.renameSync(cache+".tmp",cache);
  }
  return {...tested,primaryRecommendedUnits:primary.recommendedUnits,recommendedUnits:selected,opening};
}
async function main(o) {
  const dir=path.resolve(o.out);
  const production=path.join(__dirname,"../station/resource-values.js");
  const startingConfig=fs.readFileSync(production);
  fs.mkdirSync(dir,{recursive:true});
  const valueFile=path.join(dir,"value.json");
  const extra=o.units?["--units="+o.units]:[];
  invoke("resource-value.cjs",["--fit="+o.fit,"--validation="+o.validation,"--workers="+o.workers,"--out="+valueFile,...extra]);
  const values=await calibrateOpening(readJson(valueFile),o,dir);
  const common=["--count="+o.routes,"--offset="+o.offset,"--workers="+o.workers];
  const before=path.join(dir,"before.json"), after=path.join(dir,"after.json");
  invoke("resource-routes.cjs",[...common,"--units="+unitsText(values.baselineUnits),"--out="+before]);
  const coarseUnits=unitsText(values.opening.refinement.coarseUnits);
  let coarseFile=null;
  if(![values.baselineUnits,values.recommendedUnits].some(u=>unitsText(u)===coarseUnits)) {
    coarseFile=path.join(dir,"coarse.json");
    invoke("resource-routes.cjs",[...common,"--units="+coarseUnits,"--out="+coarseFile]);
  }
  if(unitsText(values.baselineUnits)===unitsText(values.recommendedUnits)) fs.copyFileSync(before,after);
  else invoke("resource-routes.cjs",[...common,"--units="+unitsText(values.recommendedUnits),"--out="+after]);
  const summary=writeSummary(values,before,after,path.join(dir,"summary.json"),coarseFile);
  console.log("当前每份 → 建议每份（星琼、宇宙碎片、开拓力）");
  console.log(unitsText(summary.baselineUnits)+" → "+unitsText(summary.recommendedUnits));
  console.log("实际选关通关率（同一组种子）");
  console.table(Object.keys(summary.after.summary).map(p=>({policy:p,n:summary.after.summary[p].n,
    before:summary.before.summary[p].wins,after:summary.after.summary[p].wins})));
  const optionsFile=path.join(dir,"recommended-values.js");
  const u=summary.recommendedUnits;
  const source="// Starting-board currency per share. Later boards multiply these values by Journey.shareScale.\n"+
    "globalThis.Station.resourceValues = Object.freeze({jade:"+u.jade+", fragments:"+u.fragments+", power:"+u.power+"});\n";
  fs.writeFileSync(optionsFile,source);
  if(o.apply==="true") {
    const target=production;
    if(!fs.readFileSync(target).equals(startingConfig))throw Error("采样期间生产份额已变更。已保留本次报告和候选配置。");
    fs.writeFileSync(target+".tmp",source);
    fs.renameSync(target+".tmp",target);
    console.log("已将本次推荐数值写入 "+target);
  }
  console.log(path.join(dir,"summary.json"));
}
function verifyBuilds(value,route) {
  // Rebuild the two worker signatures before combining data produced in separate commands.
  const digest=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
  const read=name=>fs.readFileSync(path.join(__dirname,name));
  const sampler=["levels","difficulty","shop-goods","relic-balance","physics","combat-rules","engine","tactician","journey"].map(n=>"../station/"+n+".js")
    .concat(["../station/vendor/cannon.min.js","fixtures/resource-spending.cjs","resource-value.cjs"]);
  const valueSig=digest(sampler.map(f=>path.basename(f)+":"+digest(read(f))).join("\n"));
  const routeFiles=["../station/levels.js","../station/difficulty.js","../station/shop-goods.js","../station/relic-balance.js","../station/journey.js","../station/physics.js",
    "../station/vendor/cannon.min.js","../station/combat-rules.js","../station/engine.js","../station/tactician.js",
    "fixtures/resource-spending.cjs","calibrate.cjs","resource-routes.cjs"];
  const h=crypto.createHash("sha256");
  for(const f of routeFiles)h.update(f).update(read(f));
  if(value.signature!==valueSig||route.signature!==h.digest("hex")||
    value.estimatorSignature!==digest(read("fixtures/resource-estimation.cjs")))
    throw Error("采样程序、买手、估值器或生产战斗内容与记录不符，请用当前版本复测");
}
function writeSummary(value,beforeFile,afterFile,file,coarseFile=null) {
  const read=f=>JSON.parse(fs.readFileSync(f,"utf8"));
  const [before,after]=[read(beforeFile),read(afterFile)];
  verifyBuilds(value,before);
  if(before.signature!==after.signature || JSON.stringify(before.seeds)!==JSON.stringify(after.seeds) ||
     unitsText(before.units)!==unitsText(value.baselineUnits) || unitsText(after.units)!==unitsText(value.recommendedUnits))
    throw Error("路线测试版本、种子或份额与资源估值不一致");
  const coarse=coarseFile?read(coarseFile):null;
  if(coarse && (coarse.signature!==before.signature || JSON.stringify(coarse.seeds)!==JSON.stringify(before.seeds) ||
      unitsText(coarse.units)!==unitsText(value.opening.refinement.coarseUnits)))
    throw Error("中间候选路线的版本、种子或份额与验证记录不同");
  const compact=r=>({firstBoardLosses:Object.fromEntries(r.policies.map(p=>[p,r.rows.filter(x=>x.policy===p && x.wonBoards===0).length])),
    units:r.units,summary:r.summary,paired:r.paired,signature:r.signature,levels:r.levels,
    campaigns:r.rows.length,boards:r.rows.reduce((s,x)=>s+x.trace.reduce((k,t)=>k+t[2].length,0),0),
    attempts:r.rows.reduce((s,x)=>s+x.attempts,0),throws:r.rows.reduce((s,x)=>s+x.throws,0)});
  const summary={schema:1,baselineUnits:value.baselineUnits,recommendedUnits:value.recommendedUnits,
    seeds:before.seeds,before:compact(before),...(coarse?{coarse:compact(coarse)}:{}),after:compact(after)};
  fs.writeFileSync(file,JSON.stringify(summary,null,2)+"\n");
  require("./fixtures/resource-report.cjs").writeEvidence(value,before,after,summary,path.dirname(file),coarse);
  return summary;
}
if(require.main===module) {
  const args=process.argv.slice(2);
  const job=args[0]==="--legacy"?()=>main(parse(args.slice(1))):()=>require("./resource-check.cjs").main(args);
  Promise.resolve().then(job).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={writeSummary,calibrateOpening,measureOpening};
