"use strict";
// Rebuild purchases, without simulating another battle or changing the evidence file.
// node tests/resource-purchase-audit.cjs dist/resource-study/packages-validation.json power jade+power fragments+power
const fs = require("node:fs"), assert = require("node:assert/strict"), crypto = require("node:crypto");
require("./calibrate.cjs");
const spend = require("./fixtures/resource-spending.cjs");
const J = globalThis.Station.Journey;
const keys = ["jade", "fragments", "power"];
const sum = values => values.reduce((total, x) => total + x, 0);

function audit(report) {
  const samples = report.rows, labels = Object.keys(samples[0].arms);
  assert.equal(new Set(samples.map(r => r.seed)).size, samples.length);
  assert.equal(new Set(samples.map(r => r.index)).size, samples.length);
  assert.equal(samples.length, report.n);
  const output = {};
  const battles = new Map(samples.map(row => [row.index, new Map()]));
  for (const label of labels) {
    const [variant, name] = label.split("/");
    const totals = {goods:0, blessings:0, curios:0, relics:0, equipped:0, farms:0, salvaged:0, upgrades:0, crystals:0,
      jadeLeft:0, fragmentsLeft:0, powerLeft:0};
    let wins = 0, idleShop = 0, affordableOnFirstRefresh = 0;
    for (const row of samples) {
      const arm = row.arms[label], seed = J.pathSeed(row.index, "resource-package-v1");
      assert.equal(row.seed, seed);
      assert.equal(row.inventorySeed, J.pathSeed(seed, "inventory"));
      assert.equal(row.battleSeed, J.pathSeed(seed, "battle"));
      assert.equal(row.formationSeed, J.pathSeed(seed, "formation"));
      const state = J.initial(row.inventorySeed, "package-study", row.level);
      state.batch = row.batch;
      assert.deepEqual(row.initial, {wallet:state.wallet, offers:state.shop.offers, party:state.members});
      const shares = label === "control" ? [0,0,0] : report.packages[name];
      for (const [i, k] of keys.entries()) {
        const unit = label === "control" ? 0 : report.variants[variant][k];
        assert.equal(arm.reward[k], shares[i] * Math.round(unit * J.shareScale("01A", 0)));
        state.wallet[k] += arm.reward[k];
      }
      // Observe the next actual shop before any relic draws move the inventory RNG.
      // A purchase being available after refresh does not predict the fight outcome.
      if (!arm.reward.jade && arm.reward.fragments >= state.shop.refreshCost &&
          state.shop.offers.every(n => J.goods[n].price > state.wallet.fragments)) {
        idleShop++;
        const probe = structuredClone(state);
        J.refreshShop(probe);
        if (probe.shop.offers.some(n => J.goods[n].price <= probe.wallet.fragments)) affordableOnFirstRefresh++;
      }
      const receipt=spend(state);
      assert.deepEqual(state.wallet, arm.wallet);
      const hand = J.hand(state);
      assert.deepEqual(hand.map(m => m.name), arm.party);
      const hash = crypto.createHash("sha256").update(JSON.stringify(hand)).digest("hex");
      assert.equal(hash, arm.rosterHash, "购买后阵容不一致 " + row.index + "/" + label);
      assert.equal(typeof arm.win, "boolean");
      assert.ok(Number.isSafeInteger(arm.throws) && arm.throws >= 0 && arm.maxHp > 0 &&
        Number.isFinite(arm.maxHp) && Number.isFinite(arm.aliveHp));
      assert.equal(arm.score, arm.win ? .70 + .20/(1 + arm.throws/20) + .10*Math.max(0, Math.min(1, arm.aliveHp/arm.maxHp)) : 0);
      const outcomes = battles.get(row.index);
      const result = [arm.win, arm.throws, arm.aliveHp, arm.maxHp, arm.score, arm.reason];
      if (outcomes.has(hash)) assert.deepEqual(outcomes.get(hash), result, "同一种子同一阵容有两种战果");
      else outcomes.set(hash, result);
      wins += Number(arm.win);
      totals.goods += sum(Object.values(state.teamGoods));
      for (const [item, count] of Object.entries(state.teamGoods)) {
        if (J.goods[item].kind === "blessing") totals.blessings += count;
        else {assert.equal(count, 1); totals.curios++;}
      }
      totals.farms+=receipt.farms;totals.salvaged+=receipt.salvaged;totals.upgrades+=receipt.upgradeActions;
      totals.relics+=2*receipt.farms;totals.crystals+=state.crystals;
      assert.equal(state.relics.length+receipt.salvaged,2*receipt.farms);
      assert.equal(state.crystals+receipt.crystalsSpent,receipt.farms+receipt.salvaged);
      for (const relic of state.relics) {
        assert.ok([1,6,11,15].includes(relic.level));
        if (relic.holder) totals.equipped++;
      }
      for (const k of keys) totals[k+"Left"] += state.wallet[k];
    }
    assert.equal(wins, report.arms[label].wins);
    output[label] = {runs:samples.length, wins,
      means:Object.fromEntries(Object.entries(totals).map(([k,n]) => [k,n/samples.length])),
      idleShop, affordableOnFirstRefresh};
  }
  for (const row of samples) assert.equal(row.battles, battles.get(row.index).size);
  return output;
}
if (require.main === module) {
  const [input, ...packages] = process.argv.slice(2);
  if (!input) throw Error("请给出首单报告 JSON 路径，可选后续参数为要显示的礼包名");
  const report = JSON.parse(fs.readFileSync(input, "utf8")), output = audit(report);
  for (const name of packages) assert.ok(Object.hasOwn(report.packages, name), "未知礼包名 " + name);
  for (const [label, result] of Object.entries(output)) {
    if (!packages.length || packages.includes(label.split("/")[1])) console.log(label, JSON.stringify(result));
  }
}
module.exports = {audit};
