(() => {
  'use strict';
  const S=globalThis.Station ||= {};
  // All ranges are percentage points before scaling. Rank-ups add fresh positive rolls.
  // Missing positive-stat weights default to 1. Negative rolls always use uniform weights.
  // Optional stages overrides bonus at levels 3, 6, 9, 12, 15. repeatMain is an extra
  // 0–100% chance for a bonus to share its item's main stat, before the usual weighted draw.
  S.relicBalance={
    scale:1,positive:[1.8,2.4],negative:[0.4,0.65],bonus:[1.8,2.05],
    stages:[[1.4,1.6],[1.4,1.6],[2,2.5],[2.1,2.75],[2.2,3]],repeatMain:65,
    weights:{attack:18,interval:16,maxHp:12,defense:6,strength:3}
  };
  if(typeof module!=='undefined')module.exports=S.relicBalance;
})();
