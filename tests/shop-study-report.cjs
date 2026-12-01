"use strict";

const target = .15;
const lowSample = 20;
const integer = value => value.toLocaleString("en-US");
const percent = value => Number.isFinite(value) ? (100*value).toFixed(1)+"%" : "—";
const points = value => Number.isFinite(value) ? (100*value).toFixed(1) : "—";
const signed = value => (value>0?"+":"")+points(value);
const result = ({n,w}) => n ? integer(w)+"/"+integer(n)+"（"+percent(w/n)+"）" : "0 局";
const row = cells => "| "+cells.join(" | ")+" |";
const count = (names, predicate) => names.filter(predicate).length;

function facePurchases(verification) {
  const before=verification.before.natural, after=verification.after.natural;
  const names=["叠影透镜","博士之袍"], ids=names.map(name=>before.names.indexOf(name));
  if (ids.includes(-1)) return "";
  const groups=Array.from({length:4},()=>({n:0,old:0,now:0}));
  const bought=basket=>ids.some(id=>basket.includes(id));
  before.rows.forEach((old,i)=>{
    const now=after.rows[i], group=groups[2*Number(bought(old[3]))+Number(bought(now[3]))];
    group.n++; group.old+=old[2]; group.now+=now[2];
  });
  const [never,started,stopped,both]=groups;
  const change=started.now-started.old, total=groups.reduce((sum,g)=>sum+g.now-g.old,0);
  const verb=delta=>delta<0?"少":"多";
  const contribution=change && Math.sign(change)===Math.sign(total) && Math.abs(change)<=Math.abs(total)
    ? "，占全部净"+verb(total)+"的 "+Math.abs(total)+" 胜中的 "+Math.abs(change)+" 胜" : "";
  const record=g=>integer(g.old)+" → "+integer(g.now)+" 胜";
  return "逐一配对追踪「叠影透镜」和「博士之袍」两件改面奇物。有 "+integer(started.n)+
    " 个开局原价两件都没买，调价后买到至少一件，这组为 "+record(started)+contribution+
    "。前后两次都没买到的 "+integer(never.n)+" 局为 "+record(never)+"，两次都买到至少一件的 "+integer(both.n)+" 局为 "+
    record(both)+"，只在原价买到的 "+integer(stopped.n)+" 局为 "+record(stopped)+
    "。同一购物篮中的其他商品也会改变，分组差值包含整套采购变化的影响。";
}

function lensSection(lens) {
  const {item,prices,count,summary:{active,control,paired}} = lens;
  const lines = ["","## "+item+"的改面怎样影响战技点","",
    "另取 "+count+" 对独立采购开局，以初价 "+prices[item]+" 碎片首购「"+item+"」，然后花完能用的预算。每对复制相同的已付款阵容，在同一战场和骰运下各打一局。两边都保留战技强度 +10%，唯一的规则差异是是否将全队最后一个普攻面改为战技面。这 "+2*count+" 场单列，用于诊断初价商品的表现。",
    "",
    row(["透镜改面","每局普攻","每局成功战技","每局因缺战技点未发动","未发动 / 战技面尝试","胜场 / 局数"]),
    row(["---","---:","---:","---:","---:","---:"])];
  for (const [name,arm] of [["开启",active],["关闭",control]]) {
    const p=arm.perGame;
    lines.push(row([name,p.basic.toFixed(2),p.skill.toFixed(2),p.blocked.toFixed(2),
      arm.counts.blocked+"/"+arm.skillAttempts+"（"+percent(arm.blockedFraction)+"）",result({w:arm.wins,n:arm.games})]));
  }
  lines.push("","战技面尝试包含成功施放和因战技点不足未发动两种结果。按玩家方队员在正式战斗中的实际事件计数，主动出手和被动翻面均计入。每局动作均值也受战斗持续时间影响。[事件统计脚本](../../tests/shop-lens-check.cjs)",
    "",
    "普攻为全队补 1 点战技点，成功战技消耗 1 点。两种设置都赢 "+paired.bothWon+" 对，都输 "+paired.bothLost+" 对。只有改面开启时获胜 "+paired.onlyActiveWon+" 对，只有关闭时获胜 "+paired.onlyControlWon+
      " 对。开启改面后，战技因缺点未发动的比例变化 "+signed(active.blockedFraction-control.blockedFraction)+" 个百分点，胜率变化 "+
      signed(active.wins/active.games-control.wins/control.games)+" 个百分点。");
  return lines;
}

function render(data, spread, score) {
  const {names,catalog,grant,panel,candidates,comparisons:{before,after},paired,randomShelf,profiles} = data;
  const changed = names.filter(name => before.prices[name]!==after.prices[name]);
  const rates = name => after.items[name].forced;
  const order = names.slice().sort((a,b) => rates(b).w/rates(b).n-rates(a).w/rates(a).n);
  const oldGap = before.summary.forcedGap, newGap = after.summary.forcedGap;
  const threshold = newGap<=target ? (oldGap<=target ? "两套价格都满足本轮设定的 15 个百分点目标" : "达到本轮设定的 15 个百分点目标") :
    (oldGap<=target ? "调后超过本轮设定的 15 个百分点目标" : "仍高于本轮设定的 15 个百分点目标");
  const movement = newGap===oldGap ? "保持在 "+points(newGap) :
    "从 "+points(oldGap)+(newGap<oldGap ? " 降至 " : " 升至 ")+points(newGap);
  const gapEvidence = !changed.length ? "本轮沿用初始价格。" : paired.gap[1]<0 ? "区间支持跨度收窄。" : paired.gap[0]>0 ? "区间支持跨度扩大。" :
    "区间涵盖零，换一批采购种子后，差异的方向仍有不确定性。";
  const unsupported = names.filter(name=>after.items[name].natural.n<lowSample)
    .sort((a,b)=>after.items[a].natural.n-after.items[b].natural.n);
  const absent = unsupported.filter(name => !after.items[name].natural.n);
  const prices = Object.values(after.prices);
  const shelfRates = sample => Object.values(sample.items).filter(item=>item.n>=lowSample).map(item=>item.w/item.n);
  const shelfBefore = shelfRates(randomShelf.before), shelfAfter = shelfRates(randomShelf.after);
  const shelfGapBefore = spread(shelfBefore).gap, shelfGapAfter = spread(shelfAfter).gap;
  const common = names.filter(name=>[before,after].every(phase=>phase.items[name].natural.n>=lowSample));
  const commonGap = phase => spread(common.map(name=>{
    const {w,n} = phase.items[name].natural;
    return w/n;
  })).gap;
  const oldCommonGap = commonGap(before), newCommonGap = commonGap(after);
  const naturalMessage = common.length ? "在前后都至少买到 "+lowSample+" 局的同一批 "+common.length+" 件商品中，固定买手自然购买后的原始胜率跨度"+
    (newCommonGap===oldCommonGap ? "保持在 **"+points(newCommonGap) : "从 **"+points(oldCommonGap)+
      (newCommonGap<oldCommonGap ? " 收窄至 " : " 扩大至 ")+points(newCommonGap))+" 个百分点**（P90−P10）。" :
    "两期均买到至少 "+lowSample+" 局的商品数为零，自然购买的前后跨度缺少同一批商品作对照。";
  const lines = [
    "# 宇宙碎片商店逐件胜率 · 2/6/2 组",
    "",
    "## 本轮结果",
    "",
    "在独立验证中，指定不同商品为首购时，商品胜率的第 90 与第 10 百分位之差**"+movement+" 个百分点**，"+threshold+
      "。调后减调前的配对 95% 区间为 "+paired.gap.map(signed).join(" 至 ")+" 个百分点。"+gapEvidence,
    "",
    "本轮调整 "+changed.length+" 件商品的碎片价，现价为 "+Math.min(...prices)+"–"+Math.max(...prices)+" 碎片，其中 "+
      prices.filter(price=>price>=100 && price<=200).length+" 件在 100–200 碎片之间。自然采购验证中，调后有 "+(names.length-absent.length)+"/"+names.length+
      " 件实际被买到，"+(names.length-unsupported.length)+" 件至少进入过 "+lowSample+" 局。随机货架购法独立覆盖 "+
      count(names,name=>randomShelf.after.items[name].n>0)+"/"+names.length+" 件。",
    "",
    naturalMessage+"随机货架购法的原始跨度为 "+points(shelfGapBefore)+" → "+points(shelfGapAfter)+
      " 个百分点。固定买手整队挑战校验关的胜率为 "+percent(before.naturalWins/before.naturalN)+" → "+percent(after.naturalWins/after.naturalN)+"。",
    "",
    facePurchases(data.verification),
    "",
    "## 价格调整后，商品之间还差多少",
    "",
    "每个商品在以下分布中占一票。P90−P10 是按商品胜率排序后第 90 与第 10 百分位之差，用来衡量中间八成商品的跨度。标准差同时反映分布两端。表内差距和标准差均以百分点计。",
    "",
    row(["独立验证指标","调价前","调价后","后减前 · 配对 95% 区间"]),
    row(["---","---:","---:","---:"]),
    row(["指定首购 · P90−P10",points(oldGap),points(newGap),paired.gap.map(signed).join(" 至 ")]),
    row(["指定首购 · 标准差",points(before.summary.forcedSD),points(after.summary.forcedSD),paired.sd.map(signed).join(" 至 ")]),
    row(["自然购买 · 原始胜率 P90−P10（各期至少 20 局）",points(before.summary.naturalRawGap),points(after.summary.naturalRawGap),"—"]),
    row(["自然购买 · 原始胜率 P90−P10（两期均至少 20 局，同一批 "+common.length+" 件）",points(oldCommonGap),points(newCommonGap),"—"]),
    row(["自然购买 · 校正胜率 P90−P10（全部商品）",points(before.summary.naturalGap),points(after.summary.naturalGap),"—"]),
    row(["自然购买 · 校正胜率标准差",points(before.summary.naturalSD),points(after.summary.naturalSD),"—"]),
    row(["随机货架 · 原始胜率 P90−P10（各期至少 20 局）",points(shelfGapBefore),points(shelfGapAfter),"—"]),
    row(["自然采购整队胜场 / 局数",result({n:before.naturalN,w:before.naturalWins}),result({n:after.naturalN,w:after.naturalWins}),"—"]),
    "",
    "## 哪些商品值得单独看",
    "",
    "下表列出调后指定首购胜率最高和最低的各两件商品，逐件查看在这一预算下能配出怎样的队伍。多件同率时取目录靠前者。",
    "",
    row(["商品","效果","碎片价 · 前 → 后","指定首购 · 前 → 后","自然购买 · 现价胜场 / 局数"]),
    row(["---","---","---:","---:","---:"])
  ];
  const extremes = [...profiles.strongest.slice(0,2),...profiles.weakest.slice(0,2)];
  for (const {name} of extremes) {
    const pre = before.items[name].forced, post = after.items[name];
    lines.push(row([name,catalog[name].desc,before.prices[name]+" → "+after.prices[name],
      percent(pre.w/pre.n)+" → "+percent(post.forced.w/post.forced.n),result(post.natural)]));
  }
  lines.push("","指定首购时按标价真扣碎片。调价会改变余款能买到的其他商品，同一件商品的前后胜率包含后续搭配的变化。");
  lines.push("","下面用同一校验关全部商品的平均胜率作参照。每种首购都打相同数量的场次，单关样本只够定位差距出现在哪里。",
    "","| 商品 | 胜率名次 前 → 后 | 相对同关均值最高的目标 | 相对同关均值最低的目标 |","| --- | ---: | --- | --- |");
  for (const item of extremes) {
    const boards = Object.entries(item.boards).sort((a,b)=>b[1].deltaPp-a[1].deltaPp);
    const boardText = ([id,b]) => id+" · "+result(b)+"，同关均值 "+percent(b.boardMean)+"（"+signed(b.deltaPp/100)+" 点）";
    lines.push(row([item.name,item.before.rank+" → "+item.after.rank,boardText(boards[0]),boardText(boards.at(-1))]));
  }
  const faceHypotheses = [];
  for (const {name} of profiles.weakest) {
    if (catalog[name].face==="技" && data.lens?.item!==name) faceHypotheses.push("「"+name+"」用战技面替换产点的普攻面，全队缺少战技点时，新增战技面可能落空");
    if (catalog[name].face==="终") faceHypotheses.push("「"+name+"」增加终结面，队员未充满能量时落到该面只会蓄能，可能少一次本回合的攻击");
  }
  if (faceHypotheses.length) lines.push("","靠后商品有一个可检验的机制解释。"+faceHypotheses.join("。")+
    "。这是对规则的推测，首购价表验证没有逐次记录这些商品的发动事件。");
  const movers = [profiles.rankRise,profiles.rankFall].filter(Boolean);
  if (movers.length) lines.push("","前后名次变动最大的是"+movers.map(item=>"「"+item.name+"」（第 "+item.before.rank+
    " → 第 "+item.after.rank+"，售价 "+before.prices[item.name]+" → "+after.prices[item.name]+"）").join("和")+"。名次按指定首购的实际胜场排列，同率并列。");
  const observed = names.filter(name=>after.items[name].natural.n>=lowSample)
    .sort((a,b)=>{const x=after.items[a].natural,y=after.items[b].natural;return y.w/y.n-x.w/x.n;});
  if (observed.length>=2) {
    const first = observed[0], last = observed.at(-1);
    lines.push("","在调后至少买到 "+lowSample+" 局的商品中，固定买手持有「"+first+"」的队伍胜率最高（"+
      result(after.items[first].natural)+"），持有「"+last+"」时最低（"+result(after.items[last].natural)+
      "）。这两件的指定首购结果分别为 "+result(rates(first))+" 和 "+result(rates(last))+"。自然持有的队伍可能同时买到其他强弱不同的商品。");
  }
  lines.push("","### 买手怎样选择战斗触发效果","",data.shopPolicy==="combat" ?
    "固定买手按标价比较全队边际收益。它估计条件增伤、护盾、回能和骰面改变对全队战技点的影响，使用固定的触发频率估计。实际发动次数随队伍与关卡而变。下表按现价统计。" :
    "固定买手按纸面属性和终结面数量估计收益，再除以标价。未持有的奇物还有固定加分。击倒回能、半血增伤等触发收益要到实战中才会结算，买手的纸面评分没有计入这些收益。下表按现价统计。",
    "","| 商品组 | 件数 | 见货且买得起（次） | 买入（次） | 买入占比 | 指定首购胜率 · 各商品等权 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |");
  const triggeredOnly = def => !!def.trait && !def.bonus && !def.scale && !def.face;
  for (const [kind,label] of [["curio","奇物"],["blessing","祝福"]]) {
    for (const trigger of [true,false]) {
      const group = names.filter(name=>catalog[name].kind===kind && triggeredOnly(catalog[name])===trigger);
      if (!group.length) continue;
      const affordable = group.reduce((s,n)=>s+after.items[n].affordablySeen,0);
      const bought = group.reduce((s,n)=>s+after.items[n].natural.n,0);
      const forcedRate = group.reduce((s,n)=>s+rates(n).w/rates(n).n,0)/group.length;
      lines.push(row([label+" · "+(trigger ? "仅战斗触发" : "含属性或骰面"),group.length,
        integer(affordable),integer(bought),percent(bought/affordable),percent(forcedRate)]));
    }
  }
  const fullRange = phase => {
    const values = Object.values(phase.items).map(({forced})=>forced.w/forced.n);
    return percent(Math.min(...values))+"–"+percent(Math.max(...values));
  };
  lines.push("","机会和买入次数都对每局、每件商品各计一次。同一局可计入多件不同商品。组内商品的价格、同架选项和补购次数也会影响买入占比。");
  const rareTrigger = order.find(name=>triggeredOnly(catalog[name]) && after.items[name].natural.n<lowSample && after.items[name].affordablySeen);
  if (rareTrigger) {
    const item = after.items[rareTrigger];
    lines.push("","以「"+rareTrigger+"」为例，"+catalog[rareTrigger].desc+"固定买手有 "+item.affordablySeen+
      " 局见货且买得起，买入 "+item.natural.n+" 局。独立随机购法持有它时战绩为 "+result(randomShelf.after.items[rareTrigger])+
      "，指定首购为 "+result(item.forced)+"。");
  }
  if (data.lens) lines.push(...lensSection(data.lens));

  lines.push("","## 自然货架覆盖与逐件胜场","","| 自然采购时进入购物篮的局数 | 调价前商品数 | 调价后商品数 |",
    "| --- | ---: | ---: |");
  for (const [label,accept] of [["0 局",n=>n===0],["1–19 局",n=>n>0 && n<lowSample],["至少 20 局",n=>n>=lowSample]]) {
    lines.push(row([label,...[before,after].map(phase => count(names,name=>accept(phase.items[name].natural.n)))]));
  }
  if (unsupported.length) {
    lines.push("","调后低于 20 局的商品列在下表。「见货」包含末次查看后余额不足的货架，同一局看到同件商品多次只计一次。「买得起」仅统计见货时余额足够的局。两者可以区分买不起和有其他商品可选的情况。",
      "","| 商品 | 现价 | 见货局数 | 买得起的局数 | 买到后的胜场 / 局数 |","| --- | ---: | ---: | ---: | ---: |");
    for (const name of unsupported) {
      const {seen,affordablySeen,natural} = after.items[name];
      lines.push(row([name,after.prices[name],seen,affordablySeen,result(natural)]));
    }
  }
  lines.push("","逐件表中，每笔胜率均附胜场 / 局数。自然采购若买到多件商品，同一场胜负会记入其中每种商品一次。指定首购每局归入一个首购商品。各类商品按调后指定首购胜率从高到低排列。",
    "","自然校正率先扣除同一关卡、同一战场复本的自然采购平均胜率，再把偏差向总体均值收缩。自然购买不足 20 局的原始胜率单列展示，仅供查数。");
  for (const [kind,label] of [["curio","奇物"],["blessing","祝福"]]) {
    const group = order.filter(name => catalog[name].kind===kind);
    lines.push("","### "+label+"（"+group.length+" 种）","",
      row(["商品","碎片价 前 → 后","自然购买 · 调前","自然购买 · 调后","校正率 前 → 后","指定首购 · 调前","指定首购 · 调后"]),
      row(["---","---:","---:","---:","---:","---:","---:"]));
    for (const name of group) {
      const pre = before.items[name], post = after.items[name];
      const adjusted = a => a.n ? percent(a.adjusted) : "—";
      lines.push(row([name,before.prices[name]+" → "+after.prices[name],result(pre.natural),result(post.natural),
        adjusted(pre.natural)+" → "+adjusted(post.natural),result(pre.forced),result(post.forced)]));
    }
  }
  lines.push("","### 在随机货架上买下首件可负担商品","","为观察固定买手很少选择的商品，另一组采购在每个随机货架购买排在最前的可负担商品，买完继续，始终不付费刷新。同一局多层同名祝福仍只记一次。",
    "","随机货架购法的整队胜场从 "+result(randomShelf.before)+" 变为 "+result(randomShelf.after)+
      "。其中购买样本至少 20 局的商品有 "+shelfBefore.length+" → "+shelfAfter.length+" 件，这些商品的原始胜率跨度为 "+
      points(shelfGapBefore)+" → "+points(shelfGapAfter)+" 个百分点（P90−P10）。下列场数指买到该商品的局数，单件的战果同样包含其他购置与装配的效果。","",
    row(["商品","调价前胜场 / 局数","调价后胜场 / 局数"]),
    row(["---","---:","---:"]));
  for (const name of names) {
    lines.push(row([name,result(randomShelf.before.items[name]),result(randomShelf.after.items[name])]));
  }
  lines.push("","## 自然采购队伍在各校验关的表现","",
    "| 目标 · 布局 | 调价前胜场 / 局数 | 调价后胜场 / 局数 |","| --- | ---: | ---: |");
  for (const entry of panel) {
    const key = entry.boardId;
    lines.push(row([entry.modeName+" · "+key,result(before.boards[key]),result(after.boards[key])]));
  }
  const training = Object.values(data.training);
  const sampleCountRow = (label,tables,forced,natural,random) => row(
    [label,tables,...[forced,natural,random,forced+natural+random].map(integer)]);
  lines.push("","## 定价依据与复测","",
    "每次验证都从三名初始队员出发，发放 **"+grant.jade+" 星琼、"+grant.fragments+" 宇宙碎片、"+grant.power+
      " 开拓力**。购买、装配完成后直接挑战分配到的校验关。七种目标等权，每种各有两个固定战场复本。每组 14 个采购种子随机轮换目标与复本，各组合恰好出现一次。",
    "",
    "自然采购走正式三件货架和买手决策。指定首购在每个采购种子上分别试遍所有首购商品，后续继续按买手决策花费余款。各首购商品共享采购种子、起始阵容、关卡和复本。每种采购方法内，两套价格也使用配对条件。",
    "",
    "训练样本与独立验证的采购种子分开。独立验证中每种价表自然采购运行 "+integer(after.naturalN)+" 局，指定首购为每件 "+
      integer(after.items[names[0]].forced.n)+" 局。"+
      (data.stages ? "训练中每种候选价表自然采购运行 "+integer(data.stages.train.natural[1])+" 局，指定首购为每件 "+
        integer(data.stages.train.forced[1])+" 局。" : ""),
    "",
    "下表按「价表 × 采购种子 × 首购条件」累计用于定价的战斗观察。独立验证将调前和调后各计一次。",
    "",
    row(["样本","价表数","指定首购观察","固定买手自然观察","随机货架观察","合计"]),
    row(["---","---:","---:","---:","---:","---:"]),
    sampleCountRow("训练",training.length,training.reduce((s,t)=>s+t.forced.rows.length*names.length,0),
      training.reduce((s,t)=>s+t.natural.rows.length,0),0),
    sampleCountRow("独立验证",2,(before.forcedN+after.forcedN)*names.length,before.naturalN+after.naturalN,
      randomShelf.before.n+randomShelf.after.n),
    "",
    "定价复测中，采购种子、战场及出战阵容完全相同时会复用确定性的战果。一局买到多件也只产生一个共同战果。表中合计包含这些配对与复用，两者都不能作为新增的独立样本。",
    "",
    "训练时比较如下候选价表。"+data.chooser.replaceAll("；","。")+(data.chosen?" 独立验证采用 `"+data.chosen+"`。":""),
    "",
    "| 训练候选 | 指定首购 P90−P10（百分点） | 指定首购标准差 | 自然校正 P90−P10（百分点） | 自然校正标准差 | 综合分（百分点，越低越好） |",
    "| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const {name,summary} of candidates) {
    lines.push(row([name+(name===data.chosen?"（采用）":""),points(summary.forcedGap),points(summary.forcedSD),
      points(summary.naturalGap),points(summary.naturalSD),(100*score(summary)).toFixed(2)]));
  }
  lines.push("","自然校正率的计算式为「全部自然采购局的胜率 + Σ（本局胜负 − 对应关卡与复本的自然胜率）/（买到该商品的局数 + 25）」。未买到的商品在校正分布里取全体均值，逐件表以「—」标示缺少观察。指定首购前后差的区间按关卡与两个复本分层重抽采购种子 "+integer(paired.replicates)+" 次，同一次重抽保留两套价格和各商品的配对。结论适用于本次预算和固定战场组。",
    "",
    "独立验证的全部 "+names.length+" 件商品中，指定首购胜率的最低值至最高值为调前 **"+fullRange(before)+
      "**，调后 **"+fullRange(after)+"**。这一区间包含 P90−P10 以外的两端商品。",
    "",
    "修改角色、光锥、遗器、奇物或祝福后，运行 `node tests/shop-study.cjs calibrate`，即可从当前正式价格重新训练、选价，使用独立采购种子验证三种购法并生成报告。运行 `node tests/shop-study.cjs replay` 可重跑归档价格的验证。仅需从留档重建本报告时运行 `node tests/shop-study.cjs report`。采样代码指纹为 `"+data.signature+"`。",
    "",
    "数据与实现见[逐局样本](碎片商店逐件样本.json)、[固定买手和指定首购采样器](../../tests/shop-sample.cjs)、[随机货架采样器](../../tests/shop-random-shelf.cjs)、[统计与定价脚本](../../tests/shop-study.cjs)和[样本核验脚本](../../tests/shop-study-verify.cjs)。");
  if (data.runtime) {
    const {node,v8,platform,arch}=data.runtime;
    lines.push("","实际运行环境为 Node.js "+node+"、V8 "+v8+"、"+platform+"/"+arch+
      "。固定校验关组版本为 `"+data.panelVersion+"`，布局指纹为 `"+data.layoutSignature+"`。");
  }
  lines.push("");
  return lines.join("\n");
}

module.exports = {render};
