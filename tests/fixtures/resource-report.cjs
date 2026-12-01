"use strict";
const fs=require("node:fs");
const path=require("node:path");
const keys=["jade","fragments","power"];
const names={jade:"星琼",fragments:"宇宙碎片",power:"开拓力",neutral:"无偏好"};
const mean=xs=>xs.reduce((sum,v)=>sum+v,0)/xs.length;
function percentile(xs,p) {
  const i=p*(xs.length-1),lo=Math.floor(i);
  return xs[lo]+(xs[Math.ceil(i)]-xs[lo])*(i-lo);
}
function interval(xs) {const sorted=xs.slice().sort((a,b)=>a-b);return [percentile(sorted,.025),percentile(sorted,.975)];}

// Equal weight for each pre-registered context within a seed; resample entire seed vectors.
function valuation(value,units) {
  const samples=new Map(),stageOf=new Map(value.configuration.contexts.map(c=>[c.id,c.stage]));
  for(const r of value.rows.validation) {
    if(!samples.has(r.seed))samples.set(r.seed,[]);
    const control=r.variants.find(v=>v.currency===null);
    const row={stage:stageOf.get(r.context)};
    for(const k of keys){
      const doses=[2,4].map(d=>r.variants.find(v=>v.currency===k && v.amount===d*units[k]));
      if(doses.some(v=>!v))throw Error("缺少独立样本实际注入量 "+r.context+"/"+k);
      row[k]={score:mean(doses.map(v=>v.score))-control.score,
        win:mean(doses.map(v=>Number(v.win)))-Number(control.win)};
    }
    samples.get(r.seed).push(row);
  }
  const clusters=[...samples.values()];
  if(clusters.length<2 || clusters.some(c=>c.length!==value.configuration.contexts.length))
    throw Error("独立验证不完整");
  const means=clusters.map(rows=>keys.map(k=>mean(rows.map(r=>r[k].score))));
  const estimates=keys.map((k,i)=>mean(means.map(r=>r[i])));
  const draws=[];let rng=0x8a03b701;
  for(let rep=0;rep<3000;rep++){
    const sum=[0,0,0];
    for(let j=0;j<clusters.length;j++){
      rng=(Math.imul(rng,1664525)+1013904223)>>>0;
      const values=means[Math.floor(rng/4294967296*means.length)];
      for(let i=0;i<3;i++)sum[i]+=values[i];
    }
    draws.push(sum.map(v=>v/clusters.length));
  }
  const referencePositive=interval(draws.map(x=>x[0]))[0]>0;
  return Object.fromEntries(keys.map((k,i)=>{
    const ci=interval(draws.map(r=>r[i]));
    const unitGain=estimates[i]/(3*units[k]);
    const ratio=referencePositive && estimates[i]>0 ? unitGain/(estimates[0]/(3*units.jade)) : null;
    const ratioCI=ratio!==null && ci[0]>0 ? interval(draws.filter(r=>r[0]>0).map(r=>(r[i]/units[k])/(r[0]/units.jade))) : null;
    return [k,{unit:units[k],bundleScore:estimates[i],ci95:ci,
      winDifference:mean(clusters.map(rows=>mean(rows.map(r=>r[k].win)))),
      scorePerCurrencyUnit:unitGain,relativeToJade:ratio,relativeCi95:ratioCI,
      stages:Object.fromEntries(["early","middle","late"].map(stage=>[stage,mean(clusters.map(rows=>mean(rows.filter(r=>r.stage===stage).map(r=>r[k].score))))]))}];
  }));
}
// A second local valuation is directly observed for the five-share starting package.
function packageValues(report,variant) {
  const strata=new Map();
  for(const r of report.rows){
    const id=r.boardId+"/"+r.level;
    if(!strata.has(id))strata.set(id,[]);
    strata.get(id).push(keys.map(k=>(r.arms[variant+"/"+k].score-r.arms.control.score)/(5*report.variants[variant][k])));
  }
  const samples=[...strata.values()].flat();
  const point=keys.map((k,i)=>mean(samples.map(row=>row[i])));
  const draws=[];let rng=0xd90c3127;
  for(let rep=0;rep<3000;rep++){
    const sums=[0,0,0];
    for(const group of strata.values())for(let j=0;j<group.length;j++){
      rng=(Math.imul(rng,1664525)+1013904223)>>>0;
      const row=group[Math.floor(rng/4294967296*group.length)];
      for(let i=0;i<3;i++)sums[i]+=row[i];
    }
    draws.push(sums.map(n=>n/samples.length));
  }
  const baseCI=interval(draws.map(row=>row[0]));
  return Object.fromEntries(keys.map((k,i)=>{
    const ci=interval(draws.map(row=>row[i]));
    return [k,{perCoin:point[i],ci95:ci,
      relative:baseCI[0]>0?point[i]/point[0]:null,
      relativeCi95:baseCI[0]>0?interval(draws.filter(row=>row[0]>0).map(row=>row[i]/row[0])):null}];
  }));
}
function writeEvidence(value,before,after,summary,dir,coarse=null) {
  const valuationBefore=valuation(value,value.baselineUnits),valuationAfter=valuation(value,value.recommendedUnits);
  const contexts=value.configuration.contexts.map(c=>c.id);
  function compactRow(r) {
    return [r.index,r.seed,contexts.indexOf(r.context),r.boardSeed,
      r.variants.map(v=>[v.currency===null?-1:keys.indexOf(v.currency),v.amount,Number(v.win),v.throws,v.aliveHp,v.maxHp]),
      r.battles];
  }
  function packages(r,includeRosters=false) {
    const labels=Object.keys(r.arms);
    const rosters=includeRosters?r.rows.map(row=>{
      const hashes=labels.map(l=>row.arms[l].rosterHash),unique=[...new Set(hashes)];
      return [unique,hashes.map(h=>unique.indexOf(h))];
    }):null;
    return {signature:r.signature,priorSignature:r.priorSignature,n:r.n,battles:r.battles,computedBattles:r.computedBattles,
      reusedBattles:r.reusedBattles,variants:r.variants,arms:r.arms,labels,...(rosters?{rosters}:{}),
      paired:r.paired,byContext:r.byContext,
      samples:r.rows.map(x=>[x.index,x.seed,x.boardId,x.level,labels.map(l=>{
        const a=x.arms[l];return [Number(a.win),a.throws,a.aliveHp,a.maxHp];
      })])};
  }
  const op=value.opening;
  const opening={fit:op.fit,validation:op.validation,purchases:require("../resource-purchase-audit.cjs").audit(op.final),
    originalCoinValues:packageValues(op.final,"baseline"),coinValues:packageValues(op.final,"candidate"),discovery:packages(op.discovery),holdout:packages(op.holdout),
    final:op.final===op.holdout?"holdout":packages(op.final)};
  const {training:refineTraining,holdout:refineHoldout,...refinement}=op.refinement;
  opening.refinement={...refinement,training:refineTraining?packages(refineTraining,true):null,holdout:refineHoldout?packages(refineHoldout,true):null};
  const evidence={schema:1,summary,opening,estimate:{configuration:value.configuration,signature:value.signature,estimatorSignature:value.estimatorSignature,
    baselineUnits:value.baselineUnits,fittedUnits:value.fittedUnits,primaryRecommendedUnits:value.primaryRecommendedUnits,recommendedUnits:value.recommendedUnits,
    training:value.training,validation:value.validation,candidateValidation:value.candidateValidation,
    confirmation:value.confirmation,valuationBefore,valuationAfter},
    encoding:{board:"[样本号,种子,情境编号,战斗种子,分支列表,实际物理求解数]；各分支=[币种编号(-1对照,0星琼,1碎片,2开拓力),注入量,胜1败0,投数,终局队伍剩余生命,队伍总生命]",
      package:"[样本号,旅程种子,盘,难度,按labels排列的结果]；结果=[胜1败0,投数,余血,总血]。final为holdout表示复用同一份独立检验。",
      rosters:"余量复核 rosters 与 samples 同序，每项为 [该种子的唯一阵容SHA-256列表, 按labels排列的阵容索引]。同一行中相同索引代表相同战场、骰运与购置后的完整阵容。",
      route:"每行包含实际选卡和逐盘投数。正号为获胜、负号为失利，绝对值减一是投数。"},
    trials:{fit:value.rows.fit.map(compactRow),validation:value.rows.validation.map(compactRow)},
    routes:{before:before.rows,...(coarse?{coarse:coarse.rows}:{}),after:after.rows}};
  const file=path.join(dir,"三资源等值实测.json");
  fs.writeFileSync(file,JSON.stringify(evidence)+"\n");
  fs.writeFileSync(path.join(dir,"三资源等值基准.md"),markdown(evidence));
  return evidence;
}
const pct=x=>(100*x).toFixed(1)+"%";
const pp=x=>(100*x).toFixed(2);
const nums=u=>keys.map(k=>u[k]).join(" / ");
function markdown(e) {
  const {summary:s,estimate:v,trials}=e, config=v.configuration;
  const report=[];
  report.push("# 三资源等值基准","",
    "本版首盘一份星琼、宇宙碎片、开拓力分别发 **"+nums(v.recommendedUnits)+"**。单币委托发一种资源五份，敌方生命与伤害提高 4%。双币委托按各自的币价给两种资源各两份。随盘序提高每份金额，先按币种四舍五入，再乘份数。","",
    "## 在同一场战斗中，额外资源能买到多少战力","",
    "测试把同一队伍、商店、遗器、敌方编制和骰运复制给对照组与三种注资组。训练使用 "+config.fitSeeds+" 个种子，比较 1、2、4、8 份的多个剂量。验证再用 "+config.validationSeeds+" 个独立种子，比较 2 份和 4 份。两种剂量等权，囤积、消费门槛及抽到满阶后的返还都按游戏结算。实际物理战斗共 "+[...trials.fit,...trials.validation].reduce((n,r)=>n+r[5],0).toLocaleString("en-US")+" 场，同一情境遇到完全相同的战斗阵容时复用同一战果。","",
    "下表的得分以 100 分为满分。失败得零分，胜利得 70 分，另按投数最多加 20 分、队伍余血最多加 10 分。增益均相对于同种子未追加资源的对照组。区间按种子整体重抽，包括同一种子的所有场景。","",
    "| 资源 | 原每份 → 本版每份 | 原份额得分增益 | 本版得分增益（95%区间） | 本版单盘胜率变化 | 每个原币相对 1 星琼的平均价值 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |");
  for(const k of keys) {
    const a=v.valuationBefore[k],b=v.valuationAfter[k];
    const relative=b.relativeToJade===null?"未能辨识":b.relativeToJade.toFixed(2)+(b.relativeCi95?"（"+b.relativeCi95.map(x=>x.toFixed(2)).join("–")+"）":"（区间未辨识）");
    report.push("| "+[names[k],a.unit+" → "+b.unit,pp(a.bundleScore),pp(b.bundleScore)+"（"+b.ci95.map(pp).join(" 至 ")+"）",pp(b.winDifference)+" 个百分点",relative].join(" | ")+" |");
  }
  const controls=v.validation.control;
  const saturated=controls.filter(c=>c.wins/c.runs>=.90).length;
  report.push("","未追加资源的独立验证中，"+saturated+"/6 个情境的胜率已达 90%。各情境对照胜数为 "+controls.map(c=>c.context+" "+c.wins+"/"+c.runs).join("、")+"。","",
    "原币相对价值按这两种剂量的平均得分增益除以平均注入数量，再以星琼归一。该值描述本版测过的购买区间。固定场景跨阶段注入相同的原币数量，整趟选关另按随盘序增长的实付金额评测。跨越抽卡或兑换门槛、角色已经满阶、遗器槽位是否空余，均会改变下一份资源的价值。","",
    "| 本版得分增益 | 前期 | 中期 | 后期 |","| --- | ---: | ---: | ---: |");
  for(const k of keys)report.push("| "+[names[k],...Object.values(v.valuationAfter[k].stages).map(pp)].join(" | ")+" |");
  for(const k of ["fragments","power"]) {
    const check=v.candidateValidation?.decisions[k];
    if(check?.tested)report.push("","将最终"+names[k]+"份额放回六个固定战场独立复算后，其额外资源得分与同份星琼的差距从 "+pp(Math.abs(check.oldGap.mean))+" 分变为 "+pp(Math.abs(check.candidateGap.mean))+" 分。配对重抽支持差距缩小的比例为 "+pct(check.closer.bootstrapSupport)+"。");
  }
  const op=e.opening;
  const checked=op.final==="holdout"?op.holdout:op.final;
  report.push("","## 首盘五份和两份加两份实际能买到什么","",
    "为检验开荒阶段，三名初始角色从零余额、空装备出发。对同一开局分别发放六种首盘礼包，再整备并进入同一个高风险战场。难度 10、15 的守舱和精英共四种情境等权；获得礼包的上盘难度不叠加到下盘。",
    "","标定先用 "+op.discovery.n+" 个种子，额外测量碎片及开拓力每份约为原量 50%、75%、150%、200% 的四个实测点（以整数发放）。跨阶段估值尚未给出稳定方向时，以五份单币与五份星琼的得分差选方向，再用 "+checked.n+" 个不同种子复核，双币礼包同步实打。原份额的得分差至少 2.5 分，候选在训练中至少缩短 1 分。同向远端候选需再多缩短 1 分才替换近端候选，训练及验证的配对重抽支持比例分别达到 70%、65%，且胜率差距扩大不超过 2.5 个百分点，才采用首单调整。",
    "","首单调整另检查包含该资源的两个双币礼包。如果任一礼包在多重比较后的同时区间上界仍显示胜率下降超过 2.5 个百分点，保留原份额。","",
    "六情境独立估值建议 **"+nums(v.primaryRecommendedUnits)+"**，首单训练候选 **"+nums(op.fit.units)+"**，本版采用 **"+nums(v.recommendedUnits)+"**。以下均是同一批独立开局的下一盘实际结果。","",
    "| 上盘已领礼包 | 原份额通关 | 首轮候选通关 | 本版通关 | 本版平均得分 / 100 |","| --- | ---: | ---: | ---: | ---: |");
  for(const arm of ["control","jade","fragments","power","jade+fragments","jade+power","fragments+power"]){
    const old=checked.arms[arm==="control"?arm:"baseline/"+arm], actual=checked.arms[arm==="control"?arm:"candidate/"+arm];
    const title=arm==="control"?"未追加资源":arm.includes("+")?arm.split("+").map(k=>names[k]).join("、")+"各 2 份":names[arm]+" 5 份";
    const first=op.holdout.arms[arm==="control"?arm:"candidate/"+arm];
    report.push("| "+[title,old.wins+"/"+old.n,first.wins+"/"+first.n,actual.wins+"/"+actual.n,pp(actual.meanScore)].join(" | ")+" |");
  }
  if(op.refinement.acceptedVariant){
    const selected=op.refinement.trials.find(t=>t.variant===op.refinement.acceptedVariant);
    report.push("","首轮份额通过五份礼包复核后，程序把上涨的币种每份减一，检查兑换门槛。逐种子核对表明，五份单币礼包购置后的全队阵容与首轮候选完全相同，所有含该币的双币礼包购置后的阵容与原份额完全相同。训练 "+selected.training.seeds+" 组、独立复核 "+selected.holdout.seeds+" 组均满足，因此份额从 **"+nums(op.refinement.coarseUnits)+"** 细调为 **"+nums(op.refinement.units)+"**。");
    for(const k of selected.currencies){
      const unit=op.refinement.units[k],old=op.refinement.coarseUnits[k];
      const single=selected.holdout.single[k].stats;
      report.push("","首盘五份"+names[k]+"从 "+5*old+" 调至 "+5*unit+"，买手整备后的平均余额从 "+single.current.meanRemainder[k].toFixed(1)+" 变为 "+single[selected.variant].meanRemainder[k].toFixed(1)+"。双币礼包中的"+names[k]+"从 "+2*old+" 调至 "+2*unit+"。完整旅程会携带余额进入后续批次，其影响另用整趟比较衡量。");
    }
  }
  report.push("","按首单独立验证衡量，每投一单位原币的平均价值如下。先减去不给资源的得分，再除以礼包实际发放量，以同组的 1 星琼为基准。","",
    "| 原币 | 原份额下的相对价值 | 本版份额下的相对价值（配对95%区间） |","| --- | ---: | ---: |");
  for(const k of keys){
    const a=op.originalCoinValues[k],b=op.coinValues[k];
    const ratio=v=>v===null?"未辨识":v.toFixed(2);
    report.push("| "+[names[k],ratio(a.relative),ratio(b.relative)+(b.relativeCi95?"（"+b.relativeCi95.map(ratio).join(" 至 ")+"）":"")].join(" | ")+" |");
  }
  report.push("","首单发现阶段，固定五份奖励，只改每份原币数。下表按实际发放量从少到多列出同批 "+op.discovery.n+" 个开局的下一盘胜场。","");
  report.push("| 资源 | 每份金额 → 胜场数 |","| --- | --- |");
  for(const k of ["fragments","power"]) {
    const points=Object.keys(op.discovery.variants)
      .map(label=>[op.discovery.variants[label][k],op.discovery.arms[label+"/"+k].wins])
      .sort((a,b)=>a[0]-b[0]);
    report.push("| "+names[k]+" | "+points.map(([amount,wins])=>amount+" → "+wins).join("，")+" |");
  }
  const changed=keys.filter(k=>v.baselineUnits[k]!==v.recommendedUnits[k]);
  if(changed.length) {
    for(const k of changed) {
      const decision=op.validation.decisions[k];
      if(decision?.adoptedOpeningAdjustment)report.push("","首单独立验证中，五份"+names[k]+"与五份星琼的平均得分差距缩小 "+pp(decision.improvement)+" 分，配对重抽中有 "+pct(decision.support)+" 支持缩小，缩小量的 95% 区间为 "+decision.ci95.map(pp).join(" 至 ")+" 分。本次采用门槛衡量五份单资源在开荒时的表现。");
    }
    report.push("","独立开局中，与份额改动有关的双币礼包出现以下配对胜场变化。两列单方胜场分别数同一个种子仅在哪一版获胜。区间按每个礼包单独计算。","",
      "| 双币礼包 | 仅本版胜 / 仅原版胜 | 本版胜率变化（百分点，95%区间） |","| --- | ---: | ---: |");
    for(const arm of ["jade+fragments","jade+power","fragments+power"].filter(a=>changed.some(k=>a.split("+").includes(k)))) {
      const pair=checked.paired.find(p=>p.a==="candidate/"+arm && p.b==="baseline/"+arm);
      if(!pair)throw Error("缺少同一礼包调整前后的配对 "+arm);
      report.push("| "+[arm.split("+").map(k=>names[k]).join("、"),pair.onlyA+" / "+pair.onlyB,pp(pair.win.difference)+"（"+pair.win.ci95.map(pp).join(" 至 ")+"）"].join(" | ")+" |");
    }
  }
  const actualPurchases=op.purchases["candidate/fragments+power"];
  report.push("","碎片与开拓力双币礼包中，"+actualPurchases.idleShop+"/"+actualPurchases.runs+" 个开局在初始货架上买不起商品。若立即付费刷新一次，其中 "+actualPurchases.affordableOnFirstRefresh+" 个会出现买得起的商品。本轮战斗按保留碎片的买手实打。用以下命令可重建每个礼包的购买、余额与穿戴记录。","",
    "```sh","node tests/resource-purchase-audit.cjs dist/resource-balance/"+(op.final==="holdout"?"packages-validation":"packages-release")+".json power jade+power fragments+power","```");
  report.push("","## AI 实际选关","",
    "每套价格使用相同的 "+s.seeds.length+" 个旅程种子，均分在难度 "+s.after.levels.join("、")+"。四种策略分别优先拿星琼、碎片、开拓力，或按种子选卡、不偏向币种。优先策略选目标资源份数最高的卡，同分和无偏好策略均按独立的种子排序。接卡前用相同策略消费整备。每盘最多重试两次，完整打赢 12 张委托、30 盘才计通关。","",
    "| 选关策略 | 原份额通关 | 本版通关 | 本版通关率（逐策略95%区间） | 本版平均胜盘 / 30 | 首盘即终止 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |");
  for(const p of Object.keys(names)) {
    const a=s.before.summary[p],b=s.after.summary[p];
    report.push("| "+[names[p],a.wins+"/"+a.n,b.wins+"/"+b.n,pct(b.rate)+"（"+b.ci95.map(pct).join("–")+"）",b.meanBoards.toFixed(1),s.after.firstBoardLosses[p]].join(" | ")+" |");
  }
  report.push("","| 本版难度 | "+Object.values(names).join(" | ")+" |","| --- | ---: | ---: | ---: | ---: |");
  for(const level of s.after.levels) {
    const byLevel=Object.keys(names).map(p=>s.after.summary[p].byLevel.find(r=>r.level===level));
    report.push("| "+[level,...byLevel.map(r=>r.wins+"/"+r.n)].join(" | ")+" |");
  }
  if(s.coarse){
    const headings=["原份额","首轮候选","本版"];
    report.push("","三套价格复用同一批旅程种子，可以逐趟比较。首单的训练与独立复核各用各自的种子；以下路线胜率表示这批调价对照的结果。","",
      "| 实测份额（星琼 / 碎片 / 开拓力） | "+Object.values(names).join(" | ")+" | 三条偏好路线最大差距 |","| --- | ---: | ---: | ---: | ---: | ---: |");
    [s.before,s.coarse,s.after].forEach((round,i)=>{
      const rates=keys.map(k=>round.summary[k].rate);
      report.push("| "+[headings[i]+" "+nums(round.units),...Object.keys(names).map(k=>pct(round.summary[k].rate)),
        pp(Math.max(...rates)-Math.min(...rates))+" 个百分点"].join(" | ")+" |");
    });
  }
  report.push("","胜率差及区间的单位为百分点。实际路线也包含首盘失利、不同目标及单币难度带来的差异。固定战场的估值用于调份额，整趟比较用于观察选关策略的实际收益。下表列同种子通关率之差，正值表示左侧策略通关更多。三组同时区间用于检验 ±10 个百分点的设计容差。","",
    "| 选关策略对照 | 原差距 | 本版差距 | 本版同时 95% 区间 | 仅左 / 仅右通关 | Holm 校正 p |",
    "| --- | ---: | ---: | ---: | ---: | ---: |");
  s.after.paired.forEach((p,i)=>{report.push("| "+[names[p.a]+" − "+names[p.b],pp(s.before.paired[i].difference),pp(p.difference),p.ciFamily95.map(pp).join(" 至 "),p.onlyA+" / "+p.onlyB,p.holmAdjustedP.toFixed(3)].join(" | ")+" |");});
  const inside=s.after.paired.every(p=>p.ciFamily95[0]>=-.1 && p.ciFamily95[1]<=.1);
  const spread=run=>Math.max(...run.paired.map(p=>Math.abs(p.difference)));
  const directions=s.after.paired.filter(p=>p.holmAdjustedP<.05).map(p=>names[p.difference>0?p.a:p.b]+"高于"+names[p.difference>0?p.b:p.a]);
  report.push("","三种偏好策略在这批实测中的最大胜率差从 "+pp(spread(s.before))+" 个百分点变为 "+pp(spread(s.after))+" 个百分点。"+
    (directions.length?"经多重比较校正可辨认的方向为"+directions.join("、")+"。":"经过三组配对比较校正，没有一种资源优先策略呈现统计上明确的整趟优势。")+
    (inside?"三组同时区间均落在预先设定的 ±10 个百分点内。":"当前样本仍不能证明三种优先策略的真实通关率差距全部小于 10 个百分点。"),
    "","## 改角色、光锥、奇物、祝福或遗器后怎样复测","",
    "在仓库根目录用 Node.js 24 运行以下命令。它读取当前游戏数据、调用本地战斗 AI 和物理引擎，输出拟合、独立复测、整趟路线、建议配置和本报告。全程离线，不调用语言模型。","",
    "```sh","node tests/resource-balance.cjs --legacy --fit="+config.fitSeeds+" --validation="+config.validationSeeds+" --packages="+op.discovery.n+" --routes="+s.seeds.length+" --workers=16 --out=dist/resource-balance","```","",
    "默认从当前生产份额开始。复现本报告时额外加 `--units="+keys.map(k=>v.baselineUnits[k]).join(",")+"`。更换路线种子组可用 `--offset=96`。工作目录中的 JSONL 按代码指纹与参数缓存，可在中断后续算；该目录还保存首单发现与独立验证的实际战果。原始日志保留固定场景各分支的实际支出、阵容哈希、胜负、余血和投数。添加 `--apply=true` 会在两项复测结束后将建议写入 `station/resource-values.js`。","",
    "固定战场按前中后期各两场等权，覆盖清剿、精英、守舱、护送、占点及首领。战前预算按种子分层扰动以覆盖消费门槛。三种货币共用同一买手策略，买手会抽卡、购买当前货架上能负担的全队效果、兑换遗器并按估算的装备收益穿戴。买手会保留买不起商品的碎片，不付费刷新商店。首单压力样本从空装备开局，每次花 40 开拓力兑换遗器，用分解余件和刷取所得的晶块分段强化已装备遗器。新增机制若依赖特殊出手或独特配装，应同步回看自动战斗和买手能否利用这些效果。","",
    "只检查脚本能否运行时可使用 `--fit=4 --validation=4 --routes=3 --packages=4`。小样本输出用于排错，正式标定使用上方完整命令。","",config.analysis.fit,"",config.analysis.validation,"",
    "[完整样本、剂量响应、种子与选关记录](三资源等值实测.json)","");
  return report.join("\n");
}
module.exports={valuation,writeEvidence};
