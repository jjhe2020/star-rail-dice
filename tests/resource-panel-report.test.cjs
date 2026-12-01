"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {summarizePanel,renderPanelReport} = require("./fixtures/resource-panel-report.cjs");

const keys = ["jade","fragments","power"];
const map = make => Object.fromEntries(keys.map(k => [k,make(k)]));
const units = {jade:80,fragments:60,power:14};
const shares = map(arm => map(k => arm === k ? 6 : 2));
const boards = ["清","精","舱","车","站","首","会"].map((mode,i) => ({mode,modeName:mode,
  boardId:mode+"1",weight:1/7,title:"测试图",goal:"测试目标",cardId:"10A",sourcePosition:1,batch:10,level:10}));

// Each shopping seed is a cluster. Adding identical battle replicates changes
// the nominal fight count but must not manufacture new independent observations.
function fixture(seeds = 4, battleSeeds = 2, alwaysWin = false) {
  const rows = Array.from({length:seeds}, (_,index) => {
    const purchases = map(arm => {
      const grant = map(k => units[k]*shares[arm][k]);
      return {grant,wallet:map(() => 0),spent:{...grant},rosterHash:arm+index,
        members:[{name:"三月七"},{name:"丹恒"},{name:"黑塔"},{name:"艾丝妲"}],
        cones:{"物穰":{holder:"黑塔",rank:1}},teamGoods:{"护盾":2},
        counts:{warps:1,uniqueHeroes:4,uniqueCones:1,goods:2,relics:4,equippedRelics:2}};
    });
    const battles = [];
    for (const [i,b] of boards.entries()) for (let rep=0; rep<battleSeeds; rep++) for (const arm of keys) {
      const win = alwaysWin || (i === 0 && arm === "jade" && index !== 0);
      battles.push({arm, boardId:b.boardId, replicate:rep, rosterHash:purchases[arm].rosterHash,
        battleSeed:i*1000 + rep, formationSeed:i*1000 + rep + 100, win, throws:win?6:13,
        hpRatio:win?.8:.2, reason:win?"取胜":"失利",
        objective:{values:[6,10],points:[2,1],car:2,score:3,podHp:7,podMaxHp:14,kills:3}});
    }
    return {index,purchaseSeed:100+index,purchases,battles};
  });
  return {schema:1,panel:{version:"resource-panel-v1",curveVersion:3,boards},
    config:{seeds,battleSeeds,offset:0},signature:"test",units,shares,rows};
}

test("panel scores weight each objective, replicate and purchasing seed fairly", () => {
  const raw = fixture(), s = summarizePanel(raw);
  assert.equal(s.fights,168);
  assert.equal(s.overall.jade.wins,6);
  assert.equal(s.overall.jade.rate,6/56);
  assert.equal(s.byBoard[0].arms.jade.rate,6/8);
  assert.equal(s.byBoard[0].differing,6);
  assert.equal(s.byBoard[1].differing,0);
  assert.equal(s.byBoard[1].pressure,"接近全败");
  assert.deepEqual(s.byBoard[4].lossProgress.jade.means,[2,1]);
  assert.equal(s.pairs[0].leftHigher,3);
  assert.equal(s.pairs[0].tied,1);
  assert.equal(s.overall.jade.winThrows,6);
  assert.equal(s.overall.fragments.winThrows,null);
  assert.equal(s.shopping.jade.exactRosters,4);
  assert.deepEqual(s.shopping.jade.teamGoods,[["护盾",8]]);
  assert.deepEqual(s.shopping.jade.recruited,[["艾丝妲",4]]);
  const report = renderPanelReport(raw,s);
  assert.match(report,/480 \/ 120 \/ 28/);
  assert.match(report,/160 \/ 360 \/ 28/);
  assert.match(report,/160 \/ 120 \/ 84/);
  assert.match(report,/左高 \/ 平 \/ 右高/);
  assert.match(report,/战斗种子 \/ 编制种子/);
  assert.doesNotMatch(report,/NaN|Infinity|undefined/);
});

test("duplicated dice outcomes cannot narrow purchase-paired confidence intervals", () => {
  const a = summarizePanel(fixture(4,2)), b = summarizePanel(fixture(4,5));
  assert.equal(b.fights, a.fights*2.5);
  assert.deepEqual(a.pairs,b.pairs);
  const same = summarizePanel(fixture(1,2,true)).pairs[0];
  assert.equal(same.difference,0);
  assert.ok(same.ci[0] < -.1 && same.ci[1] > .1);
  assert.match(same.conclusion,/无法判定/);
});

test("shopping-seed sign tests omit ties, correct all three comparisons and reverse symmetrically", () => {
  // Three untied seeds with the same winner have a two-sided probability 2/8.
  const few = summarizePanel(fixture(4)).pairs[0];
  assert.deepEqual([few.leftHigher,few.tied,few.rightHigher],[3,1,0]);
  assert.ok(Math.abs(few.signExactP-.25)<1e-14);
  assert.ok(Math.abs(few.signHolmP-.75)<1e-14);
  const flat = summarizePanel(fixture(4,2,true));
  assert.ok(flat.pairs.every(p => p.tied===4 && p.signExactP===1 && p.signHolmP===1));

  const raw = fixture(9), summary = summarizePanel(raw);
  const forward = summary.pairs[0];
  assert.ok(forward.ci[0]<0 && forward.ci[1]>0 && forward.signHolmP<.05);
  assert.match(renderPanelReport(raw,summary), /星琼六份比宇宙碎片六份更常领先/);
  // Reverse both arm labels in each paired battle. The same eight seeds now
  // favor fragments over jade, with unchanged exact and adjusted p-values.
  for (const row of raw.rows) for (const fight of row.battles) {
    if (fight.arm==="jade") fight.arm="fragments";
    else if (fight.arm==="fragments") fight.arm="jade";
    fight.rosterHash=row.purchases[fight.arm].rosterHash;
  }
  const reversed=summarizePanel(raw), reverse=reversed.pairs[0];
  assert.deepEqual([reverse.leftHigher,reverse.tied,reverse.rightHigher],[0,1,8]);
  assert.equal(reverse.signExactP,forward.signExactP);
  assert.equal(reverse.signHolmP,forward.signHolmP);
  assert.match(renderPanelReport(raw,reversed), /宇宙碎片六份比星琼六份更常领先/);
});

test("missing or duplicate fights, altered rosters, budgets and broken pairing are rejected", () => {
  const variants = [
    raw => raw.rows[0].battles.pop(),
    raw => raw.rows[0].battles.push(raw.rows[0].battles[0]),
    raw => {raw.rows[0].battles[1].formationSeed++;},
    raw => {raw.rows[1].battles[0].battleSeed++;},
    raw => {raw.rows[0].battles[0].rosterHash = "another build";},
    raw => {raw.rows[0].purchases.jade.grant.jade++;},
    raw => {raw.rows[0].purchases.power.spent.power--;},
    raw => {raw.rows[1].purchaseSeed = raw.rows[0].purchaseSeed;}
  ];
  for (const mutate of variants) {
    const raw = fixture();
    mutate(raw);
    assert.throws(() => summarizePanel(raw));
  }
});
