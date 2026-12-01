"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {trialPrices,fitOpening,validateOpening,refinementPrices,selectRefinement}=require("./fixtures/resource-opening-fit.cjs");
const units={jade:80,fragments:60,power:10};
function data(offset,validation=false) {
  const variants=validation?{baseline:units,candidate:{jade:80,fragments:90,power:7}}:{baseline:units,...trialPrices(units)};
  const rows=Array.from({length:40},(_,i)=>{
    const arms={};
    for(const [variant,u] of Object.entries(variants))for(const c of Object.keys(units)) {
      const score=c==="jade"?.50:c==="fragments"?.32*u.fragments/60:.65*u.power/10;
      arms[variant+"/"+c]={score,win:true};
    }
    return {seed:offset+i,level:i%2?10:15,boardId:i%4<2?"舱1":"精3",arms};
  });
  const paired=["jade+fragments","jade+power","fragments+power"].map(name=>({
    a:"candidate/"+name, b:"baseline/"+name, win:{ciFamily95:[-.12,.12]}
  }));
  return {variants,rows,paired};
}
test("weaker opening resource gets a larger amount, stronger one a smaller amount only after independent confirmation",()=>{
  const primary={baselineUnits:units,recommendedUnits:units};
  const train=data(0),hold=data(100,true);
  const fit=fitOpening(primary,train);
  assert.deepEqual(fit.units,{jade:80,fragments:90,power:7});
  assert.deepEqual(validateOpening(primary,fit,train,hold).units,fit.units);
  hold.paired[0].win.ciFamily95=[-.21,-.04];
  const veto=validateOpening(primary,fit,train,hold);
  assert.equal(veto.units.fragments,60);
  assert.equal(veto.units.power,7);
  assert.deepEqual(veto.decisions.fragments.harmedMixedPackages,["jade+fragments"]);
  hold.paired[0].win.ciFamily95=[-.12,.12];
  for(const r of hold.rows)r.arms["candidate/fragments"].score=.25;
  assert.equal(validateOpening(primary,fit,train,hold).units.fragments,60);
  assert.throws(()=>validateOpening(primary,fit,train,{...hold,rows:hold.rows.map((r,i)=>({...r,seed:i}))}),/种子重合/);
});
test("opening-only estimates leave a broadly confirmed adjustment intact",()=>{
  const primary={baselineUnits:units,recommendedUnits:{...units,fragments:73}};
  const fit=fitOpening(primary,data(50));
  assert.equal(fit.units.fragments,73);
  assert.equal(fit.decisions.fragments.selected,false);
});

const primary={baselineUnits:units,recommendedUnits:units};
const coarse={units:{...units,power:15},decisions:{power:{adoptedOpeningAdjustment:true}}};
function refinementData(offset) {
  const packages={jade:[5,0,0],fragments:[0,5,0],power:[0,0,5],
    "jade+fragments":[2,2,0],"jade+power":[2,0,2],"fragments+power":[0,2,2]};
  const prices=refinementPrices(primary,coarse), signature="source"+offset;
  const rows=Array.from({length:4},(_,index)=>{
    const arms={control:{win:false,score:0}};
    for(const [variant,price] of Object.entries({baseline:units,...prices})) for(const k of Object.keys(packages)) {
      // The original mixed packages all lose while coarse mixed packages all win.
      // A restoration decision must follow their loadouts, not those outcomes.
      const improved=k==="power"?variant!=="baseline":variant==="current";
      const rosterHash=createHash("sha256").update((improved?"coarse/":"initial/")+k+index).digest("hex");
      arms[variant+"/"+k]={rosterHash,win:improved,score:improved?.85:0,throws:8,aliveHp:3,maxHp:10,
        reason:"fixture",wallet:{jade:0,fragments:0,power:price.power%10}};
    }
    return {index:index+offset,seed:1000+index+offset,arms};
  });
  const source={rows:structuredClone(rows),packages,signature,variants:{baseline:units}};
  const report={rows,packages,signature:"matching-sampler",priorSignature:signature,variants:{baseline:units,...prices}};
  return [source,report];
}
test("one unit is removed only when both samples reproduce every required five-share and mixed roster",()=>{
  const [discovery,training]=refinementData(0),[validation,held]=refinementData(8);
  const decide=()=>selectRefinement(primary,coarse,discovery,validation,training,held);
  const result=decide();
  assert.equal(result.acceptedVariant,"step_power");
  assert.equal(result.units.power,14);
  assert.equal(result.trials[0].training.single.power.sameRoster,4);
  const mixed=result.trials[0].holdout.mixed["fragments+power"];
  assert.equal(mixed.sameRoster,4);
  assert.ok(mixed.stats.step_power.wins<mixed.stats.current.wins);
  const original=held.rows[0].arms["step_power/fragments+power"].rosterHash;
  held.rows[0].arms["step_power/fragments+power"].rosterHash="c".repeat(64);
  assert.equal(decide().units.power,15);
  held.rows[0].arms["step_power/fragments+power"].rosterHash=original;
  training.rows[1].arms["step_power/power"].rosterHash="c".repeat(64);
  assert.equal(decide().units.power,15);
  assert.throws(()=>selectRefinement(primary,coarse,discovery,discovery,training,training),/种子重合/);
});
test("a broad change or a rejected or downward opening change cannot enter the one-unit comparison",()=>{
  const protectedPrimary={...primary,recommendedUnits:{...units,power:12}};
  assert.deepEqual(refinementPrices(protectedPrimary,coarse),{current:coarse.units});
  assert.deepEqual(refinementPrices(primary,{...coarse,decisions:{}}),{current:coarse.units});
  const lower={...coarse,units:{...units,power:8}};
  assert.deepEqual(refinementPrices(primary,lower),{current:lower.units});
  const both={units:{jade:80,fragments:90,power:15},decisions:{...coarse.decisions,fragments:{adoptedOpeningAdjustment:true}}};
  assert.deepEqual(Object.keys(refinementPrices(primary,both)),["current","step_fragments_power","step_fragments","step_power"]);
});
