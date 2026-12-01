(() => {
  'use strict';
  const S=globalThis.Station ||= {};
  // All ranges are percentage points before scaling. Rank-ups add fresh positive rolls.
  // Missing positive-stat weights default to 1. Negative rolls always use uniform weights.
  S.relicBalance={scale:1,positive:[2.8,3.6],negative:[.5,.8],bonus:[1.8,2.05],
    weights:{attack:8,maxHp:8,interval:8,defense:5,strength:3}};
  if(typeof module!=='undefined')module.exports=S.relicBalance;
})();
