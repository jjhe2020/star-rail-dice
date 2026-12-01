"use strict";

const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {createHash,randomUUID}=require("node:crypto");
const {parseArgs}=require("node:util");
const {panel}=require("./fixtures/resource-panel.cjs");
const {summarizePanel}=require("./fixtures/resource-panel-report.cjs");
const {assignment}=require("./shop-sample.cjs");
const {purchaseSeedAt,battleKey,simulationSignature}=require("./resource-panel-run.cjs");
const {snapshot}=require("./resource-check.cjs");
const {pairedSummaries}=require("./hundred-value.cjs");
const purchases=require("./hundred-thresholds.cjs");
const S=globalThis.Station,J=S.Journey;
const arms=["jade","fragments","power"], labels={base:"共同底金",jade:"星琼",fragments:"宇宙碎片",power:"开拓力"};
const ranks=[1,6,11,15], blockSize=14;
const docs=path.join(__dirname,"../完整游戏设计/体验");
const archivePath=path.join(docs,"百点资源样本.json"), reportPath=path.join(docs,"百点资源实测.md");
const repo=path.join(__dirname,".."), input=path.join(repo,"dist/hundred"), read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
const defaults={dir:"dist/hundred",doseOffset:224000,panelOffset:280000}, defaultDoseCount=2240, levelRolls=[3,6,9,12,15];
const portable=file=>path.relative(repo,file).split(path.sep).join("/");
// The compact comparison can be verified against the original archived bytes at 3d288ef.
const firstRound={
  commit:"3d288ef",archiveSha256:"396e1cab2e30ade2a3670f4532dcf00ebb8db3c3408bdadcb2cc25d84d39a0a5",
  price:105,add:0,maxPositive:13.85,
  dose:{offset:224000,count:2240,wins:{base:1199,jade:1359,fragments:1270,power:1282}},
  full:{offset:280000,seeds:160,cells:14,wins:{jade:1551,fragments:1392,power:1522}}
};
const refitRound={
  commit:"9ecbb74",archiveSha256:"314c3c6b7147be0e30c4a5492ccf3675c2ff44c639c1f4d4efb1493aa82535b5",
  price:100,add:35,
  dose:{offset:336000,count:2240,wins:{base:1201,jade:1359,fragments:1206,power:1299}},
  full:{offset:392000,seeds:160,cells:14,wins:{jade:1421,fragments:1220,power:1440}}
};
const digest=b=>createHash("sha256").update(b).digest("hex");
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const mean=xs=>sum(xs)/xs.length;
const gap=xs=>Math.max(...xs)-Math.min(...xs);
const int=x=>Number(x).toLocaleString("en-US");
const pct=x=>(100*x).toFixed(1)+"%";
const pp=x=>(100*x).toFixed(2);
const signed=x=>(x>=0?"+":"")+pp(x);
const ci=xs=>xs.map(signed).join(" 至 ");
const result=(w,n)=>int(w)+"/"+int(n)+"（"+pct(w/n)+"）";
const span=xs=>xs.map(x=>Number(x.toFixed(4))).join("～");
const table=xs=>"| "+xs.join(" | ")+" |";
const combinations=arms.flatMap((a,i)=>arms.slice(i+1).map(b=>[a,b]));
const early={positive:[1.6,2.4],negative:[.6,.8],bonus:[.55,.85],weights:{}};
function normalShape(s){
  const shape={positive:s.positive,negative:s.negative,weights:s.weights??{}};
  if(s.bonus!==undefined)shape.bonus=s.bonus;
  if(s.stages!==undefined)shape.stages=s.stages;
  if(s.repeatMain!==undefined)shape.repeatMain=s.repeatMain;
  return shape;
}
const stages=s=>s.stages??levelRolls.map(()=>s.bonus);
const ticks=(x,scale)=>Math.round(x*scale*10000);
const upper=(s,scale)=>sum([s.positive,...stages(s)].map(r=>ticks(r[1],scale)))/10000;
function validateShape(s,scale){
  assert.ok(Number.isFinite(scale)&&scale>0);
  assert.ok(s.stages===undefined||Array.isArray(s.stages)&&s.stages.length===levelRolls.length,"强化词条须给出五个等级区间");
  const repeat=s.repeatMain===undefined?0:s.repeatMain;
  assert.ok(Number.isFinite(repeat)&&repeat>=0&&repeat<=100,"重复基础正属性的概率必须在 0%～100%");
  for(const range of [s.positive,s.negative,...(s.bonus===undefined?[]:[s.bonus]),...stages(s)]){
    assert.ok(Array.isArray(range)&&range.length===2&&range.every(Number.isFinite)&&ticks(range[0],scale)>0&&range[1]>=range[0],"遗器词条区间无效");
  }
  assert.ok(ticks(s.positive[0],scale)>ticks(s.negative[1],scale),"基础正项下限须超过负项上限");
  assert.ok(upper(s,scale)<14,"15 级全部正属性合计必须低于 14%");
}
function studyPaths(dir,doseOffset,panelOffset,extras=[],doseCount){
  const n=doseCount===undefined?defaultDoseCount:doseCount;
  assert.ok(Number.isSafeInteger(n)&&n>=1120&&n%1120===0,"正式边际样本数须为 1120 的正整数倍，完整覆盖 14 个战场复本和 160 档预算余数");
  assert.ok(Number.isSafeInteger(doseOffset)&&doseOffset>=0&&doseOffset%blockSize===0,"边际起点须为 14 的非负整数倍");
  assert.ok(Number.isSafeInteger(panelOffset)&&panelOffset>=0,"完整面板的起点须为非负整数");
  assert.equal(new Set(extras).size,extras.length,"同一额外候选文件只能指定一次");
  return {dir:portable(dir),doseOffset,panelOffset,extras:extras.map(portable),...(doseCount===undefined?{}:{doseCount})};
}
function write(file,text){const tmp=file+"."+randomUUID()+".tmp";try{fs.writeFileSync(tmp,text);fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}}
function captureSweep(file){
  const d=read(file),name=path.basename(file,".json");
  const stats=pairedSummaries(d.rows,d.mode);
  for(const k of ["wins","gap","pairs"])assert.deepEqual(stats[k],d[k],"采样摘要不一致 "+name+" / "+k);
  if(!d.shape)assert.ok(["train-moderate","train-low-high","train-high-high"].includes(name),"缺少遗器参数 "+name);
  return {name,mode:d.mode,offset:d.offset,count:d.count,price:d.price,add:d.add??0,scale:d.scale,shape:normalShape(d.shape??early),
    panel:d.panel,layout:d.layout,signature:d.signature,runKey:d.runKey,rows:d.rows};
}
function validateSweep(d) {
  assert.ok(["mix","dose"].includes(d.mode));
  assert.equal(d.panel,panel.version);assert.equal(d.layout,panel.layoutSignature);
  assert.equal(d.rows.length,d.count);assert.ok(Number.isSafeInteger(d.offset)&&d.offset>=0&&d.count>=2*blockSize&&d.count%blockSize===0&&d.offset%blockSize===0);
  for(const [i,row] of d.rows.entries()){
    const {key}=assignment(i+d.offset);
    assert.deepEqual(row.slice(0,2),[key.boardId,key.replicate]);
    assert.equal(row.length,d.mode==="mix"?5:6);
    assert.ok(row.slice(2).every(x=>x===0||x===1));
  }
  assert.ok(d.scale>0 && d.price>=100 && d.add>=0 && (d.price>100 || d.add>0) && /^[0-9a-f]{64}$/.test(d.signature) && /^[0-9a-f]{64}$/.test(d.runKey));
  validateShape(d.shape,d.scale);
}
function captureFull(panelDir) {
  if(!fs.existsSync(path.join(panelDir,"report.json"))){
    const matches=fs.readdirSync(panelDir,{withFileTypes:true}).filter(e=>e.isDirectory() &&
      fs.existsSync(path.join(panelDir,e.name,"report.json")));
    assert.equal(matches.length,1,"final-panel 若有多个输出，请用 --panel=<具体目录>");
    panelDir=path.join(panelDir,matches[0].name);
  }
  const file=fs.readFileSync(path.join(panelDir,"raw.json"));
  const raw=JSON.parse(file), report=read(path.join(panelDir,"report.json"));
  assert.equal(digest(file),report.rawSha256,"原始七图文件校验");
  assert.equal(raw.signature,simulationSignature(panel),"七图样本须使用当前正式模拟器；请重跑当前版本的七图校验");
  assert.deepEqual(summarizePanel(raw),report.statistics);
  assert.deepEqual(snapshot(raw),report.sample);
  const {purchases,...grid}=report.sample;
  const rows=raw.rows.map((row,i)=>{
    const builds=Object.fromEntries(arms.map(k=>{
      const p=row.purchases[k];
      const levels=ranks.map(n=>p.relics.filter(r=>r.level===n&&r.holder).length);
      const acquired=p.ledger.filter(x=>x.delta<0&&x.currency==="power");
      assert.equal(acquired.length,p.counts.farms);assert.ok(acquired.every(x=>x.delta===-40));
      return [k,{wins:purchases[i].outcomes[k],counts:p.counts,wallet:p.wallet,levels,rosterHash:p.rosterHash}];
    }));
    return {index:row.index,seed:row.purchaseSeed,builds};
  });
  return {grid,rawSha256:report.rawSha256,config:raw.config,runtime:raw.runtime,rows};
}
function terms(){
  return {units:{...J.shareUnits},price:S.fragmentPricePercent,add:S.fragmentPriceAdd??0,scale:S.relicBalance.scale,shape:normalShape(S.relicBalance),
    catalogue:Object.fromEntries(Object.entries(J.goods).map(([n,g])=>[n,[g.referencePrice,g.price]])),
    stats:J.statNames,levels:ranks.map(level=>({level,next:J.nextRelicUpgrade({level})})),farm:J.relicCost};
}
function capture(panelDir,extras,thresholds,study,compareRefit=false){
  const dir=study?path.resolve(repo,study.dir):input,extraFiles=new Set(extras.map(f=>path.resolve(f)));
  const training=fs.readdirSync(dir).filter(n=>/^(train-|dose-|mix-).*\.json$/.test(n)&&n!=="dose-final.json")
    .map(n=>path.join(dir,n)).filter(file=>!extraFiles.has(file));
  const extra=extras.map(captureSweep);
  if(study)extra.forEach((d,i)=>{d.name=portable(extras[i]).replace(/\.json$/,"");});
  return {version:study?2:1,...(study?{study,baseline:structuredClone(firstRound),...(compareRefit?{previousRound:structuredClone(refitRound)}:{})}:{}),
    targets:{mixed:.10,dose:.05},terms:terms(),boards:panel.boards.map(b=>({id:b.boardId,title:b.title,mode:b.modeName})),
    training:training.sort().map(captureSweep),extra,
    thresholds:thresholds??read(purchases.fileFor(dir)),dose:captureSweep(path.join(dir,"dose-final.json")),full:captureFull(panelDir)};
}
function validate(a){
  assert.ok(a.version===1||a.version===2);
  const study=a.version===2?a.study:defaults;
  if(a.version===2){
    assert.deepEqual(a.baseline,firstRound,"首轮归档摘录发生了变化");
    if(a.previousRound!==undefined)assert.deepEqual(a.previousRound,refitRound,"每件加价 35 碎片时的实测摘录发生了变化");
    assert.deepEqual(study,studyPaths(path.resolve(repo,study.dir),study.doseOffset,study.panelOffset,study.extras.map(p=>path.resolve(repo,p)),study.doseCount));
    assert.deepEqual(a.extra.map(d=>d.name),study.extras.map(f=>f.replace(/\.json$/,"")));
  }
  assert.deepEqual(a.targets,{mixed:.10,dose:.05});
  assert.deepEqual(a.terms.units,{jade:100,fragments:100,power:100});
  const t=a.terms;
  assert.ok((t.price>100 || t.add>0) && t.price>=100 && t.add>=0 && t.farm===40);
  assert.equal(t.levels.length,4);assert.deepEqual(t.levels.map(x=>x.level),ranks);
  assert.deepEqual(t.levels.map(x=>x.next?.cost??null),[1,1,1,null]);
  const items=Object.values(t.catalogue);
  assert.ok(items.length>=60 && items.every(([was,now])=>now===Math.round(was*t.price/100)+t.add&&now>was&&now<=500));
  validateShape(t.shape,t.scale);
  assert.ok(a.training.length+a.extra.length,"需要至少一组候选调参样本");
  const full=a.full,d=a.dose;
  assert.equal(d.signature,full.grid.signature,"两组独立复验须使用同一版战斗与采购规则");
  for(const x of [...a.training,...a.extra,d])validateSweep(x);
  assert.equal(full.config.seeds,160);assert.equal(full.config.offset,study.panelOffset);assert.equal(full.config.battleSeeds,2);
  assert.equal(d.mode,"dose");assert.equal(d.offset,study.doseOffset);assert.equal(d.count,study.doseCount??defaultDoseCount,"边际战斗行数与预注册的采购种子数量不符");
  purchases.validate(a.thresholds,d);
  assert.deepEqual([d.price,d.add,d.scale,d.shape],[t.price,t.add,t.scale,t.shape],"百点边际试验须使用正式价格与强度");
  const candidates=a.version===2?[...a.training,...a.extra]:a.training;
  assert.ok(candidates.every(x=>x.offset+x.count<=d.offset || x.offset>=d.offset+d.count),"候选样本与正式边际种子重叠");
  assert.ok([...candidates,d].every(x=>x.offset+x.count<=full.config.offset || x.offset>=full.config.offset+160),"候选或边际样本与正式面板种子重叠");
  assert.deepEqual(full.grid.units,t.units);assert.equal(full.grid.protocol,panel.version);
  assert.equal(full.grid.layout,panel.layoutSignature);
  const expected=panel.boards.flatMap(b=>[0,1].map(rep=>{
    const k=battleKey(panel,b,rep);return [k.boardId,rep,k.battleSeed,k.formationSeed];
  })).sort((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:x[1]-y[1]);
  assert.deepEqual(full.grid.cells,expected);assert.equal(full.rows.length,160);
  for(const [i,r] of full.rows.entries()){
    assert.equal(r.index,full.config.offset+i);assert.equal(r.seed,purchaseSeedAt(r.index));
    for(const k of arms){
      const p=r.builds[k], c=p.counts,grant=k==="power"?600:200;
      assert.ok(/^[01]{14}$/.test(p.wins)&&/^[a-f0-9]{64}$/.test(p.rosterHash));
      assert.ok(ranks.every((_,i)=>Number.isInteger(p.levels[i])&&p.levels[i]>=0));
      assert.equal(sum(p.levels),c.equippedRelics);
      assert.equal(grant-c.farms*t.farm,p.wallet.power);
      assert.equal(c.farms*2,c.relics);assert.equal(c.equippedRelics+c.salvaged,c.relics);
      assert.equal(c.farms+c.salvaged,c.crystalsSpent+c.crystalsLeft);
      assert.equal(c.crystalsSpent,c.upgradeActions);
      assert.equal(sum(p.levels.map((n,i)=>i*n)),c.upgradeActions);
    }
  }
}
// Board/dice outcomes within one inventory cannot be treated as fourteen independent purchases.
function clusterPair(rows,a,b){
  const deltas=rows.map(r=>mean([...r.builds[a].wins].map((x,i)=>Number(x)-Number(r.builds[b].wins[i]))));
  const diff=mean(deltas),se=Math.sqrt(sum(deltas.map(v=>(v-diff)**2))/(deltas.length*(deltas.length-1)));
  return {a,b,diff,ci:[diff-1.96*se,diff+1.96*se]};
}
function decision(delta,target,pairs){
  if(delta>target)return "点估计超出目标";
  if(pairs.every(p=>p.ci[0]>=-target&&p.ci[1]<=target))return "点估计达标，各对的区间也落在目标内";
  return "点估计达标，部分区间仍越过目标边界";
}
function priceRule(settings) {
  if(settings.price===100)return "每件加 "+settings.add+" 碎片";
  return "原价 × "+settings.price+"%（四舍五入）"+(settings.add?"，再加 "+settings.add+" 碎片":"");
}
function render(a){
  validate(a);
  const t=a.terms,full=a.full, rows=full.rows, dose=a.dose,n=dose.count;
  const sumBits=str=>[...str].reduce((s,x)=>s+Number(x),0);
  const wins=Object.fromEntries(arms.map(k=>[k,sum(rows.map(r=>sumBits(r.builds[k].wins)))]));
  const fN=rows.length*full.grid.cells.length, mGap=gap(arms.map(k=>wins[k]/fN));
  const mPairs=combinations.map(([x,y])=>clusterPair(rows,x,y));
  const ds=pairedSummaries(dose.rows,"dose"), dPairs=ds.pairs.filter(p=>p.a!=="base");
  const s=t.shape, weight=Object.entries(t.stats).map(([key,name])=>[name,s.weights[key]??1]);
  const itemPrices=Object.values(t.catalogue),bounds=i=>span([Math.min(...itemPrices.map(p=>p[i])),Math.max(...itemPrices.map(p=>p[i]))]);
  const real=(range)=>range.map(x=>Math.round(x*t.scale*10000)/10000);
  const max=upper(s,t.scale),refit=a.version===2;
  const lines=["# 100 星琼、100 宇宙碎片与 100 开拓力的战斗价值","","## 复验结论","",
    "在共同底金上加 100 单位，三种资源的胜率增量最大相差 **"+pp(ds.gap)+" 个百分点**。目标为 5 个百分点，"+decision(ds.gap,a.targets.dose,dPairs)+"。六份偏重预算的最大胜率差为 **"+pp(mGap)+" 个百分点**。目标为 10 个百分点，"+decision(mGap,a.targets.mixed,mPairs)+"。",
    "","下表的边际收益是同一开局多给 100 单位后比原队多赢的比例。另一列用十份总预算轮换 6/2/2，表示同一份额在集中购买时的表现。所有对局均使用正式战斗 AI。","",
    table(["资源","底金＋100 胜场 / 局数","边际胜率增量（百分点）","配对 95% 区间（百分点）","此资源六份胜场 / 局数"]),
    table(["---","---:","---:","---:","---:"])];
  for(const k of arms){
    const {diff,ci:reverse}=ds.pairs.find(p=>p.a==="base"&&p.b===k);
    lines.push(table([labels[k],result(ds.wins[k],n),signed(-diff),ci([-reverse[1],-reverse[0]]),result(wins[k],fN)]));
  }
  const gains=arms.map(k=>(ds.wins[k]-ds.wins.base)/n);
  if(refit){
    const ratios=gains.map(g=>gains[0]===0?null:g/gains[0]);
    if(ratios[0]===null)lines.push("","星琼的边际胜率增量为零，这批样本无法计算相对星琼的价值比。");
    else lines.push("","取星琼每百点的边际胜率增量为 1，星琼 / 宇宙碎片 / 开拓力的实测比值为 **"+
      ratios.map(x=>x.toFixed(2)).join(" / ")+"**。碎片与开拓力的点估计分别相当于星琼的 "+pct(ratios[1])+" 和 "+pct(ratios[2])+
      "。以上比值来自共同底金上的增量。配对区间检验采用胜率差的绝对百分点。");
    const b=a.baseline;
    lines.push("","### 与首轮百点实测对照","",
      "首轮归档来自提交 `"+b.commit+"`，样本 SHA-256 为 `"+b.archiveSha256+"`。原规则为"+priceRule(b)+"、15 级正项合计上界 "+b.maxPositive+
      "%。首轮边际和完整面板起点分别为 "+b.dose.offset+"、"+b.full.offset+"，本轮分别为 "+dose.offset+"、"+full.config.offset+"。下表各轮分别按自身配对种子计算增量。","",
      "| 资源 | 首轮边际增量（百分点） | 本轮边际增量（百分点） | 首轮六份胜率 | 本轮六份胜率 |","| --- | ---: | ---: | ---: | ---: |");
    arms.forEach((k,i)=>lines.push(table([labels[k],signed((b.dose.wins[k]-b.dose.wins.base)/b.dose.count),signed(gains[i]),
      pct(b.full.wins[k]/(b.full.seeds*b.full.cells)),pct(wins[k]/fN)])));
    if(a.previousRound){
      const prev=a.previousRound,priceWins=prev.dose.wins,panelN=prev.full.seeds*prev.full.cells;
      const priorGap=gap(arms.map(k=>priceWins[k]/prev.dose.count));
      lines.push("","### 每件加价 35 碎片时的独立实测","",
        "提交 `"+prev.commit+"` 的归档 SHA-256 为 `"+prev.archiveSha256+"`。共用底金时三种资源的边际增量最大相差 "+pp(priorGap)+
        " 个百分点，超过 5 个百分点的目标。追加 100 碎片只比共同底金多赢 "+(priceWins.fragments-priceWins.base)+" 局，因此后续比较了较小的商品涨幅。表中分别列出两轮的实测结果，跨轮变化还会受采购种子和其他规则的影响。","",
        "上一轮边际试验从 "+prev.dose.offset+" 号种子开始，共同底金赢 "+result(priceWins.base,prev.dose.count)+
        "。六份偏重试验从 "+prev.full.offset+" 号种子开始，每组 "+prev.full.seeds+" 套采购结果，各测 "+prev.full.cells+" 场。","",
        table(["资源","加价 35 时的底金＋100 胜场","加价 35 时的边际增量（百分点）","本轮边际增量（百分点）","加价 35 时的六份胜场","本轮六份胜场"]),
        table(["---","---:","---:","---:","---:","---:"]));
      arms.forEach((k,i)=>lines.push(table([labels[k],result(priceWins[k],prev.dose.count),signed((priceWins[k]-priceWins.base)/prev.dose.count),
        signed(gains[i]),result(prev.full.wins[k],panelN),result(wins[k],fN)])));
    }
  }else if(gains.every(x=>x>0)){
    lines.push("","按百点边际胜率增量归一化，令星琼为 1，星琼 / 宇宙碎片 / 开拓力的实测价值点估计为 **"+
      gains.map(g=>(g/gains[0]).toFixed(2)).join(" / ")+"**。该比例只适用于这组采购预算，区间判断以配对胜率差为准。");
  }
  lines.push("","共同底金赢 "+result(ds.wins.base,n)+"。三种底金各自从 200～359 的 160 个整数等频取值，以不同排列轮换，覆盖跃迁 160 和刷取 40 的整次门槛。每个采购种子生成共同底金、加星琼、加碎片、加开拓力四种队伍，它们面对同一战场、敌方编制及骰运。共 "+int(n*4)+" 条战斗结果。","",
    "| 前项减后项 | 追加 100 的胜率差（百分点） | 配对 95% 区间 | 六份胜率差（百分点） | 配对 95% 区间 |",
    "| --- | ---: | ---: | ---: | ---: |");
  for(const [a,b] of combinations){
    const direct=dPairs.find(p=>p.a===a&&p.b===b),mix=mPairs.find(p=>p.a===a&&p.b===b);
    lines.push(table([labels[a]+" − "+labels[b],signed(direct.diff),ci(direct.ci),signed(mix.diff),ci(mix.ci)]));
  }
  lines.push("","上述区间为双侧 95% 的配对正态近似，各对分别计算。边际试验在七图各两个复本内分层，完整面板则先按采购种子平均其 14 场胜负差，再估计种子间标准误。区间反映这套固定关卡和买手的采购波动。");
  const purchaseStats=purchases.summarize(a.thresholds,dose), {means,bucket}=purchaseStats;
  lines.push("","## 100 单位实际跨过了哪些购买门槛","","按同一批 "+int(n)+" 个采购种子重新执行正式购买流程，将账本和既有战果逐行配对。下表为每个开局的平均购买结果。","",
    "| 购买资金 | 跃迁次数 | 新招角色数 | 商品件数（含祝福层） | 刷取次数 | 遗器升档次数 |","| --- | ---: | ---: | ---: | ---: | ---: |");
  for(const [k,m] of Object.entries(means))lines.push(table([k==="base"?labels[k]:"底金＋100 "+labels[k],...m.map(x=>x.toFixed(2))]));
  lines.push("","追加 100 星琼使 "+int(bucket.warp.n)+" 局多抽一次，其中 "+int(bucket.recruit.n)+" 局多招到一名角色。追加 100 碎片使 "+int(bucket.more.n)+" 局买到更多件商品，"+int(bucket.changed.n)+" 局改变了购物篮但总件数没有增加，"+int(bucket.same.n)+" 局的商品和层数完全相同。追加 100 开拓力后，多刷两次与三次的开局分别有 "+int(bucket.farm2.n)+"、"+int(bucket.farm3.n)+" 个，合计多升档 "+int(bucket.farm2.extraUpgrades+bucket.farm3.extraUpgrades)+" 次，平均每局 "+(means.power[4]-means.base[4]).toFixed(2)+" 次。","",
    "| 按追加资源后的真实采购变化分组 | 配对开局 | 同组底金胜场 / 局数 | 追加资源后胜场 / 局数 | 胜率增量（百分点） |",
    "| --- | ---: | ---: | ---: | ---: |");
  for(const [key,title] of [["recruit","星琼 · 多招到角色"],["noRecruit","星琼 · 未多招到角色"],["more","碎片 · 件数增加"],["noMore","碎片 · 件数未增加（合计）"],["changed","其中 · 更换购物篮"],["same","其中 · 商品与层数相同"],["farm2","开拓力 · 多刷两次"],["farm3","开拓力 · 多刷三次"]]){
    const x=bucket[key];
    lines.push(table([title,int(x.n),x.n?result(x.base,x.n):"—",x.n?result(x.treated,x.n):"—",x.n?signed((x.treated-x.base)/x.n):"—"]));
  }
  lines.push("","「未多招到角色」包含没有额外跃迁和额外跃迁获得光锥或重复角色的开局。碎片按商品名称与数量比较，重复祝福的每层计一件，同一购物篮不区分购买顺序。两次刷取多产四件遗器和两个晶块，三次多产六件和三个晶块；额外分解还会影响升档次数。样本按实际购买结果分组，招募或购物篮的变化也可能联动其他随机结果，组内胜率差包含整套采购变化的影响。");
  lines.push("","## 商店与遗器参数","",
    "每份为星琼、宇宙碎片或开拓力 100。"+itemPrices.length+" 件碎片商品统一按「"+priceRule(t)+"」计价，价格由 "+bounds(0)+" 变为 "+bounds(1)+" 碎片，其中 "+itemPrices.filter(([,v])=>v>=100&&v<=200).length+" 件落在 100～200 碎片。付费刷新仍从 10 开始，连刷最高 100。星琼跃迁一次花 160。",
    "","40 开拓力刷取两件 1 级遗器和一个遗失晶块。分解任意等级的一件遗器得一个晶块。1→6→11→15 每段花一个晶块，升至 15 级共花三个。等级经过 3/6/9/12/15 时各添一条正向属性，可重复命中同一属性。","",
    "| 新遗器词条 | 单条数值（百分比） |","| --- | ---: |",table(["基础正属性",span(real(s.positive))]),
    table(["基础负属性的减幅",span(real(s.negative))]),...(refit?stages(s).map((range,i)=>table([levelRolls[i]+" 级追加正属性",span(real(range))])):[table(["每条追加正属性",span(real(s.bonus))])]),
    table(["15 级全部正属性合计上界",Number(max.toFixed(4))+"%"]),"",
    "旧紫色遗器的正属性为 14%～20%，旧金色为 26%～36%。即使 15 级五条追加属性全命中同一属性并取上限，全部正项之和仍低于旧紫色的最低值。负属性从基础正属性之外的项目均匀抽取。","",
    ...(refit?["每次强化追加词条有 "+(s.repeatMain??0)+"% 的额外概率直接沿用该遗器的基础正属性。其余机会按属性权重抽取，仍可抽中基础正属性。",""]:[]),
    (refit?"基础正项及未直接沿用时的抽取权重为 ":"基础正项和每次追加正项的抽取权重为 ")+weight.map(([name,v])=>name+" "+v).join("、")+"，总权重 "+sum(weight.map(x=>x[1]))+"。同部位最多穿一件，各部位独立，无套装效果。","",
    "## 七种目标的独立验证","","每组用 "+rows.length+" 个采购种子，每个采购结果打完七图各两个复本。每组 "+int(fN)+" 场，三组合计 "+int(3*fN)+" 场，三组分别发 600/200/200、200/600/200、200/200/600。","",
    table(["目标 / 布局",...arms.map(k=>labels[k]+"六份")]),table(["---","---:","---:","---:"]));
  for(const board of a.boards){
    const indices=full.grid.cells.map((x,i)=>x[0]===board.id?i:null).filter(i=>i!==null);
    lines.push(table([board.mode+" / "+board.id,...arms.map(k=>result(sum(rows.map(r=>sum(indices.map(i=>Number(r.builds[k].wins[i]))))),rows.length*indices.length))]));
  }
  const strategy=refit&&s.stages?"升档时根据各档属性区间、沿用主属性的概率及角色当前装备，估计每个晶块的收益。晶块足以升满时还会比较升满的平均收益。":
    "升档时先看每晶块能新增几条正属性，收益相同时优先强化对已穿戴成员当前属性贡献较大的遗器。";
  lines.push("","## 买手实际用掉了多少资源","","表内数值为每个采购种子的平均数。晶块可以来自刷取或分解。"+strategy,"",
    "| 六份给谁 | 星琼 / 碎片 / 开拓力实花 | 跃迁 / 商品 | 刷取 / 产出遗器 | 分解 / 穿戴 | 升档 / 剩余晶块 | 穿戴件数按 1 / 6 / 11 / 15 级 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for(const k of arms){
    const builds=rows.map(r=>r.builds[k]),fmt=arr=>arr.map(x=>x.toFixed(2)).join(" / ");
    const avg=field=>mean(builds.map(p=>p.counts[field]));
    lines.push(table([labels[k],fmt(arms.map(coin=>mean(builds.map(p=>(coin===k?600:200)-p.wallet[coin])))),
      fmt([avg("warps"),avg("goods")]),fmt([avg("farms"),avg("relics")]),fmt([avg("salvaged"),avg("equippedRelics")]),
      fmt([avg("upgradeActions"),avg("crystalsLeft")]),fmt(ranks.map((_,i)=>mean(builds.map(p=>p.levels[i]))))]));
  }
  lines.push("","三种预算使用同一采购策略。买手使用公开的货架、战技点收支、战斗触发与基础属性估计收益。不会预看未来词条，战场和骰运也不参与买什么的决定。采购发生一次，隔离各局的胜负或剩余钱包，不将后续奖励滚入本轮。","",
    ...(refit?["所有采购都从初始三人、空库存开始。买手按余额从当前货架选购，三件都超出余额就停止购买，不主动付费刷新。组间胜率涵盖这种策略下新招角色和装备联动后的整套购买结果。各组共用起始种子，跃迁或购物次数的变化也会改变后续共用随机序列产生的掉落。六人阵容及装备均已成形时的百点价值仍需单独实测。",""]:[]),
    "## 调参记录","","训练扫描每个种子只分配一个战场，连续 14 个种子覆盖全部七图双复本。候选可能共用起点但样本数不同。表中先列全样本跨度，再列相同测量方式、相同起点下所有候选共有的前段种子跨度，便于核对小差异。跨度取三组胜率中最高减最低。对边际试验，三组均减去同一底金，增量的跨度与绝对胜率跨度相同。","",
    "| 候选 | 测量 | 采购种子（起点 / 个数） | 碎片涨价规则（100～200 的件数） | 1 级正项上限 / 15 级正项总上限 | 星琼 / 碎片 / 开拓力胜率 | 全集 / 共同种子前段跨度（百分点） |","| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  function scan(d,group=a.training){
    const common=Math.min(...group.filter(x=>x.mode===d.mode&&x.offset===d.offset).map(x=>x.count));
    const prefix=pairedSummaries(d.rows.slice(0,common),d.mode);
    const q=pairedSummaries(d.rows,d.mode), v=d.shape;
    return table([d.name,d.mode==="mix"?"6/2/2":"追加100",d.offset+" / "+d.count,priceRule(d)+"（"+Object.values(t.catalogue).filter(([old])=>{const v=Math.round(old*d.price/100)+d.add;return v>=100&&v<=200;}).length+"）",
      span([ticks(v.positive[1],d.scale)/10000,upper(v,d.scale)]).replace("～"," / "),
      arms.map(k=>pct(q.wins[k]/d.count)).join(" / "),pp(q.gap)+" / "+pp(prefix.gap)+"（前 "+common+"）"]);
  }
  lines.push(...a.training.map(d=>scan(d)));
  if(refit){
    const chosen=a.training.filter(d=>d.mode==="dose"&&d.price===t.price&&d.add===t.add&&d.scale===t.scale&&
      JSON.stringify(d.shape)===JSON.stringify(t.shape));
    if(chosen.length){
      lines.push("","正式采用的参数在各批训练开局中产生以下收益。各批保留独立的底金胜场，选参阶段的数据单列，首页结果使用另外两段种子。","",
        table(["训练采购起点","配对开局","星琼多 100","碎片多 100","开拓力多 100"]),
        table(["---:","---:","---:","---:","---:"]));
      for(const d of chosen){
        const {wins}=pairedSummaries(d.rows,d.mode);
        lines.push(table([d.offset,int(d.count),...arms.map(k=>signed((wins[k]-wins.base)/d.count)+" 个百分点")]));
      }
    }
  }
  if(a.extra.length)lines.push("","追加试验单列。起点或种子区段有交集的样本保留配对关系，未与独立边际或完整面板合并计算。","","| 样本 | 测量 | 采购种子 | 涨价规则 | 正项上限 | 三组胜率 | 跨度 |","| --- | --- | ---: | ---: | ---: | ---: | ---: |",...a.extra.map(d=>scan(d,a.extra)));
  if(refit){
    lines.push("","候选遗器强度如下。表内数值为应用倍率后的百分比，每一档只新增一条词条。「直接沿用」指独立强制沿用主属性的概率。","",
      table(["候选","1 级主正项",...levelRolls.map(n=>n+" 级追加"),"直接沿用","15 级正项上界"]),table(["---",...Array(8).fill("---:")]));
    for(const d of [...a.training,...a.extra]){
      const range=r=>span(r.map(x=>ticks(x,d.scale)/10000));
      lines.push(table([d.name,range(d.shape.positive),...stages(d.shape).map(range),(d.shape.repeatMain??0)+"%",upper(d.shape,d.scale)+"%"]));
    }
  }
  lines.push("","选取正式参数时同时考察百点追加带来的胜率增量、六份预算的表现和满级遗器上界。独立复验使用与训练不重叠的采购种子。钱包余额、随机货架、成型阵容、整数刷取门槛和关卡目标都会影响测出的价值。","",
    "## 复验","","在仓库根目录使用 Node.js "+full.runtime.node+"，以以下命令取得正式规则的独立样本并核验归档。","",
    ...(refit?reproduction(a):[
    "```sh","node tests/hundred-value.cjs --mode=dose --offset=224000 --count=2240 --workers=24 --out=dist/hundred/dose-final.json",
    "node tests/resource-check.cjs --seeds=160 --offset=280000 --battle-seeds=2 --workers=24 --out=dist/hundred/final-panel",
    "node tests/hundred-thresholds.cjs","node tests/hundred-report.cjs --check-runs","```","",
    "训练文件、独立边际文件和完整面板的原始输入位于本地 dist/hundred 时，运行 `node tests/hundred-report.cjs` 重新生成两份文档。归档保存所有候选与边际逐局胜负、边际种子在四种资金下的采购门槛明细，以及完整面板每个采购种子的三组 14 位胜负、实际消费和升档计数。前两条命令重新计算战果，第三条重建百点门槛采购明细，最后一条核对复算战果和正式归档。仅从随仓归档逐局核查参数、收支、摘要与本报告时，可运行 `node tests/hundred-report.cjs --verify`。"]),"",
    "[紧凑逐局样本](百点资源样本.json) · [边际采样程序](../../tests/hundred-value.cjs) · [七图采购与战斗程序](../../tests/resource-panel-run.cjs)");
  return lines.join("\n")+"\n";
}
function reproduction(a){
  const {dir,doseOffset,panelOffset,extras}=a.study,t=a.terms;
  const sh=value=>/^[A-Za-z0-9_./-]+$/.test(value)?value:"'"+value.replaceAll("'","'\"'\"'")+"'";
  const shapeFile=dir+"/formal-shape.json",studyArgs=" --dir="+sh(dir)+" --dose-offset="+doseOffset+" --panel-offset="+panelOffset+
    (a.study.doseCount===undefined?"":" --dose-count="+a.study.doseCount)+(a.previousRound?" --compare-refit":"");
  const doseArgs=" --offset="+doseOffset+" --count="+a.dose.count;
  const dataPath="./完整游戏设计/体验/百点资源样本.json";
  const js='const fs=require("node:fs"),s=require('+JSON.stringify(dataPath)+').terms.shape;fs.mkdirSync('+JSON.stringify(dir)+
    ',{recursive:true});fs.writeFileSync('+JSON.stringify(shapeFile)+',JSON.stringify(s));console.log({stages:s.stages??Array(5).fill(s.bonus),repeatMain:s.repeatMain??0})';
  return ["```sh","node -e "+sh(js),
    "node tests/hundred-value.cjs --mode=dose"+doseArgs+" --workers=24 --price="+t.price+" --add="+t.add+" --scale="+t.scale+
      " --shape="+sh(shapeFile)+" --out="+sh(dir+"/dose-final.json"),
    "node tests/resource-check.cjs --seeds="+a.full.config.seeds+" --offset="+panelOffset+" --battle-seeds="+a.full.config.battleSeeds+" --workers=24 --out="+sh(dir+"/final-panel"),
    "node tests/hundred-thresholds.cjs --dir="+sh(dir)+doseArgs,
    "node tests/hundred-report.cjs --check-runs"+studyArgs,"```","",
    "第一条命令从随仓样本导出正式词条范围、五档强化区间、权重及直接沿用主属性的概率。随后重跑边际战斗和七图面板，按本轮起点重建该目录的采购账本，最后逐局比对。","",
    "备齐本轮训练文件和下列追加样本后，可重新归档并生成报告。只从仓内归档核对收支与胜负时，运行 `node tests/hundred-report.cjs --verify`。","",
    "```sh","node tests/hundred-report.cjs"+studyArgs+extras.map(f=>" --extra="+sh(f)).join(""),"```"];
}
async function main(){
  const {values}=parseArgs({options:{verify:{type:"boolean"},"check-runs":{type:"boolean"},panel:{type:"string"},extra:{type:"string",multiple:true},
    dir:{type:"string"},"dose-offset":{type:"string"},"panel-offset":{type:"string"},"dose-count":{type:"string"},"compare-refit":{type:"boolean"}}});
  const checking=values.verify||values["check-runs"], archived=checking?read(archivePath):null;
  const previous=archived?.study??defaults;
  const dir=path.resolve(values.dir??path.resolve(repo,previous.dir)),panelDir=values.panel??path.join(dir,"final-panel");
  const doseOffset=Number(values["dose-offset"]??previous.doseOffset),panelOffset=Number(values["panel-offset"]??previous.panelOffset);
  const extras=(values.extra??[]).map(file=>fs.existsSync(file)?path.resolve(file):path.resolve(dir,file));
  const doseCount=values["dose-count"]===undefined?previous.doseCount:Number(values["dose-count"]);
  const study=studyPaths(dir,doseOffset,panelOffset,extras,doseCount);
  const explicit=["dir","dose-offset","panel-offset","dose-count","compare-refit"].some(k=>values[k]!==undefined);
  if(checking){
    assert.equal(doseOffset,previous.doseOffset,"边际复验起点与归档不符");
    assert.equal(panelOffset,previous.panelOffset,"七图复验起点与归档不符");
    assert.equal(doseCount??defaultDoseCount,previous.doseCount??defaultDoseCount,"边际复验规模与归档不符");
    if(values["compare-refit"])assert.ok(archived.previousRound,"归档未包含加价 35 碎片时的独立实测");
  }
  const newStudy=explicit||S.relicBalance.stages!==undefined||S.relicBalance.repeatMain!==undefined;
  const thresholdOptions={dir,offset:doseOffset,count:doseCount??defaultDoseCount};
  if(!checking){
    const doseFile=read(path.join(dir,"dose-final.json"));
    assert.deepEqual([doseFile.mode,doseFile.offset,doseFile.count],["dose",doseOffset,thresholdOptions.count],"正式边际样本与指定起点或规模不符");
  }
  const a=archived??capture(panelDir,extras,await purchases.readOrRun(4,thresholdOptions),newStudy?study:null,values["compare-refit"]);
  // Offline archival verification remains valid after game prices change. Live replays must match.
  if(values["check-runs"])assert.deepEqual(a.terms,terms(),"当前游戏参数与百点归档不符");
  const md=render(a);
  if(values["check-runs"]){
    assert.deepEqual((await purchases.readOrRun(4,thresholdOptions)).rows,a.thresholds.rows,"采购门槛逐局复算");
    const d=captureSweep(path.join(dir,"dose-final.json")), full=captureFull(panelDir);
    for(const key of ["offset","count","rows","price","scale","shape","add"])assert.deepEqual(d[key],a.dose[key],"边际复算 "+key);
    assert.deepEqual(full.grid.cells,a.full.grid.cells);assert.deepEqual(full.rows,a.full.rows,"七图逐战与采购复算");
  }
  if(checking)assert.equal(fs.readFileSync(reportPath,"utf8").replaceAll("\r\n","\n"),md,"报告与逐局记录不一致");
  else {write(archivePath,JSON.stringify(a)+"\n");write(reportPath,md);}
  console.log("已核验 "+a.training.length+" 套训练样本、"+a.extra.length+" 套追加样本、"+a.dose.rows.length+" 个边际采购种子和 "+a.full.rows.length+" 套三组完整面板。");
}
module.exports={capture,validate,render,clusterPair};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
