"use strict";

const levels=Array.from({length:20},(_,i)=>i+1);
const changedLevels=[11,12,13,14,15,16];
const priorRuns=8;
const precision=1e8;

function requireValid(ok,message){if(!ok)throw Error(message)}

// Pool adjacent increases. Counts, including the eight prior runs, are the
// weights of the individual binomial observations.
function fitNonincreasing(anchors){
  const blocks=[];
  for(const [i,anchor] of anchors.entries()){
    const weight=anchor.runs+priorRuns;
    blocks.push({start:i,end:i,wins:anchor.wins+priorRuns*anchor.target,weight});
    while(blocks.length>1){
      const right=blocks.at(-1),left=blocks.at(-2);
      if(left.wins/left.weight>=right.wins/right.weight)break;
      left.wins+=right.wins;
      left.weight+=right.weight;
      left.end=right.end;
      blocks.pop();
    }
  }
  for(const block of blocks){
    for(let i=block.start;i<=block.end;i++)anchors[i].fittedRate=block.wins/block.weight;
  }
}

function inverse(anchors,target){
  if(target>anchors[0].fittedRate)return anchors[0].t;
  if(target<anchors.at(-1).fittedRate)return anchors.at(-1).t;
  const index=anchors.findIndex(a=>a.fittedRate<=target),right=anchors[index];
  if(right.fittedRate===target){
    let end=index;
    while(end+1<anchors.length&&anchors[end+1].fittedRate===target)end++;
    return (right.t+anchors[end].t)/2;
  }
  const left=anchors[index-1];
  return left.t+(right.t-left.t)*(left.fittedRate-target)/(left.fittedRate-right.fittedRate);
}

function refine(model,first){
  requireValid(model.t?.length===20 && model.targets?.length===20 && first.levels?.length===20,
    "中档细调需要完整的 20 档初次拟合和验证结果");
  const anchors=levels.map((level,i)=>{
    const t=model.t[i],target=model.targets[i],row=first.levels[i];
    requireValid(Number.isFinite(t) && (!i || t>model.t[i-1]),"初次压力表必须严格递增");
    requireValid(target>0 && target<1 && (!i || target<model.targets[i-1]),"目标通关率必须逐档下降");
    requireValid(row.level===level && row.runs===48 && Number.isInteger(row.wins) && row.wins>=0 && row.wins<=row.runs,
      "首轮验证须提供各档 48 趟的实际胜数，异常档位 "+level);
    const regularizedRate=(row.wins+priorRuns*target)/(row.runs+priorRuns);
    return {level,t,target,wins:row.wins,runs:row.runs,regularizedRate};
  });
  fitNonincreasing(anchors);
  const t=model.t.slice();
  const low=changedLevels[0]-1,high=changedLevels.at(-1)+1;
  let previousTick=Math.round(precision*t[low-1]);
  const finalTick=Math.round(precision*t[high-1]);
  requireValid(finalTick-previousTick>=high-low,"锁定档位之间的可发布压力精度不足");
  for(const level of changedLevels){
    const candidate=Math.round(precision*inverse(anchors,model.targets[level-1]));
    // Reserve one publishable tick for each higher grade before the locked end.
    const tick=Math.max(previousTick+1,Math.min(finalTick-(high-level),candidate));
    t[level-1]=tick/precision;
    previousTick=tick;
  }
  return {...model,t,refinement:{
    method:"按初次压力顺序，对胜数加上 8 趟目标先验后，以样本数为权重做非增保序回归。相邻压力点间线性反求目标，目标落在平台上时取平台两端压力的均值。",
    bounds:"锁定 1–10 和 17–20 档的初次压力。11–16 档严格位于两侧锁定值之间，以 0.00000001 为最小档差。",
    firstT:model.t.slice(),firstSignature:first.signature,firstSha256:first.sha256,changedLevels:changedLevels.slice(),priorRuns,anchors
  }};
}

module.exports={refine};
