"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {panel} = require("./fixtures/resource-panel.cjs");
const boards = new Set(panel.boards.map(b=>b.boardId));
const blockSize = boards.size*2;

function verifyCohort(cohort,label="cohort") {
  const {mode,names,prices,grant,rows,offset,signature} = cohort;
  const check = (ok,why) => assert.ok(ok,label+" · "+why);
  const isItem = index => Number.isSafeInteger(index) && index>=0 && index<names.length;
  const uniqueItems = list => Array.isArray(list) && list.every(isItem) && (new Set(list)).size===list.length;
  check(mode==="forced" || mode==="natural","采购方式");
  check(/^[a-f0-9]{64}$/.test(signature),"模拟器签名");
  check(Array.isArray(names) && names.length>=60 && names.every(n=>typeof n==="string" && n.length) &&
    new Set(names).size===names.length,"商品名须唯一且至少 60 件");
  assert.deepEqual(Object.keys(prices).sort(),names.slice().sort(),label+" · 价格表覆盖");
  for (const name of names) {
    const price=prices[name];
    check(Number.isSafeInteger(price) && price>=50 && price<=500,"商品价界 "+name);
    if (mode==="forced") check(price<=grant.fragments,"本次预算无法首购 "+name);
  }
  check(Number.isSafeInteger(offset) && offset>=0 && offset%blockSize===0,"起始采购索引");
  check(Array.isArray(rows) && rows.length>0 && rows.length%blockSize===0,"完整校验区组");
  for (const key of ["jade","fragments","power"]) check(Number.isSafeInteger(grant[key]) && grant[key]>0,"货币预算 "+key);
  const held=Array(names.length).fill(0), wins=Array(names.length).fill(0);
  let assigned = new Set(), battles = 0;
  for (let i=0;i<rows.length;i++) {
    const [id,rep,win,basket,seen,affordableSeen] = rows[i];
    const place = "采购索引 "+(offset+i);
    check(boards.has(id) && (rep===0 || rep===1),place+" 未知关卡或复本");
    const key = id+"/"+rep;
    check(!assigned.has(key),place+" 区组重复战场 "+key);
    assigned.add(key);
    if ((i+1)%blockSize===0) assigned.clear();
    if (mode==="forced") {
      check(typeof win==="string" && win.length===names.length && /^[01]+$/.test(win),place+" 逐件胜负位串");
      for (let j=0;j<names.length;j++) {
        held[j]++; wins[j]+=Number(win[j]);
      }
      battles+=names.length;
    } else {
      check(win===0 || win===1,place+" 自然胜负");
      check(Array.isArray(basket) && basket.length>0 && basket.every(isItem),place+" 购物小票");
      check(basket.reduce((n,j)=>n+prices[names[j]],0)<=grant.fragments,place+" 购物超预算");
      check(uniqueItems(seen) && basket.every(j=>seen.includes(j)),place+" 货架曝光不能解释购买记录");
      if (affordableSeen!==undefined) check(uniqueItems(affordableSeen) &&
        affordableSeen.every(j=>seen.includes(j)) && basket.every(j=>affordableSeen.includes(j)),place+" 预算内可选货架");
      for (const j of new Set(basket)) { held[j]++; wins[j]+=win; }
      battles++;
    }
  }
  return {seeds:rows.length,battles,held,wins};
}

function verifyPair(a,b,label="定价配对") {
  for (const key of ["names","mode","signature","grant","offset"]) assert.deepEqual(a[key],b[key],label+" · "+key);
  assert.equal(a.rows.length,b.rows.length,label+" · 采购样本数");
  for (let i=0;i<a.rows.length;i++)
    assert.deepEqual(a.rows[i].slice(0,2),b.rows[i].slice(0,2),label+" · 战场 "+(a.offset+i));
}

function verifyDisjoint(groups) {
  const sorted = [...groups].sort((a,b)=>a.offset-b.offset);
  for (let i=1;i<sorted.length;i++) {
    assert.ok(sorted[i-1].offset+sorted[i-1].rows.length<=sorted[i].offset,"不同训练／验证或采购方式误用相同采购索引");
  }
}

// On the independent forced-first panels every item shares the very same
// treatment opportunities. Pool the two equally represented replicas per board.
function itemProfiles(before,after) {
  assert.equal(after.mode,"forced");
  verifyPair(before,after,"逐件目标分解");
  const names=after.names;
  function summarize(cohort) {
    const total=Array(names.length).fill(0), byBoard={};
    for (const [board,,bits] of cohort.rows) {
      const g=byBoard[board] ??= {n:0,w:0,items:Array(names.length).fill(0)};
      g.n++;
      for (let i=0;i<names.length;i++) {
        const win=Number(bits[i]);
        total[i]+=win; g.items[i]+=win; g.w+=win;
      }
    }
    const rank=total.map(w=>1+total.filter(other=>other>w).length);
    return {total,byBoard,rank};
  }
  const pre=summarize(before), post=summarize(after), n=after.rows.length;
  const all=names.map((name,i)=>({
    name,before:{w:pre.total[i],n,rank:pre.rank[i]},after:{w:post.total[i],n,rank:post.rank[i]},
    // Positive rankGain means closer to first place. Tied rates share their best rank.
    rankGain:pre.rank[i]-post.rank[i],deltaPp:100*(post.total[i]-pre.total[i])/n,
    boards:Object.fromEntries(Object.entries(post.byBoard).map(([id,g])=>{
      const w=g.items[i], boardMean=g.w/(g.n*names.length);
      return [id,{w,n:g.n,boardMean,deltaPp:100*(w/g.n-boardMean)}];
    }))
  }));
  const extremes=(field,direction)=>[...all].sort((a,b)=>direction*(field(a)-field(b)));
  const rising=extremes(r=>r.rankGain,-1)[0], falling=extremes(r=>r.rankGain,1)[0];
  return {strongest:extremes(r=>r.after.w,-1).slice(0,3),weakest:extremes(r=>r.after.w,1).slice(0,3),
    rankRise:rising.rankGain>0 ? rising : null,rankFall:falling.rankGain<0 ? falling : null};
}

function verifyRaw(sample) {
  const {rows,prices,grant,catalog,mode} = sample;
  for (const row of rows) for (const arm of row.arms) {
    const why = "采购索引 "+row.index+" / "+(arm.item ?? "自然购买");
    const {basket,shelves,purchases} = arm;
    if (mode==="forced") assert.equal(basket[0],arm.item,why+" · 指定首购");
    else {
      assert.equal(arm.item,null,why+" · 自然首购");
      assert.deepEqual(shelves[0].offers,row.initialOffers,why+" · 初始货架");
    }
    assert.ok(/^[a-f0-9]{64}$/.test(arm.rosterHash),why+" · 阵容签名");
    assert.equal(typeof arm.win,"boolean",why+" · 战斗结果");
    assert.ok(Number.isSafeInteger(arm.throws) && arm.throws>0 && arm.throws<=350,why+" · 战斗投数");
    for (const key of Object.keys(grant)) {
      assert.equal(arm.spent[key]+arm.wallet[key],grant[key],why+" · 钱包 "+key);
      assert.ok(Number.isSafeInteger(arm.wallet[key]) && arm.wallet[key]>=0,why+" · 结余 "+key);
    }
    assert.equal(shelves.length,basket.length+1,why+" · 每次购买后刷新");
    let balance=grant.fragments;
    const tally={};
    for (let i=0;i<shelves.length;i++) {
      const shelf=shelves[i];
      assert.equal(shelf.balance,balance,why+" · 每笔扣款");
      assert.ok(shelf.offers.length===3 && new Set(shelf.offers).size===3 &&
        shelf.offers.every(name=>Object.hasOwn(prices,name)),why+" · 有效三选一");
      if (i===basket.length) {
        assert.ok(shelf.offers.every(name=>prices[name]>balance),why+" · 终止时已无可负担选项");
      } else {
        const item=basket[i];
        assert.ok(shelf.offers.includes(item) && prices[item]<=balance,why+" · 售货时可负担");
        balance-=prices[item];
        tally[item]=(tally[item] ?? 0)+1;
        if (catalog[item].kind==="curio") assert.equal(tally[item],1,why+" · 奇物不可重复");
      }
    }
    assert.deepEqual(tally,purchases,why+" · 购入及持有数量");
    assert.equal(balance,arm.wallet.fragments,why+" · 最终碎片余额");
  }
}

function verifyShelf(shelf) {
  assert.equal(shelf.policy,"first-affordable-on-random-shelf");
  const cohort={...shelf,mode:"natural"}, totals=verifyCohort(cohort,"随机货架");
  assert.equal(shelf.count,shelf.rows.length);
  const shown=Array(shelf.names.length).fill(0), shownWins=shown.slice(), first=shown.slice(), firstWins=shown.slice();
  let wins=0;
  for (const [,,win,basket,seen] of shelf.rows) {
    for (const i of seen) { shown[i]++; shownWins[i]+=win; }
    if (basket.length) { first[basket[0]]++; firstWins[basket[0]]+=win; }
    wins+=win;
  }
  assert.deepEqual(shelf.total,{count:shelf.rows.length,wins});
  for (const [i,name] of shelf.names.entries())
    assert.deepEqual(shelf.items[name],{held:totals.held[i],wins:totals.wins[i],first:first[i],firstWins:firstWins[i],
      shown:shown[i],shownWins:shownWins[i]},"随机货架计数 "+name);
  return cohort;
}

function distribution(values) {
  const xs=values.toSorted((a,b)=>a-b);
  const at=p=>{
    const i=p*(xs.length-1),lo=Math.floor(i);
    return xs[lo]+(xs[Math.ceil(i)]-xs[lo])*(i-lo);
  };
  if (!xs.length) return {gap:null,sd:null};
  const center=xs.reduce((a,b)=>a+b,0)/xs.length;
  return {gap:at(.9)-at(.1),sd:Math.sqrt(xs.reduce((s,x)=>s+(x-center)**2,0)/xs.length)};
}

// Recompute training summaries from the stored bitsets and receipts independently
// of the study's analyzer. This also checks catalog column ordering and shrinkage.
function summaryOf(forced,natural,forcedTotals,naturalTotals) {
  const games=new Map(), n=natural.rows.length;
  let wins=0;
  for (const [id,rep,win] of natural.rows) {
    const k=id+"/"+rep, v=games.get(k) ?? {n:0,w:0};
    v.n++;v.w+=win; games.set(k,v); wins+=win;
  }
  const residual=Array(natural.names.length).fill(0);
  for (const [id,rep,win,basket] of natural.rows) {
    const v=games.get(id+"/"+rep);
    for (const i of new Set(basket)) residual[i]+=win-v.w/v.n;
  }
  const raw=naturalTotals.wins.flatMap((w,i)=>naturalTotals.held[i]>=20 ? [w/naturalTotals.held[i]] : []);
  const f=distribution(forcedTotals.wins.map(w=>w/forced.rows.length));
  const a=distribution(residual.map((r,i)=>wins/n+r/(naturalTotals.held[i]+25)));
  return {forcedGap:f.gap,forcedSD:f.sd,naturalGap:a.gap,naturalSD:a.sd,naturalRawGap:distribution(raw).gap,
    eligible:raw.length,coverage:naturalTotals.held.filter(n=>n>0).length};
}

function verifyLens(lens,archive,prices) {
  assert.equal(lens.schema,1);
  assert.equal(lens.item,"叠影透镜");
  assert.equal(lens.studySignature,archive.signature,"透镜机理对照的战斗规则签名");
  assert.equal(lens.layoutSignature,panel.layoutSignature);
  assert.deepEqual(lens.prices,prices,"透镜诊断须按初价采购");
  assert.deepEqual(lens.grant,archive.grant);
  assert.equal(lens.offset,70000);
  assert.equal(lens.count,56);
  assert.equal(lens.rows.length,lens.count);
  const seeds=new Set(), stratum=new Set(), metrics=["basic","skill","blocked","ultimate","charge"];
  for (const [i,r] of lens.rows.entries()) {
    assert.equal(r.index,lens.offset+i,"独立诊断采购索引");
    assert.ok(!seeds.has(r.purchaseSeed),"透镜采购种子重复");
    seeds.add(r.purchaseSeed);
    assert.ok(boards.has(r.boardId) && (r.replicate===0 || r.replicate===1));
    const key=r.boardId+"/"+r.replicate;
    assert.ok(!stratum.has(key),"透镜诊断区组战场重复");
    stratum.add(key);
    if ((i+1)%blockSize===0) stratum.clear();
    assert.equal(r.basket[0],lens.item);
    const cost=r.basket.reduce((n,name)=>n+prices[name],0);
    assert.equal(cost+r.wallet.fragments,lens.grant.fragments);
    for (const arm of [r.active,r.control]) {
      assert.equal(typeof arm.win,"boolean");
      assert.ok(Number.isSafeInteger(arm.throws) && arm.throws>0 && arm.throws<=350);
      assert.deepEqual(Object.keys(arm.activations).sort(),metrics.slice().sort());
      for (const value of Object.values(arm.activations)) assert.ok(Number.isSafeInteger(value) && value>=0);
      assert.equal(arm.attempts,metrics.reduce((n,k)=>n+arm.activations[k],0),"玩家方发动分母");
    }
  }
  assert.deepEqual(lens.summary,require("./shop-lens-check.cjs").summarize(lens.rows),"透镜机理摘要应可由逐局行复算");
}

function verifyArchive(a,livePrices) {
  assert.equal(a.schema,1);
  const {units}=a;
  for (const currency of ["jade","fragments","power"])
    assert.ok(Number.isSafeInteger(units?.[currency]) && units[currency]>0,"每份资源量须为正整数 "+currency);
  assert.deepEqual(a.grant,{jade:2*units.jade,fragments:6*units.fragments,power:2*units.power},
    "研究预算须为留档面额的 2/6/2 配比");
  assert.deepEqual(Object.keys(a.catalog).sort(),a.names.slice().sort(),"商品目录须完整");
  const kinds=a.names.map(n=>a.catalog[n].kind);
  assert.ok(kinds.filter(k=>k==="curio").length>=40 && kinds.filter(k=>k==="blessing").length>=20 &&
    kinds.every(k=>k==="curio" || k==="blessing"),"奇物和祝福数量");
  assert.deepEqual(a.panel.map(e=>e.boardId).sort(),[...boards].sort(),"七种目标");
  assert.equal(new Set(a.candidates.map(c=>c.name)).size,a.candidates.length,"候选重复");
  assert.deepEqual(Object.keys(a.training).sort(),a.candidates.map(c=>c.name).sort(),"所有候选保留完整训练样本");
  const before=a.candidates.find(c=>c.name==="before"), chosen=a.candidates.find(c=>c.name===a.chosen);
  assert.ok(before && chosen,"缺少旧价或最终选择");
  if (livePrices) assert.deepEqual(livePrices,chosen.prices,"游戏现价与采用的价表不一致");
  const qualifies=c=>Object.values(c.prices).filter(p=>p>=100&&p<=200).length>a.names.length/2;
  assert.ok(qualifies(chosen),"多数现价应落在 100–200");
  let battleCount=0;
  function verifyStage(stage,phase,candidate) {
    const totals={};
    for (const mode of ["forced","natural"]) {
      const cohort=stage[mode], label=[phase,candidate.name,mode].join(" / ");
      assert.deepEqual(cohort.names,a.names,label+" · 目录顺序");
      assert.deepEqual(cohort.grant,a.grant,label+" · 预算");
      assert.deepEqual(cohort.prices,candidate.prices,label+" · 价表");
      assert.equal(cohort.signature,a.signature,label+" · 规则签名");
      assert.equal(cohort.mode,mode,label+" · 采购组");
      assert.deepEqual([cohort.offset,cohort.rows.length],a.stages[phase][mode],label+" · 研究区间");
      totals[mode]=verifyCohort(cohort,label);
      battleCount+=totals[mode].battles;
      if (mode==="natural") {
        assert.ok(cohort.rows.every(row=>row.length===6),label+" · 缺少可负担货架曝光");
        for (const [,,,basket] of cohort.rows) {
          const curios=basket.filter(i=>a.catalog[a.names[i]].kind==="curio");
          assert.equal(new Set(curios).size,curios.length,label+" · 同一奇物重复购买");
        }
      }
    }
    return summaryOf(stage.forced,stage.natural,totals.forced,totals.natural);
  }
  for (const candidate of a.candidates) {
    const training=a.training[candidate.name];
    const computed=verifyStage(training,"train",candidate);
    for (const [key,value] of Object.entries(computed)) {
      const reported=candidate.summary[key];
      assert.ok(value===reported || (Number.isFinite(reported) && Number.isFinite(value) &&
        Math.abs(value-reported)<1e-12),"训练汇总 "+candidate.name+" / "+key);
    }
    for (const mode of ["forced","natural"]) verifyPair(a.training.before[mode],training[mode],"训练 "+candidate.name);
  }
  const score=({summary})=>.75*summary.forcedSD+.25*summary.naturalSD;
  assert.equal(score(chosen),Math.min(...a.candidates.filter(qualifies).map(score)),
    "选价应最小化训练期 75% 指定首购标准差与 25% 自然校正标准差的加权和");
  const baseline=verifyStage(a.verification.before,"verify",before);
  const final=verifyStage(a.verification.after,"verify",chosen);
  for (const mode of ["forced","natural"]) verifyPair(a.verification.before[mode],a.verification.after[mode],"独立验证");
  const shelves={};
  for (const [key,candidate] of [["before",before],["after",chosen]]) {
    const shelf=a.randomShelf[key];
    assert.deepEqual(shelf.prices,candidate.prices,"随机货架价表 "+key);
    assert.deepEqual(shelf.grant,a.grant,"随机货架预算 "+key);
    assert.deepEqual(shelf.names,a.names,"随机货架商品顺序 "+key);
    assert.equal(shelf.layoutSignature,panel.layoutSignature,"随机货架校验关");
    shelves[key]=verifyShelf(shelf);
    battleCount+=shelf.rows.length;
  }
  verifyPair(shelves.before,shelves.after,"随机货架配对");
  const independent=[a.training.before.natural,a.training.before.forced,
    a.verification.before.natural,a.verification.before.forced,shelves.before];
  if (a.lens) {
    verifyLens(a.lens,a,before.prices);
    independent.push(a.lens);
  }
  verifyDisjoint(independent);
  return {battleCount,lensBattles:(a.lens?.count ?? 0)*2,items:a.names.length,candidates:a.candidates.length,
    chosen:chosen.name,before:baseline,after:final};
}

module.exports = {verifyCohort,verifyPair,verifyDisjoint,verifyRaw,verifyArchive,itemProfiles};

if (require.main===module) {
  try {
    const {values,positionals}=require("node:util").parseArgs({
      options:{"archive-only":{type:"boolean"}},allowPositionals:true});
    if (positionals.length>1) throw Error("用法：node tests/shop-study-verify.cjs [归档.json] [--archive-only]");
    const archive=positionals[0] ?? path.join(__dirname,"../完整游戏设计/体验/碎片商店逐件样本.json");
    const doc=JSON.parse(fs.readFileSync(archive,"utf8"));
    const sampler=require("./shop-sample.cjs");
    const sameRules=doc.signature===sampler.simulationSignature();
    const live=sameRules && !values["archive-only"] ? sampler.priceTable() : null;
    const checked=verifyArchive(doc,live);
    if (!positionals.length && !values["archive-only"]) {
      const report=path.join(path.dirname(archive),"碎片商店逐件校验.md");
      const generated=require("./shop-study.cjs").formatReport(doc);
      assert.equal(fs.readFileSync(report,"utf8").replaceAll("\r\n","\n").trimEnd(),generated.trimEnd(),
        "已发布报告与存档逐单复算结果不同");
    }
    console.log(JSON.stringify({...checked,checkedLivePrices:Boolean(live)},null,2));
  } catch (e) { console.error(e); process.exitCode=1; }
}
