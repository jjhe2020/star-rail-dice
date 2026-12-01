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

test('published fitted coordinates and seed-specific profiles are verified on every recorded retry',t=>{
  const {readPhase,verifyPublishedFit}=require('./progression-curve-report.cjs');
  const {seedFor}=require('./curve-audit.cjs');
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rail-curve-check-')),file=path.join(dir,'sample.json');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const levels=Array.from({length:20},(_,i)=>i+1);
  const coordinates=levels.map(level=>{
    const first=Difficulty.profile(level,{curveVersion:3,batch:1});
    return Number(((first.health-.48)/1.44).toFixed(8));
  });
  verifyPublishedFit({t:coordinates});
  assert.throws(()=>verifyPublishedFit({t:coordinates.map((v,i)=>v+Number(i===19)*.001)}),/难度 20/);
  for(const [phase,route,card,board] of [['final','standard','01A','清1'],['alternate','alternative','01B','精1']]){
    const stream=route==='standard'?'validation':'alternative',seed=seedFor(stream,0);
    const raw={signature:'a'.repeat(64),options:{offset:0,curveversion:'3'},
      design:levels.map(level=>({level,route,stream,count:1})),rows:[],
      byRoute:{[route]:Object.fromEntries(levels.map(level=>[level,{wins:0,runs:1}]))}};
    for(const level of levels){
      const expected=Difficulty.profile(level,{curveVersion:3,batch:1,strengthSeed:seed});
      const attempts=Array.from({length:3},(_,i)=>({
        seed:J.pathSeed(seed,card+'/0'+(i?'/retry/'+i:'')),enemyProfile:{...expected},win:false,throws:1,reason:'小队退场'
      }));
      raw.rows.push({curveVersion:3,sample:0,ordered:level%2===0,complete:false,route,level,seed,boards:[{index:1,position:1,card,board,attempts}]});
    }
    const verify=()=>{fs.writeFileSync(file,JSON.stringify(raw));return readPhase(file,route,phase)};
    assert.equal(verify().levels.length,20);
    const retry=raw.rows[19].boards[0].attempts[2];
    retry.enemyProfile.attack+=.000001;
    assert.throws(verify,/尝试3.*attack/);
    delete retry.enemyProfile;
    assert.throws(verify,/尝试3.*缺少/);
  }
});

test('release report requires matching code snapshots, target rates, and paired validation cohorts at all grades',()=>{
  const {verifyReportEvidence}=require('./progression-curve-report.cjs');
  const grades=Array.from({length:20},(_,i)=>i+1);
  const model={
    t:grades.map(level=>(Difficulty.profile(level,{curveVersion:3,batch:1}).health-.48)/1.44),
    targets:grades.map(level=>Difficulty.targetProbability(level,3))
  };
  const groups=seeds=>grades.map(level=>({level,runs:seeds.length,orderedRuns:seeds.length,
    samples:seeds.map((seed,i)=>[i,seed,1,0,[]])}));
  const phases={
    baseline:{signature:'candidate',levels:groups([31,32])},pilot:{signature:'candidate',levels:groups([31,32])},
    final:{signature:'validated',levels:groups([51,52,53])},alternate:{signature:'validated',levels:groups([51,53])}
  };
  verifyReportEvidence(phases,model);
  for(const [change,expected] of [
    [p=>{p.baseline.signature='other'},/候选代码指纹/],
    [p=>{p.alternate.signature='other'},/验证使用的代码指纹/],
    [p=>{p.alternate.levels.splice(9,1)},/覆盖 1 至 20/],
    [p=>{p.final.levels.pop()},/覆盖 1 至 20/],
    [p=>{p.final.levels[13].orderedRuns--},/难度 14 含乱序/],
    [p=>{p.final.levels[9].samples.pop()},/难度 10 的验证种子/],
    [p=>{p.final.levels[19].samples[0][1]=91},/难度 20 的验证种子/],
    [p=>{p.alternate.levels[3].samples[1][1]=92},/难度 4.*配对/],
    [p=>{p.pilot.levels[0].samples[0][1]=52},/调参样本重合/]
  ]){
    const broken=structuredClone(phases);
    change(broken);
    assert.throws(()=>verifyReportEvidence(broken,model),expected);
  }
  const wrongTargets=model.targets.slice();wrongTargets[9]=.69;
  assert.throws(()=>verifyReportEvidence(phases,{...model,targets:wrongTargets}),/逐档目标/);
});
