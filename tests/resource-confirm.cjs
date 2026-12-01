"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {once} = require("node:events");
const {Worker} = require("node:worker_threads");
const {contexts, doses, referenceBudget, seedFor} = require("./resource-value.cjs");
const spend = require("./fixtures/resource-spending.cjs");
const {validate} = require("./fixtures/resource-estimation.cjs");
const J = globalThis.Station.Journey;
const currencies = ["jade", "fragments", "power"];
const sampler = require.resolve("./resource-value.cjs");
const key = arm => JSON.stringify([arm.currency, arm.amount]);
const hashRoster = state => crypto.createHash("sha256").update(JSON.stringify(J.hand(state))).digest("hex");

function requestedUnits(units) {
  assert.ok(units && currencies.every(k => Number.isSafeInteger(units[k]) && units[k] >= 1 && units[k] <= 100000),
    "每份金额须是 1 到 100000 的整数");
}

function indexRows(source, units, fitted) {
  assert.deepEqual(source.configuration.contexts, contexts, "六场复测情境与原采样器不匹配");
  const count = source.configuration.validationSeeds;
  assert.ok(Number.isSafeInteger(count) && count >= 2, "缺少独立验证种子");
  const rows = source.rows.validation;
  assert.equal(rows.length, count * contexts.length, "独立验证行数不完整");
  const seen = new Set(), expectedArms = doses("validation", units, fitted);
  for (const row of rows) {
    const c = contexts.find(c => c.id === row.context);
    assert.ok(c && Number.isInteger(row.index) && row.index >= 0 && row.index < count, "未知情境或种子编号");
    const id = row.index + "/" + row.context;
    assert.ok(!seen.has(id), "独立种子重复计入同一情境"); seen.add(id);
    assert.equal(row.phase, "validation");
    assert.equal(row.seed, seedFor("validation", row.index));
    assert.equal(row.inventorySeed, J.pathSeed(row.seed, "reference/" + c.stage));
    assert.equal(row.boardSeed, J.pathSeed(row.seed, "battle/" + c.id));
    assert.equal(row.formationSeed, J.pathSeed(row.seed, "formation/" + c.id));
    assert.deepEqual(row.reference.budget, referenceBudget("validation", c.stage, row.index));
    const arms = new Map(row.variants.map(a => [key(a), a]));
    assert.equal(arms.size, row.variants.length, "干预剂量重复");
    for (const arm of expectedArms) assert.ok(arms.has(key(arm)), "缺少原独立验证剂量");
    assert.equal(arms.get(key({currency:null, amount:0})).rosterHash, row.reference.hash,
      "未注资对照与原始阵容不符");
  }
}

// Spending alone determines combat inputs. A changed grant can buy exactly the same roster.
function matchRosters(row, missing) {
  const c = contexts.find(c => c.id === row.context);
  const base = J.initial(row.inventorySeed, "resource-value", c.level);
  base.batch = c.batch;
  Object.assign(base.wallet, row.reference.budget);
  spend(base);
  assert.equal(hashRoster(base), row.reference.hash, "无法复现验证前阵容");
  assert.deepEqual(base.wallet, row.reference.wallet, "复测的入场余额有变");
  const byRoster = new Map(row.variants.map(a => [a.rosterHash, a]));
  const matched = [];
  for (const {currency, amount} of missing) {
    const state = structuredClone(base);
    state.wallet[currency] += amount;
    const before = {...state.wallet}; spend(state);
    const rosterHash = hashRoster(state);
    if (!byRoster.has(rosterHash)) continue;
    const netSpent = Object.fromEntries(currencies.map(k => [k, before[k] - state.wallet[k]]));
    matched.push({...byRoster.get(rosterHash), currency, amount, netSpent});
  }
  return matched;
}

// The signed sampler's message is one full counterfactual case. Check every overlapping arm,
// including the control, before combining its new battle outcomes with the original evidence.
function mergeReplay(original, measured, requested, stats) {
  for (const k of ["phase", "index", "seed", "context", "inventorySeed", "boardSeed", "formationSeed", "reference"])
    assert.deepEqual(measured[k], original[k], "回放情境或初始状态不符 " + k);
  const arms = new Map(original.variants.map(a => [key(a), a]));
  const observed = new Set();
  for (const result of measured.variants) {
    assert.ok(!observed.has(key(result))); observed.add(key(result));
    const previous = arms.get(key(result));
    if (previous) {
      assert.deepEqual(result, previous, "回放结果与原始独立验证不符 " + key(result));
      stats.checkedArms++;
    } else arms.set(key(result), result);
  }
  assert.deepEqual([...observed].sort(), requested.map(key).sort(), "工作线程返回了意外的剂量");
  stats.replaySolves += measured.battles;
  return {...original, variants:[...arms.values()], battles:original.battles + measured.battles};
}

async function confirm(valueReport, candidateUnits, {workers = 16} = {}) {
  const units = valueReport.baselineUnits;
  requestedUnits(units); requestedUnits(candidateUnits); requestedUnits(valueReport.fittedUnits);
  assert.ok(Number.isInteger(workers) && workers >= 1 && workers <= 64, "线程数应为 1 到 64");
  indexRows(valueReport, units, valueReport.fittedUnits);
  const requested = doses("validation", units, candidateUnits);
  const rows = valueReport.rows.validation.slice(), pending = [];
  const stats = {exactCases:0, rosterMatchedCases:0, rosterMatchedArms:0, replayCases:0,
    checkedArms:0, replaySolves:0, signature:valueReport.signature};
  for (const [index, row] of rows.entries()) {
    const present = new Set(row.variants.map(key));
    const missing = requested.filter(a => !present.has(key(a)));
    if (!missing.length) {stats.exactCases++; continue;}
    const matched = matchRosters(row, missing);
    stats.rosterMatchedArms += matched.length;
    if (matched.length) rows[index] = {...row, variants:row.variants.concat(matched)};
    if (matched.length === missing.length) stats.rosterMatchedCases++;
    else pending.push(index);
  }
  stats.replayCases = pending.length;
  const active = [];
  // Even when all new doses match old rosters, those purchase decisions require today's
  // game code and buyer to match the source report. Exact amount hits use only saved rows.
  const poolSize = Math.min(workers, pending.length || Number(stats.rosterMatchedCases > 0));
  let cursor = 0;
  async function run() {
    const worker = new Worker(sampler); active.push(worker);
    const [hello] = await once(worker, "message");
    assert.equal(hello.signature, valueReport.signature, "当前采样器与原独立验证代码指纹不一致");
    while (cursor < pending.length) {
      const index = pending[cursor++], row = rows[index];
      const reply = once(worker, "message");
      worker.postMessage({phase:"validation", index:row.index, contextIndex:contexts.findIndex(c => c.id === row.context),
        units, fitted:candidateUnits});
      const [message] = await reply;
      if (message.error) throw Error(message.error);
      rows[index] = mergeReplay(row, message.row, requested, stats);
    }
  }
  try {await Promise.all(Array.from({length:poolSize}, run));}
  finally {await Promise.all(active.map(w => w.terminate()));}
  const candidateValidation = validate(rows, {...units, jade:candidateUnits.jade}, candidateUnits, contexts);
  return {...valueReport, rows:{...valueReport.rows, validation:rows}, candidateUnits:{...candidateUnits},
    candidateValidation, confirmation:stats};
}
module.exports = {confirm};
