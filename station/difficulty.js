(() => {
  'use strict';
  const S = globalThis.Station;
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
  const calibratedPressure=[33.06, 34.21, 35.35, 37.05, 38.85, 39, 39.83, 40.8, 42.31, 43.01, 43.81];
  const formationSpread=3;
  function pressureAt(level){
    if(level>=10)return calibratedPressure[level-10];
    return calibratedPressure[0]+(level-10)*(calibratedPressure[10]-calibratedPressure[0])/10;
  }
  function campaignProfile(level,pressure,batch){
    const first=10+.03*(pressure-27),eighth=12.8+.05*(pressure-27);
    const step=batch<=8?first+(eighth-first)*(batch-1)/7:eighth+(pressure-eighth)*(batch-8)/4;
    return {level,health:1.08+.06*(step-10),attack:3.30+.08*(step-10),tempo:1.64+.027*(step-10)};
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
  function profile(value,{curveVersion=2,batch=7,strengthSeed}={}){
    const level=normalize(value);
    if(curveVersion===1)return legacyProfile(level);
    const offset=strengthSeed==null?0:formationOffset(strengthSeed);
    return campaignProfile(level,pressureAt(level)+offset,Math.max(1,Math.min(12,batch)));
  }
  function range(value,curveVersion=2){
    const level=normalize(value);
    if(curveVersion===1)return {low:legacyProfile(level),high:legacyProfile(level)};
    // Both legs of the campaign ramp are linear. The extrapolated lower
    // grades can reach their highest multiplier at the end of the first leg.
    const center=pressureAt(level);
    const turningPoints=[1,8,12].flatMap(batch=>[-formationSpread,formationSpread]
      .map(offset=>campaignProfile(level,center+offset,batch)));
    turningPoints.sort((a,b)=>a.tempo-b.tempo);
    return {low:turningPoints[0],high:turningPoints.at(-1)};
  }
  function targetProbability(value){
    const level=normalize(value);
    return level<10?null:(70-6*(level-10))/100;
  }
  S.Difficulty = {normalize,profile,range,targetProbability};
})();
