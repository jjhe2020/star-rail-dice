"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const {once} = require("node:events");
const {Worker} = require("node:worker_threads");
const {confirm} = require("./resource-confirm.cjs");
const {contexts, seedFor, referenceBudget, doses, evaluate} = require("./resource-value.cjs");
const units = {jade:80, fragments:60, power:10}, J = globalThis.Station.Journey;

function fixture(extra = units) {
  const rows = Array.from({length:2}, (_, index) => contexts.map(c => {
    const seed = seedFor("validation", index);
    return {phase:"validation", index, seed, context:c.id, inventorySeed:J.pathSeed(seed, "reference/" + c.stage),
      boardSeed:J.pathSeed(seed, "battle/" + c.id), formationSeed:J.pathSeed(seed, "formation/" + c.id),
      reference:{hash:"fixed", budget:referenceBudget("validation", c.stage, index)}, battles:1,
      variants:doses("validation", units, extra).map(arm => ({...arm, rosterHash:"fixed", win:true, throws:3, score:.9}))};
  })).flat();
  return {signature:"saved", configuration:{contexts, validationSeeds:2}, baselineUnits:units, fittedUnits:units,
    recommendedUnits:units, training:{marker:"fit"}, validation:{marker:"validation"}, rows:{fit:[], validation:rows}};
}

test("a previously measured dose keeps the original recommendation and needs no physics", async () => {
  const input = fixture(), result = await confirm(input, units, {workers:1});
  assert.deepEqual(result.recommendedUnits, input.recommendedUnits);
  assert.equal(result.training, input.training);
  assert.equal(result.validation, input.validation);
  assert.deepEqual(result.rows, input.rows);
  assert.equal(result.confirmation.exactCases, 12);
  assert.equal(result.confirmation.replaySolves, 0);
  assert.deepEqual(result.candidateValidation.reference.score, {mean:0, ci95:[0,0]});
  input.rows.validation[1] = input.rows.validation[0];
  await assert.rejects(confirm(input, units), /重复计入/);
});

test("an unseen dose uses the signed worker and checks overlapping original combat outcomes", async () => {
  const candidate = {...units, power:70}, input = fixture(candidate);
  const sampler = new Worker(require.resolve("./resource-value.cjs"));
  try { const [hello] = await once(sampler, "message"); input.signature = hello.signature; }
  finally { await sampler.terminate(); }
  const first = evaluate({phase:"validation", index:0, contextIndex:0, units, fitted:units});
  // This seed has 134 jade left after its reference purchases. An extra 2 or 4 jade
  // over the original grants leaves both rosters unchanged and needs zero new fights.
  const adjacent = {...units, jade:81}, sameRoster = fixture(adjacent);
  sameRoster.signature = input.signature; sameRoster.rows.validation[0] = first;
  const reused = await confirm(sameRoster, adjacent, {workers:1});
  assert.equal(reused.confirmation.rosterMatchedCases, 1);
  assert.equal(reused.confirmation.rosterMatchedArms, 2);
  assert.equal(reused.confirmation.replaySolves, 0);
  assert.deepEqual(reused.rows.validation[0].variants.find(a => a.amount === 324).netSpent, {jade:320, fragments:0, power:0});
  input.rows.validation[0] = first;
  const output = await confirm(input, candidate, {workers:1});
  assert.equal(output.confirmation.exactCases, 11);
  assert.equal(output.confirmation.replayCases, 1);
  assert.ok(output.confirmation.checkedArms >= first.variants.length);
  assert.ok(output.rows.validation[0].variants.some(a => a.currency === "power" && a.amount === 280));
  assert.ok(!first.variants.some(a => a.amount === 280));
  const control = first.variants.find(a => a.currency === null); control.throws++;
  await assert.rejects(confirm(input, candidate, {workers:1}), /回放结果与原始独立验证不符/);
});
