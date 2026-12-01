"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {contexts,budgets,referenceBudget,seedFor,doses}=require("./resource-value.cjs");
const estimate=require("./fixtures/resource-estimation.cjs"),spend=require("./fixtures/resource-spending.cjs");
const units={jade:80,fragments:60,power:10};
test("purchase budgets span currency thresholds and every 16 paired seeds have the specified mean",()=>{
  const train=new Set(Array.from({length:64},(_,i)=>seedFor("fit",i)));
  assert.equal(train.size,64);
  for(let i=0;i<48;i++)assert.ok(!train.has(seedFor("validation",i)));
  for(const stage of Object.keys(budgets))for(const phase of ["fit","validation"]){
    const allocated=Array.from({length:64},(_,index)=>referenceBudget(phase,stage,index));
    for(const k of Object.keys(units)){
      for(let offset=0;offset<64;offset+=16){
        const block=allocated.slice(offset,offset+16);
        assert.equal(block.reduce((sum,r)=>sum+r[k],0)/16,budgets[stage][k]);
      }
      const modulus=k==="power"?40:160;
      assert.equal(new Set(allocated.map(r=>r[k]%modulus)).size,Math.min(modulus,64));
    }
  }
});
test("buyer equips physical relics and reaches a stable loadout without spending unearned resources",()=>{
  const J=globalThis.Station.Journey,s=J.initial(123,"buyer");
  s.relics.push({id:"r1",name:"头部遗器",slot:"头部",level:1,bonusRolls:[],holder:null,
    positive:{stat:"size",value:18},negative:{stat:"bounce",value:-7}});
  s.relicSerial=1;spend(s);assert.ok(s.relics[0].holder);
  Object.assign(s.wallet,budgets.middle);spend(s);
  assert.ok(s.wallet.jade<J.warpCost&&s.wallet.power<J.relicCost);
  assert.ok(s.shop.offers.every(n=>J.goods[n].price>s.wallet.fragments));
  const settled=JSON.stringify(s);spend(s);assert.equal(JSON.stringify(s),settled);
});
test("staged buyer budgets the path to level 15 and uses the public main-stat repeat chance",()=>{
  const S=globalThis.Station,J=S.Journey,b=S.relicBalance,original={...b};
  try{
    Object.assign(b,{scale:1,positive:[3,3.6],negative:[.5,.8],
      stages:[[.4,.4],[.4,.4],[.2,.2],[2.2,2.2],[2.2,2.2]],repeatMain:100});
    function run(crystals,secondLevel=6,secondStat="attack"){
      const s=J.initial(38,"staged-buyer");s.crystals=crystals;
      function item(i,level,stat){
        return {id:"r"+(i+1),slot:J.slots[i],holder:s.members[0].name,level,
          positive:{stat,value:3},negative:{stat:"mass",value:-.6},
          bonusRolls:Array.from({length:Math.floor(level/3)},()=>({stat,value:.4}))};
      }
      s.relics=[item(0,1,"attack"),item(1,secondLevel,secondStat)];s.relicSerial=2;
      spend.prepareRelics(s);
      return s.relics.map(r=>r.level);
    }
    // Reaching 9 alone is a smaller gain than 3/6, but the funded path to 15 is stronger.
    assert.deepEqual(run(1),[6,6]);
    assert.deepEqual(run(2),[1,15]);
    assert.deepEqual(run(1,1,"size"),[6,1]);
  }finally{
    delete b.stages;delete b.repeatMain;Object.assign(b,original);
  }
});
test("neutral shop buyer values triggered damage and the shared cost of replacing basic faces",()=>{
  const J=globalThis.Station.Journey, offers=["叠影透镜","追猎","深空窥镜"];
  const prices=offers.map(n=>J.goods[n].price);
  function choose(shopPolicy){
    const run=J.initial(7,"policy");
    run.wallet.fragments=100;run.shop.offers=[...offers];
    spend(run,{shopPolicy});
    assert.equal(run.wallet.fragments,0);
    return Object.keys(run.teamGoods);
  }
  try{
    for(const name of offers)J.goods[name].price=100;
    assert.deepEqual(choose("paper"),["叠影透镜"]);
    assert.deepEqual(choose("combat"),["深空窥镜"]);
  }finally {offers.forEach((name,i)=>J.goods[name].price=prices[i]);}
});
function synthetic(phase,adjusted,slopes,badWin=false){
  return Array.from({length:32},(_,index)=>contexts.map(c=>({context:c.id,seed:seedFor(phase,index),
    variants:doses(phase,units,adjusted).map(({currency,amount})=>{
      const gain=currency?slopes[currency]*amount/units[currency]:0;
      return {currency,amount,win:!(badWin&&currency==="power"),score:.73+gain,throws:15};
    })}))).flat();
}
test("unit changes need supported positive effects and an independent paired confirmation",()=>{
  const rates={jade:.008,fragments:.016,power:.004};
  const trained=estimate.fit(synthetic("fit",null,rates),units,contexts);
  assert.deepEqual(trained.units,{jade:80,fragments:45,power:15});
  const held=estimate.validate(synthetic("validation",trained.units,rates),units,trained.units,contexts);
  assert.deepEqual(held.units,trained.units);
  const rejected=estimate.validate(synthetic("validation",trained.units,{...rates,fragments:.003},true),units,trained.units,contexts);
  assert.deepEqual(rejected.units,units);
  const incomplete=synthetic("fit",null,rates);incomplete.pop();
  assert.throws(()=>estimate.fit(incomplete,units,contexts),/缺少配对情境/);
});
