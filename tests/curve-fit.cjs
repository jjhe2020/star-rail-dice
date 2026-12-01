'use strict';
const fs = require('node:fs');
const path = require('node:path');

// The input contains fixed-pressure campaigns, before the small variation in
// enemy formation. Pool observed reversals before inverting the response.
function invert(groups, spread) {
  const blocks = [];
  for (const [index, group] of groups.entries()) {
    blocks.push({first:index, last:index, sum:group.sum, weight:group.weight});
    while (blocks.length > 1) {
      const right = blocks.at(-1), left = blocks.at(-2);
      if (left.sum / left.weight >= right.sum / right.weight) break;
      blocks.pop();
      left.last = right.last;
      left.sum += right.sum;
      left.weight += right.weight;
    }
  }
  const rates = [];
  for (const block of blocks) {
    for (let i = block.first; i <= block.last; i++) rates.push(block.sum / block.weight);
  }
  const xs = groups.map(group => group.pressure);
  function rateAt(x) {
    if (x <= xs[0]) return rates[0];
    const right = xs.findIndex(value => value >= x);
    if (right < 0) return rates.at(-1);
    const left = right - 1, fraction = (x - xs[left]) / (xs[right] - xs[left]);
    return rates[left] + fraction * (rates[right] - rates[left]);
  }
  function meanRate(center) {
    const lo = center - spread, hi = center + spread;
    const points = [lo, ...xs.filter(x => x > lo && x < hi), hi];
    let area = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      area += (b-a) * (rateAt(a) + rateAt(b)) / 2;
    }
    return area / (2 * spread);
  }
  return Array.from({length:11}, (_, index) => {
    const target = (70 - 6 * index) / 100;
    let lo = xs[0], hi = xs.at(-1);
    if (target > meanRate(lo) || target < meanRate(hi)) throw Error('标定压力范围没有包住目标通关率');
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (meanRate(mid) > target) lo = mid;
      else hi = mid;
    }
    return Number(((lo + hi) / 2).toFixed(2));
  });
}

function fit(groups, spread, refinement, adjustments) {
  const counts = groups.map(g => ({
    pressure:g.pressure, sum:g.outcomes.split('1').length - 1 + 0.5, weight:g.outcomes.length + 1
  }));
  const initial = invert(counts, spread);
  if (!refinement) return initial;
  // These campaigns already include formation variation. Regularize their
  // measured rates toward the initial fit, then smooth only nearby pressures.
  const {groups:observed, priorRuns, bandwidth} = refinement;
  const corrected = observed.map((g, i) => {
    if (g.pressure !== initial[i]) throw Error('复标数据与首轮压力不符');
    const target = (70 - 6 * i) / 100;
    return {pressure:g.pressure, sum:g.clears + 0.5 + priorRuns * target, weight:g.runs + 1 + priorRuns};
  });
  const table = invert(corrected, bandwidth);
  if (!adjustments) return table;
  const calibrated = table.slice();
  for (const {level, between, wins} of adjustments.levels) {
    const [low, high] = between.map(grade => table[grade - 10]);
    if (low === high) {
      calibrated[level - 10] = low;
    } else {
      const target = (70 - 6 * (level - 10)) / 100;
      const mix = (wins[0] - target * adjustments.runs) / (wins[0] - wins[1]);
      if (mix < 0 || mix > 1) throw Error('附近实测档位没有包住目标');
      calibrated[level - 10] = Number((low + mix * (high - low)).toFixed(2));
    }
  }
  return calibrated;
}

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, '../完整游戏设计/体验/难度标定样本.json');
  const {groups, formationSpread, refinement, adjustments} = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify(fit(groups, formationSpread, refinement, adjustments)));
}
module.exports = {fit};
