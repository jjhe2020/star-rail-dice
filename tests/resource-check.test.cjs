"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parse,snapshot,compare}=require("./resource-check.cjs");

test("日常校验使用十份混合预算，不接受自动调价或整趟参数",()=>{
  const options=parse(["--units=80,60,14","--offset=128","--workers=1"]);
  assert.deepEqual(options.units,{jade:80,fragments:60,power:14});
  assert.deepEqual([options.seeds,options.battleSeeds,options.offset],[64,2,128]);
  assert.throws(()=>parse(["--apply=true"]),/未知参数/);
  assert.throws(()=>parse(["--routes=96"]),/未知参数/);
  assert.throws(()=>parse(["--seeds=64","--seeds=4"]),/重复/);
  assert.throws(()=>parse(["--units=0,60,14"]),/正整数/);
});

test("跨版本比较锁定关卡、采购种子和骰运，可以比较份额或内容改动",()=>{
  const arms=["jade","fragments","power"], boardId="车4";
  const raw={signature:"old",panel:{version:"v1",layoutSignature:"same-map",curveVersion:3,boards:[{boardId,batch:10,level:1,weight:1}]},
    units:{jade:80,fragments:60,power:14},shares:{},rows:[0,1].map(i=>({index:i,purchaseSeed:900+i,
      battles:arms.flatMap(arm=>[0,1].map(replicate=>({arm,boardId,replicate,battleSeed:12+replicate,formationSeed:19+replicate,win:replicate===0})))}))};
  const baseline={schema:"resource-panel-report-v1",sample:snapshot(raw)};
  raw.signature="new";
  raw.units={...raw.units,power:15};
  raw.rows[1].battles.find(b=>b.arm==="power" && b.replicate===1).win=true;
  raw.rows.reverse().forEach(r=>r.battles.reverse());
  const current=snapshot(raw);
  const [jade,,power]=compare(baseline,current);
  assert.deepEqual([jade.oldWins,jade.newWins,jade.gained,jade.lost],[2,2,0,0]);
  assert.deepEqual([power.total,power.oldWins,power.newWins,power.gained,power.lost],[4,2,3,1,0]);
  assert.throws(()=>compare(baseline,{...current,layout:"revised-map"}),/无法配对/);
  assert.throws(()=>compare(baseline,{...current,cells:current.cells.slice(1)}),/无法配对/);
  assert.throws(()=>compare(baseline,{...current,purchases:current.purchases.slice(1)}),/采购种子不同/);
  const bad=structuredClone(baseline);
  bad.sample.purchases[0].outcomes.jade="0x";
  assert.throws(()=>compare(bad,current),/胜负不完整/);
});
