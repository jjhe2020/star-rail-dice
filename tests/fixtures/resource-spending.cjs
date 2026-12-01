"use strict";

// A deterministic buyer for both the resource experiment and route audits.
// Combat measurement always uses the live AI, independently of this loadout heuristic.
function statRating(s) {
  return .30*Math.log(s.attack)+.20*Math.log(s.defense)+.24*Math.log(s.maxHp)+.14*Math.log(s.strength)
    -.14*Math.log(s.interval)-.055*Math.log(s.maxEnergy)+.04*Math.log(s.power)
    +.03*(Math.log(s.mass)+Math.log(s.bounce)+Math.log(s.size))+.025*s.startEnergy/s.maxEnergy
    +.015*s.faces.filter(face=>face==="终").length;
}
function rating(loadout) { return statRating(globalThis.Station.heroStats(loadout)); }

// Eligibility weights are fixed neutral buying assumptions. The buyer does not see the next
// board, incoming attacks, combat seeds or any future rolls. heroStats supplies actual effects.
function combatShopRating(team) {
  let score=0, basic=0, skill=0, ult=0;
  for(const member of team){
    const h=globalThis.Station.heroStats(member), t=h.traits;
    for(const face of h.faces){
      if(face==="普")basic++;
      else if(face==="技")skill++;
      else ult++;
    }
    const damage=(t.opening||0)*.25+(t.execute||0)*.5+(t.impaired||0)*.2+
      ((t.close||0)+(t.far||0))*.5+(t.guarded||0)*.2+(t.healthy||0)*.65+
      (t.comeback||0)*.35+(t.elite||0)*.3;
    const guard=(t.bulwark||0)*.65+(t.brace||0)*.35;
    const sustain=(t.openingShield||0)*.5+(t.killHeal||0)*.4;
    const energy=(t.castEnergy||0)*.65+(t.hitEnergy||0)*.6+(t.killEnergy||0)*.2+
      (t.charge||0)*.12+(t.refund||0)*.1;
    score+=statRating(h)-.015*h.faces.filter(face=>face==="终").length+
      .30*Math.log1p(damage/100)+.20*Math.log1p(guard/100)+.24*Math.log1p(sustain/h.maxHp)+
      .07*Math.log1p(energy/globalThis.Station.energyRules.basic);
  }
  // Basic faces supply the shared point required for each successful skill. Amortize the
  // initial point over 15 face activations. An uncharged ultimate face charges instead.
  const faces=basic+skill+ult, useful=basic+Math.min(skill,basic+faces/15)+.6*ult;
  return score/team.length+.55*Math.log(useful/faces);
}
function equipCones(s) {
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
}
function equipRelics(s) {
  const J=globalThis.Station.Journey,team=J.hand(s);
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
// Estimate the value of a percentage point on this loadout using the public stat rules.
// Main-stat repetition changes the expected mix, without revealing the next actual roll.
function upgradePointValues(member, full, balance, statNames) {
  const [item,...others]=member.relics, repeat=(balance.repeatMain||0)/100;
  const marginal={};
  let weighted=0,total=0;
  for(const stat of Object.keys(statNames)){
    const probe={...item,bonusRolls:[...item.bonusRolls,{stat,value:2}]};
    marginal[stat]=(rating({...member,relics:[probe,...others]})-full)/2;
    const weight=balance.weights?.[stat]??1;
    weighted+=weight*marginal[stat];total+=weight;
  }
  for(const stat of Object.keys(marginal))marginal[stat]=repeat*marginal[stat]+(1-repeat)*weighted/total;
  return marginal;
}
function prepareRelics(s) {
  const J=globalThis.Station.Journey;
  const balance=globalThis.Station.relicBalance, staged=Array.isArray(balance.stages);
  const expectations=new Map();
  const receipt={farms:0,salvaged:0,upgradeActions:0,crystalsSpent:0};
  while(s.wallet.power>=J.relicCost){J.farmRelics(s);receipt.farms++;}
  equipRelics(s);
  // Keep all pieces that improve the fielded party, then salvage displaced and spare pieces.
  for(const item of s.relics.filter(r=>!r.holder)){J.salvageRelic(s,item.id);receipt.salvaged++;}
  while(s.crystals>0){
    const team=J.hand(s);
    let best=null, bestEfficiency=0, bestQuality=-Infinity;
    for(const member of team){
      const full=rating(member);
      let pointValues;
      for(const relic of member.relics){
        const next=J.nextRelicUpgrade(relic);
        if(!next || next.cost>s.crystals)continue;
        let efficiency;
        if(staged){
          pointValues??=upgradePointValues(member,full,balance,J.statNames);
          if(!expectations.has(relic.level))expectations.set(relic.level,J.expectedRelicUpgrade(relic));
          const {next:step,toMax}=expectations.get(relic.level);
          const perCrystal=toMax.cost<=s.crystals?Math.max(step.perCrystal,toMax.perCrystal):step.perCrystal;
          efficiency=perCrystal*pointValues[relic.positive.stat];
        }else{
          efficiency=(Math.floor(next.level/3)-relic.bonusRolls.length)/next.cost;
        }
        const quality=full-rating({...member,relics:member.relics.filter(r=>r.id!==relic.id)});
        if(efficiency>bestEfficiency || efficiency===bestEfficiency && quality>bestQuality){
          best=relic;bestEfficiency=efficiency;bestQuality=quality;
        }
      }
    }
    if(!best)break;
    receipt.crystalsSpent+=J.nextRelicUpgrade(best).cost;
    J.upgradeRelic(s,best.id,best.level);
    receipt.upgradeActions++;
  }
  return receipt;
}
function spend(s, {firstGood, onBuy, onShelf, shopPolicy="combat"} = {}) {
  if(shopPolicy!=="combat" && shopPolicy!=="paper")throw Error("未知商店采购策略 "+shopPolicy);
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
    const current=shopPolicy==="combat" ? combatShopRating(crew) : null;
    const values=offers.map(name=>{
      if(shopPolicy==="combat"){
        const team=crew.map(m=>({...m,teamGoods:[...m.teamGoods,name]}));
        return {name,value:(combatShopRating(team)-current)/J.goods[name].price};
      }
      // A small acquisition bonus makes a unique, situational curio competitive
      // even if its triggered effect is absent from the static stat panel.
      const novelty=J.goods[name].kind==="curio"&&!s.teamGoods[name]?0.025:0;
      const gain=crew.reduce((a,m)=>a+rating({...m,teamGoods:[...m.teamGoods,name]})-rating(m)+novelty,0);
      return {name,value:gain/J.goods[name].price};
    });
    values.sort((a,b)=>b.value-a.value||J.goods[a.name].price-J.goods[b.name].price);
    buy(values[0].name);
  }
  equipCones(s);
  return prepareRelics(s);
}
module.exports=spend;
module.exports.prepareRelics=prepareRelics;
