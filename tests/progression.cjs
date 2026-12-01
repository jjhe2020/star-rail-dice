'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const file of ['levels', 'difficulty', 'resource-values','journey', 'storage']) require('../station/' + file);
const {Journey: J, Storage} = globalThis.Station;
const newRun = () => J.initial(235, 'economy-test');
const win = {win:true, reason:'通路已打开', throws:4};
const legacyRewards = (wins = 0) => ({jade:160*wins, fragments:120*wins, power:20*wins});
const sum = (...rewards) => Object.fromEntries(J.currencies.map(key => [key,rewards.reduce((n,r) => n+r[key],0)]));
function reload(state) {
  const storage = new Storage();
  storage.load({revision:7, state:JSON.parse(JSON.stringify(state)), previous:null});
  assert.ok(storage.state, storage.notice);
  return storage.state;
}

test('each real battle pays once, including another contract on the same route', () => {
  const s = newRun();
  const paysPower=batch=>J.offers(s,batch).find(c=>J.rewardPreview(c.id,s).shares.power>0).id;
  const firstId=paysPower(1),secondId=paysPower(2);
  const [firstPrize] = J.rewardPreview(firstId,s).boards;
  const [secondPrize, thirdPrize] = J.rewardPreview(secondId,s).boards;
  J.accept(s, firstId);
  const abandoned = J.fightKey(s);
  J.abandon(s);
  J.accept(s, firstId);
  assert.equal(J.outcome(s, abandoned, win), false);
  const first = J.fightKey(s);
  assert.throws(() => J.warp(s));
  J.outcome(s, first, {win:false, reason:'失利'});
  assert.deepEqual(s.wallet, sum());
  J.startNext(s);
  assert.equal(J.outcome(s, first, win), false);
  J.outcome(s, J.fightKey(s), win);
  assert.deepEqual(s.wallet, firstPrize);
  assert.deepEqual(s.receipts[0].rewards, firstPrize);
  J.nextBatch(s);
  J.accept(s, secondId);
  const token = J.fightKey(s);
  J.outcome(s, token, win);
  assert.equal(s.phase, 'between');
  assert.deepEqual(s.last.reward, secondPrize);
  assert.equal(J.outcome(reload(s), token, win), false);
  J.abandon(s);
  J.accept(s, secondId);
  J.outcome(s, J.fightKey(s), win);
  assert.deepEqual(s.wallet, sum(firstPrize,secondPrize,secondPrize));
  const [relic] = J.farmRelics(s, 'purple');
  J.equipRelic(s, relic.id, '三月七');
  J.startNext(s);
  assert.equal(J.config(reload(s)).roster[0].relics[0].id, relic.id);
  J.outcome(s, J.fightKey(s), win);
  assert.deepEqual(s.receipts.at(-1).rewards, sum(secondPrize,thirdPrize));
  const expected = sum(firstPrize,secondPrize,secondPrize,thirdPrize);
  expected.power -= J.relicCosts.purple;
  assert.deepEqual(s.wallet, expected);
});

test('archived journeys keep their original static three-currency offers and receipts', () => {
  let previousLastBoards = [], boardCount = 0;
  const firstBase = [18,22,27,32,38,44,51,58,65,72,79,86];
  const units = {jade:8,fragments:6,power:1};
  for(let batch=1;batch<=12;batch++){
    const cards = [...J.byCard.values()].filter(c=>c.batch===batch);
    const options = cards.map(card=>J.rewardPreview(card.id));
    const [a,b,c] = options;
    assert.deepEqual([a.focus,b.focus,c.focus],[['jade'],['fragments'],['power']]);
    assert.equal(new Set(options.map(p=>p.focus.join('/'))).size,cards.length);
    const length = cards[0].boards.length;
    for(const [index,preview] of options.entries()){
      assert.equal(preview.boards.length,cards[index].boards.length);
      assert.deepEqual(preview.total,sum(...preview.boards));
      // Evaluate each actual contract against its displayed amounts, including mixed late routes.
      const s = newRun(); delete s.offerVersion; s.batch = batch;
      J.accept(s,cards[index].id);
      for(let i=0;i<length;i++){
        const payout=preview.boards[i];
        const weighted=J.currencies.map(key=>payout[key]/units[key]);
        const base=firstBase[batch-1]+i;
        assert.equal(weighted.reduce((n,v)=>n+v,0),3*base);
        for(const key of J.currencies){
          assert.ok(payout[key]>0&&Number.isInteger(payout[key]));
          assert.equal(preview.focus.includes(key),payout[key]/units[key]>base);
          if(i)assert.ok(payout[key]>preview.boards[i-1][key]);
          else for(const previous of previousLastBoards){
            assert.ok(payout[key]>previous[key],cards[index].id+" switched route failed to increase "+key);
          }
        }
        J.outcome(s,J.fightKey(s),win);
        assert.deepEqual(s.last.reward,payout);
        if(s.phase==='between')J.startNext(s);
      }
      assert.deepEqual(s.receipts.at(-1).rewards,preview.total);
      assert.deepEqual(s.wallet,preview.total);
    }
    previousLastBoards = options.map(option=>option.boards.at(-1));
    boardCount += length;
  }
  assert.equal(boardCount,30);
  assert.deepEqual(J.rewardPreview('01A').total,{jade:160,fragments:102,power:17});
  assert.deepEqual(J.rewardPreview('01B').total,{jade:136,fragments:120,power:17});
  assert.deepEqual(J.rewardPreview('01C').total,{jade:136,fragments:102,power:20});
  const budget=payout=>J.currencies.reduce((n,key)=>n+payout[key]/units[key],0);
  for(const last of previousLastBoards){
    const growth=budget(last)/budget(J.rewardPreview('01A').total);
    assert.ok(growth>=3&&growth<=5);
  }
});

test('one draw consumes 160 jade and every copy obeys its own rank and overflow boundary', () => {
  const s = newRun(), drawn = {};
  s.wallet.jade = 100000;
  for (let n = 0; n < 400; n++) {
    const before = s.wallet.jade, result = J.warp(s);
    const character = result.kind === 'character';
    const starter = character && J.names.slice(0, 3).includes(result.name);
    const previous = drawn[result.name] ?? (starter ? 1 : 0);
    const copies = previous + 1, limit = character ? 7 : 5;
    assert.equal(result.isNew, previous === 0);
    assert.equal(result.rank, Math.min(copies, limit) - Number(character));
    assert.equal(result.refund, copies > limit ? 32 : 0);
    assert.equal(s.wallet.jade, before - 160 + result.refund);
    drawn[result.name] = copies;
  }
  assert.equal(s.members.length, 6);
  assert.ok(s.members.every(m => m.eidolon === 6));
  assert.equal(Object.keys(s.cones).length, 3);
  assert.ok(Object.values(s.cones).every(c => c.rank === 5));
  J.equipCone(s, '天倾', '丹恒');
  J.equipCone(s, '琥珀', '丹恒');
  assert.equal(s.cones['天倾'].holder, null);
  J.equipCone(s, '琥珀', '黑塔');
  assert.equal(J.hand(s).find(m => m.name === '丹恒').lightCone, null);
  assert.deepEqual(J.hand(reload(s)).find(m => m.name === '黑塔').lightCone, {name:'琥珀', rank:5});
});

test('an existing wallet and settled flat-rate victories survive a mid-contract reward schedule change', () => {
  const s = newRun();
  delete s.offerVersion;
  s.difficultyCurve=2;
  J.accept(s,'01A'); J.outcome(s,J.fightKey(s),win); J.nextBatch(s);
  J.accept(s,'02C'); J.outcome(s,J.fightKey(s),win);
  const first=s.receipts[0];
  first.rewards=legacyRewards(1);
  first.outcomes[0].reward=legacyRewards(1);
  s.lock.outcomes[0].reward=legacyRewards(1);
  s.last.reward=legacyRewards(1);
  s.wallet={jade:160,fragments:40,power:30};
  const saved=reload(s), before={...saved.wallet};
  assert.deepEqual(saved.wallet,s.wallet);
  assert.deepEqual(saved.receipts[0],first);
  assert.deepEqual(saved.last.reward,legacyRewards(1));
  assert.equal(J.curveOf(saved),2);
  J.startNext(saved);
  const next=J.rewardPreview('02C').boards[1];
  J.outcome(saved,J.fightKey(saved),win);
  assert.deepEqual(saved.wallet,sum(before,next));
  assert.deepEqual(saved.receipts[1].rewards,sum(legacyRewards(1),next));
  assert.deepEqual(reload(saved).receipts[0],first);

  // Archived prices can be different from either the former flat rate or the current preview.
  const previous=structuredClone(saved);
  const archived=previous.receipts[1];
  archived.outcomes[0].reward={jade:291,fragments:34,power:53};
  archived.rewards=sum(archived.outcomes[0].reward,next);
  assert.deepEqual(reload(previous).receipts[1],archived);
  for(const key of J.currencies){
    const damaged=structuredClone(previous);
    damaged.receipts[1].rewards[key]++;
    const storage=new Storage();
    storage.load({revision:9,state:damaged,previous});
    assert.match(storage.notice,/恢复上一处/);
    assert.deepEqual(storage.state.receipts[1],archived);
    assert.deepEqual(storage.state.wallet,previous.wallet);
  }
});

test('shops persist three distinct offers, cap paid refreshes and reset the price on purchase', () => {
  const s = newRun();
  for (const op of [() => J.warp(s), () => J.refreshShop(s), () => J.buy(s, s.shop.offers[0]), () => J.farmRelics(s, 'purple')]) {
    const before = JSON.stringify(s);
    assert.throws(op);
    assert.equal(JSON.stringify(s), before);
  }
  s.wallet.fragments = 10000;
  for (let i = 1; i <= 12; i++) {
    const before = s.wallet.fragments, offered = s.shop.offers.slice();
    J.refreshShop(s);
    assert.equal(s.wallet.fragments, before - Math.min(100, i * 10));
    assert.equal(new Set(s.shop.offers).size, 3);
    assert.ok(s.shop.offers.some(n => !offered.includes(n)));
    assert.deepEqual(reload(s).shop, s.shop);
  }
  const name = s.shop.offers[0], before = s.wallet.fragments;
  J.buy(s, name);
  assert.equal(s.wallet.fragments, before - J.goods[name].price);
  assert.equal(s.shop.refreshCost, 10);
  assert.ok(J.hand(s).every(m => m.teamGoods.includes(name)));
  for (let i = 0; i < 30; i++) {
    const chosen = s.shop.offers.find(n => J.goods[n].kind === 'curio') || s.shop.offers[0];
    J.buy(s, chosen);
    if (J.goods[chosen].kind === 'curio') assert.ok(!s.shop.offers.includes(chosen));
  }
  const team = J.hand(reload(s))[0].teamGoods;
  for (const [name, count] of Object.entries(s.teamGoods)) assert.equal(team.filter(n => n === name).length, count);
});

test('relic farming charges once per pair, keeps six exclusive slots, and preserves random rolls on reload', () => {
  const s = newRun();
  s.wallet.power = 10000;
  for (const rarity of ['purple', 'gold']) {
    for (let n = 0; n < 32; n++) {
      const before = s.wallet.power, copy = reload(s);
      const pair = J.farmRelics(s, rarity);
      assert.deepEqual(pair, J.farmRelics(copy, rarity));
      assert.equal(pair.length, 2);
      assert.equal(s.wallet.power, before - (rarity === 'gold' ? 40 : 10));
      for (const r of pair) {
        assert.equal(r.rarity, rarity);
        assert.ok(J.slots.includes(r.slot));
        assert.notEqual(r.positive.stat, r.negative.stat);
        assert.ok(r.positive.value > Math.abs(r.negative.value) && r.negative.value < 0);
        assert.ok(rarity === 'gold' ? r.positive.value >= 26 && r.negative.value >= -6 : r.positive.value <= 20);
        J.equipRelic(s, r.id, '丹恒');
        assert.equal(s.relics.filter(x => x.slot === r.slot && x.holder === '丹恒').length, 1);
      }
    }
  }
  const alice = J.hand(s).find(m => m.name === '丹恒');
  assert.equal(alice.relics.length, 6);
  const moved = alice.relics[0];
  J.equipRelic(s, moved.id, '黑塔');
  assert.equal(J.hand(s).find(m => m.name === '丹恒').relics.length, 5);
  J.equipRelic(s, moved.id, null);
  assert.equal(reload(s).relics.find(r => r.id === moved.id).holder, null);
});

function legacyFixture(phase) {
  const members = J.names.slice(0, 3).map((name, i) => ({name, level:i+1, engraved:false}));
  const roster = members.map(m => ({...m, curio:null, cone:0, eye:0, ring:0}));
  const batch = phase === 'complete' ? 12 : 2;
  const receipts = [], oldOutcome = board => ({...win, board, attempts:1});
  const settled = ['receipt', 'complete'].includes(phase);
  for (let i = 1; i <= batch - (settled ? 0 : 1); i++) {
    const card = [...J.byCard.values()].find(c => c.batch === i);
    receipts.push({card:card.id, batch:i, rewards:[], outcomes:card.boards.map(oldOutcome), roster});
  }
  const active = ['between', 'playing', 'lost'].includes(phase);
  const lock = active ? {card:'02A', index:1, attempt:0, roster, outcomes:[oldOutcome(J.byCard.get('02A').boards[0])]} : null;
  return {version:1, id:'archive', seed:7, batch, phase, members, receipts, lock,
    items:{'天倾':{holder:'丹恒',rank:2},'莳者的复明义眼':{holder:'三月七',rank:1},'博士之袍':{holder:null,rank:1}},
    etch:'locked', pending:null, freeRecruit:false, freeCurio:false, supply:0,
    last:phase==='between'?lock.outcomes[0]:phase==='lost'?{win:false,reason:'失利',throws:7}:settled?receipts.at(-1).outcomes.at(-1):null};
}

test('v1 checkpoints across all phases migrate gear, star levels and recorded wins exactly once', () => {
  for (const phase of ['board', 'playing', 'lost', 'between', 'receipt', 'complete']) {
    const old = legacyFixture(phase), s = reload(old);
    assert.equal(s.version, 2);
    assert.equal(s.phase, phase);
    assert.equal(s.members[2].eidolon, 2);
    assert.equal(s.cones['天倾'].rank, 2);
    assert.equal(s.relics[0].holder, '三月七');
    assert.equal(s.teamGoods['博士之袍'], 1);
    const cleared = old.receipts.reduce((n,r) => n + r.outcomes.length, old.lock?.outcomes.length || 0);
    assert.deepEqual(s.wallet, legacyRewards(cleared));
    const saved = reload(s);
    assert.deepEqual(saved.wallet, s.wallet);
    if (phase === 'playing') {
      assert.deepEqual(J.config(saved).roster, old.lock.roster);
      J.outcome(saved, J.fightKey(saved), {win:false, reason:'失利'});
      J.startNext(saved);
      assert.deepEqual(J.config(reload(saved)).roster, J.hand(saved));
    }
  }
});

test('unspent legacy picks and engravings retain value in the new inventory', () => {
  const old = legacyFixture('board');
  Object.assign(old, {supply:2, freeRecruit:true, freeCurio:true, etch:'open', pending:'relic'});
  const s = reload(old), wins = old.receipts[0].outcomes.length;
  const base = legacyRewards(wins);
  assert.deepEqual(s.wallet, {jade:base.jade + 640, fragments:base.fragments + 200, power:base.power + 10});
  old.pending = 'upgrade';
  old.etch = 'used';
  old.members[0].engraved = true;
  const revised = reload(old);
  assert.equal(revised.wallet.jade, s.wallet.jade - 160);
  assert.equal(revised.wallet.power, base.power + 40);
  assert.equal(revised.members[0].eidolon, old.members[0].level);
});

test('opening a Web Storage v1 slot upgrades both checkpoints atomically and rejects stale checkout writes', async () => {
  const key='station.evacuation.v1', entries = new Map();
  const local = {getItem:k=>entries.get(k) || null, setItem:(k,v)=>entries.set(k,v), removeItem:k=>entries.delete(k)};
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {value:local, configurable:true});
  const old = legacyFixture('board'), previous = {...legacyFixture('receipt'), id:'earlier'};
  const envelope = {revision:4, state:old, previous};
  local.setItem(key, JSON.stringify(envelope));
  const stale = new Storage(), first = new Storage(), second = new Storage();
  try {
    stale.fallback = local;
    stale.load(envelope);
    await Promise.all([first.open(), second.open()]);
    const upgraded = JSON.parse(local.getItem(key));
    assert.equal(upgraded.revision, 5);
    assert.equal(first.revision, 5);
    assert.equal(second.revision, 5);
    assert.equal(upgraded.state.version, 2);
    assert.equal(upgraded.previous.version, 2);
    assert.equal(upgraded.previous.id, 'earlier');
    await assert.rejects(stale.transaction(s=>s), e=>e.conflict===true);
    assert.deepEqual(JSON.parse(local.getItem(key)), upgraded);
    local.setItem(key, JSON.stringify({...upgraded,state:{version:99}}));
    await first.reload();
    assert.equal(first.state.id, 'earlier');
    assert.deepEqual(first.state.wallet, upgraded.previous.wallet);
  } finally {
    first.channel?.close(); second.channel?.close();
    if(descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});
