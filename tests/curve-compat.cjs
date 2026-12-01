'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['levels','difficulty','journey','storage','physics','combat-rules','engine']){
  require('../station/'+file);
}
const {Difficulty,Journey:J,Storage,Engine}=globalThis.Station;

function reload(s){
  const saved=new Storage();
  saved.load({revision:7,state:JSON.parse(JSON.stringify(s)),previous:null});
  assert.ok(saved.state,'archive should validate and load');
  return saved.state;
}
function enemies(s){
  const cfg=J.config(s),e=new Engine({...cfg,recordFrames:false});
  assert.equal(e.difficulty,cfg.difficulty);
  assert.equal(e.curveVersion,cfg.curveVersion);
  assert.deepEqual(e.challenge,Difficulty.profile(cfg.difficulty,cfg));
  return e.units.filter(u=>u.side===1).map(u=>[u.maxHp,u.interval,e.intent(u)?.damage]);
}

test('archived v2 enemy formation retains the original three campaign anchors',()=>{
  const anchors=[
    [1,1.1041752338114195,3.3322336450818923,1.6508788552151388],
    [8,1.2882920563523659,3.577722741803154,1.7337314253585645],
    [12,2.9058411270473155,5.734454836063087,2.461628507171292]
  ];
  for(const [batch,health,attack,tempo] of anchors){
    assert.deepEqual(Difficulty.profile(15,{batch,curveVersion:2,strengthSeed:148}),{level:15,health,attack,tempo});
  }
});

test('active archived journeys retain their original chosen difficulty and exact enemy stats after retry',()=>{
  const original=J.initial(405,'legacy-10',10);
  delete original.difficultyCurve;
  J.accept(original,'01A');
  const s=reload(original),cfg=J.config(s);
  assert.equal(cfg.curveVersion,1);assert.equal(cfg.difficulty,10);
  const old=Difficulty.profile(10,{curveVersion:1});
  assert.deepEqual([old.health,old.attack,old.tempo],[1.08,3.3,1.64]);
  const first=enemies(s);
  J.outcome(s,J.fightKey(s),{win:false,reason:'小队全员退场',throws:4});
  const retry=reload(s);J.startNext(retry);
  assert.notEqual(J.config(retry).seed,cfg.seed);
  assert.deepEqual(enemies(retry),first);
  delete retry.difficulty;
  assert.equal(J.config(reload(retry)).difficulty,1);
});

for(const version of [2,3])test('campaign curve v'+version+' retains the saved seed and batch through refresh, retry and next commission',()=>{
  const s=J.initial(148,'new-10',10);
  assert.equal(s.difficultyCurve,3);
  if(version===2)s.difficultyCurve=2;
  J.accept(s,'01A');
  const cfg=J.config(s),first=enemies(s);
  assert.equal(cfg.curveVersion,version);assert.equal(cfg.strengthSeed,148);assert.equal(cfg.batch,1);
  assert.deepEqual(enemies(reload(s)),first);
  J.outcome(s,J.fightKey(s),{win:false,reason:'失利',throws:11});J.startNext(s);
  assert.notEqual(J.config(s).seed,cfg.seed);assert.equal(J.config(s).strengthSeed,cfg.strengthSeed);
  assert.deepEqual(enemies(s),first);
  J.outcome(s,J.fightKey(s),{win:true,reason:'通路已打开',throws:8});
  J.nextBatch(s);J.accept(s,'02A');
  const next=J.config(reload(s));
  assert.equal(next.batch,2);assert.equal(next.curveVersion,version);assert.equal(next.strengthSeed,cfg.strengthSeed);
  assert.equal(next.difficulty,10);enemies(s);
});

test('an unsupported curve revision recovers the previous valid archive',()=>{
  const previous=J.initial(77,'good',8),bad={...previous,id:'bad',difficultyCurve:7};
  const store=new Storage();
  store.load({revision:2,state:bad,previous});
  assert.equal(store.state.id,'good');assert.equal(J.curveOf(store.state),Difficulty.currentVersion);
});

for(const version of [2,3])test('every batch of curve v'+version+' lies inside its advertised range',()=>{
  for(let level=1;level<=20;level++){
    const {low,high}=Difficulty.range(level,version);
    for(let batch=1;batch<=12;batch++)for(const strengthSeed of [0,148,743,0xffffffff]){
      const actual=Difficulty.profile(level,{curveVersion:version,batch,strengthSeed});
      for(const stat of ['health','attack','tempo']){
        assert.ok(low[stat]<=actual[stat]+1e-10 && actual[stat]<=high[stat]+1e-10,
          `level ${level}, batch ${batch}, ${stat} outside the preview`);
      }
    }
  }
});
