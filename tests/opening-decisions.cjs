'use strict';
// Compare the first decision only. All later decisions use the same frozen policy.
const fs=require('node:fs');
for(const f of ['levels','difficulty','physics','combat-rules','engine','tactician']){
  require('../station/'+f+'.js');
}
const S=globalThis.Station, current=S.Tactician;
require('./fixtures/tactician-v1.cjs');
const previous=S.Tactician;
S.Tactician=current;
const seeds=Array.from({length:32},(_,i)=>3391+i*71);
function shortDrop(x,z){
  const n=Math.hypot(x,z)||1;
  return {x,z,dx:x/n,dz:z/n,power:.035};
}
const cases=[
  {board:'舱3',turns:2,measure:'podHp',label:'抢在两道攻击前挡到舱前',
    reference(e){
      const pod=e.units.find(u=>u.kind==='pod');
      const threats=e.units.filter(u=>u.kind==='enemy').map(u=>e.intent(u)).filter(o=>o.targets.includes(pod.id));
      let x=pod.x,z=pod.z;
      for(const o of threats){const dx=o.x-pod.x,dz=o.z-pod.z,n=Math.hypot(dx,dz)||1;x+=1.05*dx/n;z+=1.05*dz/n}
      return shortDrop(x,z);
    }},
  {board:'车2',turns:4,measure:'car',label:'让一枚骰同时留在连续两个车圈内',
    reference(e){
      const [a,b]=e.layout.route;
      return shortDrop((a[0]+b[0])/2,(a[1]+b[1])/2);
    }},
  {board:'站2',turns:4,measure:'points',label:'西台有人争夺，先守空着的东台',
    reference(e){return shortDrop(...e.layout.points[1])}}
];
function board(id,seed){return new S.Engine({boardId:id,difficulty:10,curveVersion:1,seed,recordFrames:false})}
function main(){
  const casesReport=cases.map(c=>{
    const initial=board(c.board,0);
    const shots={previous:previous.plan(initial),current:current.plan(initial),reference:c.reference(initial)};
    const samples=seeds.map(seed=>{
      const sample={seed};
      for(const [policy,shot] of Object.entries(shots)){
        const e=board(c.board,seed);e.shot(shot);
        while(!e.result&&e.throwCount<c.turns)e.shot(previous.plan(e));
        const pod=e.units.find(u=>u.kind==='pod');
        sample[policy]={
          podHp:pod?.hp??null,car:e.progress.car,points:e.progress.points[0]+e.progress.points[1],
          kills:e.progress.kills,partyHp:e.units.filter(v=>v.side===0&&v.kind==='die').reduce((n,u)=>n+u.hp,0)
        };
      }
      return sample;
    });
    const average={};
    for(const key of Object.keys(shots))average[key]=samples.reduce((s,r)=>s+r[key][c.measure],0)/samples.length;
    return {board:c.board,turns:c.turns,label:c.label,measure:c.measure,average,shots,samples};
  });
  console.table(casesReport.map(c=>({board:c.board,measure:c.measure,...c.average})));
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify({difficulty:10,seeds,cases:casesReport},null,2));
}
main();
