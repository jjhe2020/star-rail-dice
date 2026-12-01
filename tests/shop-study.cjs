"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const sampler = require("./shop-sample.cjs");
const work = path.resolve(__dirname,"../dist/shop-study");
const docs = path.resolve(__dirname,"../完整游戏设计/体验");
const archive = path.join(docs,"碎片商店逐件样本.json");
const stages = {
  train:{forced:[0,112],natural:[28000,2520]},
  verify:{forced:[14000,168],natural:[42000,4200]}
};
const baseWorkers = Math.min(30,os.availableParallelism());
const read = file => JSON.parse(fs.readFileSync(file,"utf8"));
function publish(file,contents) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+"."+require("node:crypto").randomUUID()+".tmp";
  try {fs.writeFileSync(tmp,contents);fs.renameSync(tmp,file);}
  finally {fs.rmSync(tmp,{force:true});}
}
function write(file,value) { publish(file,JSON.stringify(value)+"\n"); }
const fileFor = (name,phase,mode) => path.join(work,name+"-"+phase+"-"+mode+".json");
function compress(sample) {
  require("./shop-study-verify.cjs").verifyRaw(sample);
  const names = Object.keys(sample.prices);
  const indices = new Map(names.map((name,i)=>[name,i]));
  const namesToIndices = list => list.map(name=>indices.get(name));
  const rows = sample.rows.map(row => {
    const prefix = [row.boardId,row.replicate];
    if(sample.mode==="natural") {
      const arm = row.arms[0];
      return [...prefix,+arm.win,namesToIndices(arm.basket),namesToIndices([...new Set(arm.shelves.flatMap(s=>s.offers))]),
        namesToIndices([...new Set(arm.shelves.flatMap(s=>s.offers.filter(n=>sample.prices[n]<=s.balance)))])];
    }
    if(row.arms.length!==names.length || row.arms.some((a,i)=>a.item!==names[i])) throw Error("首购清单顺序错误");
    return [...prefix,row.arms.map(arm=>+arm.win).join("")];
  });
  return {signature:sample.signature,grant:sample.grant,names,prices:sample.prices,offset:sample.offset,mode:sample.mode,rows};
}
async function measure(name,phase,prices,workers=baseWorkers) {
  for(const mode of ["forced","natural"]) {
    const [offset,count] = stages[phase][mode], out = fileFor(name,phase,mode);
    const data = fs.existsSync(out) && read(out);
    if(data && (mode==="forced" || data.rows[0].length===6) && data.signature===sampler.simulationSignature() && data.offset===offset && data.rows.length===count &&
       JSON.stringify(data.prices)===JSON.stringify(sampler.priceTable(prices))) continue;
    console.log(name,phase,mode,offset,count,new Date().toISOString());
    const result = await sampler.run({mode,offset,count,prices,workers,cacheDir:path.join(work,"cache"),
      onProgress:(n,total)=>{if(n===total || n%Math.ceil(total/4)===0)console.log(name,mode,n+"/"+total);}});
    write(out,compress(result));
    console.log(result.stats);
  }
}
// All rates are fractions. Each item receives equal weight in the controlled comparison.
function mean(xs) { return xs.reduce((sum,x)=>sum+x,0)/xs.length; }
function quantile(sorted,p) {
  const index = (sorted.length-1)*p, left = Math.floor(index);
  return sorted[left]+(sorted[Math.ceil(index)]-sorted[left])*(index-left);
}
function spread(xs) {
  if(!xs.length)return {gap:null,sd:null};
  const sorted = [...xs].sort((a,b)=>a-b), center = mean(xs);
  return {gap:quantile(sorted,.9)-quantile(sorted,.1),sd:Math.sqrt(mean(xs.map(x=>(x-center)**2)))};
}
function analyze(forced,natural) {
  if(forced.signature!==natural.signature || JSON.stringify(forced.prices)!==JSON.stringify(natural.prices))
    throw Error("同批估值的价格或引擎版本不一致");
  const {names,prices}=forced, boards={}, strata={};
  const items=Object.fromEntries(names.map(name=>[name,{natural:{n:0,w:0,adjusted:null},forced:{n:0,w:0},seen:0,affordablySeen:0}]));
  let naturalWins=0;
  for(const [board,rep,win] of natural.rows) {
    for(const group of [boards[board]??={n:0,w:0}, strata[board+"/"+rep]??={n:0,w:0}]){group.n++;group.w+=win;}
    naturalWins+=win;
  }
  const residual=Array(names.length).fill(0);
  for(const [board,rep,win,basket,seen,affordable] of natural.rows) {
    const stratum=strata[board+"/"+rep];
    for(const i of new Set(basket)) {
      const r=items[names[i]].natural;
      r.n++; r.w+=win; residual[i]+=win-stratum.w/stratum.n;
    }
    for(const i of seen)items[names[i]].seen++;
    for(const i of affordable??[])items[names[i]].affordablySeen++;
  }
  for(const [,,wins] of forced.rows) for(let i=0;i<names.length;i++){
    const r=items[names[i]].forced; r.n++;r.w+=Number(wins[i]);
  }
  const overall=naturalWins/natural.rows.length;
  for(const [i,name] of names.entries()){
    const r=items[name].natural;r.adjusted=overall+residual[i]/(r.n+25);
  }
  const rows=Object.values(items);
  const f=spread(rows.map(r=>r.forced.w/r.forced.n)), a=spread(rows.map(r=>r.natural.adjusted));
  const qualified=rows.filter(r=>r.natural.n>=20);
  return {prices,items,naturalN:natural.rows.length,naturalWins,forcedN:forced.rows.length,boards,
    summary:{forcedGap:f.gap,forcedSD:f.sd,naturalGap:a.gap,naturalSD:a.sd,
      naturalRawGap:spread(qualified.map(r=>r.natural.w/r.natural.n)).gap,coverage:rows.filter(r=>r.natural.n).length,eligible:qualified.length}};
}
function analysis(name,phase){
  return analyze(read(fileFor(name,phase,"forced")),read(fileFor(name,phase,"natural")));
}
// Compare complete price lists in a second simulation. Bonuses are inferred only from training runs.
function candidate(base,gain) {
  const rows=Object.entries(base.items);
  const center=mean(rows.map(([,r])=>r.forced.w/r.forced.n));
  return Object.fromEntries(rows.map(([name,r])=>{
    const d=r.forced.n/(r.forced.n+12)*(r.forced.w/r.forced.n-center);
    return [name,Math.max(60,Math.min(285,sampler.grant.fragments,5*Math.round((base.prices[name]+d*gain)/5)))];
  }));
}
function paired(forcedBefore,forcedAfter) {
  if(forcedBefore.offset!==forcedAfter.offset || forcedBefore.rows.length!==forcedAfter.rows.length)throw Error("首购种子未配对");
  const groups={}, k=forcedBefore.names.length;
  forcedBefore.rows.forEach(([b,r,s],i)=>{
    const [b2,r2,t]=forcedAfter.rows[i];
    if(b!==b2 || r!==r2 || s.length!==k || t.length!==k)throw Error("独立复验未配对");
    (groups[b+"/"+r]??=[]).push([[...s].map(Number),[...t].map(Number)]);
  });
  let state=20261202;
  function random(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
  const N=forcedBefore.rows.length, gap=[],sd=[];
  for(let boot=0;boot<1500;boot++){
    const sums=[new Float64Array(k), new Float64Array(k)];
    for(const g of Object.values(groups)) for(let i=0;i<g.length;i++) {
      const pair=g[Math.floor(random()*g.length)];
      for(let j=0;j<k;j++){sums[0][j]+=pair[0][j];sums[1][j]+=pair[1][j];}
    }
    const [a,b]=sums.map(xs=>spread(Array.from(xs,x=>x/N)));
    gap.push(b.gap-a.gap);sd.push(b.sd-a.sd);
  }
  function ci(xs){xs.sort((a,b)=>a-b);return [quantile(xs,.025),quantile(xs,.975)];}
  return {gap:ci(gap),sd:ci(sd),replicates:gap.length};
}
function score(summary){return .75*summary.forcedSD+.25*summary.naturalSD;}
const chooser="仅以训练样本定价。在多数商品仍为 100–200 碎片的整套价目中，以 75% 指定首购胜率标准差加 25% 自然采购校正胜率标准差计分，选择分数最低的一套；同分沿用改动较少的一套。观察目标为独立复验中央 80% 商品的首购胜率跨度不超过 15 个百分点。";
function winner(candidates) {
  const qualified=candidates.filter(c=>Object.values(c.prices).filter(p=>p>=100&&p<=200).length>Object.keys(c.prices).length/2);
  if(!qualified.length)throw Error("没有多数商品在 100–200 的候选价表");
  const initial=candidates.find(c=>c.name==="before").prices;
  const changed=c=>Object.keys(initial).filter(n=>initial[n]!==c.prices[n]).length;
  return qualified.sort((a,b)=>score(a.summary)-score(b.summary)||changed(a)-changed(b))[0];
}
async function train(prices,workers) {
  await measure("before","train",prices,workers);
  const before=analysis("before","train");
  const candidates=[{name:"before",prices,summary:before.summary}];
  for(const [name,gain] of [["step1",350],["step2",650]]) {
    const price=candidate(before,gain);
    write(path.join(work,name+".json"),price);
    await measure(name,"train",price,workers);
    candidates.push({name,prices:price,summary:analysis(name,"train").summary});
  }
  const leader=winner(candidates), current=analysis(leader.name,"train");
  // One additional price pass on the full market when training still has large outliers.
  const winRates=Object.values(current.items).map(r=>r.forced.w/r.forced.n);
  if(leader.summary.forcedGap>.15 || Math.max(...winRates)-Math.min(...winRates)>.25) {
    const price=candidate(current,410);
    write(path.join(work,"refined.json"),price);
    await measure("refined","train",price,workers);
    candidates.push({name:"refined",prices:price,summary:analysis("refined","train").summary});
  }
  // Natural purchases include other items and some goods are rarely chosen. Use their
  // board-adjusted, shrunken associations for a second proposal and keep forced battles primary.
  const seed=winner(candidates), joint=analysis(seed.name,"train");
  const entries=Object.entries(joint.items);
  const centerF=mean(entries.map(([,r])=>r.forced.w/r.forced.n));
  const centerN=mean(entries.map(([,r])=>r.natural.adjusted));
  const jointPrices=Object.fromEntries(entries.map(([name,r])=>{
    const signal=.45*(r.forced.w/r.forced.n-centerF)*r.forced.n/(r.forced.n+12)+.55*(r.natural.adjusted-centerN);
    const quote=5*Math.round((seed.prices[name]+570*signal)/5);
    return [name,Math.max(50,Math.min(300,sampler.grant.fragments,quote))];
  }));
  write(path.join(work,"joint.json"),jointPrices);
  await measure("joint","train",jointPrices,workers);
  candidates.push({name:"joint",prices:jointPrices,summary:analysis("joint","train").summary});
  const chosen=winner(candidates);
  console.log(JSON.stringify(candidates.map(c=>[c.name,c.summary,c.prices])));
  write(path.join(work,"candidates.json"),candidates);
  write(path.join(work,"chosen.json"),chosen.prices);
  console.log("训练选价",chosen.name);
  return candidates;
}
function loadStage(name,phase) {
  return Object.fromEntries(["natural","forced"].map(mode=>[mode,read(fileFor(name,phase,mode))]));
}
function formatReport(a) {
  const {before,after}=a.verification;
  const comparisons={before:analyze(before.forced,before.natural),after:analyze(after.forced,after.natural)};
  const {render}=require("./shop-study-report.cjs");
  const randomShelf=Object.fromEntries(Object.entries(a.randomShelf).map(([k,s])=>[k,{
    n:s.total.count,w:s.total.wins,items:Object.fromEntries(Object.entries(s.items).map(([n,r])=>[n,{n:r.held,w:r.wins}]))
  }]));
  const profiles=require("./shop-study-verify.cjs").itemProfiles(before.forced,after.forced);
  return render({...a,randomShelf,comparisons,profiles,paired:paired(before.forced,after.forced)},spread,score);
}
function capture(candidates,lens=null) {
  const chosen=winner(candidates), stagesData={before:loadStage("before","verify"),after:loadStage(chosen.name,"verify")};
  const {names,signature,grant}=stagesData.before.forced;
  const {boards:panel,version:panelVersion,layoutSignature}=require("./fixtures/resource-panel.cjs").panel;
  return {schema:1,shopPolicy:"combat",units:sampler.units,grant,names,signature,stages,panelVersion,layoutSignature,
    runtime:{node:process.version,v8:process.versions.v8,platform:process.platform,arch:process.arch},catalog:Object.fromEntries(names.map(n=>[n,globalThis.Station.Journey.goods[n]])),
    panel:panel.map(({boardId,modeName})=>({boardId,modeName})),lens,chooser,chosen:chosen.name,candidates,
    verification:stagesData,training:Object.fromEntries(candidates.map(c=>[c.name,loadStage(c.name,"train")])),
    randomShelf:{before:read(path.join(work,"shelf-before.json")),after:read(path.join(work,"shelf-after.json"))}};
}
function report(targetDir,a) {
  const file=path.join(targetDir,"碎片商店逐件校验.md");
  publish(file,formatReport(a).trimEnd()+"\n"); console.log(file);
}
async function randomShelves(before,after,workers) {
  const random=require("./shop-random-shelf.cjs");
  for(const [name,prices] of [["before",before],["after",after]]) {
    const output=path.join(work,"shelf-"+name+".json");
    write(output,await random.run({prices,workers}));
  }
}
async function verifyPrices(before,chosen,workers) {
  await measure("before","verify",before,workers);
  await measure(chosen.name,"verify",chosen.prices,workers);
  await randomShelves(before,chosen.prices,workers);
}
async function main() {
  const [command,...args]=process.argv.slice(2);
  if(command==="measure"){
    const [name,phase,input="live",workers]=args;
    if(!/^\w+$/.test(name??"") || !Object.hasOwn(stages,phase))throw Error("measure <价表名> <train|verify> <live|文件> [并行数]");
    await measure(name,phase,input==="live"?sampler.priceTable():read(input),workers?Number(workers):baseWorkers);
    return;
  }
  const workers=args.length?Number(args[0]):baseWorkers;
  if(!Number.isSafeInteger(workers)||workers<1||workers>64)throw Error("并行数应为 1–64 的整数");
  if(command==="report"){report(docs,read(archive));return;}
  if(command==="capture"){const a=capture(read(path.join(work,"candidates.json")),read(path.join(work,"lens.json")));require("./shop-study-verify.cjs").verifyArchive(a,sampler.priceTable());write(archive,a);report(docs,a);return;}
  if(command==="train" || command==="calibrate"){
    const prices=sampler.priceTable(),candidates=await train(prices,workers);
    if(command==="train")return;
    await verifyPrices(prices,winner(candidates),workers);
    const a=capture(candidates);
    require("./shop-study-verify.cjs").verifyArchive(a);
    write(path.join(work,"碎片商店逐件样本.json"),a);report(work,a);return;
  }
  if(command==="replay"){
    const a=read(archive), chosen=a.candidates.find(c=>c.name===a.chosen), before=a.candidates.find(c=>c.name==="before");
    if(sampler.simulationSignature()!==a.signature)throw Error("运行环境、棋盘、商品效果或模拟规则的签名已改变。运行 calibrate 可测量当前版本。");
    await verifyPrices(before.prices,chosen,workers);
    const verification={before:loadStage(before.name,"verify"),after:loadStage(chosen.name,"verify")};
    const randomShelf={before:read(path.join(work,"shelf-before.json")),after:read(path.join(work,"shelf-after.json"))};
    const lens=a.lens?require("./shop-lens-check.cjs").run(before.prices):null;
    const replay={...a,verification,randomShelf,lens};
    require("./shop-study-verify.cjs").verifyArchive(replay);
    for(const field of ["verification","randomShelf","lens"])require("node:assert/strict").deepEqual(replay[field],a[field],"复现失败 "+field);
    write(path.join(work,"碎片商店逐件样本.json"),replay);report(work,replay);return;
  }
  throw Error("命令为 calibrate、train、measure、capture、report 或 replay");
}
module.exports={spread,analyze,analysis,candidate,paired,measure,compress,train,winner,stages,work,formatReport};

if(require.main===module)main().catch(err=>{console.error(err);process.exitCode=1;});
