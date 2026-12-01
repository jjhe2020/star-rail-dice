"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {mkdtempSync, rmSync, readdirSync} = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {createHash} = require("node:crypto");
const {settings, shares, purchase, purchaseSeedAt, battleKey, run} = require("./resource-panel-run.cjs");
const S = globalThis.Station, J = S.Journey, arms = Object.keys(shares);
const units = {jade:100,fragments:100,power:100};

test("each mixed wallet buys once from a matched untouched start and retains actual receipts", () => {
  const initial = J.initial(purchaseSeedAt(0),"panel-test"), saved=structuredClone(initial);
  const grants = {jade:[600,200,200],fragments:[200,600,200],power:[200,200,600]};
  for (const arm of arms) {
    const bought=purchase(initial,arm,units);
    assert.deepEqual(Object.values(bought.grant), grants[arm]);
    assert.deepEqual(bought.initialOffers,saved.shop.offers);
    for (const k of arms) {
      assert.equal(bought.grant[k]-bought.spent[k],bought.wallet[k]);
      assert.equal(bought.ledger.filter(r=>r.currency===k).reduce((n,r)=>n-r.delta,0),bought.spent[k]);
    }
    assert.equal(bought.rosterHash,createHash("sha256").update(JSON.stringify(bought.roster)).digest("hex"));
    assert.deepEqual(bought.roster.flatMap(m=>m.relics).map(r=>r.id).sort(),
      bought.relics.filter(r=>r.holder).map(r=>r.id).sort());
    const c=bought.counts;
    assert.equal(c.farms,Math.floor(bought.grant.power/J.relicCost));
    assert.equal(c.relics,2*c.farms);
    assert.equal(c.relics-c.salvaged,c.equippedRelics);
    assert.equal(c.farms+c.salvaged,c.crystalsLeft+c.crystalsSpent);
    assert.ok(c.upgradeActions>0);
    assert.deepEqual(purchase(initial,arm,units),bought);
  }
  assert.deepEqual(initial,saved);
  const seeds=Array.from({length:64},(_,i)=>purchaseSeedAt(i));
  assert.equal(new Set(seeds).size,64);
  const bags=seeds.slice(0,8).map(seed=>purchase(J.initial(seed,"panel-test"),"jade",units).rosterHash);
  assert.ok(new Set(bags).size>1);
});

test("the sample uses full independent board replicas and a reusable purchase-seed checkpoint", async () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),"resource-panel-test-"));
  try {
    const options={seeds:1,offset:31,battleSeeds:2,workers:1,units,cacheDir:dir};
    const raw=await run(options), [row]=raw.rows;
    assert.equal(raw.rows.length,1);
    assert.equal(row.index,31);
    assert.equal(row.battles.length,7*2*3);
    for(const entry of raw.panel.boards) {
      const keys=[];
      for(let replicate=0;replicate<2;replicate++) {
        const key=battleKey(raw.panel,entry,replicate);
        keys.push(key);
        const fights=row.battles.filter(v=>v.boardId===entry.boardId && v.replicate===replicate);
        assert.deepEqual(fights.map(f=>f.arm),arms);
        for(const f of fights) {
          assert.equal(f.battleSeed,key.battleSeed);
          assert.equal(f.formationSeed,key.formationSeed);
          assert.equal(f.rosterHash,row.purchases[f.arm].rosterHash);
          assert.equal(typeof f.win,"boolean");
          assert.ok(f.throws>0 && f.throws<=350 && f.maxHp>0);
          assert.ok(f.objective.text && f.reason);
        }
      }
      assert.notEqual(keys[0].battleSeed,keys[1].battleSeed);
      assert.notEqual(keys[0].formationSeed,keys[1].formationSeed);
    }
    const cacheNames=readdirSync(dir);
    assert.equal(cacheNames.length,1);
    assert.ok(readdirSync(path.join(dir,cacheNames[0])).includes("31.json"));
    assert.deepEqual(await run({...options,workers:2}),raw);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("an invalid run cannot silently shrink or change the fixed comparison",()=>{
  assert.deepEqual(settings({}).units,J.shareUnits);
  assert.throws(()=>settings({seeds:0}),/seeds/);
  assert.throws(()=>settings({battleSeeds:1}),/battleSeeds/);
  assert.throws(()=>settings({units:{...units,power:1.5}}),/power/);
  assert.throws(()=>settings({offset:0xffffffff,seeds:2}),/offset/);
});
