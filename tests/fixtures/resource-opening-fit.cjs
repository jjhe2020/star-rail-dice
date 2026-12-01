"use strict";

const assert=require("node:assert/strict");
const keys=["jade","fragments","power"];
const mean=values=>values.reduce((sum,n)=>sum+n,0)/values.length;
const label=(v,c)=>v+"/"+c;
function gap(row,variant,c,field) {
  return Number(row.arms[label(variant,c)][field])-Number(row.arms[label(variant,"jade")][field]);
}
function assess(rows,currency,variant) {
  const old=rows.map(r=>gap(r,"baseline",currency,"score"));
  const candidate=rows.map(r=>gap(r,variant,currency,"score"));
  const winOld=mean(rows.map(r=>gap(r,"baseline",currency,"win")));
  const winNew=mean(rows.map(r=>gap(r,variant,currency,"win")));
  const strata=new Map();
  rows.forEach((r,i)=>{
    const key=r.level+"/"+r.boardId;
    if(!strata.has(key))strata.set(key,[]);
    strata.get(key).push(i);
  });
  let random=0x2fa403b1,closer=0;
  const improvements=[];
  for(let rep=0;rep<3000;rep++){
    let a=0,b=0;
    for(const group of strata.values()) for(let j=0;j<group.length;j++){
      random=(Math.imul(random,1664525)+1013904223)>>>0;
      const i=group[Math.floor(random/4294967296*group.length)];
      a+=old[i];b+=candidate[i];
    }
    const effect=(Math.abs(a)-Math.abs(b))/rows.length;
    improvements.push(effect);if(effect>1e-10)closer++;
  }
  improvements.sort((a,b)=>a-b);
  const scoreOld=mean(old),scoreNew=mean(candidate);
  return {scoreOld,scoreNew,winOld,winNew,improvement:Math.abs(scoreOld)-Math.abs(scoreNew),
    support:closer/improvements.length,ci95:[improvements[74],improvements[2925]]};
}
function trialPrices(units) {
  const down={...units},up={...units},half={...units},double={...units};
  for(const k of keys.slice(1)){
    down[k]=Math.max(1,Math.floor(units[k]*.75));
    up[k]=Math.max(units[k]+1,Math.round(units[k]*1.5));
    half[k]=Math.max(1,Math.floor(units[k]/2));double[k]=2*units[k];
  }
  return {down,up,half,double};
}
function fitOpening(primary,discovery) {
  const units={...primary.recommendedUnits}, decisions={};
  for(const k of keys.slice(1)){
    const oldGap=mean(discovery.rows.map(r=>gap(r,"baseline",k,"score")));
    const names=oldGap<0?["up","double"]:["down","half"];
    const tested=names.map(direction=>({direction,...assess(discovery.rows,k,direction)}));
    const good=tested.filter(t=>t.improvement>=.01 && t.support>=.70 && Math.abs(t.winNew)<=Math.abs(t.winOld)+.025);
    const candidates=good.length?good:tested;
    // Prefer the smaller change unless the farther measured point improves the gap by another score point.
    const trial=candidates.reduce((best,next)=>next.improvement>best.improvement+.01?next:best);
    const direction=trial.direction;
    const fromPrimary=primary.recommendedUnits[k]!==primary.baselineUnits[k];
    const selected=!fromPrimary && discovery.rows.length>=32 && Math.abs(oldGap)>=.025 &&
      trial.improvement>=.01 && trial.support>=.70 && Math.abs(trial.winNew)<=Math.abs(trial.winOld)+.025;
    if(selected) units[k]=discovery.variants[direction][k];
    decisions[k]={fromPrimary,direction,selected,tested,...trial};
  }
  return {units,decisions};
}
function validateOpening(primary,discoveryFit,discovery,holdout) {
  const check=new Set(discovery.rows.map(r=>r.seed));
  if(holdout.rows.some(r=>check.has(r.seed)))throw Error("首单训练和验证种子重合");
  const units={...primary.recommendedUnits},decisions={};
  for(const k of keys.slice(1)){
    const trial=assess(holdout.rows,k,"candidate");
    const mixedPairs=["jade+fragments","jade+power","fragments+power"].filter(name=>name.split("+").includes(k));
    const harmed=mixedPairs.filter(name=>{
      const pair=holdout.paired.find(p=>p.a==="candidate/"+name && p.b==="baseline/"+name);
      if(!pair)throw Error("首单复核缺少双币礼包对照 "+name);
      // Use the simultaneous bound so inspecting several packages cannot trigger a false veto easily.
      return pair.win.ciFamily95[1]<-.025;
    });
    const selected=discoveryFit.decisions[k].selected && holdout.rows.length>=32 &&
      trial.improvement>0 && trial.support>=.65 && Math.abs(trial.winNew)<=Math.abs(trial.winOld)+.025 && harmed.length===0;
    if(selected)units[k]=discoveryFit.units[k];
    decisions[k]={adoptedOpeningAdjustment:selected,harmedMixedPackages:harmed,...trial};
  }
  return {units,decisions};
}
// At most two currencies are eligible. Try the joint one-unit step first; if it
// fails, try each currency in catalog order. Wins and scores do not rank proposals.
function refinementPrices(primary,checked) {
  const current=checked.units, variants={current:{...current}};
  const eligible=keys.filter(k=>checked.decisions[k]?.adoptedOpeningAdjustment &&
    primary.recommendedUnits[k]===primary.baselineUnits[k] && current[k]>primary.baselineUnits[k]);
  const subsets=eligible.length>1?[eligible,...eligible.map(k=>[k])]:eligible.map(k=>[k]);
  for(const subset of subsets) {
    const proposed={...current};
    for(const k of subset) proposed[k]--;
    variants["step_"+subset.join("_")]=proposed;
  }
  return variants;
}

function verifyRefinementSample(report,source,prices) {
  assert.ok(source.rows.length>0,"首单余量比较缺少来源样本");
  assert.deepEqual(report.variants,{baseline:source.variants.baseline,...prices},"首单余量比较的报价不符");
  assert.deepEqual(report.packages,source.packages,"礼包份额发生变化");
  assert.equal(report.priorSignature,source.signature,"首单余量比较没有关联对应阶段的来源");
  const original=new Map(source.rows.map(row=>[row.seed,row]));
  assert.equal(original.size,source.rows.length,"来源阶段的种子重复");
  assert.equal(report.rows.length,source.rows.length,"余量比较有缺失种子");
  const seen=new Set();
  for(const row of report.rows) {
    const before=original.get(row.seed);
    assert.ok(before&&!seen.has(row.seed),"余量比较的种子不匹配");seen.add(row.seed);
    for(const k of ["index","inventorySeed","battleSeed","formationSeed","level","batch","boardId","initial","profile","curveVersion"])
      assert.deepEqual(row[k],before[k],"首单余量比较的起点或战场不一致 "+k);
    assert.deepEqual(row.arms.control,before.arms.control,"首单余量比较的对照战果不一致");
    for(const name of Object.keys(report.packages))
      assert.deepEqual(row.arms["baseline/"+name],before.arms["baseline/"+name],"复测没有保持基线礼包 "+name);
  }
  return seen;
}

function checkPackage(rows, name, proposed, target, currencies) {
  let sameRoster=0;
  const stats=Object.fromEntries(["baseline","current",proposed].map(k=>[k,{wins:0,meanScore:0,meanRemainder:{}}]));
  for(const stat of Object.values(stats)) for(const k of currencies) stat.meanRemainder[k]=0;
  for(const row of rows) {
    const arm=variant=>row.arms[label(variant,name)];
    const option=arm(proposed), reference=arm(target);
    assert.ok([option,reference].every(a=>/^[a-f0-9]{64}$/.test(a?.rosterHash)),"首单余量比较缺少阵容哈希");
    if(option.rosterHash===reference.rosterHash) {
      sameRoster++;
      for(const k of ["win","throws","score","aliveHp","maxHp","reason"]) assert.deepEqual(option[k],reference[k],"同种子同阵容战果冲突");
    }
    for(const [variant,stat] of Object.entries(stats)) {
      const a=arm(variant);
      assert.ok(typeof a.win==="boolean" && Number.isFinite(a.score) && currencies.every(k=>Number.isSafeInteger(a.wallet[k])),"首单余量比较的战果或余额不完整");
      stat.wins+=Number(a.win);stat.meanScore+=a.score;
      for(const k of currencies) stat.meanRemainder[k]+=a.wallet[k];
    }
  }
  for(const stat of Object.values(stats)) {
    stat.meanScore/=rows.length;
    for(const k of currencies) stat.meanRemainder[k]/=rows.length;
  }
  return {target,proposed,runs:rows.length,sameRoster,stats};
}
function checkRefinement(report,proposed,currencies) {
  const single={},mixed={};
  for(const k of currencies) {
    single[k]=checkPackage(report.rows,k,proposed,"current",currencies);
  }
  for(const name of ["jade+fragments","jade+power","fragments+power"]) {
    if(name.split("+").some(k=>currencies.includes(k)))
      mixed[name]=checkPackage(report.rows,name,proposed,"baseline",currencies);
  }
  const passed=[...Object.values(single),...Object.values(mixed)].every(c=>c.sameRoster===c.runs);
  return {seeds:report.rows.length,single,mixed,passed};
}
function selectRefinement(primary,checked,discovery,validation,training,holdout) {
  const prices=refinementPrices(primary,checked),coarseUnits={...checked.units};
  const result={coarseUnits,units:{...coarseUnits},currentVariant:"current",baselineVariant:"baseline",
    acceptedVariant:null,rule:"只回退首单复核独立支持上涨的货币，每份减一。训练和复核逐种子检查：五份单币阵容须与粗调相同，所有受影响的双币阵容须与起始份额相同。得分和余额只作记录。",
    trials:[],training,holdout};
  if(Object.keys(prices).length===1) return result;
  assert.ok(typeof training.signature==="string" && training.signature===holdout.signature,"余量训练、独立复核的采样器指纹不一致");
  const trainingSeeds=verifyRefinementSample(training,discovery,prices);
  const independentSeeds=verifyRefinementSample(holdout,validation,prices);
  assert.ok(![...independentSeeds].some(seed=>trainingSeeds.has(seed)),"余量训练和独立复核种子重合");
  for(const [variant,proposedUnits] of Object.entries(prices).slice(1)) {
    const currencies=keys.filter(k=>proposedUnits[k]!==coarseUnits[k]);
    const trial={variant,proposedUnits,currencies,training:checkRefinement(training,variant,currencies),
      holdout:checkRefinement(holdout,variant,currencies)};
    trial.passed=trial.training.passed && trial.holdout.passed;
    result.trials.push(trial);
    if(!result.acceptedVariant && trial.passed) {
      result.acceptedVariant=variant;result.units={...proposedUnits};
    }
  }
  return result;
}
module.exports={trialPrices,fitOpening,validateOpening,refinementPrices,selectRefinement};
