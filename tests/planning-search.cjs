'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
for(const name of ['levels','difficulty','physics','combat-rules','engine','tactician']){
  require('../station/'+name);
}
const {Engine,Tactician}=globalThis.Station;
const setup=()=>new Engine({boardId:'舱3',seed:148,difficulty:10,recordFrames:false});

test('yielding and cancelling candidate work leaves the live board untouched',()=>{
  const e=setup(),before=e.checkpoint();
  const pending=Tactician.planSteps(e);
  assert.equal(pending.next().done,false);
  pending.return();
  assert.deepEqual(e.checkpoint(),before);
  const expected=Tactician.plan(e);
  const again=Tactician.planSteps(e);
  let next=again.next();
  while(!next.done)next=again.next();
  assert.deepEqual(next.value,expected);
  assert.deepEqual(e.checkpoint(),before);
});

test('candidate actions see the same independent scenarios and look ahead within the fixed budget',()=>{
  const e=setup(),branch=e.forkForPlanning,firstThrows=new Map();
  let total=0,second=0;
  for(const key of ['rollRng','skillRng']){
    Object.defineProperty(e,key,{get(){assert.fail('read the actual '+key)}});
  }
  e.forkForPlanning=function(seed){
    const candidate=branch.call(this,seed),shot=candidate.shot;
    candidate.shot=function(action){
      total++;
      if(this.throwCount===e.throwCount){
        const key=JSON.stringify(action);
        const used=firstThrows.get(key)||[];
        used.push(seed);firstThrows.set(key,used);
      }else{
        assert.equal(this.throwCount,e.throwCount+1);
        second++;
      }
      return shot.call(this,action);
    };
    return candidate;
  };
  const result=Tactician.plan(e);
  assert.ok(firstThrows.has(JSON.stringify(result)));
  assert.ok(firstThrows.size>=2&&firstThrows.size<=5);
  const pair=firstThrows.values().next().value;
  assert.equal(new Set(pair).size,2);
  for(const seeds of firstThrows.values())assert.deepEqual(seeds,pair);
  assert.ok(second>=2);
  assert.ok(total<=20);
});
