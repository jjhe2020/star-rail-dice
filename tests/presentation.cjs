"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const file of ["levels","difficulty","physics","combat-rules","engine","arena"])require("../station/"+file+".js");
const S=globalThis.Station;

function fixture(name,tier,{lowEnergy=false,fullHealth=false,emptySp=false}={}){
  const game=new S.Engine({boardId:"会1",difficulty:4,seed:20,recordFrames:true});
  const actor=game.units.find(u=>u.name===name);
  for(const [index,unit] of game.units.entries()){
    unit.held=false;unit.x=(index%4)*.8;unit.z=Math.floor(index/4)*.8;
    if(unit.kind==="die"&&!fullHealth)unit.hp=Math.max(1,unit.hp-4);
  }
  actor.energy=lowEnergy?0:actor.maxEnergy;
  game.sp[0]=emptySp?0:6;
  const arena=Object.create(S.Arena.prototype);
  Object.assign(arena,{snap:new Map(game.units.map(u=>[u.id,{...u}])),effects:[],fxTime:0,invalidate(){}});
  game.beginTrack();game.clock=.12;
  S.combat.castFace(game,actor,actor.faces.indexOf(tier)+1);
  game.clock+=.10;
  return {arena,actor,track:game.endTrack()};
}

function replay(fixture,{reduced=false,skip=false}={}){
  const {arena,actor,track}=fixture,sequence=[],seen=[],impact=[];
  arena.play(track.frames,{events:track.events,reducedMotion:reduced,onEvent:event=>{
    sequence.push(event.type);seen.push(event);
    if(event.tier)impact.push(event);
  },onCutin:(event,progress)=>{
    if(!event)sequence.push("close");
    else if(!progress)sequence.push("open");
  }});
  let clock=arena.playback.last,frames=0;
  while(arena.playback&&frames++<600){
    if(arena.playback.cutin&&skip)arena.skipCutin();
    arena.fxTime+=16;arena.playbackFrame(clock+=16);
  }
  assert.ok(!arena.playback,"timeline must finish");
  assert.deepEqual(seen.map(e=>e.type),track.events.map(e=>e.type),"all rule events retain original order");
  assert.equal(arena.snap.get(actor.id).energy,actor.energy,"shown and settled energy agree");
  return {sequence,impact,frames};
}

for(const name of Object.keys(S.heroes)){
  test(name+" uses real recipients for all three skill categories",()=>{
    for(const tier of ["普","技","终"]){
      const f=fixture(name,tier),view=replay(f);
      assert.ok(view.impact.length);
      assert.ok(view.impact.every(e=>e.hero===name && e.tier===tier && f.arena.snap.has(e.target)));
      if(tier==="终"){
        assert.equal(view.sequence.filter(s=>s==="open").length,1);
        assert.ok(view.sequence.indexOf("open")<view.sequence.indexOf("close"));
        assert.ok(view.sequence.indexOf("close")<view.sequence.indexOf("skill"));
        assert.ok(view.sequence.indexOf("skill")<view.sequence.indexOf(view.impact[0].type));
      }else assert.ok(!view.sequence.includes("open"));
      if(name==="艾丝妲"&&tier==="技"){
        assert.equal(view.impact.length,3);
        assert.equal(view.impact[1].previous,view.impact[0].target);
      }
    }
  });
}
test("energy charge and unavailable skill have no cut-in or impact animation",()=>{
  const low=replay(fixture("三月七","终",{lowEnergy:true}));
  assert.ok(low.sequence.includes("charge"));assert.ok(!low.sequence.includes("open"));assert.deepEqual(low.impact,[]);
  const blocked=replay(fixture("黑塔","技",{emptySp:true}));
  assert.ok(blocked.sequence.includes("blocked"));assert.ok(!blocked.sequence.includes("open"));assert.deepEqual(blocked.impact,[]);
});
test("a released healing ultimate with full-health allies has a cut-in but no healing animation",()=>{
  const view=replay(fixture("娜塔莎","终",{fullHealth:true}));
  assert.ok(view.sequence.includes("open"));assert.ok(view.sequence.includes("miss"));assert.deepEqual(view.impact,[]);
});
test("motion reduction and skip preserve the original events and shorten the cut-in",()=>{
  const standard=replay(fixture("丹恒","终")),reduced=replay(fixture("丹恒","终"),{reduced:true}),skipped=replay(fixture("丹恒","终"),{skip:true});
  assert.deepEqual(standard.sequence,reduced.sequence);assert.deepEqual(standard.sequence,skipped.sequence);
  assert.ok(reduced.frames<standard.frames);assert.ok(skipped.frames<standard.frames);
});
