"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {isDeepStrictEqual} = require("node:util");

const currencies = ["jade", "fragments", "power"];
const names = {jade:"星琼", fragments:"宇宙碎片", power:"开拓力"};
const help = [
  "固定战场资源校验：三组预算都是十份，轮换哪种货币占六份，一次采购后直接自动战斗。",
  "node tests/resource-check.cjs [--seeds=64] [--battle-seeds=2] [--offset=0] [--workers=8]",
  "  [--units=100,100,100] [--out=dist/resource-panel] [--compare=上次的report.json]",
  "默认单位读取游戏配置。--units 仅改变本次试验预算。--battle-seeds 指每张地图的战斗复本数。",
  "每次输出 report.md（人读报告）、report.json（统计与版本对照）、raw.json（阵容、采购与逐战结果）。",
  "历史整趟测量可用 node tests/resource-balance.cjs --legacy 复现。"
].join("\n");

function parse(args) {
  const o = {seeds:64, battleSeeds:2, offset:0, workers:Math.min(12,os.availableParallelism()), out:"dist/resource-panel"};
  const fields = {seeds:"seeds","battle-seeds":"battleSeeds",offset:"offset",workers:"workers"};
  const seen = new Set();
  for (const arg of args) {
    const match = /^--([a-z-]+)=(.+)$/.exec(arg);
    if (!match || seen.has(match[1])) throw Error("参数格式无效或重复。\n"+help);
    const [,key,value] = match;
    seen.add(key);
    if (Object.hasOwn(fields,key)) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error("需要非负整数："+key);
      o[fields[key]] = Number(value);
    } else if (key === "out" || key === "compare") o[key] = value;
    else if (key === "units") {
      if (!/^[1-9]\d*,[1-9]\d*,[1-9]\d*$/.test(value)) throw Error("按星琼、宇宙碎片、开拓力顺序输入三个正整数。");
      const units = value.split(",").map(Number);
      if (!units.every(Number.isSafeInteger)) throw Error("份额超出整数范围。");
      o.units = Object.fromEntries(currencies.map((k,i)=>[k,units[i]]));
    } else throw Error("未知参数："+key+"\n"+help);
  }
  if (o.seeds < 2 || o.battleSeeds < 2 || o.workers < 1) throw Error("至少需要两组采购、两个战斗复本和一个线程。");
  return o;
}

// Preserve matched win/loss observations in the portable summary so cross-version
// comparisons can be audited without carrying both complete loadout logs.
function grid(panel,shares,fights) {
  const boards = panel.boards.map(b=>[b.boardId,b.batch,b.level,b.weight]);
  const cells = fights
    .map(b=>[b.boardId,b.replicate,b.battleSeed,b.formationSeed])
    .sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]-b[1]);
  return {protocol:panel.version,layout:panel.layoutSignature,curve:panel.curveVersion,boards,cells,shares};
}
function snapshot(raw) {
  const contract=grid(raw.panel,raw.shares,raw.rows[0].battles.filter(b=>b.arm==="jade"));
  const purchases = raw.rows.map(row=>{
    const outcomes = Object.fromEntries(currencies.map(arm=>{
      const byCell = new Map(row.battles.filter(b=>b.arm===arm).map(b=>[
        JSON.stringify([b.boardId,b.replicate,b.battleSeed,b.formationSeed]), b.win
      ]));
      const bits = contract.cells.map(c=>{
        const win = byCell.get(JSON.stringify(c));
        assert.equal(typeof win,"boolean","消费组缺少配对战场");
        return win?"1":"0";
      }).join("");
      return [arm,bits];
    }));
    return {index:row.index,seed:row.purchaseSeed,outcomes};
  }).sort((a,b)=>a.index-b.index);
  return {...contract,units:raw.units,signature:raw.signature,purchases};
}

function checkMatch(old,current) {
  for (const k of ["protocol","layout","curve","boards","cells","shares"]) {
    if (!isDeepStrictEqual(old[k],current[k])) throw Error("两次校验协议、地图、战斗种子或预算份数不同，无法配对："+k);
  }
  if (old.purchases.length!==current.purchases.length || old.purchases.some((r,i)=>
    r.index!==current.purchases[i].index || r.seed!==current.purchases[i].seed))
    throw Error("两次采购种子不同，无法逐组比较。请使用相同的 --seeds 与 --offset。");
}
function compare(previous,current) {
  if (previous?.schema!=="resource-panel-report-v1" || !previous.sample) throw Error("对照文件需要是此工具生成的 report.json。");
  const old=previous.sample;
  checkMatch(old,current);
  return currencies.map(arm=>{
    let oldWins=0,newWins=0,gained=0,lost=0;
    current.purchases.forEach((row,i)=>{
      const a=old.purchases[i].outcomes[arm], b=row.outcomes[arm];
      if (typeof a!=="string" || a.length!==b.length || /[^01]/.test(a)) throw Error("对照文件的逐战胜负不完整。");
      for(let j=0;j<a.length;j++){
        oldWins+=Number(a[j]); newWins+=Number(b[j]);
        if (a[j]!==b[j]) {if (b[j]==="1") gained++; else lost++;}
      }
    });
    return {arm,oldWins,newWins,gained,lost,total:current.cells.length*current.purchases.length};
  });
}

function comparisonText(data,oldUnits,newUnits) {
  const price=u=>currencies.map(k=>u[k]).join(" / ");
  return ["","## 与上次同条件样本比较","",
    "旧份额 "+price(oldUnits)+"，本次份额 "+price(newUnits)+"（星琼 / 碎片 / 开拓力）。每一战按采购种子、战场、敌方编制与骰运配对。以下是这组固定样本的变化。","",
    "| 六份资源 | 上次胜场 | 本次胜场 | 负转胜 | 胜转负 | 胜率变化（百分点） |","| --- | ---: | ---: | ---: | ---: | ---: |",
    ...data.map(r=>"| "+[names[r.arm],r.oldWins+"/"+r.total,r.newWins+"/"+r.total,r.gained,r.lost,((r.newWins-r.oldWins)*100/r.total).toFixed(2)].join(" | ")+" |"),""].join("\n");
}

function writeAtomic(file,data) {
  const tmp=file+"."+crypto.randomUUID()+".tmp";
  try { fs.writeFileSync(tmp,data); fs.renameSync(tmp,file); }
  finally { fs.rmSync(tmp,{force:true}); }
}

async function main(args) {
  if (args.length===1 && ["--help","-h"].includes(args[0])) { console.log(help); return; }
  const {out,compare:ref,...options}=parse(args);
  const previous=ref?JSON.parse(fs.readFileSync(ref,"utf8")):null;
  if (ref && (previous?.schema!=="resource-panel-report-v1" || !Array.isArray(previous.sample?.purchases)))
    throw Error("对照文件需要是此工具生成的 report.json。");
  const {run,settings,shares,purchaseSeedAt,battleKey}=require("./resource-panel-run.cjs");
  if(previous) {
    const {panel}=require("./fixtures/resource-panel.cjs");
    const {seeds,offset,battleSeeds}=settings(options);
    const fights=panel.boards.flatMap(b=>Array.from({length:battleSeeds},(_,i)=>battleKey(panel,b,i)));
    const purchases=Array.from({length:seeds},(_,i)=>({index:offset+i,seed:purchaseSeedAt(offset+i)}));
    checkMatch(previous.sample,{...grid(panel,shares,fights),purchases});
  }
  const base=path.resolve(out);
  const raw=await run({...options,cacheDir:path.join(base,"cache"),
    onProgress:(done,total)=>{if(done===total || done%8===0) console.log(done+"/"+total+" 组采购");}});
  raw.runtime={node:process.version,v8:process.versions.v8,platform:process.platform,arch:process.arch};
  const {summarizePanel,renderPanelReport}=require("./fixtures/resource-panel-report.cjs");
  const stats=summarizePanel(raw), sample=snapshot(raw);
  const changes=previous?compare(previous,sample):null;
  const rawText=JSON.stringify(raw);
  const id=crypto.createHash("sha256").update(rawText).digest("hex");
  const priorId=previous?crypto.createHash("sha256").update(JSON.stringify(previous.sample)).digest("hex").slice(0,12):"";
  const dir=path.join(base,id.slice(0,12)+(priorId?"-vs-"+priorId:""));
  fs.mkdirSync(dir,{recursive:true});
  const report={schema:"resource-panel-report-v1",rawSha256:id,sample,statistics:stats,
    ...(changes?{comparison:{reference:previous.rawSha256,results:changes}}:{})};
  const runtime="\n本轮运行环境为 Node.js "+raw.runtime.node+"（V8 "+raw.runtime.v8+"，"+raw.runtime.platform+" "+raw.runtime.arch+"）。面板内容指纹为 `"+raw.panel.layoutSignature+"`。\n";
  const markdown=renderPanelReport(raw,stats)+runtime+(changes?comparisonText(changes,previous.sample.units,sample.units):"");
  writeAtomic(path.join(dir,"raw.json"),rawText);
  writeAtomic(path.join(dir,"report.json"),JSON.stringify(report)+"\n");
  writeAtomic(path.join(dir,"report.md"),markdown.trimEnd()+"\n");
  console.log("报告已生成："+path.join(dir,"report.md"));
  return dir;
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={main,parse,snapshot,compare};
