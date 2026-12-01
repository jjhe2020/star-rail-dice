"use strict";

const assert = require("node:assert/strict");
const {exactSignP,holmAdjusted} = require("./resource-pair-stats.cjs");

const currencies = ["jade", "fragments", "power"];
const names = {jade:"星琼", fragments:"宇宙碎片", power:"开拓力"};
const pairings = [["jade","fragments"], ["jade","power"], ["fragments","power"]];
const margin = 0.10;
const mean = xs => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const currencyMap = make => Object.fromEntries(currencies.map(k => [k, make(k)]));
const seedOK = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const keyOf = (boardId, replicate) => JSON.stringify([boardId,replicate]);

// For independent bounded [0,1] values X, exp(t X) lies below the chord
// joining its endpoint values. The Bernoulli KL-Chernoff tail bound therefore
// applies also to the mean of fractional, per-shopping-seed win differences.
function upperMean(observed, count, error) {
  if (observed === 1) return 1;
  if (observed === 0) return -Math.expm1(Math.log(error) / count);
  const threshold = -Math.log(error) / count;
  let low = observed, high = 1;
  for (let i = 0; i < 55; i++) {
    const p = (low + high) / 2;
    if (p === low || p === high) break;
    const kl = observed * Math.log(observed / p)
      + (1 - observed) * (Math.log1p(-observed) - Math.log1p(-p));
    if (kl > threshold) high = p;
    else low = p;
  }
  return high;
}

function comparePaired(seeds, left, right) {
  const differences = seeds.map(r => r[left] - r[right]);
  const positive = mean(differences.map(x => Math.max(0, x)));
  const negative = mean(differences.map(x => Math.max(0, -x)));
  // Two components, two tails, three comparisons. Each seed enters once.
  const error = .05 / (4 * pairings.length);
  const upper = x => upperMean(x, seeds.length, error);
  const lower = x => 1 - upper(1 - x);
  const ci = [lower(positive) - upper(negative), upper(positive) - lower(negative)];
  const difference = mean(differences);
  let conclusion = "无法判定是否在容差内";
  if (ci[0] >= -margin && ci[1] <= margin) conclusion = "落在容差内";
  else if (ci[0] > margin) conclusion = "左侧优势超过容差";
  else if (ci[1] < -margin) conclusion = "右侧优势超过容差";
  const leftHigher = differences.filter(x => x > 0).length, rightHigher = differences.filter(x => x < 0).length;
  return {left, right, seeds:seeds.length, difference, ci, conclusion, leftHigher, rightHigher,
    tied:seeds.length-leftHigher-rightHigher, signExactP:exactSignP(leftHigher,rightHigher)};
}

function combatStats(fights) {
  const wins = fights.filter(f => f.win), losses = fights.filter(f => !f.win);
  const throws = rows => rows.length ? mean(rows.map(r => r.throws)) : null;
  return {wins:wins.length, losses:losses.length, fights:fights.length, rate:wins.length / fights.length,
    winThrows:throws(wins), lossThrows:throws(losses), hpRatio:mean(fights.map(r => r.hpRatio))};
}

// Show endpoint progress in the game's native units for that objective. A proxy
// progress value never adds a partial win to the panel's primary score.
function lossProgress(mode, losses) {
  const labels = {清:"已击倒 / 9", 会:"已击倒 / 10", 精:"精英剩余生命", 首:"首领剩余生命",
    舱:"守卫积分 / 6 · 舱剩余生命", 车:"已过路段 / 4", 站:"西站 / 3 · 东站 / 3"};
  const label = labels[mode];
  assert.ok(label, "未知目标类型 "+mode);
  if (!losses.length) return {label, means:null};
  const values = losses.map(f => {
    const g = f.objective;
    if (mode === "精" || mode === "首") return [g.values[0] / g.values[1]];
    if (mode === "舱") return [g.score, g.podHp / g.podMaxHp];
    if (mode === "车") return [g.car];
    if (mode === "站") return g.points;
    return [g.kills];
  });
  assert.ok(values.every(row => row.length === values[0].length && row.every(Number.isFinite)),
    "败局目标进度无效");
  return {label, means:values[0].map((_,i) => mean(values.map(v => v[i])))};
}

function ranked(items) {
  return [...items.entries()].sort(([a,x], [b,y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
}

function countsOf(iterable) {
  const counts = new Map();
  for (const name of iterable) counts.set(name, (counts.get(name) || 0) + 1);
  return ranked(counts);
}

function shoppingStats(purchases) {
  const rows = purchases.length;
  const avgCurrency = field => currencyMap(k => mean(purchases.map(p => p[field][k])));
  const avgCount = field => mean(purchases.map(p => p.counts[field]));
  const acquired = new Map();
  for (const purchase of purchases) for (const [name,count] of Object.entries(purchase.teamGoods)) {
    acquired.set(name, (acquired.get(name) || 0) + count);
  }
  const recruited = countsOf(purchases.flatMap(p => p.members.slice(3).map(m => m.name)));
  // Count the presence of each cone once per build. Its rank and holder remain in raw data.
  const cones = countsOf(purchases.flatMap(p => Object.keys(p.cones)));
  return {rows, grant:purchases[0].grant, spent:avgCurrency("spent"), wallet:avgCurrency("wallet"),
    exactRosters:new Set(purchases.map(p => p.rosterHash)).size,
    warps:avgCount("warps"), uniqueHeroes:avgCount("uniqueHeroes"), uniqueCones:avgCount("uniqueCones"),
    goods:avgCount("goods"), relics:avgCount("relics"), equippedRelics:avgCount("equippedRelics"),
    relicWork:purchases.every(p=>Number.isInteger(p.counts.farms)) ? {
      farms:avgCount("farms"),salvaged:avgCount("salvaged"),upgrades:avgCount("upgradeActions"),
      crystalsSpent:avgCount("crystalsSpent"),crystalsLeft:avgCount("crystalsLeft")
    } : null,
    noShopPurchase:purchases.filter(p => p.counts.goods === 0).length,
    recruited, cones, teamGoods:ranked(acquired)};
}

function validate(raw) {
  assert.equal(raw.schema, 1, "不支持这版原始数据");
  const {boards} = raw.panel, {seeds, offset, battleSeeds} = raw.config;
  assert.ok(Number.isSafeInteger(seeds) && seeds >= 1 && Number.isSafeInteger(offset) && offset >= 0,
    "采购种子范围无效");
  assert.ok(Number.isSafeInteger(battleSeeds) && battleSeeds >= 1, "复本数无效");
  assert.equal(raw.rows.length, seeds, "采购种子数量不齐");
  assert.equal(boards.length, 7, "校验集必须覆盖七种主线目标");
  assert.equal(new Set(boards.map(b => b.boardId)).size, boards.length, "校验布局重复");
  assert.equal(new Set(boards.map(b => b.mode)).size, boards.length, "目标类型重复");
  assert.ok(boards.every(b => Number.isFinite(b.weight) && b.weight > 0 && b.weight === boards[0].weight), "目标须等权");
  const ids = new Set(boards.map(b => b.boardId)), indices = new Set(), buyers = new Set(), battles = new Map();
  for (const arm of currencies) for (const k of currencies) {
    assert.equal(raw.shares[arm][k], k === arm ? 6 : 2, "预算份数不符");
    assert.ok(Number.isSafeInteger(raw.units[k]) && raw.units[k] > 0, "每份数量无效");
  }
  for (const row of raw.rows) {
    assert.ok(Number.isSafeInteger(row.index) && row.index >= offset && row.index < offset + seeds
      && !indices.has(row.index), "采购编号缺失、重复或越界");
    assert.ok(seedOK(row.purchaseSeed) && !buyers.has(row.purchaseSeed), "采购种子无效或重复");
    indices.add(row.index); buyers.add(row.purchaseSeed);
    for (const arm of currencies) {
      const p = row.purchases[arm];
      assert.ok(p && typeof p.rosterHash === "string" && p.rosterHash.length, "缺少采购阵容指纹");
      for (const k of currencies) {
        assert.equal(p.grant[k], raw.shares[arm][k] * raw.units[k], "到账与份数不符");
        assert.ok(Number.isSafeInteger(p.wallet[k]) && p.wallet[k] >= 0, "剩余资源无效");
        assert.equal(p.spent[k], p.grant[k] - p.wallet[k], "净支出与余额不符");
      }
      for (const k of ["warps","goods","relics","equippedRelics","uniqueHeroes","uniqueCones"])
        assert.ok(Number.isSafeInteger(p.counts[k]) && p.counts[k] >= 0, "采购计数无效");
      if (Object.hasOwn(p.counts,"farms")) {
        const c=p.counts;
        for(const field of ["farms","salvaged","upgradeActions","crystalsSpent","crystalsLeft"])
          assert.ok(Number.isSafeInteger(c[field]) && c[field]>=0,"遗器采购计数无效");
        assert.equal(c.farms*2,c.relics,"刷取总件数与次数不符");
        assert.equal(c.equippedRelics+c.salvaged,c.relics,"已穿戴和分解数须解释全部掉落");
        assert.equal(c.crystalsSpent+c.crystalsLeft,c.farms+c.salvaged,"晶块来源与去向不符");
      }
    }
    const seen = new Set();
    for (const f of row.battles) {
      assert.ok(currencies.includes(f.arm) && ids.has(f.boardId), "出现未知预算或布局");
      assert.ok(Number.isInteger(f.replicate) && f.replicate >= 0 && f.replicate < battleSeeds, "复本编号无效");
      const key = keyOf(f.boardId, f.replicate), cell = JSON.stringify([f.arm,key]);
      assert.ok(!seen.has(cell), "同一阵容重复统计同一战场复本");
      seen.add(cell);
      assert.equal(f.rosterHash, row.purchases[f.arm].rosterHash, "战斗阵容与采购记录不符");
      assert.ok(seedOK(f.battleSeed) && seedOK(f.formationSeed), "战斗种子无效");
      if (battles.has(key)) assert.deepEqual([f.battleSeed,f.formationSeed], battles.get(key), "战场或编制未配对");
      else battles.set(key, [f.battleSeed,f.formationSeed]);
      assert.ok(typeof f.win === "boolean" && Number.isSafeInteger(f.throws) && f.throws >= 0 &&
        Number.isFinite(f.hpRatio) && f.hpRatio >= 0 && f.hpRatio <= 1, "战果字段无效");
    }
    assert.equal(seen.size, currencies.length * boards.length * battleSeeds, "采购样本缺少配对战斗");
  }
  return battles;
}

function summarizePanel(raw) {
  const streams = validate(raw);
  const fights = raw.rows.flatMap(r => r.battles);
  const seeds = raw.rows.map(row => currencyMap(k => combatStats(row.battles.filter(f => f.arm === k)).rate));
  const overall = currencyMap(k => combatStats(fights.filter(f => f.arm === k)));
  const shopping = currencyMap(k => shoppingStats(raw.rows.map(r => r.purchases[k])));
  const byBoard = raw.panel.boards.map(board => {
    const sub = fights.filter(f => f.boardId === board.boardId);
    const arms = currencyMap(k => combatStats(sub.filter(f => f.arm === k)));
    const rates = currencies.map(k => arms[k].rate);
    const pooled = mean(rates);
    let differing = 0;
    for (const row of raw.rows) {
      const cells = new Map();
      for (const f of row.battles.filter(f => f.boardId === board.boardId)) {
        if (!cells.has(f.replicate)) cells.set(f.replicate, new Set());
        cells.get(f.replicate).add(f.win);
      }
      differing += [...cells.values()].filter(outcomes => outcomes.size > 1).length;
    }
    return {board, arms, pooled, spread:Math.max(...rates) - Math.min(...rates), differing,
      lossProgress:currencyMap(k => lossProgress(board.mode,sub.filter(f => f.arm === k && !f.win))),
      cells:raw.rows.length * raw.config.battleSeeds, failures:countsOf(sub.filter(f => !f.win).map(f => f.reason)),
      pressure:pooled <= .10 ? "接近全败" : pooled >= .90 ? "接近全胜" : "有胜有负",
      streams:Array.from({length:raw.config.battleSeeds}, (_,i) => streams.get(keyOf(board.boardId, i)))};
  });
  const pairs = pairings.map(([left,right]) => comparePaired(seeds,left,right));
  const adjusted = holmAdjusted(pairs.map(p => p.signExactP));
  pairs.forEach((p,i) => {p.signHolmP = adjusted[i];});
  return {schema:1, signature:raw.signature, panelVersion:raw.panel.version, units:raw.units,
    seeds:raw.config.seeds, battleSeeds:raw.config.battleSeeds, fights:fights.length, overall, shopping, byBoard, pairs};
}

const fixed = (x, places = 1) => x === null ? "—" : x.toFixed(places);
const pct = x => fixed(100 * x) + "%";
const pp = x => (x > 0 ? "+" : "") + fixed(100 * x);
const probability = x => x < .001 ? x.toExponential(2) : x.toFixed(3);
const coinLine = (wallet, digits) => currencies.map(k => fixed(wallet[k], digits)).join(" / ");
const record = r => `${r.wins}/${r.fights}（${pct(r.rate)}）`;
const cell = value => String(value).replaceAll("|", "\\|").replace(/[\r\n]+/g," ");
const table = values => "| " + values.map(cell).join(" | ") + " |";
const frequent = items => items.length ? items.slice(0,3).map(([label,n]) => `${label}×${n}`).join("、") : "—";

function renderPanelReport(raw, s = summarizePanel(raw)) {
  const maxWins = Math.max(...currencies.map(k => s.overall[k].wins));
  const minWins = Math.min(...currencies.map(k => s.overall[k].wins));
  const leading = currencies.filter(k => s.overall[k].wins === maxWins).map(k => names[k]+"六份");
  const gap = (maxWins - minWins) / s.overall.jade.fights;
  const direction = s.pairs.filter(p => p.ci[0] > 0 || p.ci[1] < 0)
    .map(p => names[p.difference > 0 ? p.left : p.right]+"六份高于"+names[p.difference > 0 ? p.right : p.left]+"六份");
  const moreOften = s.pairs.filter(p => p.signHolmP < .05).map(p =>
    names[p.leftHigher > p.rightHigher ? p.left : p.right]+"六份比"+names[p.leftHigher > p.rightHigher ? p.right : p.left]+"六份更常领先");
  const observation = maxWins === minWins ? "三组预算的观察胜率相同。" :
    leading.join("、")+"在这批样本中的胜率最高，最高与最低相差 "+fixed(gap * 100)+" 个百分点。";
  const lines = [
    "# 混合预算校验报告", "",
    `本轮固定 **${s.seeds} 个采购种子**。每个种子分别按三种十份预算采购，购置后的每套阵容打七种目标，每个目标各打 ${s.battleSeeds} 个固定战场复本。共记录 ${s.fights.toLocaleString("en-US")} 个单盘结果。`, "",
    observation + (direction.length ? "平均胜率差的三组同时 95% 区间支持"+direction.join("、")+"。" : "平均胜率差的三组同时 95% 区间均覆盖零。") +
    (moreOften.length ? "按采购种子数，符号检验支持"+moreOften.join("、")+"。" : "按采购种子数，也未检出更常领先的一方。"), "",
    "## 三组预算打得怎样", "",
    "货币顺序为星琼 / 宇宙碎片 / 开拓力。每份原币数量为 **"+coinLine(s.units,0)+"**。各组从相同的初始三人、零余额和空装备出发，一次发款、采购和装配。各目标等权，每盘独立从完整阵容入场，仅打一次。", "",
    "| 六份给谁 | 份数 | 到账原币 | 胜场 / 场数（胜率） | 负场 | 胜局平均投数 | 负局平均投数 | 平均终局余血 |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const k of currencies) {
    const r = s.overall[k];
    lines.push(table([names[k], coinLine(raw.shares[k],0), coinLine(s.shopping[k].grant,0), record(r),
      r.losses, fixed(r.winThrows), fixed(r.lossThrows), pct(r.hpRatio)]));
  }
  lines.push("", "余血取每场全队终局剩余生命占该队初始生命的比例，胜负都计入。平均投数分别在胜局与负局内计算。", "",
    "## 同一个采购种子的配对差异", "",
    "| 左组 − 右组 | 平均胜率差（百分点） | 三组同时 95% 区间（百分点） | 对 ±10 个百分点的判断 |",
    "| --- | ---: | ---: | --- |");
  for (const p of s.pairs) lines.push(table([names[p.left]+" − "+names[p.right], pp(p.difference),
    p.ci.map(pp).join(" 至 "), p.conclusion]));
  lines.push("", "每个采购种子先在七个目标及其全部复本内求胜率，再比较两种配比。同一阵容的多盘结果合为一个样本。对每种子的正差和负差分别用有界均值的 KL-Chernoff 界估计，三对比较以 Bonferroni 校正。区间反映抽到不同采购结果的不确定性，战场布局与骰运固定。", "",
    "| 哪种采购队伍更常领先 | 左高 / 平 / 右高（种子） | 双侧符号检验 p | Holm 校正 p |", "| --- | ---: | ---: | ---: |");
  for (const p of s.pairs) lines.push(table([names[p.left]+" − "+names[p.right], [p.leftHigher,p.tied,p.rightHigher].join(" / "),
    probability(p.signExactP), probability(p.signHolmP)]));
  lines.push("", "只看同种子两套阵容谁胜场较多，打平单列。对于分出高低的采购种子，用左右各有一半机会领先作为零假设，进行双侧确切符号检验；同时比较固定三对，以 Holm 校正后的 p < 0.05 判断方向。每次领先一个或多个胜场都记一次。胜率差的大小和实际容差另见上表。", "",
    "这些差值衡量将四份预算从一种资源移到另一种后的整套阵容表现。现有兑换门槛、商品库存与搭配都会影响结果，单个原币的价值需要另设剂量对照。", "",
    "## 哪些目标区分了预算", "",
    "| 目标 · 布局 | 星琼六份 | 碎片六份 | 开拓力六份 | 三组分出不同胜负的配对 | 难度表现 | 最常见的失败原因（场） |",
    "| --- | ---: | ---: | ---: | ---: | --- | --- |");
  for (const item of s.byBoard) {
    const b = item.board;
    lines.push(table([b.modeName+" · "+b.boardId, ...currencies.map(k => record(item.arms[k])),
      item.differing+"/"+item.cells, item.pressure, frequent(item.failures.slice(0,1))]));
  }
  lines.push("", "每个配对固定采购种子、布局、敌方编制和战斗骰运。只要三种预算出现不同胜负，就计一个有区分的配对。合并三组后的胜率达到 90% 标记「接近全胜」，不超过 10% 标记「接近全败」。这些关卡仍按原权重计入。", "",
    "| 败局终点（各组仅对自己的败局求平均） | 星琼六份 | 碎片六份 | 开拓力六份 |", "| --- | ---: | ---: | ---: |");
  for (const item of s.byBoard) {
    const mode = item.board.mode;
    const metrics = currencies.map(k => {
      const {means} = item.lossProgress[k];
      return means ? means.map((x,i) => mode === "首" || mode === "精" || (mode === "舱" && i === 1)
        ? pct(x) : fixed(x)).join(" · ") : "—";
    });
    lines.push(table([item.board.modeName+" · "+item.lossProgress.jade.label, ...metrics]));
  }
  lines.push("", "## 买到了什么", "",
    "| 六份给谁 | 平均净支出 | 平均余额 | 平均跃迁次数 | 平均队员 / 光锥种类 | 平均全队商品件数 | 无商店购买（种子） | 平均遗器获取 / 穿戴 | 出现的购后阵容指纹数 |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const k of currencies) {
    const b = s.shopping[k];
    lines.push(table([names[k], coinLine(b.spent,1), coinLine(b.wallet,1), fixed(b.warps),
      fixed(b.uniqueHeroes)+" / "+fixed(b.uniqueCones), fixed(b.goods), b.noShopPurchase+"/"+s.seeds,
      fixed(b.relics)+" / "+fixed(b.equippedRelics), b.exactRosters+"/"+s.seeds]));
  }
  if(currencies.every(k=>s.shopping[k].relicWork)){
    lines.push("","| 六份给谁 | 平均刷取次数 | 平均分解件数 | 平均强化操作 | 平均晶块消耗 / 留存 |",
      "| --- | ---: | ---: | ---: | ---: |");
    for(const k of currencies){
      const r=s.shopping[k].relicWork;
      lines.push(table([names[k],fixed(r.farms),fixed(r.salvaged),fixed(r.upgrades),
        fixed(r.crystalsSpent)+" / "+fixed(r.crystalsLeft)]));
    }
  }
  lines.push("", "净支出按到账减余额计算，已扣除满阶返还。下表列各组最常见的三项购买结果。新角色和光锥按获得它的采购样本数计，全队商品按买入件数计。", "",
    "| 六份给谁 | 新招角色 | 持有光锥 | 购入全队商品 |", "| --- | --- | --- | --- |");
  for (const k of currencies) {
    const b = s.shopping[k];
    lines.push(table([names[k], frequent(b.recruited), frequent(b.cones), frequent(b.teamGoods)]));
  }
  const example = raw.rows[0];
  lines.push("", "## 固定条件与复现", "",
    `关卡组 \`${s.panelVersion}\`，难度曲线版本 \`${raw.panel.curveVersion}\`。采购编号从 ${raw.config.offset} 到 ${raw.config.offset+s.seeds-1}，首个记录的实际采购种子为 \`${example.purchaseSeed}\`。同一采购种子的三组共享初始货架与随机流；抽卡、买进商品后的货架刷新和遗器词条均按正式玩法生成。买手使用统一策略，余额保留，后续战斗不给补给。\n`,
    "| 校验布局 | 来自主线 | 测试批次 / 难度 | 胜利目标 | 权重 | 复本的战斗种子 / 编制种子 |",
    "| --- | --- | ---: | --- | ---: | --- |");
  for (const item of s.byBoard) {
    const b = item.board;
    lines.push(table([b.boardId+" "+b.title, b.cardId+" 第"+b.sourcePosition+"盘", b.batch+" / "+b.level, b.goal,
      "1/"+s.byBoard.length, item.streams.map(([battle,formation]) => battle+" / "+formation).join("；")]));
  }
  lines.push("", "模拟代码指纹 \`"+raw.signature+"\`。完整逐种子记录保留每笔预算的余额、阵容、装备及每场的目标进度、终局原因、投数与余血。", "");
  return lines.join("\n");
}

module.exports = {summarizePanel, renderPanelReport};
