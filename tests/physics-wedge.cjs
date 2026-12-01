'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
for(const name of ['levels','difficulty','physics','combat-rules','engine']){
  require('../station/'+name+'.js');
}
const S=globalThis.Station;
test('a wall-clamped wolf and wedged healer settle on the actual ninth throw, with identical replay and headless results',()=>{
  // Recorded before the fix: the wolf bore 6.47 units/s of outward constraint
  // velocity, yet moved <0.00003 units over its final second. The healer moved
  // 0.0032 units and rotated 0.0049 radians, wedged between it and a pillar.
  const rolls=[
    [-4.999857233902399, -0.577642943130044, -0.7270131525498174, -0.6866235329637165, 0.28],
    [2.7473173946194285, -1.7114802962642282, -0.45942291887376663, 0.8882176431559489, 0.72],
    [2.114784437544435, -1.6352935205024846, 0.8430624404338714, -0.5378156947595386, 0.43],
    [6.222774398644949, 5.856393133061624, -0.9997521285925218, -0.02226390295347948, 0.63],
    [5.809264390655648, 6.340295494453786, 0.8716800305305824, 0.4900754272295265, 0.48],
    [-5.088125946923849, -1.0342242630424687, -0.67014901609764, -0.7422265801110633, 0.43],
    [-5.9914332677291275, -3.3769883933989338, -0.40382201712075555, 0.9148375694561981, 0.48],
    [-5.895869207936708, -4.347534341215261, -0.46790138272275306, -0.8837806832275391, 0.48],
    [-6.153214968434222, -4.833613716990407, -0.46790138272275306, -0.8837806832275391, 0.48],
  ];
  const roster=[{name:'三月七',level:2,engraved:true,ring:1},{name:'丹恒',level:2,cone:1},
    {name:'黑塔',level:3},{name:'娜塔莎',level:2,curio:'博士之袍'},{name:'开拓者',level:2}];
  const original=S.Difficulty.profile;
  let previous;
  try{
    S.Difficulty.profile=()=>({level:10,health:1.2717428571428573,attack:3.5556571428571426,tempo:1.7262842857142857});
    for(const recordFrames of [false,true]){
      const e=new S.Engine({boardId:'舱2',difficulty:10,roster,seed:2548054253,recordFrames});
      let track;
      for(const [x,z,dx,dz,power] of rolls)track=e.shot({x,z,dx,dz,power});
      assert.equal(e.throwCount,9);
      assert.equal(e.units.find(u=>u.kind==='pod').hp,14);
      assert.deepEqual(track.events.filter(v=>v.type==='face').map(v=>[v.actor,v.face]),[[5,6]]);
      assert.ok(track.duration<18,'the two wedged intervals must not produce 80 seconds of idle playback: '+track.duration);
      if(recordFrames)assert.ok(track.frames.every((frame,i,arr)=>!i||frame.t>=arr[i-1].t));
      const fingerprint={events:track.events,time:track.duration,units:e.units.map(u=>[u.id,u.hp,u.face,u.x,u.y,u.z,u.q])};
      if(previous)assert.deepEqual(fingerprint,previous);
      previous=fingerprint;
    }
  }finally{S.Difficulty.profile=original}
});
