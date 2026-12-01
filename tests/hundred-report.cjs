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
const input=path.join(__dirname,"../dist/hundred"), read=file=>JSON.parse(fs.readFileSync(file,"utf8"));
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
function normalShape(s){return {positive:s.positive,negative:s.negative,bonus:s.bonus,weights:s.weights??{}};}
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
  assert.equal(d.rows.length,d.count);assert.ok(d.count>=2*blockSize && d.count%blockSize===0 && d.offset%blockSize===0);
  for(const [i,row] of d.rows.entries()){
    const {key}=assignment(i+d.offset);
    assert.deepEqual(row.slice(0,2),[key.boardId,key.replicate]);
    assert.equal(row.length,d.mode==="mix"?5:6);
    assert.ok(row.slice(2).every(x=>x===0||x===1));
  }
  assert.ok(d.scale>0 && d.price>=100 && d.add>=0 && (d.price>100 || d.add>0) && /^[0-9a-f]{64}$/.test(d.signature) && /^[0-9a-f]{64}$/.test(d.runKey));
  for(const k of ["positive","negative","bonus"]){
    assert.ok(d.shape[k].length===2 && d.shape[k][0]>0 && d.shape[k][1]>=d.shape[k][0]);
  }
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
function capture(panelDir,extras,thresholds=read(purchases.file)){
  const extraFiles=new Set(extras.map(f=>path.resolve(f)));
  const baseline=fs.readdirSync(input).filter(n=>/^(train-|dose-).*\.json$/.test(n) && n!=="dose-final.json")
    .map(n=>path.join(input,n)).filter(file=>!extraFiles.has(file));
  return {version:1,targets:{mixed:.10,dose:.05},terms:terms(),boards:panel.boards.map(b=>({id:b.boardId,title:b.title,mode:b.modeName})),
    training:baseline.sort().map(captureSweep),extra:extras.map(captureSweep),
    thresholds,dose:captureSweep(path.join(input,"dose-final.json")),full:captureFull(panelDir)};
}
function validate(a){
  assert.equal(a.version,1);
  assert.deepEqual(a.targets,{mixed:.10,dose:.05});
  assert.deepEqual(a.terms.units,{jade:100,fragments:100,power:100});
  const t=a.terms;
  assert.ok((t.price>100 || t.add>0) && t.price>=100 && t.add>=0 && t.farm===40);
  assert.equal(t.levels.length,4);assert.deepEqual(t.levels.map(x=>x.level),ranks);
  assert.deepEqual(t.levels.map(x=>x.next?.cost??null),[1,1,1,null]);
  const items=Object.values(t.catalogue);
  assert.ok(items.length>=60 && items.every(([was,now])=>now===Math.round(was*t.price/100)+t.add&&now>was&&now<=500));
  assert.ok((t.shape.positive[1]+5*t.shape.bonus[1])*t.scale<14);
  assert.ok(a.training.length);
  const full=a.full,d=a.dose;
  assert.equal(d.signature,full.grid.signature,"两组独立复验须使用同一版战斗与采购规则");
  for(const x of [...a.training,...a.extra,d])validateSweep(x);
  assert.equal(full.config.seeds,160);assert.equal(full.config.offset,280000);assert.equal(full.config.battleSeeds,2);
  assert.equal(d.mode,"dose");assert.equal(d.offset,224000);assert.equal(d.count,2240);
  purchases.validate(a.thresholds,d);
  assert.deepEqual([d.price,d.add,d.scale,d.shape],[t.price,t.add,t.scale,t.shape],"百点边际试验须使用正式价格与强度");
  assert.ok(a.training.every(x=>x.offset+x.count<=d.offset || x.offset>=d.offset+d.count));
  assert.ok([...a.training,d].every(x=>x.offset+x.count<=full.config.offset || x.offset>=full.config.offset+160));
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
  const max=real(s.positive)[1]+5*real(s.bonus)[1];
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
  if(gains.every(x=>x>0)){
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
    table(["基础负属性的减幅",span(real(s.negative))]),table(["每条追加正属性",span(real(s.bonus))]),
    table(["15 级全部正属性合计上界",Number(max.toFixed(4))+"%"]),"",
    "旧紫色遗器的正属性为 14%～20%，旧金色为 26%～36%。即使 15 级五条追加属性全命中同一属性并取上限，全部正项之和仍低于旧紫色的最低值。负属性从基础正属性之外的项目均匀抽取。","",
    "基础正项和每次追加正项的抽取权重为 "+weight.map(([name,v])=>name+" "+v).join("、")+"，总权重 "+sum(weight.map(x=>x[1]))+"。同部位最多穿一件，各部位独立，无套装效果。","",
    "## 七种目标的独立验证","","每组用 "+rows.length+" 个采购种子，每个采购结果打完七图各两个复本。每组 "+int(fN)+" 场，三组合计 "+int(3*fN)+" 场，三组分别发 600/200/200、200/600/200、200/200/600。","",
    table(["目标 / 布局",...arms.map(k=>labels[k]+"六份")]),table(["---","---:","---:","---:"]));
  for(const board of a.boards){
    const indices=full.grid.cells.map((x,i)=>x[0]===board.id?i:null).filter(i=>i!==null);
    lines.push(table([board.mode+" / "+board.id,...arms.map(k=>result(sum(rows.map(r=>sum(indices.map(i=>Number(r.builds[k].wins[i]))))),rows.length*indices.length))]));
  }
  lines.push("","## 买手实际用掉了多少资源","","表内数值为每个采购种子的平均数。晶块可以来自刷取或分解。升档时先看每晶块能新增几条正属性，收益相同时优先强化对已穿戴成员当前属性贡献较大的遗器。","",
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
    "## 调参记录","","训练扫描每个种子只分配一个战场，连续 14 个种子覆盖全部七图双复本。候选可能共用起点但样本数不同。表中先列全样本跨度，再列相同测量方式、相同起点下所有候选共有的前段种子跨度，便于核对小差异。跨度取三组胜率中最高减最低。对边际试验，三组均减去同一底金，增量的跨度与绝对胜率跨度相同。","",
    "| 候选 | 测量 | 采购种子（起点 / 个数） | 碎片涨价规则（100～200 的件数） | 1 级正项上限 / 15 级正项总上限 | 星琼 / 碎片 / 开拓力胜率 | 全集 / 共同种子前段跨度（百分点） |","| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  function scan(d,group=a.training){
    const common=Math.min(...group.filter(x=>x.mode===d.mode&&x.offset===d.offset).map(x=>x.count));
    const prefix=pairedSummaries(d.rows.slice(0,common),d.mode);
    const q=pairedSummaries(d.rows,d.mode), v=d.shape;
    return table([d.name,d.mode==="mix"?"6/2/2":"追加100",d.offset+" / "+d.count,priceRule(d)+"（"+Object.values(t.catalogue).filter(([old])=>{const v=Math.round(old*d.price/100)+d.add;return v>=100&&v<=200;}).length+"）",
      span([v.positive[1]*d.scale,(v.positive[1]+5*v.bonus[1])*d.scale]).replace("～"," / "),
      arms.map(k=>pct(q.wins[k]/d.count)).join(" / "),pp(q.gap)+" / "+pp(prefix.gap)+"（前 "+common+"）"]);
  }
  lines.push(...a.training.map(d=>scan(d)));
  if(a.extra.length)lines.push("","追加试验单列。起点或种子区段有交集的样本保留配对关系，未与独立边际或完整面板合并计算。","","| 样本 | 测量 | 采购种子 | 涨价规则 | 正项上限 | 三组胜率 | 跨度 |","| --- | --- | ---: | ---: | ---: | ---: | ---: |",...a.extra.map(d=>scan(d,a.extra)));
  lines.push("","选取正式参数时同时考察百点追加带来的胜率增量、六份预算的表现和满级遗器上界。独立复验使用与训练不重叠的采购种子。钱包余额、随机货架、成型阵容、整数刷取门槛和关卡目标都会影响测出的价值。","",
    "## 复验","","在仓库根目录使用 Node.js "+full.runtime.node+"，以以下命令取得正式规则的独立样本并核验归档。","",
    "```sh","node tests/hundred-value.cjs --mode=dose --offset=224000 --count=2240 --workers=24 --out=dist/hundred/dose-final.json",
    "node tests/resource-check.cjs --seeds=160 --offset=280000 --battle-seeds=2 --workers=24 --out=dist/hundred/final-panel",
    "node tests/hundred-thresholds.cjs","node tests/hundred-report.cjs --check-runs","```","",
    "训练文件、独立边际文件和完整面板的原始输入位于本地 dist/hundred 时，运行 `node tests/hundred-report.cjs` 重新生成两份文档。归档保存所有候选与边际逐局胜负、边际种子在四种资金下的采购门槛明细，以及完整面板每个采购种子的三组 14 位胜负、实际消费和升档计数。前两条命令重新计算战果，第三条重建百点门槛采购明细，最后一条核对复算战果和正式归档。仅从随仓归档逐局核查参数、收支、摘要与本报告时，可运行 `node tests/hundred-report.cjs --verify`。","",
    "[紧凑逐局样本](百点资源样本.json) · [边际采样程序](../../tests/hundred-value.cjs) · [七图采购与战斗程序](../../tests/resource-panel-run.cjs)");
  return lines.join("\n")+"\n";
}
async function main(){
  const {values}=parseArgs({options:{verify:{type:"boolean"},"check-runs":{type:"boolean"},panel:{type:"string"},extra:{type:"string",multiple:true}}});
  const checking=values.verify||values["check-runs"], panelDir=values.panel??path.join(input,"final-panel");
  const a=checking?read(archivePath):capture(panelDir,values.extra??[],await purchases.readOrRun());
  assert.deepEqual(a.terms,terms(),"当前游戏参数与百点归档不符");
  const md=render(a);
  if(values["check-runs"]){
    assert.deepEqual((await purchases.readOrRun()).rows,a.thresholds.rows,"采购门槛逐局复算");
    const d=captureSweep(path.join(input,"dose-final.json")), full=captureFull(panelDir);
    for(const key of ["offset","count","rows","price","scale","shape","add"])assert.deepEqual(d[key],a.dose[key],"边际复算 "+key);
    assert.deepEqual(full.grid.cells,a.full.grid.cells);assert.deepEqual(full.rows,a.full.rows,"七图逐战与采购复算");
  }
  if(checking)assert.equal(fs.readFileSync(reportPath,"utf8").replaceAll("\r\n","\n"),md,"报告与逐局记录不一致");
  else {write(archivePath,JSON.stringify(a)+"\n");write(reportPath,md);}
  console.log("已核验 "+a.training.length+" 套训练样本、"+a.dose.rows.length+" 个边际采购种子和 "+a.full.rows.length+" 套三组完整面板。");
}
module.exports={capture,validate,render,clusterPair};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
