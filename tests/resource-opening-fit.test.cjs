"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {trialPrices,fitOpening,validateOpening}=require("./fixtures/resource-opening-fit.cjs");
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
