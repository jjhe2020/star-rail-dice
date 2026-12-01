"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {createHash, randomUUID} = require("node:crypto");
const {Worker, isMainThread, parentPort, workerData} = require("node:worker_threads");
const panelRun = require("./resource-panel-run.cjs");
const {panel} = require("./fixtures/resource-panel.cjs");
const J = globalThis.Station.Journey;
const units = Object.freeze({...J.shareUnits});
const grant = Object.freeze({jade:2*units.jade, fragments:6*units.fragments, power:2*units.power});
const blockSize = panel.boards.length*2;
const names = Object.keys(J.goods);
const hash = value => createHash("sha256").update(value).digest("hex");

function priceTable(overrides = {}) {
  for (const name of Object.keys(overrides)) {
    if (!Object.hasOwn(J.goods,name)) throw Error("未知商品 "+name);
  }
  return Object.fromEntries(names.map(name => {
    const price = Object.hasOwn(overrides,name) ? overrides[name] : J.goods[name].price;
    if (!Number.isSafeInteger(price) || price<50 || price>500) throw Error("价格须为 50 至 500 的整数 "+name);
    return [name,price];
  }));
}

function simulationSignature() {
  return hash(JSON.stringify([panelRun.simulationSignature(panel,{excludeShopPrices:true}),hash(fs.readFileSync(__filename))]));
}

function assignment(index) {
  const block = Math.floor(index/blockSize);
  const shuffled = Array.from({length:blockSize},(_,i) => i);
  for (let i=blockSize-1; i>0; i--) {
    const j = J.pathSeed(block,"shop-study-v1/board/"+i)%(i+1);
    [shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]];
  }
  const slot = shuffled[index%blockSize], entry = panel.boards[Math.floor(slot/2)];
  return {entry,key:panelRun.battleKey(panel,entry,slot%2)};
}

function buyBasket(initial, firstGood) {
  const basket = [], shelves = [];
  // Only force the opportunity to purchase the named first item. The two other
  // slots, inventory stream, warp, refresh, prices and subsequent AI decisions are live.
  let state = initial;
  if (firstGood !== null && !initial.shop.offers.includes(firstGood)) {
    const offers = [firstGood,...initial.shop.offers.slice(1)];
    state = {...initial,shop:{...initial.shop,offers}};
  }
  const bought = panelRun.purchase(state,"fragments",units,{
    firstGood:firstGood ?? undefined,
    onBuy:name => basket.push(name),
    onShelf:(offers,balance) => shelves.push({offers:[...offers],balance})
  });
  return {basket,shelves,bought};
}

function validRow(file, index, key) {
  let contents;
  try { contents = fs.readFileSync(file,"utf8"); }
  catch (e) { if (e.code==="ENOENT") return null; throw e; }
  try {
    const {digest,row} = JSON.parse(contents);
    if (row.index===index && row.boardId===key.boardId && row.battleSeed===key.battleSeed &&
        row.formationSeed===key.formationSeed && digest===hash(JSON.stringify(row))) return row;
  } catch (e) { if (!(e instanceof SyntaxError || e instanceof TypeError)) throw e; }
  return null;
}

function writeAtomic(file, value) {
  const temporary = file+"."+randomUUID()+".tmp";
  fs.mkdirSync(path.dirname(file),{recursive:true});
  try {
    fs.writeFileSync(temporary,JSON.stringify(value));
    fs.renameSync(temporary,file);
  } finally { fs.rmSync(temporary,{force:true}); }
}

function sample(index, config) {
  const {entry,key} = assignment(index);
  const purchaseSeed = panelRun.purchaseSeedAt(index);
  const directory = config.cacheDir && path.join(config.cacheDir,config.signature,String(index));
  const file = directory && path.join(directory,config.purchaseKey+".json");
  const exact = file && validRow(file,index,key);
  if (exact) return {row:exact,cached:1,reused:0,computed:0};
  const results = new Map();
  if (directory && fs.existsSync(directory)) {
    for (const name of fs.readdirSync(directory)) {
      if (!name.endsWith(".json")) continue;
      const row = validRow(path.join(directory,name),index,key);
      for (const arm of row?.arms ?? []) {
        const {win,throws,hpRatio,reason} = arm;
        results.set(arm.rosterHash,{win,throws,hpRatio,reason});
      }
    }
  }
  const initial = J.initial(purchaseSeed,"resource-panel"), arms = [];
  let reused = 0, computed = 0;
  for (const item of config.items) {
    const {bought,basket,shelves} = buyBasket(initial,item);
    let outcome = results.get(bought.rosterHash);
    if (outcome) reused++;
    else {
      const {win,throws,hpRatio,reason} = panelRun.fight(entry,panel,key,bought.roster);
      outcome = {win,throws,hpRatio,reason};
      results.set(bought.rosterHash,outcome);
      computed++;
    }
    arms.push({item,purchases:bought.teamGoods,basket,shelves,wallet:bought.wallet,
      spent:bought.spent,rosterHash:bought.rosterHash,...outcome});
  }
  const row = {index,purchaseSeed,...key,initialOffers:initial.shop.offers,arms};
  if (file) writeAtomic(file,{row,digest:hash(JSON.stringify(row))});
  return {row,cached:0,reused,computed};
}

async function run(options = {}) {
  const mode = options.mode ?? "natural", prices = priceTable(options.prices);
  if (mode!=="natural" && mode!=="forced") throw Error("mode 须为 natural 或 forced");
  if (mode==="natural" && options.items) throw Error("自然采购使用全目录");
  const items = mode==="natural" ? [null] : options.items ?? names;
  if (!Array.isArray(items) || !items.length || new Set(items).size!==items.length) throw Error("首购清单为空或有重复商品");
  if (mode==="forced") for (const name of items) {
    if (!Object.hasOwn(prices,name)) throw Error("未知首购商品 "+name);
    if (prices[name]>grant.fragments) throw Error("首购价格超出碎片预算 "+name);
  }
  const offset = options.offset ?? 0, count = options.count ?? blockSize*6;
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset<0 || count<=0 ||
      count%blockSize || offset%blockSize || offset+count>2**32) throw Error("offset 与 count 必须为 "+blockSize+" 的整倍数且在种子范围内");
  const workers = options.workers ?? Math.min(8,os.availableParallelism());
  if (!Number.isSafeInteger(workers) || workers<1 || workers>64) throw Error("workers 须为 1 至 64 的整数");
  const signature = simulationSignature();
  const purchaseKey = hash(JSON.stringify([prices,units,mode,items]));
  const config = {mode,prices,items,signature,purchaseKey,cacheDir:options.cacheDir && path.resolve(options.cacheDir)};
  const rows = new Array(count), active = [], stats = {cached:0,reused:0,computed:0};
  let next = offset, done = 0;
  function start() {
    return new Promise((resolve,reject) => {
      const worker = new Worker(__filename,{workerData:config});
      active.push(worker);
      let assigned, finished = false;
      worker.on("error",reject);
      worker.on("exit",code => { if (!finished) reject(Error("采样线程提前退出 "+code)); });
      worker.on("message",message => {
        try {
          if (message.error) throw Error(message.error);
          if (!message.ready) {
            const {row} = message;
            if (row.index!==assigned) throw Error("采样线程返回了错误种子");
            rows[assigned-offset] = row;
            for (const key of Object.keys(stats)) stats[key] += message[key];
            done++;
            options.onProgress?.(done,count);
          }
          if (next===offset+count) { finished=true; resolve(); }
          else { assigned=next++; worker.postMessage(assigned); }
        } catch (e) { reject(e); }
      });
    });
  }
  try { await Promise.all(Array.from({length:Math.min(count,workers)},start)); }
  finally { await Promise.all(active.map(worker => worker.terminate())); }
  const catalog = Object.fromEntries(names.map(name => [name,{...J.goods[name],price:prices[name]}]));
  return {schema:1,mode,units,grant,prices,panel,catalog,signature,offset,count,stats,rows};
}

if (!isMainThread && require.main===module) {
  if (simulationSignature()!==workerData.signature) throw Error("采样器版本变化，请重新启动");
  for (const [name,price] of Object.entries(workerData.prices)) J.goods[name].price = price;
  parentPort.on("message",index => {
    try { parentPort.postMessage(sample(index,workerData)); }
    catch (e) { parentPort.postMessage({error:"采购样本 "+index+" "+e.stack}); }
  });
  parentPort.postMessage({ready:true});
}

module.exports = {run,assignment,buyBasket,priceTable,simulationSignature,units,grant};
