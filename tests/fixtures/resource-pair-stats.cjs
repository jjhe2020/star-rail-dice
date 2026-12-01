"use strict";

const policies = ["jade", "fragments", "power"];
const pairs = [["jade", "fragments"], ["jade", "power"], ["fragments", "power"]];
const equivalenceMargin = 0.10;
const methods = {
  interval: "同种子的 A−B 通关率差按样本中的难度比例加权。对仅 A 胜和仅 B 胜分别反演独立伯努利 KL-Chernoff 界，三组配对共十二个单侧界用 Bonferroni 控制同时覆盖率至少 95%。",
  test: "双侧确切 McNemar 检验仅使用分歧种子，零假设为各难度层内两路线的单方胜出概率相同。三组比较用 Holm 校正。检验用于辨别方向，±10 个百分点的实际等价按同时区间单独判断。"
};

// Independent seeds may have different probabilities at different difficulty levels.
// AM–GM bounds their joint Bernoulli MGF by that of n trials at the average p.
// Each one-sided tail is thus bounded by exp(-n * KL(observed || p)).
function rateBounds(count, n) {
  const observed = count / n;
  const cutoff = Math.log(4 * pairs.length / 0.05) / n;
  function bound(outside) {
    let inside = observed;
    if (outside === inside) return inside;
    for (let i = 0; i < 60; i++) {
      const p = (outside + inside) / 2;
      if (p === outside || p === inside) break;
      let divergence = 0;
      if (count > 0) divergence += observed * Math.log(observed / p);
      if (count < n) divergence += (1 - observed) * (Math.log1p(-observed) - Math.log1p(-p));
      if (divergence > cutoff) outside = p;
      else inside = p;
    }
    return outside;
  }
  return [bound(0), bound(1)];
}

function mcnemar(onlyA, onlyB) {
  const n = onlyA + onlyB;
  const k = Math.min(onlyA, onlyB);
  if (n - 2 * k <= 1) return 1;
  // Sum the smaller binomial tail from its largest term down, avoiding early underflow.
  let logMass = -n * Math.LN2;
  for (let i = 1; i <= k; i++) logMass += Math.log((n - i + 1) / i);
  let relativeMass = 1, sum = 1;
  for (let i = k; i > 0; i--) {
    relativeMass *= i / (n - i + 1);
    sum += relativeMass;
    if (relativeMass < Number.EPSILON * sum) break;
  }
  return Math.min(1, Math.max(Number.MIN_VALUE, 2 * Math.exp(logMass + Math.log(sum))));
}

// Return Holm-adjusted probabilities in the original comparison order.
function holmAdjusted(values) {
  const order = values.map((p,index) => ({p,index})).sort((a,b) => a.p-b.p);
  const adjusted = new Array(values.length);
  let previous = 0;
  for (const [i, item] of order.entries()) {
    previous = Math.max(previous, Math.min(1, (order.length-i)*item.p));
    adjusted[item.index] = previous;
  }
  return adjusted;
}

function compare(rows) {
  const bySeed = new Map();
  for (const row of rows) {
    if (row.policy === "neutral") continue;
    if (!policies.includes(row.policy) || !Number.isSafeInteger(row.seed) ||
        !Number.isSafeInteger(row.level) || typeof row.won !== "boolean" ||
        !Number.isSafeInteger(row.wonBoards) || row.wonBoards < 0) throw Error("路线的配对战果无效");
    if (!bySeed.has(row.seed)) bySeed.set(row.seed, {level:row.level, runs:new Map()});
    const group = bySeed.get(row.seed);
    if (group.level !== row.level) throw Error("同一种子有不同难度");
    if (group.runs.has(row.policy)) throw Error("同一种子重复了同一路线");
    group.runs.set(row.policy, row);
  }
  if (!bySeed.size || [...bySeed.values()].some(g => g.runs.size !== policies.length))
    throw Error("每个配对种子都需要三条资源路线");

  const n = bySeed.size;
  const results = pairs.map(([a,b]) => {
    let onlyA = 0, onlyB = 0, boardDifference = 0;
    for (const {runs} of bySeed.values()) {
      const left = runs.get(a), right = runs.get(b);
      if (left.won && !right.won) onlyA++;
      if (!left.won && right.won) onlyB++;
      boardDifference += left.wonBoards - right.wonBoards;
    }
    const left = rateBounds(onlyA,n), right = rateBounds(onlyB,n);
    const lo = left[0] - right[1], hi = left[1] - right[0];
    let practicalVerdict = "uncertain";
    if (lo >= -equivalenceMargin && hi <= equivalenceMargin) practicalVerdict = "equivalent";
    if (lo > equivalenceMargin) practicalVerdict = "a-over-margin";
    if (hi < -equivalenceMargin) practicalVerdict = "b-over-margin";
    return {a,b,n,onlyA,onlyB,difference:(onlyA-onlyB)/n,meanBoardDifference:boardDifference/n,
      ciFamily95:[lo,hi],mcnemarExactP:mcnemar(onlyA,onlyB),equivalenceMargin,practicalVerdict,methods};
  });
  const adjusted = holmAdjusted(results.map(r => r.mcnemarExactP));
  results.forEach((result,i) => {result.holmAdjustedP = adjusted[i];});
  return results;
}

module.exports = {compare, exactSignP:mcnemar, holmAdjusted};
