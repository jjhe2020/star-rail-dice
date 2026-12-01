(() => {
  'use strict';
  const S = globalThis.Station;
  const currentVersion=3;
  const isSupported=version=>[1,2,3].includes(version);
  const curveLabel=version=>(version===currentVersion?'曲线 v':'历史曲线 v')+version;
  const anchors = [
    { level: 1,  health: 1,    attack: 1,    tempo: 1 },
    { level: 10, health: 1.08, attack: 3.30, tempo: 1.64 },
    { level: 20, health: 1.68, attack: 4.1, tempo: 1.91 }
  ];
  function normalize(value, fallback = 10) {
    const n = Number(value);
    return value != null && Number.isInteger(n) && n >= 1 && n <= 20 ? n : fallback;
  }
  function legacyProfile(value) {
    const level = normalize(value);
    const [left, right] = level <= 10 ? anchors.slice(0, 2) : anchors.slice(1);
    const mix = (level - left.level) / (right.level - left.level);
    const interpolate = key => left[key] + (right[key] - left[key]) * mix;
    return {level, health:interpolate('health'), attack:interpolate('attack'), tempo:interpolate('tempo')};
  }
  // Invert the measured campaign clear rates before translating pressure
  // into enemy stats. Lower grades extend the average 10-to-20 strength slope.
  const archivedPressure=[33.06, 34.21, 35.35, 37.05, 38.85, 39, 39.83, 40.8, 42.31, 43.01, 43.81];
  // One calibrated coordinate per playable grade, from 1 to 20. The anchor
  // model below also accepts coordinates beyond 0 and 1 when a fit needs them.
  const progressionStrength=[
    0,1/19,2/19,3/19,4/19,5/19,6/19,7/19,8/19,9/19,
    10/19,11/19,12/19,13/19,14/19,15/19,16/19,17/19,18/19,1
  ];
  const formationSpread=3;
  function pressureAt(level){
    if(level>=10)return archivedPressure[level-10];
    return archivedPressure[0]+(level-10)*(archivedPressure[10]-archivedPressure[0])/10;
  }
  function campaignProfile(level,pressure,batch){
    const first=10+.03*(pressure-27),eighth=12.8+.05*(pressure-27);
    const step=batch<=8?first+(eighth-first)*(batch-1)/7:eighth+(pressure-eighth)*(batch-8)/4;
    return enemyStats(level,step);
  }
  function enemyStats(level,step){
    return {level,health:1.08+.06*(step-10),attack:3.30+.08*(step-10),tempo:1.64+.027*(step-10)};
  }
  function progressionProfile(level,batch,offset){
    const t=progressionStrength[level-1];
    const first=12*t, eighth=7+11*t, last=24+31*t;
    const center=batch<=8?first+(eighth-first)*(batch-1)/7:eighth+(last-eighth)*(batch-8)/4;
    const spread=batch<=3?.2*batch:batch<=8?.6+.9*(batch-3)/5:1.5+1.5*(batch-8)/4;
    return enemyStats(level,center+offset*spread/formationSpread);
  }
  function atBatch(level,version,batch,offset){
    return version===2?campaignProfile(level,pressureAt(level)+offset,batch):progressionProfile(level,batch,offset);
  }
  function formationOffset(seed){
    // A separate integer hash selects the enemy formation once per journey.
    // This never reads or advances the combat dice and skill streams.
    let x=(seed^0xa511e9b3)>>>0;
    x=Math.imul(x^(x>>>16),0x7feb352d);
    x=Math.imul(x^(x>>>15),0x846ca68b);
    const unit=((x^(x>>>16))>>>0)/4294967296;
    return formationSpread*(2*unit-1);
  }
  function profile(value,{curveVersion=currentVersion,batch=7,strengthSeed}={}){
    const level=normalize(value);
    if(curveVersion===1)return legacyProfile(level);
    const offset=strengthSeed==null?0:formationOffset(strengthSeed);
    return atBatch(level,curveVersion,Math.max(1,Math.min(12,batch)),offset);
  }
  function range(value,curveVersion=currentVersion){
    const level=normalize(value);
    if(curveVersion===1)return {low:legacyProfile(level),high:legacyProfile(level)};
    const turningPoints=[1,3,8,12].flatMap(batch=>[-formationSpread,formationSpread]
      .map(offset=>atBatch(level,curveVersion,batch,offset)));
    turningPoints.sort((a,b)=>a.tempo-b.tempo);
    return {low:turningPoints[0],high:turningPoints.at(-1)};
  }
  function targetProbability(value,curveVersion=currentVersion){
    const level=normalize(value);
    if(level<10)return curveVersion===3?(100-3*level)/100:null;
    return (70-6*(level-10))/100;
  }
  S.Difficulty = {currentVersion,isSupported,curveLabel,normalize,profile,range,targetProbability};
})();
