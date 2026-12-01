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
    0.32433507, 0.38141045, 0.41590478, 0.44120675, 0.46151649, 0.47870878, 0.4937875, 0.50735567, 0.51980614, 0.53141122,
    0.61166284, 0.61517354, 0.61868423, 0.62219492, 0.62570561, 0.62921631, 0.67255186, 0.69785384, 0.72877674, 0.77123463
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
    const first=24*t, eighth=7+22*t, last=24+62*t;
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
  function applyContract(profile,singleCurrency){
    if(!singleCurrency)return profile;
    return {...profile,health:profile.health*1.04,attack:profile.attack*1.04};
  }
  function profile(value,{curveVersion=currentVersion,batch=7,strengthSeed,singleCurrency=false}={}){
    const level=normalize(value);
    if(curveVersion===1)return applyContract(legacyProfile(level),singleCurrency);
    const offset=strengthSeed==null?0:formationOffset(strengthSeed);
    return applyContract(atBatch(level,curveVersion,Math.max(1,Math.min(12,batch)),offset),singleCurrency);
  }
  function range(value,curveVersion=currentVersion,includeSingle=false){
    const level=normalize(value);
    if(curveVersion===1)return {low:legacyProfile(level),high:applyContract(legacyProfile(level),includeSingle)};
    const turningPoints=[1,3,8,12].flatMap(batch=>[-formationSpread,formationSpread]
      .map(offset=>atBatch(level,curveVersion,batch,offset)));
    turningPoints.sort((a,b)=>a.tempo-b.tempo);
    return {low:turningPoints[0],high:applyContract(turningPoints.at(-1),includeSingle)};
  }
  function targetProbability(value,curveVersion=currentVersion){
    const level=normalize(value);
    if(level<10)return curveVersion===3?(100-3*level)/100:null;
    return (70-6*(level-10))/100;
  }
  S.Difficulty = {currentVersion,isSupported,curveLabel,normalize,profile,range,targetProbability};
})();
