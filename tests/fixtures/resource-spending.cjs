"use strict";

// A deterministic buyer for both the resource experiment and route audits.
// Combat measurement always uses the live AI, independently of this loadout heuristic.
function rating(loadout) {
  const s=globalThis.Station.heroStats(loadout);
  return .30*Math.log(s.attack)+.20*Math.log(s.defense)+.24*Math.log(s.maxHp)+.14*Math.log(s.strength)
    -.14*Math.log(s.interval)-.055*Math.log(s.maxEnergy)+.04*Math.log(s.power)
    +.03*(Math.log(s.mass)+Math.log(s.bounce)+Math.log(s.size))+.025*s.startEnergy/s.maxEnergy
    +.015*s.faces.filter(face=>face==="终").length;
}
function upgradeGear(s) {
  const J=globalThis.Station.Journey,team=J.hand(s);
  for(const [name,entry] of Object.entries(s.cones)){
    if(entry.holder)continue;
    const available=team.filter(m=>!m.lightCone);
    if(!available.length)break;
    const cone={name,rank:entry.rank};
    const gain=m=>rating({...m,lightCone:cone})-rating(m);
    available.sort((a,b)=>gain(b)-gain(a));
    J.equipCone(s,name,available[0].name);
    available[0].lightCone=cone;
  }
  // Reconsider pieces displaced in a previous pass until allocation is stable.
  let changed;
  do{
    changed=false;
    for(const relic of s.relics){
      if(relic.holder)continue;
      let best=null,improvement=1e-9,next;
      for(const m of team){
        const kept=m.relics.filter(r=>r.slot!==relic.slot),empty=kept.length===m.relics.length;
        const relics=[...kept,relic];
        const gain=rating({...m,relics})-rating(m)+(empty?.003:0);
        if(gain>improvement){best=m;improvement=gain;next=relics}
      }
      if(best){J.equipRelic(s,relic.id,best.name);best.relics=next;changed=true}
    }
  }while(changed);
}
function spend(s, {firstGood, onBuy, onShelf} = {}) {
  const J=globalThis.Station.Journey;
  while(s.wallet.jade>=J.warpCost)J.warp(s);
  function buy(name) {
    J.buy(s,name);
    onBuy?.(name);
  }
  if(firstGood!==undefined){
    onShelf?.(s.shop.offers,s.wallet.fragments);
    buy(firstGood);
  }
  while(true){
    onShelf?.(s.shop.offers,s.wallet.fragments);
    const offers=s.shop.offers.filter(n=>J.goods[n].price<=s.wallet.fragments);
    if(!offers.length)break;
    const crew=J.hand(s);
    const values=offers.map(name=>{
      // A small acquisition bonus makes a unique, situational curio competitive
      // even if its triggered effect is absent from the static stat panel.
      const novelty=J.goods[name].kind==="curio"&&!s.teamGoods[name]?0.025:0;
      const gain=crew.reduce((a,m)=>a+rating({...m,teamGoods:[...m.teamGoods,name]})-rating(m)+novelty,0);
      return {name,value:gain/J.goods[name].price};
    });
    values.sort((a,b)=>b.value-a.value||J.goods[a.name].price-J.goods[b.name].price);
    buy(values[0].name);
  }
  while(s.wallet.power>=J.relicCosts.purple){
    const gold=s.relics.length>=3*s.members.length&&s.wallet.power>=J.relicCosts.gold;
    J.farmRelics(s,gold?"gold":"purple");
  }
  upgradeGear(s);
}
module.exports=spend;
