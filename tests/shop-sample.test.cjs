"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const s = require("./shop-sample.cjs");
const original = require("./resource-panel-run.cjs");
const {panel} = require("./fixtures/resource-panel.cjs");
const J = globalThis.Station.Journey;

test("每个连续完整区组公平覆盖七图两复本且独立分配采购种子",() => {
  const expected = panel.boards.flatMap(entry=>[0,1].map(rep=>original.battleKey(panel,entry,rep)));
  const keyString = key=>JSON.stringify(key);
  const sorted = expected.map(keyString).sort();
  const blocks = [0,14,28,7000].map(offset=>Array.from({length:14},(_,i)=>s.assignment(offset+i).key));
  for (const block of blocks) assert.deepEqual(block.map(keyString).sort(),sorted);
  assert.notDeepEqual(blocks[0],blocks[1]);
});

test("自然采购与正式 2/6/2 买手一致，指定首购来自合法货架且按现价真实扣款",() => {
  assert.deepEqual(s.grant,{jade:2*s.units.jade,fragments:6*s.units.fragments,power:2*s.units.power});
  const initial = J.initial(original.purchaseSeedAt(54),"resource-panel"), saved = structuredClone(initial);
  const natural = s.buyBasket(initial,null);
  assert.deepEqual(natural.bought,original.purchase(initial,"fragments",s.units));
  const affordable = Object.entries(J.goods).filter(([,data])=>data.price<=s.grant.fragments);
  for (const [name,{price}] of affordable) {
    const {bought,basket,shelves} = s.buyBasket(initial,name);
    assert.equal(basket[0],name);
    assert.equal(shelves.length,basket.length+1);
    assert.equal(shelves[1].balance,s.grant.fragments-price);
    assert.equal(bought.ledger.find(line=>line.currency==="fragments").delta,-price);
    assert.equal(bought.wallet.fragments,s.grant.fragments-basket.reduce((total,n)=>total+J.goods[n].price,0));
    assert.ok(bought.roster.every(member=>member.teamGoods.includes(name)));
    for (let i=0;i<basket.length;i++) {
      assert.equal(new Set(shelves[i].offers).size,3);
      assert.ok(shelves[i].offers.includes(basket[i]));
      assert.equal(shelves[i].balance-shelves[i+1].balance,J.goods[basket[i]].price);
    }
  }
  assert.deepEqual(saved,initial);
  assert.throws(()=>s.priceTable({[affordable[0][0]]:501}),/价格/);
});

test("价格边界和区组约束在启动任何战斗前检查",async () => {
  const [name] = Object.keys(J.goods);
  await assert.rejects(s.run({count:13}),/整倍数/);
  if (s.grant.fragments<500)
    await assert.rejects(s.run({mode:"forced",items:[name],prices:{[name]:s.grant.fragments+1}}),/超出碎片预算/);
  await assert.rejects(s.run({mode:"natural",prices:{无此商品:160}}),/未知商品/);
  await assert.rejects(s.run({mode:"forced",items:[name,name]}),/重复商品/);
});

test("独立工作线程冻结候选价，重跑及跨价的相同阵容复用逐战校验结果",async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"shop-study-"));
  try {
    const name=Object.keys(J.goods).find(n=>J.goods[n].kind==="curio"), originalPrice=J.goods[name].price;
    const options = {mode:"forced",items:[name],offset:140,count:14,workers:2,cacheDir:dir};
    // Discount a unique first purchase by one. Keep remaining goods at a
    // price where that extra fragment cannot fund one additional purchase.
    let price=Math.min(500,s.grant.fragments);
    while (price>50 && (s.grant.fragments+1)%price===0) price--;
    if (price<=50) return t.skip("本预算无法构造相差一碎片的合法配对价格");
    const prices=Object.fromEntries(Object.keys(J.goods).map(n=>[n,price]));
    const raw = await s.run({...options,prices});
    const less=price-1;
    const cheaper={...prices,[name]:less};
    const candidate = await s.run({...options,prices:cheaper});
    const repeated = await s.run({...options,prices:cheaper});
    assert.equal(raw.stats.computed,14);
    assert.equal(candidate.stats.reused,14);
    assert.equal(repeated.stats.cached,14);
    assert.deepEqual(candidate.rows,repeated.rows);
    assert.equal(J.goods[name].price,originalPrice);
    for (let i=0;i<14;i++) {
      const before = raw.rows[i].arms[0], after = candidate.rows[i].arms[0];
      assert.equal(before.rosterHash,after.rosterHash);
      assert.equal(after.win,before.win);
      assert.deepEqual(after.basket,before.basket);
      assert.equal(after.wallet.fragments,s.grant.fragments-after.basket.reduce((n,item)=>n+cheaper[item],0));
    }
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
