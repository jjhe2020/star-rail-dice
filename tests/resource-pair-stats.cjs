"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {compare} = require("./fixtures/resource-pair-stats.cjs");

function runs(n, wins) {
  return Array.from({length:n}, (_,seed) =>
    ["jade","fragments","power"].map((policy,i) => {
      const won = wins(seed,i);
      return {seed,level:[6,10,15][seed%3],policy,won,wonBoards:won ? 30 : seed%18};
    })).flat();
}

test("零分歧时保留有限区间，实际等价取决于配对种子数", () => {
  for (const n of [12,72]) {
    const pairs = compare(runs(n, seed => seed%2 === 0));
    assert.equal(pairs.length,3);
    for (const r of pairs) {
      assert.deepEqual([r.n,r.onlyA,r.onlyB,r.difference,r.meanBoardDifference],[n,0,0,0,0]);
      const width = 1-Math.pow(0.05/12,1/n);
      assert.ok(Math.abs(r.ciFamily95[0]+width)<1e-12);
      assert.ok(Math.abs(r.ciFamily95[1]-width)<1e-12);
      assert.equal(r.practicalVerdict,n===72 ? "equivalent" : "uncertain");
      assert.deepEqual([r.mcnemarExactP,r.holmAdjustedP],[1,1]);
    }
  }
});

test("依种子配对，精确方向检验与实际等价判定独立", () => {
  const rows = runs(72,(seed,i) => i===0 ? seed<10 : seed===10);
  const pairs = compare(rows);
  assert.deepEqual(compare(rows.toReversed()),pairs);
  const r = pairs[0];
  assert.deepEqual([r.a,r.b,r.n,r.onlyA,r.onlyB],["jade","fragments",72,10,1]);
  assert.equal(r.difference,9/72);
  assert.equal(r.meanBoardDifference,(10*30-45-20)/72);
  // With 11 discordances, P(K <= 1) = (1 + 11) / 2048.
  assert.ok(Math.abs(r.mcnemarExactP-24/2048)<1e-14);
  assert.ok(Math.abs(r.holmAdjustedP-3*24/2048)<1e-14);
  assert.ok(r.holmAdjustedP<0.05);
  assert.equal(r.practicalVerdict,"uncertain");
  const flipped = rows.map(row => ({...row,policy:({jade:"fragments",fragments:"jade"})[row.policy] ?? row.policy}));
  const reverse = compare(flipped)[0];
  assert.deepEqual(reverse.ciFamily95,[-r.ciFamily95[1],-r.ciFamily95[0]]);
  assert.equal(reverse.meanBoardDifference,-r.meanBoardDifference);
  assert.equal(reverse.mcnemarExactP,r.mcnemarExactP);
});

test("整组单方胜出能辨别超过实际阈值的优势", () => {
  const [a,b,c] = compare(runs(72,(_seed,i) => i===1));
  assert.equal(a.practicalVerdict,"b-over-margin");
  assert.equal(b.practicalVerdict,"equivalent");
  assert.equal(c.practicalVerdict,"a-over-margin");
  assert.ok(c.ciFamily95[0]>.1 && c.ciFamily95[1]===1);
  assert.ok(c.holmAdjustedP<1e-15);
});

test("重复、缺失和难度不一致的配对无法发布", () => {
  const rows = runs(3,() => false);
  assert.throws(() => compare([...rows,rows[0]]),/重复/);
  assert.throws(() => compare(rows.slice(1)),/三条/);
  assert.throws(() => compare([{...rows[0],level:19},...rows.slice(1)]),/难度/);
});
