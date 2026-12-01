"use strict";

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
module.exports={trialPrices,fitOpening,validateOpening};
