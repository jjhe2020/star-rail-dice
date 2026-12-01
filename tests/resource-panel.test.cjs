"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {panel,panelSignature}=require("./fixtures/resource-panel.cjs");
const {levels,Difficulty}=globalThis.Station;

test("v1 covers each campaign objective once using real tenth-batch and finale layouts",()=>{
  assert.equal(panel.version,"resource-panel-v1");
  assert.equal(panel.curveVersion,3);
  assert.deepEqual(panel.boards.map(e=>e.mode).sort(),Object.keys(levels.modes).sort());
  assert.equal(new Set(panel.boards.map(e=>e.id)).size,7);
  assert.equal(new Set(panel.boards.map(e=>e.boardId)).size,7);
  for(const entry of panel.boards){
    const card=levels.cards.find(c=>c.id===entry.cardId);
    assert.equal(card.batch,entry.sourceBatch);
    assert.equal(card.boards[entry.sourcePosition-1],entry.boardId);
    assert.equal(levels.layouts[entry.boardId].title,entry.title);
    assert.equal(levels.modes[entry.mode].goal,entry.goal);
    assert.equal(entry.weight,1/7);
  }
  assert.deepEqual(panel.boards.map(e=>e.sourceBatch),[10,10,10,10,10,12,12]);
  assert.throws(()=>{panel.boards[0].weight=1;},TypeError);
});

test("calibration board identity detects geometry, goals and pressure independently of report or key order",()=>{
  assert.equal(panelSignature(),panel.layoutSignature);
  const levelsWithSameContent=Object.fromEntries(Object.entries(levels).reverse());
  assert.equal(panelSignature(levelsWithSameContent),panel.layoutSignature);
  const moved=structuredClone(levels);
  moved.layouts["车4"].route[0][0]+=.1;
  assert.notEqual(panelSignature(moved),panel.layoutSignature);
  const goal=structuredClone(levels);
  goal.modes["站"].goal+="。";
  assert.notEqual(panelSignature(goal),panel.layoutSignature);
  const harder=(level,options)=>{
    const base=Difficulty.profile(level,options);
    return {...base,health:base.health*1.02};
  };
  assert.notEqual(panelSignature(levels,harder),panel.layoutSignature);
  const swapped=structuredClone(levels);
  swapped.cards.find(c=>c.id==="10D").boards.reverse();
  assert.throws(()=>panelSignature(swapped),/来源或盘序/);
});

test("pressure selection reproduces the frozen pilot using only neutral purchase outcomes",()=>{
  const {seeds,settings,wins}=panel.pilot;
  assert.equal(seeds,12);
  assert.equal(seeds*settings.length*panel.boards.length,756);
  for(const entry of panel.boards){
    const results=settings.map(([level,source],i)=>({level,batch:source||entry.sourceBatch,n:wins[entry.id][i]}));
    assert.ok(results.every(r=>Number.isInteger(r.n)&&r.n>=0&&r.n<=seeds));
    results.sort((a,b)=>Math.abs(a.n-seeds/2)-Math.abs(b.n-seeds/2)
      ||Number(b.batch===entry.sourceBatch)-Number(a.batch===entry.sourceBatch)
      ||Math.abs(a.level-10)-Math.abs(b.level-10)||b.batch-a.batch||a.level-b.level);
    assert.equal(results[0].batch,entry.batch,entry.boardId);
    assert.equal(results[0].level,entry.level,entry.boardId);
    assert.ok(results[0].n>0 && results[0].n<seeds,entry.boardId);
  }
});
