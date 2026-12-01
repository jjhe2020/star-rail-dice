"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const file of ["levels","difficulty","resource-values","journey","storage","physics","combat-rules","engine"])
  require("../station/"+file);
const S=globalThis.Station,J=S.Journey;

test("each batch deals three unique contracts, balances the three currencies independently of the cards, and spends no inventory RNG",()=>{
  const seen=new Map();
  for(let seed=0;seed<128;seed++){
    const s=J.initial(seed,"offers"),before=JSON.stringify(s);
    for(let cycle=0;cycle<4;cycle++){
      const singles=[],pairs=[];
      for(let pos=1;pos<=3;pos++){
        const batch=3*cycle+pos,cards=J.offers(s,batch);
        assert.equal(cards.length,3);
        assert.equal(new Set(cards.map(c=>c.id)).size,3);
        assert.ok(cards.every(c=>c.batch===batch));
        const quotes=cards.map(c=>J.rewardPreview(c.id,s));
        const single=quotes.find(q=>q.focus.length===1),dual=quotes.filter(q=>q.focus.length===2);
        assert.equal(dual.length,2);
        assert.deepEqual(Object.values(single.shares).sort(),[0,0,5]);
        for(const q of dual)assert.deepEqual(Object.values(q.shares).sort(),[0,2,2]);
        assert.equal(dual.filter(q=>q.focus.includes(single.focus[0])).length,1);
        singles.push(single.focus[0]);
        pairs.push(...dual.map(q=>q.focus.join("/")));
        for(const [i,c] of cards.entries()){
          if(!seen.has(c.id))seen.set(c.id,new Set());
          seen.get(c.id).add(quotes[i].focus.join("/"));
        }
      }
      assert.equal(new Set(singles).size,3);
      assert.equal(new Set(pairs).size,3);
      assert.ok(pairs.every(p=>pairs.filter(q=>q===p).length===2));
    }
    assert.equal(JSON.stringify(s),before);
  }
  assert.equal(seen.size,48);
  assert.ok([...seen.values()].every(focus=>focus.size===6),"every card can carry any one or two currencies");
});

test("preview, real battle, retry and planning share the offered contract's enemy profile",()=>{
  const s=J.initial(148,"combat-offers",15);
  for(const card of J.offers(s)){
    const quote=J.rewardPreview(card.id,s),actual=J.cardChallenge(s,card.id);
    const baseline=S.Difficulty.profile(15,{curveVersion:3,batch:1,strengthSeed:s.seed});
    const scale=quote.focus.length===1?1.04:1;
    assert.deepEqual(actual,{...baseline,health:baseline.health*scale,attack:baseline.attack*scale});
    J.accept(s,card.id);
    const nonactivePractice=new S.Engine({boardId:card.boards[0],difficulty:15,seed:s.seed,batch:1,recordFrames:false});
    assert.deepEqual(nonactivePractice.challenge,baseline);
    for(let i=0;i<2;i++){
      const battle=new S.Engine({...J.config(s),recordFrames:false});
      assert.deepEqual(battle.challenge,actual);
      assert.deepEqual(battle.forkForPlanning(57).challenge,actual);
      const add=battle.addEnemy("近",{x:2,z:2},100,4,11);
      assert.equal(add.maxHp,Math.round(100*actual.health));
      J.outcome(s,J.fightKey(s),{win:false});
      if(!i)J.startNext(s);
    }
    J.abandon(s);
  }
  const bounds=S.Difficulty.range(15,3,true),oldBounds=S.Difficulty.range(15,3);
  assert.equal(bounds.high.attack,oldBounds.high.attack*1.04);
  assert.equal(bounds.high.tempo,oldBounds.high.tempo);
  delete s.offerVersion;
  for(const c of J.offers(s))assert.deepEqual(J.cardChallenge(s,c.id),S.Difficulty.profile(15,{curveVersion:3,batch:1,strengthSeed:s.seed}));
});

test("only offered contracts may be locked and receipts retain exactly the displayed per-board integers across reload",()=>{
  let s=J.initial(924,"payoff");
  const saved=state=>{
    const store=new S.Storage();
    store.load({revision:3,state:structuredClone(state),previous:null});
    assert.ok(store.state,store.notice);
    return store.state;
  };
  const funds={jade:0,fragments:0,power:0};
  for(let batch=1;batch<=12;batch++){
    const offered=J.offers(s),card=offered[batch%3],quote=J.rewardPreview(card.id,s);
    const omitted=S.levels.cards.find(c=>c.batch===batch&&!offered.includes(c));
    if(omitted){
      const before=structuredClone(s);
      assert.throws(()=>J.accept(s,omitted.id),/报价/);
      assert.throws(()=>J.rewardPreview(omitted.id,s),/报价/);
      assert.deepEqual(s,before);
    }
    J.accept(s,card.id);
    if(omitted){
      const store=new S.Storage(),bad=structuredClone(s);
      bad.lock.card=omitted.id;
      store.load({revision:2,state:bad,previous:structuredClone(s)});
      assert.equal(store.state.lock.card,card.id);
      assert.match(store.notice,/恢复上一处/);
    }
    for(const [index,payout] of quote.boards.entries()){
      const scale=J.shareScale(card,index);
      for(const key of J.currencies){
        assert.equal(payout[key],quote.shares[key]*Math.round(J.shareUnits[key]*scale));
        funds[key]+=payout[key];
      }
      assert.ok(J.outcome(s,J.fightKey(s),{win:true,reason:"通路已打开",throws:1}));
      assert.deepEqual(s.wallet,funds);
      assert.deepEqual(s.last.reward,payout);
      s=saved(s);
      if(s.phase==="between")J.startNext(s);
    }
    assert.deepEqual(s.receipts.at(-1).rewards,quote.total);
    if(s.phase==="receipt")J.nextBatch(s);
  }
  assert.equal(s.phase,"complete");
  assert.equal(J.shareScale("01A",0),1);
  assert.equal(J.shareScale("12E",2),88/18);
});

test("fresh offers follow current unit values, and an accepted offer keeps its quoted unit values",()=>{
  const s=J.initial(92,"quote"),base=S.resourceValues;
  const card=J.offers(s)[0],first=J.rewardPreview(card.id,s);
  J.accept(s,card.id);
  try{
    S.resourceValues={jade:base.jade*3,fragments:base.fragments*3,power:base.power*3};
    assert.equal(J.shareUnits,S.resourceValues);
    assert.deepEqual(J.rewardPreview(card.id,s),first);
    J.outcome(s,J.fightKey(s),{win:false});J.startNext(s);
    J.outcome(s,J.fightKey(s),{win:true});
    assert.deepEqual(s.last.reward,first.boards[0]);
    assert.notDeepEqual(J.rewardPreview(card.id,s).total,first.total);
  }finally{S.resourceValues=base}
});
