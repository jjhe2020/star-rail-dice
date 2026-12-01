"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {refine}=require("./refine-progression-curve.cjs");

const grades=Array.from({length:20},(_,i)=>i+1);
const model={
  t:grades.map(level=>level/20),
  targets:grades.map(level=>(level<10?100-3*level:70-6*(level-10))/100)
};
function validation(wins){
  return {signature:"first-snapshot",sha256:"first-raw",levels:grades.map((level,i)=>({level,wins:wins[i],runs:48}))};
}

test("midgrade refinement uses pooled rates and six inverse targets while preserving the locked grades and inputs",()=>{
  const first=validation([48,45,41,41,42,41,38,37,41,37,37,38,37,33,15,10,10,8,7,4]);
  const before=structuredClone({model,first});
  const result=refine(model,first),detail=result.refinement;
  assert.deepEqual({model,first},before);
  assert.deepEqual(detail.firstT,model.t);
  assert.notEqual(result.t,model.t);
  assert.deepEqual(result.t.slice(0,10),model.t.slice(0,10));
  assert.deepEqual(result.t.slice(16),model.t.slice(16));
  assert.deepEqual(detail.changedLevels,[11,12,13,14,15,16]);
  assert.equal(detail.firstSignature,first.signature);assert.equal(detail.firstSha256,first.sha256);
  assert.equal(detail.anchors[13].fittedRate,.655);assert.equal(detail.anchors[14].fittedRate,.325);
  assert.ok(detail.anchors.some(a=>a.fittedRate!==a.regularizedRate));
  assert.ok(detail.anchors.every((a,i)=>!i||a.fittedRate<=detail.anchors[i-1].fittedRate));
  for(const level of detail.changedLevels){
    const expected=.7+.05*(.655-model.targets[level-1])/(.655-.325);
    assert.ok(Math.abs(result.t[level-1]-expected)<=5.0001e-9);
  }
});

test("clamped tails leave distinct representable pressures on both sides of the frozen grades",()=>{
  for(const wins of [0,48]){
    const result=refine(model,validation(grades.map(()=>wins)));
    const ticks=result.t.map(t=>Math.round(1e8*t));
    assert.ok(ticks.every((value,i)=>!i||value>ticks[i-1]));
    assert.equal(ticks[10],wins===0?ticks[9]+1:ticks[16]-6);
    assert.equal(ticks[15],wins===0?ticks[9]+6:ticks[16]-1);
  }
  const bad=validation(grades.map(()=>12));bad.levels[3].runs=47;
  assert.throws(()=>refine(model,bad),/48 趟/);
});
