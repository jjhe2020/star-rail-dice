"use strict";
const keys=["jade","fragments","power"],replicates=2000;
const method={
  primary:"六个事先指定的情境等权。逐情境同种子对照，先对情境、再对种子取平均。",
  uncertainty:"以独立种子为整簇重采，保留它的六个情境及全部剂量的配对，2000 次固定随机种子 bootstrap，报告百分位 95% 区间。",
  fit:"固定星琼为计价基准，比较 2、4 份的平均得分增益。在旧单位的 0.5、1、2 倍实测格点上比较与星琼的差距。仅当原差的区间排除零、候选比原单位更接近的 bootstrap 比例至少 85%、参考和候选的得分增益下界正且均未降低观察胜率时，向被支持的格点移动一半。选择区间只用于方向判断，不构成等价检验。",
  validation:"在从未参与拟合的种子上实际注入原份额及阻尼候选的 2、4 倍。只有候选的平均绝对差缩小且其 resample 支持比例至少 70%、参考及候选观察得分增益为正且无观察胜率下降时才采纳，否则保留原单位并记录原因。",
  sampleMinimum:24,nominalBundle:[2,4],observedFitRatios:[.5,1,2],damping:.5
};
const average=xs=>xs.reduce((a,v)=>a+v,0)/xs.length;
const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
function resample(n){
  let state=0x922347ed;
  function next(){state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(state/4294967296*n)}
  return Array.from({length:replicates},()=>Array.from({length:n},next));
}
function percentile(values,p){
  const x=(values.length-1)*p,i=Math.floor(x);
  return values[i]+(x-i)*(values[Math.ceil(x)]-values[i]);
}
function summarize(values,boot){
  const sorted=boot.slice().sort((a,b)=>a-b);
  return {mean:average(values),ci95:[percentile(sorted,.025),percentile(sorted,.975)]};
}
function bootstrap(xs,draws){return draws.map(indices=>average(indices.map(i=>xs[i])))}
function paired(rows,contexts){
  const bySeed=new Map(),expected=contexts.map(c=>c.id);
  for(const row of rows){
    if(!bySeed.has(row.seed))bySeed.set(row.seed,new Map());
    const seen=bySeed.get(row.seed);
    if(seen.has(row.context)||!expected.includes(row.context))throw Error("重复或未知的情境");
    seen.set(row.context,row);
  }
  const grouped=[...bySeed.values()].map(map=>{
    if(map.size!==expected.length)throw Error("一个种子缺少配对情境");
    return expected.map(id=>map.get(id));
  });
  if(grouped.length<2)throw Error("至少需要两个独立种子");
  return grouped;
}
function analyze(rows,contexts){
  const groups=paired(rows,contexts),draws=resample(groups.length),cache=new Map();
  function effect(currency,amounts){
    const key=currency+"/"+amounts.join(",");
    if(cache.has(key))return cache.get(key);
    const values={score:[],win:[],throws:[]};
    for(const cases of groups){
      const gains={score:0,win:0,throws:0};
      for(const c of cases){
        const control=c.variants.find(v=>v.currency===null);
        for(const amount of amounts){
          const arm=c.variants.find(v=>v.currency===currency&&v.amount===amount);
          if(!arm)throw Error("缺少实测剂量 "+currency+"/"+amount);
          for(const stat of Object.keys(gains))gains[stat]+=Number(arm[stat])-Number(control[stat]);
        }
      }
      for(const stat of Object.keys(gains))values[stat].push(gains[stat]/(amounts.length*cases.length));
    }
    const boot=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,bootstrap(v,draws)]));
    const summary=Object.fromEntries(Object.keys(values).map(k=>[k,summarize(values[k],boot[k])]));
    const result={values,boot,summary};cache.set(key,result);return result;
  }
  function gap(a,ref){
    const obs=subtract(a.values.score,ref.values.score),boot=subtract(a.boot.score,ref.boot.score);
    return {...summarize(obs,boot),boot};
  }
  function comparison(before,after){
    const delta=before.boot.map((v,i)=>Math.abs(v)-Math.abs(after.boot[i]));
    const sorted=delta.slice().sort((a,b)=>a-b);
    return {mean:Math.abs(before.mean)-Math.abs(after.mean),ci95:[percentile(sorted,.025),percentile(sorted,.975)],
      bootstrapSupport:delta.filter(v=>v>1e-12).length/delta.length};
  }
  const control=contexts.map((context,i)=>{
    const variants=groups.map(g=>g[i].variants.find(v=>v.currency===null));
    return {context:context.id,runs:variants.length,wins:variants.filter(v=>v.win).length,
      meanThrows:average(variants.map(v=>v.throws)),meanScore:average(variants.map(v=>v.score))};
  });
  return {effect,gap,comparison,control,count:groups.length};
}
const brief=g=>({mean:g.mean,ci95:g.ci95});
const bundle=(c,unit,e)=>e.effect(c,[2*unit,4*unit]);
// A balanced integral win count can sum to -1e-18 after averaging over contexts.
const noWinLoss=effect=>effect.summary.win.mean>=-1e-12;
function fit(rows,units,contexts){
  const e=analyze(rows,contexts),reference=bundle("jade",units.jade,e),selected={...units},decisions={};
  const doseEffects=Object.fromEntries(keys.map(k=>[k,[1,2,4,8].map(n=>({amount:n*units[k],...e.effect(k,[n*units[k]]).summary}))]));
  for(const currency of ["fragments","power"]){
    const unit=units[currency],old=bundle(currency,unit,e),before=e.gap(old,reference);
    const ratio=before.mean>0?.5:2;
    // Both nominal doses at this grid ratio were actually simulated; no per-point extrapolation.
    const candidate=e.effect(currency,[2*ratio*unit,4*ratio*unit]);
    const after=e.gap(candidate,reference),closer=e.comparison(before,after);
    const evidence=e.count>=method.sampleMinimum && before.ci95[0]*before.ci95[1]>0 && closer.mean>0 && closer.bootstrapSupport>=.85 &&
      candidate.summary.score.ci95[0]>0 && reference.summary.score.ci95[0]>0 &&
      noWinLoss(candidate) && noWinLoss(reference);
    if(evidence)selected[currency]=Math.max(1,Math.round(unit*(1+.5*(ratio-1))));
    decisions[currency]={testedRatio:ratio,adjusted:evidence,oldGap:brief(before),candidateGap:brief(after),
      candidateBenefit:candidate.summary,closer,decision:evidence?"实测支持该方向，提交半步调整给独立样本":"证据不足，保留起始单位"};
  }
  return {units:selected,seeds:e.count,control:e.control,doseEffects,reference:reference.summary,decisions};
}
function validate(rows,units,selected,contexts){
  const e=analyze(rows,contexts),reference=bundle("jade",units.jade,e),recommended={...units},decisions={};
  for(const currency of ["fragments","power"]){
    const old=bundle(currency,units[currency],e),candidate=bundle(currency,selected[currency],e);
    const before=e.gap(old,reference),after=e.gap(candidate,reference),closer=e.comparison(before,after);
    const tested=selected[currency]!==units[currency];
    const accepted=tested && e.count>=method.sampleMinimum && closer.mean>0 && closer.bootstrapSupport>=.7 &&
      reference.summary.score.mean>0 && candidate.summary.score.mean>0 && noWinLoss(reference) && noWinLoss(candidate);
    if(accepted)recommended[currency]=selected[currency];
    decisions[currency]={tested,accepted,oldBenefit:old.summary,candidateBenefit:candidate.summary,
      oldGap:brief(before),candidateGap:brief(after),closer,
      reason:!tested?"训练未提出调整；区间反映残留差异":accepted?"独立种子支持缩小差异":"独立样本未支持调整，保留起始单位"};
  }
  return {units:recommended,seeds:e.count,control:e.control,reference:reference.summary,decisions};
}
module.exports={fit,validate,method};
