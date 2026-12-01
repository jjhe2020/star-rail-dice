"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const file of ["levels","difficulty","resource-values","journey","storage","physics","combat-rules","engine"])
  require("../station/"+file);
const S=globalThis.Station,J=S.Journey,R=S.combat;

test("every catalog entry reaches the ordinary shop and has a distinct loadout effect",()=>{
  const entries=Object.entries(J.goods);
  assert.ok(entries.filter(([,g])=>g.kind==="curio").length>=40);
  assert.ok(entries.filter(([,g])=>g.kind==="blessing").length>=20);
  const seen=new Set(),profiles=new Set();
  for(let seed=0;seed<800;seed++)
    J.initial(seed,"coverage").shop.offers.forEach(name=>seen.add(name));
  for(const [name,g] of entries){
    assert.ok(seen.has(name),name);
    assert.ok(Number.isInteger(g.price)&&g.price>=50&&g.price<=500,name);
    const stats=S.heroStats({name:"三月七",teamGoods:[name]});
    const profile=JSON.stringify([stats.faces,stats.traits,...Object.keys(J.statNames).map(key=>stats[key])]);
    assert.ok(!profiles.has(profile),name+" shares another item's full combat profile");
    profiles.add(profile);
  }
});

test("all three shares are 100 and every shop quote uses the same increase",()=>{
  assert.deepEqual(J.shareUnits,{jade:100,fragments:100,power:100});
  assert.ok(S.fragmentPricePercent>=100);
  for(const [name,good] of Object.entries(J.goods)){
    assert.ok(good.price>good.referencePrice,name);
    assert.equal(good.price,Math.round(good.referencePrice*S.fragmentPricePercent/100)+(S.fragmentPriceAdd??0),name);
  }
});

test("purchase rules preserve every item and pass previously bought layers to a new recruit",()=>{
  const state=J.initial(14,"shop-save"),entries=Object.entries(J.goods);
  state.wallet.fragments=100000;
  for(const [name,g] of entries){
    // A fixed shelf lets every SKU exercise the same production purchase transaction.
    state.shop.offers[0]=name;
    J.buy(state,name);
    state.shop.offers[0]=name;
    if(g.kind==="curio")assert.throws(()=>J.buy(state,name),/已持有/);
    else J.buy(state,name);
  }
  J.refreshShop(state);
  assert.ok(state.shop.offers.every(name=>J.goods[name].kind==="blessing"));
  const store=new S.Storage();
  store.load({revision:1,state:structuredClone(state),previous:null});
  assert.deepEqual(store.state.teamGoods,state.teamGoods);
  state.wallet.jade=50000;
  while(state.members.length===3)J.warp(state);
  for(const loadout of J.hand(state)){
    for(const [name,g] of entries){
      assert.equal(loadout.teamGoods.filter(n=>n===name).length,g.kind==="curio"?1:2);
    }
  }
});

test("damage traits use live range, life, role, shield and status, and add blessing layers",()=>{
  const unit=(name,teamGoods)=>({...S.heroStats({name,teamGoods}),hp:10,maxHp:10,x:0,z:0,shield:0});
  const actor=unit("三月七",["静止星图","裂隙测深仪","冰纹瞄具","短兵","短兵","长弓",
    "琥珀发条","晨星胸针","逆行怀表","猎星执照"]);
  const enemy=unit("丹恒",["恒温护符","裂纹面甲"]);
  function expected(buff,guard){
    assert.equal(R.damageAmount(actor,enemy,100),Math.round(1000*1.04*(1+buff/100)/(1+guard/100))/10);
  }
  enemy.x=3;
  expected(24+26+16,18);
  Object.assign(enemy,{hp:5,role:"首",frozen:true,x:3.1});
  Object.assign(actor,{hp:5,shield:2});
  expected(24+25+13+12+30+18,28);
  enemy.hp=6;enemy.role="兵";enemy.frozen=false;enemy.slow=true;
  expected(25+13+12+30,18);
});

test("opening shields, triggered energy, healing and face changes use real battle events",()=>{
  const teamGoods=["叠影透镜","博士之袍","护航","护航","余韵","余韵","空相蓄电瓶","再燃","再燃","列车检票钳"];
  const game=new S.Engine({boardId:"会1",roster:[{name:"三月七",teamGoods}],seed:3,recordFrames:false});
  const [actor,enemy]=game.units;
  assert.equal(actor.shield,4);
  assert.deepEqual(game.forkForPlanning(9).units[0].traits,actor.traits);
  assert.equal(actor.faces.filter(x=>x==="普").length,2);
  const cast=type=>R.castFace(game,actor,actor.faces.indexOf(type)+1);
  actor.energy=0;cast("终");assert.equal(actor.energy,40);
  actor.energy=actor.maxEnergy;cast("终");assert.equal(actor.energy,25);
  actor.energy=0;cast("普");assert.equal(actor.energy,35);
  actor.energy=0;actor.hp=6;
  Object.assign(enemy,{hp:1,x:actor.x,z:actor.z});
  cast("普");
  assert.equal(actor.energy,35+10+14);assert.equal(actor.hp,8);
  actor.energy=0;
  R.hitGroup(game,game.units[2],[[actor,1]],"测试");
  assert.equal(actor.energy,20);assert.equal(actor.shield,3);
  game.finishTurn(actor,true);assert.equal(actor.shield,0);
});
