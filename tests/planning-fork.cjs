'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['levels','difficulty','physics','combat-rules','engine','tactician'])require('../station/'+name);
const {Engine,Tactician}=globalThis.Station;
const board=(boardId,recordFrames=false)=>new Engine({boardId,difficulty:10,seed:247,recordFrames});

function outcome(e){
  return {units:e.units,active:e.active?.id,progress:e.progress,clocks:e.clocks,fires:e.fires,
    sp:e.sp,time:e.time,throws:e.throwCount,result:e.result};
}

test('branches own their resources, poses and nested data without reading live random streams',()=>{
  const e=board('站1'),before=e.checkpoint(),journal=e.log.slice(),world=e.phys.world;
  const fork=Object.getOwnPropertyDescriptor(e,'rollRng');
  const skill=Object.getOwnPropertyDescriptor(e,'skillRng');
  const forbidden={get(){assert.fail('a candidate read the live RNG')},configurable:true};
  Object.defineProperty(e,'rollRng',forbidden);Object.defineProperty(e,'skillRng',forbidden);
  const a=e.forkForPlanning(79),b=e.forkForPlanning(79);
  const shot=e.suggest();a.shot(shot);b.shot(shot);
  assert.deepEqual(outcome(a),outcome(b));
  a.units[0].faces.pop();a.units[0].skills.pop();a.units[0].q[0]=8;
  a.progress.points[0]++;a.sp[0]++;a.clocks[0].next=0;
  assert.notEqual(a.units[0].q[0],b.units[0].q[0]);
  Object.defineProperty(e,'rollRng',fork);Object.defineProperty(e,'skillRng',skill);
  assert.deepEqual(e.checkpoint(),before);assert.deepEqual(e.log,journal);
  assert.equal(e.phys.world,world);assert.notEqual(a.phys.world,world);
  assert.throws(()=>e.forkForPlanning(),/种子/);
});

test('counterfactuals match the real solver across fresh, lifted, endgame and terminal states',()=>{
  for(const [name,recordFrames] of [['清1',true],['舱1',false],['站3',true],['首1',false],['会1',false]]){
    const e=board(name,recordFrames);
    while(!e.result&&e.throwCount<80){
      if(e.throwCount===0&&name==='站3')e.lift();
      const scenario=873+1141*e.throwCount,trial=e.forkForPlanning(scenario),shot=e.suggest();
      // Set an independent test fixture's real streams to the named scenario.
      // Production code never inspects or changes them to generate a candidate.
      e.rollRng.state=scenario>>>0;e.skillRng.state=(scenario^0xa32158ee)>>>0;
      const observed=e.shot(shot),forecast=trial.shot(shot);
      assert.deepEqual(forecast.events,observed.events,name+' at throw '+e.throwCount);
      assert.deepEqual(outcome(trial),outcome(e));
      assert.equal(forecast.frames.length,0);
      if(recordFrames)assert.ok(observed.frames.length);
    }
    assert.ok(e.result);
    const terminal=e.forkForPlanning(300);
    assert.deepEqual(terminal.result,e.result);assert.notEqual(terminal.result.remaining,e.result.remaining);
    assert.equal(terminal.shot(e.suggest()).events.length,0);
  }
});

test('simulated mirror replies use the cheap response and a subsequent own throw starts a second ply',()=>{
  const e=new Engine({boardId:'镜像',difficulty:1,curveVersion:1,seed:3,recordFrames:false});
  const trial=e.forkForPlanning(3),capture=Tactician.plan,oldQuick=Tactician.quickPlan;
  let replies=0;
  Tactician.plan=()=>assert.fail('mirror simulation recursed into the search tree');
  Tactician.quickPlan=(branch,{actor})=>{assert.equal(branch,trial);replies++;return branch.suggest(actor)};
  try{
    trial.shot(trial.suggest());
    assert.ok(replies>0);assert.ok(trial.active&&!trial.result);
    trial.shot(trial.suggest());
    assert.equal(trial.throwCount,2);assert.equal(e.throwCount,0);
  }finally{
    Tactician.plan=capture;
    if(oldQuick)Tactician.quickPlan=oldQuick;else delete Tactician.quickPlan;
  }
});

test('lifting a supporting die releases the resting die above it in both worlds',()=>{
  const e=board('舱1'),lower=e.active,upper=e.units.find(u=>u.kind==='die'&&u!==lower);
  e.phys.remove(upper.id);
  upper.x=lower.x;upper.z=lower.z;upper.y=lower.size+upper.size/2;upper.q=[0,0,0,1];
  e.phys.add(upper);
  const branch=e.forkForPlanning(86);
  const preview=branch.lift(),actual=e.lift();
  assert.deepEqual(preview.events,actual.events);assert.deepEqual(outcome(branch),outcome(e));
  assert.ok(upper.y<upper.size/2+.05);assert.ok(lower.held);
});
