"use strict";

// Run from a dedicated Node process: node tests/shop-lens-check.cjs [initial-prices.json] [output.json]
const fs=require("node:fs");
const path=require("node:path");
const {createHash,randomUUID}=require("node:crypto");
const assert=require("node:assert/strict");
const sampler=require("./shop-sample.cjs");
const {purchaseSeedAt}=require("./resource-panel-run.cjs");
const {board}=require("./calibrate.cjs");
const {panel}=require("./fixtures/resource-panel.cjs");
const S=globalThis.Station, J=S.Journey;
const item="叠影透镜", offset=70000, count=56;
const metrics=["basic","skill","blocked","ultimate","charge"];
const read=file=>JSON.parse(fs.readFileSync(file,"utf8"));

function fight(entry,key,roster) {
  const engine=new S.Engine({boardId:entry.boardId,difficulty:entry.level,batch:entry.batch,
    curveVersion:panel.curveVersion,seed:key.battleSeed,strengthSeed:key.formationSeed,
    roster:structuredClone(roster),singleCurrency:false,attempt:0,recordFrames:false});
  const {result}=board(engine,350);
  assert.ok(engine.result && !result.capped,"战斗未结束 "+entry.boardId);
  const activations={basic:0,skill:0,blocked:0,ultimate:0,charge:0};
  // Use the committed battle's event log. Tactician simulations have separate logs.
  // Passive flips and active throws may both cast faces; enemy actors never count.
  for (const e of engine.log) {
    const actor=engine.index.get(e.actor);
    if (actor?.side!==0 || actor.kind!=="die") continue;
    if (e.type==="skill") {
      const category={"普":"basic","技":"skill","终":"ultimate"}[e.category];
      assert.ok(category,"出现未知发动种类 "+e.category);
      activations[category]++;
    } else if (e.type==="blocked" || e.type==="charge") activations[e.type]++;
  }
  const attempts=metrics.reduce((n,k)=>n+activations[k],0);
  return {win:result.win,throws:result.throws,reason:result.reason,activations,attempts};
}

function sample(index) {
  const purchaseSeed=purchaseSeedAt(index), initial=J.initial(purchaseSeed,"resource-panel");
  const {basket,bought}=sampler.buyBasket(initial,item), lens=J.goods[item];
  assert.equal(basket[0],item);
  const {entry,key}=sampler.assignment(index);
  const {roster,rosterHash}=bought;
  const before=roster.map(m=>S.heroStats(m)), face=lens.face;
  assert.equal(face,"技");
  const active=fight(entry,key,roster);
  let control;
  try {
    lens.face=undefined;
    for (const [i,m] of roster.entries()) {
      const {faces:activeFaces,...activeStats}=before[i], {faces:controlFaces,...controlStats}=S.heroStats(m);
      assert.deepEqual(activeStats,controlStats,"关闭改面不可修改其他能力");
      const basics=faces=>faces.filter(f=>f==="普").length;
      assert.equal(basics(controlFaces),basics(activeFaces)+1,"撤回一个普攻到战技的转换");
    }
    control=fight(entry,key,roster);
  } finally { lens.face=face; }
  return {index,purchaseSeed,...key,basket,wallet:bought.wallet,rosterHash,active,control};
}

function summarize(rows) {
  const paired={bothWon:0,onlyActiveWon:0,onlyControlWon:0,bothLost:0};
  for (const {active,control} of rows) {
    const outcome=active.win ? (control.win?"bothWon":"onlyActiveWon") : (control.win?"onlyControlWon":"bothLost");
    paired[outcome]++;
  }
  const totals={};
  for (const arm of ["active","control"]) {
    const games=rows.length, wins=rows.filter(r=>r[arm].win).length;
    const attempts=rows.reduce((n,r)=>n+r[arm].attempts,0);
    const counts=Object.fromEntries(metrics.map(k=>[k,rows.reduce((n,r)=>n+r[arm].activations[k],0)]));
    const perGame=Object.fromEntries(metrics.map(k=>[k,counts[k]/games]));
    const perAttempt=Object.fromEntries(metrics.map(k=>[k,counts[k]/attempts]));
    totals[arm]={games,wins,attempts,counts,perGame,perAttempt,
      skillAttempts:counts.skill+counts.blocked,blockedFraction:counts.blocked/(counts.skill+counts.blocked)};
  }
  return {...totals,paired};
}

function run(frozen) {
  const studySignature=sampler.simulationSignature(), live=sampler.priceTable(), prices=sampler.priceTable(frozen);
  assert.deepEqual(Object.keys(frozen).sort(),Object.keys(live).sort(),"需要完整初始价格表");
  const rows=[];
  try {
    for (const name of Object.keys(prices)) J.goods[name].price=prices[name];
    for (let index=offset;index<offset+count;index++) rows.push(sample(index));
  } finally { for (const name of Object.keys(live)) J.goods[name].price=live[name]; }
  assert.equal(sampler.simulationSignature(),studySignature,"机理对照结束后须恢复原规则");
  const summary=summarize(rows);
  const signature=createHash("sha256").update(studySignature).update(fs.readFileSync(__filename)).digest("hex");
  return {schema:1,signature,studySignature,layoutSignature:panel.layoutSignature,offset,count,
    item,prices,grant:sampler.grant,protocol:"同一已付款阵容的两次回放；active 保留改面，control 仅关闭透镜的 face 字段。每局 attempts 为玩家方普攻、成功战技、缺点未能发动、成功终结技与终结面蓄能之和，含被动翻面。",
    summary,rows};
}

function main() {
  const dir=path.resolve(__dirname,"../dist/shop-study"), baseline=path.join(dir,"before.json");
  const archive=path.resolve(__dirname,"../完整游戏设计/体验/碎片商店逐件样本.json");
  const input=process.argv[2] ?? baseline;
  const prices=process.argv[2] || fs.existsSync(input)
    ? read(input) : read(archive).candidates.find(c=>c.name==="before").prices;
  const doc=run(prices);
  const output=path.resolve(process.argv[3] || path.join(dir,"lens.json"));
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const temporary=output+"."+randomUUID()+".tmp";
  try { fs.writeFileSync(temporary,JSON.stringify(doc,null,2)+"\n"); fs.renameSync(temporary,output); }
  finally { fs.rmSync(temporary,{force:true}); }
  console.log(JSON.stringify(doc.summary,null,2),output);
}
if (require.main===module) main();
module.exports={run,summarize};
