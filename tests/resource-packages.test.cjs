"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {parse,summarize,evaluate} = require("./resource-packages.cjs");

test("候选份额有独立名称，四个压力情境等分种子", () => {
  const opts = parse(["--units=80,60,10","--variants=down:80,45,7/up:80,90,15","--count=64"]);
  assert.deepEqual(opts.variants,{
    baseline:{jade:80,fragments:60,power:10},
    down:{jade:80,fragments:45,power:7},up:{jade:80,fragments:90,power:15}
  });
  assert.throws(()=>parse(["--count=13"]),/4的倍数/);
  assert.throws(()=>parse(["--variants=baseline:100,50,10"]),/重复/);
});

test("六种礼包各自与空手、其余礼包和同礼包候选配对", () => {
  const variants = parse(["--variants=down:80,45,7"]).variants;
  const packages = ["jade","fragments","power","jade+fragments","jade+power","fragments+power"];
  const rows = Array.from({length:64},(_,i) => {
    const result = (win,score) => ({win,score,throws:12});
    const arms = {control:result(false,0)};
    for (const name of Object.keys(variants)) for (const pkg of packages) {
      const win = pkg==="jade"||i%4===0;
      arms[name+"/"+pkg] = result(win,win ? .9 : 0);
    }
    return {boardId:i%2 ? "精3" : "舱1",level:i%4<2 ? 10 : 15,arms};
  });
  const summary = summarize(rows,variants);
  assert.equal(summary.paired.length,48);
  assert.ok(summary.byContext.every(row=>row.arms.control.n===16));
  const unchanged = summary.paired.find(p=>p.a==="down/fragments" && p.b==="baseline/fragments");
  assert.equal(unchanged.win.difference,0);
  assert.ok(unchanged.win.ci95[0]<0 && unchanged.win.ci95[1]>0);
  const direction = summary.paired.find(p=>p.a==="baseline/jade" && p.b==="baseline/power");
  assert.deepEqual([direction.n,direction.onlyA,direction.onlyB,direction.win.difference],[64,48,0,.75]);
  assert.ok(Math.abs(direction.score.difference-.675)<1e-12);
  assert.ok(direction.score.ci95[0]>0 && direction.win.ciFamily95[0]<direction.win.ci95[0]);
});

test("复用阵容缓存前先核对本种子的战场与开局", () => {
  const variants = parse(["--count=4"]).variants;
  assert.throws(()=>evaluate(2,variants,{index:1}),/战斗条件不一致 2\/index/);
  assert.throws(()=>evaluate(2,variants,{index:2,seed:0}),/战斗条件不一致 2\/seed/);
});
