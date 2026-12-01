"use strict";
// Run with node tests/physics.cjs. These tests exercise the live solver.
const assert=require("node:assert/strict");
require("../station/physics.js");
const Physics=globalThis.Station.Physics;
function die(id,x,z,size=1){
  return {id,kind:"die",name:"三月七",size,mass:1,radius:size/2,bounce:1,force:1,x,z,q:[0,0,0,1],hp:13};
}
function rng(seed) {
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
}
function play(seed, dense=false) {
  const p=new Physics(15,[[2.1,-.5,.8]]), a=die(1,-3,3),b=die(2,0,0),c=die(3,1.1,-.15);
  const enemy={id:4,kind:"enemy",name:"虚卒•掠夺者",mass:.95,radius:.70,x:-1.8,z:0,hp:3};
  p.sync([a,b,c,enemy]);const random=rng(seed);
  const target=dense?{x:6.9,z:-6.8,dx:-.7,dz:.7,power:1}:{x:0,z:0,dx:1,dz:0,power:.38};
  p.throwDie(a,target,random);const contacts=[],settles=[];
  const frames=p.settle(e=>{contacts.push(...e.contacts);settles.push(...e.settles)});
  assert.ok(settles.some(s=>s.id===1),"active die settled");
  assert.equal(Physics.topFace({x:a.q[0],y:a.q[1],z:a.q[2],w:a.q[3]}),settles.filter(s=>s.id===1).at(-1).face);
  for(const f of frames)for(const pose of f.poses){
    assert.ok(pose.q.every(Number.isFinite)&&Number.isFinite(pose.y));
    assert.ok(Math.abs(pose.x)<=7.01&&Math.abs(pose.z)<=7.01,"in bounds");
  }
  assert.ok(frames.length>3&&frames.duration===frames.at(-1).t);
  return {face:settles.filter(s=>s.id===1).at(-1).face,x:a.x,z:a.z,contacts,settles};
}
const reference=play(1);assert.deepEqual(play(1),reference);
const faceSet=new Set(),contactList=[];
for(let seed=11;seed<35;seed++){
  const r=play(seed);faceSet.add(r.face);contactList.push(...r.contacts);
  if(seed%4===0)play(seed,true);
}
assert.ok(faceSet.size>=3,"face depends on physical throw");
assert.ok(contactList.length>0,"shared board has genuine dynamic contacts");
const sliding=new Physics(15),a=die(1,0,0);
sliding.sync([a]);sliding.push(1,2.4,0);
const s=sliding.settle(null,false);
assert.ok(a.x>.05&&Math.abs(a.z)<.03&&s.duration>0);assert.deepEqual(a.q,[0,0,0,1]);
const stack=new Physics(15),lo=die(1,0,0),hi=die(2,0,0);hi.y=1.5;
stack.sync([lo,hi]);stack.lift(1);const dropped=[];
stack.settle(e=>dropped.push(...e.settles));
assert.ok(hi.y<.51&&dropped.some(e=>e.id===2),"lifting lower die releases upper die");
const short=new Physics(15),light=die(1,0,2),boss={id:2,kind:"enemy",x:0,z:0,mass:2.4,radius:1.05,hp:44};
short.sync([light,boss]);
short.throwDie(light,{x:0,z:0,dx:1,dz:0,power:.01},rng(41));
assert.ok(short.records.get(1).body.aabb.lowerBound.y>=1.8,"a light toss begins above a tall occupied target");
console.log("Rigid-body tests passed: deterministic replay, physical faces, valid contacts, edge clipping, controlled push, stacked support.");

