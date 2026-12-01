"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {createHash, randomUUID} = require("node:crypto");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const {board} = require("./calibrate.cjs");
const spend = require("./fixtures/resource-spending.cjs");
const S = globalThis.Station, J = S.Journey;
const currencies = ["jade", "fragments", "power"];
const shares = Object.freeze(Object.fromEntries(currencies.map(arm => [
  arm, Object.freeze(Object.fromEntries(currencies.map(k => [k, arm === k ? 6 : 2])))
])));
const hash = data => createHash("sha256").update(data).digest("hex");

function integer(value, min, max, name) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw Error(name + " 须为 " + min + " 至 " + max + " 的整数");
  return value;
}

function settings(options) {
  const source = options.units ?? J.shareUnits;
  const units = Object.fromEntries(currencies.map(k => [k, integer(source[k], 1, 100000, k)]));
  const seeds = integer(options.seeds ?? 64, 1, 100000, "seeds");
  const offset = integer(options.offset ?? 0, 0, 0xffffffff - seeds + 1, "offset");
  const battleSeeds = integer(options.battleSeeds ?? 2, 2, 256, "battleSeeds");
  const workers = integer(options.workers ?? Math.min(8, os.availableParallelism()), 1, 64, "workers");
  return {units, seeds, offset, battleSeeds, workers};
}

// Distinct fixed strings give the inventory, board dice and formation their own streams.
// The battle pair never depends on the purchase seed, the favored currency or worker order.
function purchaseSeedAt(index) {
  return J.pathSeed(index, "resource-panel-v1/purchase");
}
function battleKey(panel, entry, replicate) {
  const label = panel.version + "/" + entry.id;
  return {boardId:entry.boardId, replicate,
    battleSeed:J.pathSeed(replicate, label+"/dice"),
    formationSeed:J.pathSeed(replicate, label+"/formation")};
}

function purchase(initial, arm, units, options) {
  const state = structuredClone(initial);
  const grant = Object.fromEntries(currencies.map(k => [k, units[k]*shares[arm][k]]));
  const initialOffers = state.shop.offers.slice();
  Object.assign(state.wallet, grant);
  // Track the actual withdrawals and refunds without modifying game actions or drawing extra RNG.
  const ledger = [];
  state.wallet = new Proxy(state.wallet, {set(wallet, currency, value) {
    const delta = value - wallet[currency];
    if (delta) ledger.push({currency, delta, balance:value});
    wallet[currency] = value;
    return true;
  }});
  const relicReceipt=spend(state, options);
  const wallet = {...state.wallet};
  const spent = Object.fromEntries(currencies.map(k => [k, grant[k]-wallet[k]]));
  const roster = J.hand(state), rosterHash = hash(JSON.stringify(roster));
  return {grant, spent, wallet, ledger, initialOffers, finalOffers:state.shop.offers, roster, rosterHash,
    members:state.members, cones:state.cones, teamGoods:state.teamGoods, relics:state.relics,
    counts:{warps:ledger.filter(e => e.currency==="jade" && e.delta<0).length,
      goods:Object.values(state.teamGoods).reduce((n,v) => n+v, 0),
      ...relicReceipt, relics:2*relicReceipt.farms, crystalsLeft:state.crystals, equippedRelics:state.relics.filter(r => r.holder).length,
      uniqueHeroes:state.members.length, uniqueCones:Object.keys(state.cones).length}};
}

function fight(entry, panel, key, roster) {
  const engine = new S.Engine({boardId:entry.boardId, difficulty:entry.level, batch:entry.batch,
    curveVersion:panel.curveVersion, seed:key.battleSeed, strengthSeed:key.formationSeed,
    roster:structuredClone(roster), singleCurrency:false, attempt:0, recordFrames:false});
  const {result} = board(engine, 350);
  if (result.capped || !engine.result) throw Error("校验盘超过 350 投未分胜负 "+entry.boardId+"，战斗种子 "+key.battleSeed);
  const {win, throws, hp, maxHp, hpRatio, survivors, party, reason} = result;
  return {win, throws, hp, maxHp, hpRatio, survivors, party, reason,
    objective:{...engine.goal(), ...engine.progress, podHp:result.podHp, podMaxHp:result.podMaxHp}};
}

function sample(index, units, battleSeeds, panel) {
  const purchaseSeed = purchaseSeedAt(index), initial = J.initial(purchaseSeed, "resource-panel");
  const purchases = Object.fromEntries(currencies.map(arm => [arm, purchase(initial, arm, units)]));
  const battles = [];
  for (const entry of panel.boards) {
    for (let replicate=0; replicate<battleSeeds; replicate++) {
      const key = battleKey(panel, entry, replicate);
      for (const arm of currencies) {
        const {roster, rosterHash} = purchases[arm];
        battles.push({arm, ...key, rosterHash, ...fight(entry, panel, key, roster)});
      }
    }
  }
  return {index, purchaseSeed, purchases, battles};
}

function simulationSignature(panel, {excludeShopPrices=false}={}) {
  const sources = ["levels","difficulty","resource-values","shop-goods","relic-balance","journey","physics","vendor/cannon.min","combat-rules","engine","tactician"]
    .map(n => require.resolve("../station/"+n+".js"));
  sources.push(require.resolve("./calibrate.cjs"), require.resolve("./fixtures/resource-spending.cjs"), __filename);
  const inputs = sources.map(file => {
    const name = path.basename(file);
    // shop-goods exports pure catalogue data. A price study keys the purchase
    // cache by its entire effective price table and only shares identical fights.
    const data = name==="shop-goods.js" && excludeShopPrices
      ? JSON.stringify(Object.entries(J.goods).map(([id,{price,...effects}]) => [id,effects]))
      : fs.readFileSync(file);
    return [name,hash(data)];
  });
  return hash(JSON.stringify([process.version, process.versions.v8, process.platform, process.arch, panel, inputs]));
}

// Each completed purchase is a separate, atomically published cache entry. Overlapping
// invocations can solve the same sample independently without appending to a shared log.
function readCached(file, key, index) {
  let data;
  try { data = fs.readFileSync(file, "utf8"); }
  catch (err) { if (err.code==="ENOENT") return null; throw err; }
  try {
    const {row, digest, runKey} = JSON.parse(data);
    if (key===runKey && row.index===index && row.purchaseSeed===purchaseSeedAt(index) &&
        digest===hash(JSON.stringify(row))) return row;
  } catch (err) { if (!(err instanceof SyntaxError || err instanceof TypeError)) throw err; }
  return null;
}
function cacheSample(file, key, row) {
  const temporary = file+"."+randomUUID()+".tmp";
  try {
    fs.writeFileSync(temporary, JSON.stringify({runKey:key, digest:hash(JSON.stringify(row)), row}));
    fs.renameSync(temporary, file);
  } finally { fs.rmSync(temporary, {force:true}); }
}

async function run(options={}) {
  const {panel} = require("./fixtures/resource-panel.cjs");
  const {seeds, offset, battleSeeds, workers, units} = settings(options);
  const signature = simulationSignature(panel);
  const cacheKey = hash(JSON.stringify([signature, units, battleSeeds]));
  const cacheDir = options.cacheDir && path.resolve(options.cacheDir, cacheKey);
  if (cacheDir) fs.mkdirSync(cacheDir, {recursive:true});
  const rows = [], pending = [], active = [];
  let done = 0, cursor = 0;
  function progress() { if (options.onProgress) options.onProgress(done, seeds); }
  for (let index=offset; index<offset+seeds; index++) {
    const cached = cacheDir && readCached(path.join(cacheDir,index+".json"), cacheKey, index);
    if (cached) { rows[index-offset] = cached; done++; }
    else pending.push(index);
  }
  if (done) progress();
  function startWorker() {
    return new Promise((resolve,reject) => {
      const worker = new Worker(__filename, {workerData:{panel, units, battleSeeds, signature}});
      active.push(worker);
      let assigned, finished=false;
      function dispatch() {
        if (cursor >= pending.length) { finished=true; resolve(); return; }
        assigned = pending[cursor++];
        worker.postMessage(assigned);
      }
      worker.on("error", reject);
      worker.on("exit", code => { if (!finished) reject(Error("采样线程提前退出，状态 "+code)); });
      worker.on("message", message => {
        try {
          if (message.error) throw Error(message.error);
          if (message.ready) { dispatch(); return; }
          const row = message.row;
          if (row.index!==assigned) throw Error("采样线程返回了错误的种子编号");
          if (cacheDir) cacheSample(path.join(cacheDir, assigned+".json"), cacheKey, row);
          rows[assigned-offset] = row;
          assigned=undefined;
          done++;
          progress();
          dispatch();
        } catch (err) { reject(err); }
      });
    });
  }
  try { await Promise.all(Array.from({length:Math.min(workers,pending.length)}, startWorker)); }
  finally { await Promise.all(active.map(worker => worker.terminate())); }
  return {schema:1, signature, panel, units, shares, config:{seeds,offset,battleSeeds}, rows};
}

if (!isMainThread && require.main===module) {
  const {panel, units, battleSeeds, signature} = workerData;
  if (simulationSignature(panel)!==signature) throw Error("采样器版本在启动时发生变化，请重跑");
  parentPort.on("message", index => {
    try { parentPort.postMessage({row:sample(index,units,battleSeeds,panel)}); }
    catch (err) { parentPort.postMessage({error:"采购样本 "+index+"："+err.stack}); }
  });
  parentPort.postMessage({ready:true});
}

module.exports = {run, settings, shares, sample, purchase, purchaseSeedAt, battleKey, simulationSignature, fight};
