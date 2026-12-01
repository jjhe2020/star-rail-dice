'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['levels','difficulty','resource-values','journey','physics','combat-rules','engine','tactician']){
  require('../station/'+file+'.js');
}
const {Difficulty,Journey:J,Engine,Tactician}=globalThis.Station;
test('the shipped challenge table reproduces the campaign fit, with a fixed formation per run',()=>{
  const sample=require('../完整游戏设计/体验/难度标定样本.json');
  assert.equal(new Set(sample.seedOrder).size,48);
  let total=0;
  for(const [i,group] of sample.groups.entries()){
    assert.equal(group.pressure,27+2*i);
    assert.match(group.outcomes,/^[01]+$/);
    assert.equal(group.outcomes.length,group.runs);
    assert.equal(group.outcomes.split('1').length-1,group.clears);
    total+=group.runs;
  }
  assert.equal(total,528);
  assert.equal(new Set(sample.refinement.seedOrder).size,64);
  for(const group of sample.refinement.groups){
    assert.equal(group.outcomes.length,64);
    assert.equal(group.outcomes.split('1').length-1,group.clears);
  }
  for(const {between,wins} of sample.adjustments.levels){
    assert.deepEqual(wins,between.map(grade=>sample.adjustments.observedWinsLevels10To20[grade-10]));
  }
  const fitted=require('./curve-fit.cjs').fit(sample.groups,sample.formationSpread,sample.refinement,sample.adjustments);
  assert.deepEqual(fitted,sample.centerPressureLevels10To20);
  for(const [index,pressure] of fitted.entries()){
    const center=Difficulty.profile(index+10,{curveVersion:2,batch:12});
    assert.ok(Math.abs(center.health-(1.08+.06*(pressure-10)))<1e-10);
  }
  const sampleStats=seed=>Difficulty.profile(15,{curveVersion:2,batch:12,strengthSeed:seed}).attack;
  const center=Difficulty.profile(15,{curveVersion:2,batch:12}).attack;
  assert.notEqual(sampleStats(99),sampleStats(100));
  assert.ok(Math.abs(sampleStats(99)-center)<=.24+1e-10);
});
test('the lower nine grades extrapolate the upper ten-grade strength slope in each commission',()=>{
  for(let batch=1;batch<=12;batch++){
    const config={curveVersion:2,batch,strengthSeed:148};
    const standard=Difficulty.profile(10,config),highest=Difficulty.profile(20,config);
    let previous;
    for(let level=1;level<=20;level++){
      const profile=Difficulty.profile(level,config);
      for(const key of ['health','attack','tempo']){
        assert.ok(profile[key]>0);
        if(previous)assert.ok(profile[key]>previous[key]);
        if(level<10){
          const expected=standard[key]+(level-10)*(highest[key]-standard[key])/10;
          assert.ok(Math.abs(profile[key]-expected)<1e-10);
        }
      }
      assert.equal(Difficulty.targetProbability(level,2),level<10?null:(70-6*(level-10))/100);
      previous=profile;
    }
  }
});
test('all twenty choices scale living enemies and reinforcements, while keeping objective clocks and player stats',()=>{
  let previous=null;
  for(let level=1;level<=20;level++){
    const e=new Engine({boardId:'舱1',difficulty:level,seed:700,recordFrames:false});
    const leader=e.units[0],foe=e.units.find(u=>u.side===1),pod=e.units.find(u=>u.kind==='pod');
    const reinforcement=e.addEnemy('援',{x:3,z:3},9,2,12),intent=e.intent(foe);
    assert.equal(e.difficulty,level);assert.equal(leader.maxHp,13);assert.equal(pod.maxHp,14);
    const stats=[foe.maxHp,intent.damage,1/foe.interval,reinforcement.maxHp];
    if(previous){
      assert.ok(stats.every((n,i)=>n>=previous[i]));assert.ok(stats[2]>previous[2]);
    }
    assert.equal(e.clocks[0].interval,e.rules.spawnInterval);
    previous=stats;
  }
  assert.equal(Difficulty.normalize(-1),10);
});
test('new progression grades follow the three campaign anchors and have strictly increasing enemy strength',()=>{
  const step=(level,batch,strengthSeed)=>(Difficulty.profile(level,{curveVersion:3,batch,strengthSeed}).health-1.08)/.06+10;
  for(let level=1;level<=20;level++){
    const first=step(level,1),t=first/24,eighth=7+22*t,last=24+62*t;
    const formation=(step(level,12,148)-last)/3;
    assert.ok(Math.abs(formation)<=1);
    assert.equal(Difficulty.targetProbability(level),level<=10?(100-3*level)/100:(70-6*(level-10))/100);
    for(let batch=1;batch<=12;batch++){
      const center=batch<=8?first+(eighth-first)*(batch-1)/7:eighth+(last-eighth)*(batch-8)/4;
      const spread=batch<=3?.2*batch:batch<=8?.6+.9*(batch-3)/5:1.5+1.5*(batch-8)/4;
      assert.ok(Math.abs(step(level,batch)-center)<1e-10);
      assert.ok(Math.abs(step(level,batch,148)-center-formation*spread)<1e-10);
      for(const seed of [0,148,432,0xffffffff]){
        const cfg={curveVersion:3,batch,strengthSeed:seed},stats=Difficulty.profile(level,cfg);
        for(const key of ['health','attack','tempo']){
          assert.ok(stats[key]>0);
          if(level>1)assert.ok(stats[key]>Difficulty.profile(level-1,cfg)[key]);
        }
      }
    }
  }
});
test('new journeys remember the level, old journeys keep baseline and retries are reproducible',()=>{
  const s=J.initial(7,'trip',19);
  assert.equal(J.difficultyOf(J.initial(4,'defaults')),10);
  J.accept(s,'01A');
  const first=J.config(s),token=J.fightKey(s);
  assert.equal(first.difficulty,19);assert.equal(first.attempt,0);
  J.outcome(s,token,{win:false,throws:15,reason:'小队全员退场'});
  J.startNext(s);
  assert.equal(J.outcome(s,token,{win:true}),false);
  const retried=J.config(s);
  assert.notEqual(retried.seed,first.seed);assert.equal(retried.attempt,1);
  assert.deepEqual(J.config(JSON.parse(JSON.stringify(s))),retried);
  delete s.difficulty;delete s.lock.attempt;
  assert.equal(J.config(s).difficulty,1);assert.equal(J.config(s).seed,first.seed);
});
test('planning spends no energy, time or RNG before committing a legal throw',()=>{
  for(const boardId of ['清1','舱1','站1','车1','镜像']){
    const e=new Engine({boardId,seed:743,difficulty:10,recordFrames:false});
    const rng=[e.rollRng.state,e.skillRng.state],snapshot=e.checkpoint();
    const a=Tactician.plan(e);
    for(const key of ['x','z','dx','dz','power'])assert.ok(Number.isFinite(a[key]));
    assert.deepEqual(a,Tactician.plan(e));assert.deepEqual(e.checkpoint(),snapshot);
    assert.deepEqual([e.rollRng.state,e.skillRng.state],rng);
    e.shot(a);assert.equal(e.throwCount,1);
  }
});
