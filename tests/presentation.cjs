"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const file of ["levels","difficulty","physics","combat-rules","engine","arena","battle-screen"])require("../station/"+file+".js");
const S=globalThis.Station;

function fixture(name,tier,{lowEnergy=false,fullHealth=false,emptySp=false,nextTier,prepare}={}){
  const game=new S.Engine({boardId:"会1",difficulty:4,seed:20,recordFrames:true});
  const actor=game.units.find(u=>u.name===name);
  for(const [index,unit] of game.units.entries()){
    unit.held=false;unit.x=(index%4)*.8;unit.z=Math.floor(index/4)*.8;
    if(unit.kind==="die"&&!fullHealth)unit.hp=Math.max(1,unit.hp-4);
  }
  actor.energy=lowEnergy?0:actor.maxEnergy;
  game.sp[0]=emptySp?0:6;
  prepare?.(game,actor);
  const arena=Object.create(S.Arena.prototype);
  Object.assign(arena,{snap:new Map(game.units.map(u=>[u.id,{...u}])),effects:[],fxTime:0,invalidate(){}});
  game.beginTrack();game.clock=.12;
  S.combat.castFace(game,actor,actor.faces.indexOf(tier)+1);
  if(nextTier)S.combat.castFace(game,actor,actor.faces.indexOf(nextTier)+1);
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

// Drive the same simulation clock as Arena.paint without creating a canvas.
function motionTimeline(tier,{hero="丹恒",clip={impact:80,duration:200,draw(){}},
  reduced=false,withModel=true,speed=1,onMotionStart,onCastVoice,...rules}={}){
  const {arena,actor,track}=fixture(hero,tier,rules);
  if(withModel)arena.castMotions={[hero]:{普:clip,技:clip,终:clip}};
  arena.opts={};
  const seen=[],cuts=[],started=[];
  arena.play(track.frames,{events:track.events,reducedMotion:reduced,presentationSpeed:()=>speed,onMotionStart,onCastVoice,
    onEvent:event=>seen.push(event),
    onCutin:(event,progress)=>{if(!event||progress===0)cuts.push(event?"open":"close")}
  });
  let clock=0;
  arena.playback.last=clock;
  function step(ms=10){
    const previous=arena.playback?.motion;
    clock+=ms;
    arena.playbackFrame(clock);
    const current=arena.playback?.motion;
    if(current&&current!==previous)started.push(current.event);
  }
  function until(predicate){
    for(let i=0;i<600&&!predicate();i++)step();
    assert.ok(predicate(),"expected playback state within six seconds");
  }
  function finish(){
    until(()=>!arena.playback);
    assert.equal(seen.length,track.events.length);
    track.events.forEach((event,index)=>{
      for(const [key,value] of Object.entries(event))assert.deepEqual(seen[index][key],value);
    });
  }
  return {arena,actor,track,clip,seen,cuts,started,step,until,finish};
}

for(const tier of ["普","技","终"]){
  test("Dan Heng "+tier+" lands at its motion contact frame",()=>{
    const t=motionTimeline(tier,{lowEnergy:tier!=="终"});
    if(tier==="终"){
      t.until(()=>t.arena.playback?.cutin);
      assert.deepEqual(t.cuts,["open"]);
      assert.equal(t.started.length,0);
      t.arena.skipCutin();
    }
    t.until(()=>t.arena.playback?.motion);
    assert.deepEqual(t.cuts,tier==="终"?["open","close"]:[]);
    const motion=t.arena.playback.motion;
    assert.equal(motion.event.type,"skill");
    assert.equal(motion.event.category,tier);
    assert.equal(motion.clip,t.clip);
    const hit=t.track.events.find(event=>event.type==="hit");
    assert.deepEqual(motion.event.motionTarget,{id:hit.target,x:hit.x,z:hit.z});
    const target=t.arena.snap.get(hit.target),priorHP=target.hp;
    t.step(t.clip.impact-1);
    assert.equal(target.hp,priorHP);
    assert.equal(t.seen.length,0,"the skill and its consequences all wait for contact");
    t.step(1);
    assert.ok(t.seen.some(event=>event.type==="skill"));
    assert.ok(t.seen.some(event=>event.type==="hit"));
    assert.ok(target.hp<priorHP);
    const energy=t.seen.filter(e=>e.type==="energy"&&e.target===t.actor.id).at(-1);
    assert.equal(t.arena.snap.get(t.actor.id).energy,energy.energyAfter);
    t.finish();
    assert.equal(t.arena.snap.get(t.actor.id).energy,t.actor.energy);
    assert.equal(t.started.length,1);
  });
}

test("pause freezes the wind-up and recovery, and resume advances from that frame",()=>{
  const t=motionTimeline("普");
  t.until(()=>t.arena.playback?.motion);
  const motion=t.arena.playback.motion;
  for(const expected of [35,100]){
    t.step(expected-motion.spent);
    const count=t.seen.length;
    t.arena.setPaused(true);
    for(let i=0;i<10;i++)t.step(100);
    assert.equal(t.arena.playback.motion,motion);
    assert.equal(motion.spent,expected);
    assert.equal(t.seen.length,count);
    t.arena.setPaused(false);
    t.step(1);
    assert.equal(motion.spent,expected+1);
  }
  t.finish();
});

test("reduced motion keeps the static hit effects and unavailable casts never start a motion",()=>{
  for(const [tier,rules,event] of [["普",{reduced:true},"hit"],["终",{reduced:true},"hit"],
    ["技",{emptySp:true},"blocked"],["终",{lowEnergy:true},"charge"]]){
    const t=motionTimeline(tier,rules);
    t.finish();
    assert.deepEqual(t.started,[]);
    assert.ok(t.seen.some(e=>e.type===event));
    assert.deepEqual(t.cuts,rules.reduced&&tier==="终"?["open","close"]:[]);
    if(rules.reduced)assert.ok(t.arena.effects.some(fx=>fx.event.type==="hit"&&fx.reduced));
  }
});

test("two releases at the same recorded time wait for each recovery and keep both hits",()=>{
  const t=motionTimeline("普",{nextTier:"技"});
  const casts=t.track.events.filter(event=>event.type==="skill");
  assert.equal(casts.length,2);
  assert.equal(casts[0].t,casts[1].t);
  t.until(()=>t.arena.playback?.motion);
  const first=t.arena.playback.motion;
  t.step(t.clip.impact);
  assert.equal(t.seen.filter(e=>e.type==="hit").length,1);
  t.step(t.clip.duration-t.clip.impact-1);
  assert.equal(t.arena.playback.motion,first);
  assert.equal(t.seen.filter(e=>e.type==="skill").length,1);
  t.step(1);
  const second=t.arena.playback.motion;
  assert.equal(second.event.category,"技");
  assert.equal(second.spent,0);
  t.step(t.clip.impact-1);
  assert.equal(t.seen.filter(e=>e.type==="hit").length,1);
  t.step(1);
  assert.equal(t.seen.filter(e=>e.type==="hit").length,2);
  t.finish();
  assert.deepEqual(t.started.map(event=>event.category),["普","技"]);
});

for(const [hero,tier,type] of [["三月七","技","shield"],["娜塔莎","终","heal"],["艾丝妲","终","status"]]){
  test(hero+" records exactly the allies who received "+type,()=>{
    const t=motionTimeline(tier,{hero,prepare(game,actor){
      const allies=game.units.filter(u=>u.side===actor.side&&u.kind==="die"&&u!==actor);
      // One ally is out of range, one needs neither healing nor another haste.
      allies[0].x=25;allies[1].hp=allies[1].maxHp;allies[1].haste=true;
    }});
    t.until(()=>t.arena.playback?.motion);
    const release=t.arena.playback.motion.event;
    const recipients=t.track.events.filter(e=>e.type===type);
    assert.ok(type==="shield"?recipients.length===1:recipients.length>1);
    assert.ok(recipients.every(e=>t.arena.snap.get(e.target).side===t.actor.side));
    if(type==="status")assert.ok(recipients.every(e=>e.name==="加速"));
    assert.deepEqual(release.motionTargets,recipients.map(e=>({id:e.target,x:e.x,z:e.z,type})));
    const first=recipients[0];
    assert.deepEqual(release.motionTarget,{id:first.target,x:first.x,z:first.z});
    t.finish();
  });
}

test("misses and buffs with no eligible recipients do not manufacture a motion target",()=>{
  for(const hero of ["娜塔莎","艾丝妲"]){
    const t=motionTimeline("终",{hero,fullHealth:true,prepare(game,actor){
      if(hero==="艾丝妲")game.units.filter(u=>u.side===actor.side).forEach(u=>{u.haste=true});
    }});
    t.until(()=>t.arena.playback?.motion);
    assert.equal(t.track.events.some(e=>e.type==="miss"),hero==="娜塔莎");
    assert.ok(!t.track.events.some(e=>e.type==="status"||e.type==="heal"));
    const release=t.arena.playback.motion.event;
    assert.deepEqual(release.motionTargets??[],[]);
    assert.equal(release.motionTarget,undefined);
    t.finish();
  }
});

const bounceTimes=[8,15,22].map(f=>f*1000/30);
const bounceClip={impact:bounceTimes[0],hitTimes:bounceTimes,duration:1000,draw(){}};
test("Asta's three bounces apply the recorded damage at each authored contact",()=>{
  const t=motionTimeline("技",{hero:"艾丝妲",clip:bounceClip});
  const hits=t.track.events.filter(e=>e.type==="hit");
  assert.equal(hits.length,3);
  const hp=new Map(hits.map(e=>[e.target,t.arena.snap.get(e.target).hp]));
  t.until(()=>t.arena.playback?.motion);
  const motion=t.arena.playback.motion;
  assert.deepEqual(motion.event.motionTargets,hits.map(e=>({id:e.target,x:e.x,z:e.z,type:"hit"})));
  for(const [index,hit] of hits.entries()){
    // Samples are on integer milliseconds. Inspect the final sample before
    // each authored frame and the first sample at or after it.
    const before=Math.ceil(bounceTimes[index])-1;
    for(let i=0;i<100&&before-motion.spent>1e-6;i++)t.step(Math.min(40,before-motion.spent));
    assert.ok(Math.abs(before-motion.spent)<1e-6);
    assert.equal(t.seen.filter(e=>e.type==="hit").length,index);
    for(const [id,value] of hp)assert.equal(t.arena.snap.get(id).hp,value);
    t.step(1+1e-8);
    hp.set(hit.target,Math.max(0,hp.get(hit.target)-hit.amount));
    const played=t.seen.filter(e=>e.type==="hit");
    assert.equal(played.length,index+1);
    assert.deepEqual([played[index].target,played[index].amount],[hit.target,hit.amount]);
    assert.equal(played[index].previous,index?hits[index-1].target:null);
    const contact=motion.contacts[index].at;
    assert.ok(contact>=bounceTimes[index]-1e-6&&contact<=Math.ceil(bounceTimes[index])+1e-6);
    for(const [id,value] of hp)assert.equal(t.arena.snap.get(id).hp,value);
  }
  t.finish();
});

test("Asta retains all three model contacts even at 4× with slow redraws",()=>{
  const t=motionTimeline("技",{hero:"艾丝妲",clip:bounceClip,speed:4});
  t.until(()=>t.arena.playback?.motion);
  const motion=t.arena.playback.motion;
  for(let i=0;t.arena.playback&&i<60;i++)t.step(120);
  t.finish();
  assert.deepEqual(motion.contacts.map(c=>c.event.target),t.track.events.filter(e=>e.type==="hit").map(e=>e.target));
  assert.ok(motion.contacts.every((c,i)=>Math.abs(c.at-bounceTimes[i])<1e-6));
});

test("Asta keeps base bounce effects without a model or with reduced motion",()=>{
  for(const settings of [{withModel:false},{reduced:true}]){
    const t=motionTimeline("技",{hero:"艾丝妲",clip:bounceClip,...settings});
    t.finish();
    assert.deepEqual(t.started,[]);
    const hits=t.arena.effects.filter(fx=>fx.event.type==="hit");
    assert.equal(hits.length,3);
    assert.ok(hits.every(fx=>!fx.modelStrike&&fx.reduced===!!settings.reduced));
  }
});

test("wind-up starts once after the cut-in and before a single AoE impact at the contact frame",()=>{
  const cues=[];
  const t=motionTimeline("终",{hero:"黑塔",speed:2,onMotionStart:(hero,tier,clip,rate)=>{
    cues.push([hero,tier,clip.impact,rate]);assert.deepEqual(t.cuts,["open","close"]);
  }});
  t.until(()=>t.arena.playback?.cutin);
  assert.equal(cues.length,0);
  t.arena.skipCutin();
  t.until(()=>t.arena.playback?.motion);
  assert.deepEqual(cues,[["黑塔","终",80,2]]);
  t.step(39);assert.equal(t.seen.length,0);
  t.step(1);
  const hits=t.seen.filter(e=>e.type==="hit");
  assert.ok(hits.length>1);
  const sounds=new S.BattleSound({});
  sounds.sample=(hero,tier,phase)=>{cues.push([hero,tier,phase]);return true};
  hits.forEach(e=>sounds.castImpact(e));
  assert.deepEqual(cues.slice(1),[["黑塔","终","impact"]]);
  t.finish();assert.equal(cues.length,2);
});

test("Asta plays three distinct impact samples with or without a model",()=>{
  for(const reduced of [false,true]){
    const cues=[],sounds=new S.BattleSound({});
    sounds.sample=(hero,tier,phase)=>{cues.push(phase);return true};
    const t=motionTimeline("技",{hero:"艾丝妲",clip:bounceClip,reduced,onMotionStart:()=>cues.push("windup")});
    t.finish();t.seen.forEach(e=>sounds.castImpact(e));
    assert.deepEqual(cues,reduced?["impact","bounce1","bounce2"]:["windup","impact","bounce1","bounce2"]);
  }
});

test("missing audio assets keep the base impact and do not synthesize a hit for a missed cast",()=>{
  const sounds=new S.BattleSound({}),cues=[];
  sounds.cast=(hero,tier)=>cues.push([hero,tier]);
  const hit=motionTimeline("技",{hero:"三月七"});hit.finish();
  hit.seen.forEach(e=>sounds.castImpact(e));
  const miss=motionTimeline("终",{hero:"娜塔莎",fullHealth:true});miss.finish();
  miss.seen.forEach(e=>sounds.castImpact(e));
  assert.deepEqual(cues,[["三月七","技"]]);
});

function withVoiceBank(check){
  const previous=S.battleVoices,heard=[],requests=[];
  S.battleVoices={
    get:(_ctx,hero,phase)=>{requests.push([hero,phase]);return {duration:3.35}},
    accent:hero=>hero==="丹恒"?2.44:hero==="开拓者"?.52:1.65
  };
  const sound=new S.BattleSound({master:75,sfx:80});
  sound.ctx={state:'running',currentTime:0};
  sound.speak=(buffer,phase,delay=0)=>{if(buffer)heard.push({phase,delay})};
  try{check(sound,heard,requests)}finally{S.battleVoices=previous}
}

test("only the release plays, and long lines never extend the original portrait at any speed",()=>withVoiceBank((sound,heard,requests)=>{
  for(const rate of [1,2,4])for(const reduced of [false,true]){
    sound.speed=rate;heard.length=0;requests.length=0;
    const length=reduced?215:1250,cut={spent:0,length},impact=reduced?0:1067;
    const update=closing=>sound.updateUltimate(cut,"丹恒",impact,reduced,closing);
    update(false);update(false);
    assert.equal(cut.length,length);
    assert.equal(heard.length,reduced?0:1);
    if(!reduced)assert.equal(cut.speech.contactAt,(length+impact)/1000/rate);
    cut.spent=length;update(true);update(true);
    assert.deepEqual(heard,[{phase:"release",delay:0}]);
    assert.deepEqual(requests,[["丹恒","release"]]);
  }
}));

test("a release fits the hammer stroke or the shorter bat cry; skipping never replays a line",()=>withVoiceBank((sound,heard)=>{
  const cut={spent:0,length:1250},impact=800;
  const update=closing=>sound.updateUltimate(cut,"黑塔",impact,false,closing);
  update(false);cut.spent=399;update(false);assert.deepEqual(heard,[]);
  cut.spent=400;update(false);
  assert.deepEqual(heard,[{phase:"release",delay:0}]);
  cut.skipped=true;update(true);assert.equal(heard.length,1);
  for(const skipped of [false,true]){
    const bat={spent:0,length:1250};
    sound.updateUltimate(bat,"开拓者",impact,false,false);
    bat.spent=bat.length;bat.skipped=skipped;
    sound.updateUltimate(bat,"开拓者",impact,false,true);
    assert.equal(heard.at(-1).phase,"release");
    assert.ok(Math.abs(heard.at(-1).delay-(skipped?0:.28))<1e-6);
  }
}));

test("one actual cast chooses one basic or skill recording, including static and multi-hit casts",()=>withVoiceBank((sound,heard,requests)=>{
  for(const hero of Object.keys(S.heroes))for(const settings of [{},{reduced:true},{withModel:false}]){
    requests.length=0;heard.length=0;
    const t=motionTimeline("普",{hero,...settings,nextTier:"技",onCastVoice:(name,tier)=>sound.castVoice(name,tier)});
    t.finish();
    assert.deepEqual(requests,[[hero,"basic"],[hero,"skill"]]);
    assert.deepEqual(heard.map(line=>line.phase),["basic","skill"]);
  }
  requests.length=0;
  for(const [tier,settings] of [["技",{emptySp:true}],["终",{lowEnergy:true}],["普",{}]]){
    sound.settings.muted=tier==="普";
    motionTimeline(tier,{...settings,onCastVoice:(hero,category)=>sound.castVoice(hero,category)}).finish();
  }
  assert.deepEqual(requests,[]);
}));

test("a queued ultimate and the final preview wait for speech without suppressing any hits",()=>{
  const {arena,track}=fixture("黑塔","终");
  const batch=[...track.events,...track.events.map(e=>({...e,t:e.t+.3}))];
  let open=0,speaking=false,hits=0;
  arena.play(track.frames,{events:batch,dialoguePlaying:()=>speaking,waitForDialogueEnd:true,
    onCutin:(e,p)=>{if(e&&p===0)open++;if(!e)speaking=true},
    onEvent:e=>{if(e.type==="hit")hits++}});
  let clock=arena.playback.last;
  function advance(){if(arena.playback)arena.playbackFrame(clock+=70)}
  for(let i=0;i<90;i++)advance();
  assert.equal(open,1);assert.ok(arena.playback);assert.ok(hits);
  const firstHits=hits;speaking=false;
  for(let i=0;i<90;i++)advance();
  assert.equal(open,2);assert.equal(hits,2*firstHits);assert.ok(arena.playback);
  speaking=false;advance();assert.equal(arena.playback,null);
});

test("the audible impact stays on the speech clock when redraws skip frames at 1× and 4×",()=>{
  for(const rate of [1,4]){
    const {arena,track}=fixture("黑塔","终"),clip={impact:400,duration:750};
    arena.castMotions={"黑塔":{终:clip}};
    let audio=0,clock=0,contactAt,hits=0;
    arena.play(track.frames,{events:track.events,presentationSpeed:()=>rate,
      onCutin:(e,progress)=>{
        if(!e||progress!==0)return;
        const cut=arena.playback.cutin;cut.length=600;
        contactAt=audio+(600+clip.impact)/(1000*rate);
        cut.speech={clock:()=>audio,began:audio,contactAt,rate};
      },
      onEvent:e=>{if(e.type==="hit")hits++}
    });
    arena.playback.last=0;
    while(!arena.playback.cutin&&clock<400)arena.playbackFrame(clock+=40);
    assert.ok(arena.playback.cutin);
    audio=.6/rate+.011;arena.playbackFrame(clock+=350);
    assert.ok(arena.playback.motion);
    audio=contactAt-.003;arena.playbackFrame(clock+=160);assert.equal(hits,0);
    audio=contactAt+.003;arena.playbackFrame(clock+=160);assert.ok(hits>0);
    arena.stopPlayback();
  }
});

test("Dan Heng's ultimate reaches the target tip-first and finishes beyond it", async () => {
  const fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");
  const folder=path.resolve(__dirname,"../station/cast/danheng");
  const station={danHengUltimate:{floor(){}}};
  // The atlas loader only needs image dimensions. Use the real sprite tracks,
  // projection and clip so this catches both pose and staging regressions.
  class Atlas {
    get naturalWidth(){return 6*480}
    get naturalHeight(){return ({basic:3,skill:5,ultimate:8})[path.basename(this.src,".webp")]*320}
    async decode(){}
  }
  const context=vm.createContext({Station:station,URL,Image:Atlas,
    document:{currentScript:{src:"file:///station/cast/danheng/motions.js"}}});
  for(const script of ["weapon-tracks.js","motions.js"]){
    vm.runInContext(fs.readFileSync(path.join(folder,script),"utf8"),context);
  }
  const clip=(await station.loadDanHengMotions())["丹恒"]["终"];
  const g={save(){},restore(){},beginPath(){},ellipse(){},fill(){},fillRect(){},
    createRadialGradient(){return {addColorStop(){}}}};
  for(const [x,z] of [[3,0],[-3,0],[0,4],[0,-4]]){
    const target={id:2,kind:"enemy",x,z,y:.6,radius:.75};
    const actor={id:1,x:0,z:0}, snap=new Map([[1,actor],[2,target]]);
    const event={actor:1,x:0,z:0,motionTarget:target};
    function at(spent){
      const arena=Object.assign(Object.create(S.Arena.prototype),{
        g,snap,drawn:snap,w:720,h:420,scale:34,cx:360,cy:224,
        c:Math.cos(.105),s:Math.sin(.105),elev:Math.sin(.9),liftScale:Math.cos(.9)
      });
      const motion={event,spent,clip};
      Object.assign(arena,clip.camera(arena,motion));
      clip.drawGround(arena,motion);
      return motion.stage;
    }
    const contact=at(clip.impact), tip=contact.tipAt(contact.pose);
    assert.ok(Math.hypot(tip[0]-contact.aim[0],tip[1]-contact.aim[1])<2,"spear point meets actual target");
    for(const offset of [-100,0,100]){
      const stage=at(clip.impact+offset), point=stage.tipAt(stage.pose), butt=stage.buttAt(stage.pose);
      const forward=(point[0]-butt[0])*stage.face;
      assert.ok(forward>0 && Math.abs(point[1]-butt[1])<forward*.10,"shaft stays aligned through the thrust");
      assert.ok(Math.abs(point[1]-stage.aim[1])<2,"point travels through the same target height");
      if(offset)assert.ok((point[0]-stage.aim[0])*stage.face*Math.sign(offset)>2,"point crosses to the exit side");
    }
    const clearance=s=>(s.foot[0]-s.aim[0])*s.face;
    assert.ok(clearance(contact)<-8,"caster is still on the entry side at first contact");
    assert.ok(clearance(at(clip.duration-160))>8,"caster clears the target during recovery");
  }
});

test("cinematic yaw, pitch and framing only apply while drawing the battle", () => {
  const normal={c:Math.cos(.105),s:Math.sin(.105),elev:Math.sin(.9),liftScale:Math.cos(.9),cx:300,cy:190,scale:35};
  const shot={c:Math.cos(-.48),s:Math.sin(-.48),elev:Math.sin(.46),liftScale:Math.cos(.46),cx:250,cy:220,scale:49};
  const motion={clip:{camera:()=>shot}};
  const arena=Object.assign(Object.create(S.Arena.prototype),normal,{
    g:{setTransform(){},clearRect(){}},game:{},effects:[],playback:{motion,options:{}},
    playbackFrame(){},invalidate(){},fxTime:0,lastPaint:0
  });
  const camera=()=>Object.fromEntries(Object.keys(normal).map(key=>[key,arena[key]]));
  for(const interrupted of [false,true]){
    arena.drawBoard=current=>{
      assert.equal(current,motion);
      assert.deepEqual(camera(),shot);
      if(interrupted)throw Error("interrupted draw");
    };
    if(interrupted)assert.throws(()=>arena.paint(100),/interrupted draw/);
    else arena.paint(100);
    assert.deepEqual(camera(),normal);
    const boardPoint=arena.unproj(...arena.proj(1.5,0,-2.75));
    assert.ok(Math.abs(boardPoint.x-1.5)<1e-9 && Math.abs(boardPoint.z+2.75)<1e-9);
  }
});

test("ultimate cameras reframe actual recipients and hand back the aiming view", async () => {
  const fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");
  const folder=path.resolve(__dirname,"../station/cast/roster"), station={};
  class Atlas {
    get naturalWidth(){return 6*480}
    get naturalHeight(){
      const [slug,action]=path.basename(this.src,".webp").split("-");
      return Math.ceil(station.castTracks[slug][action].frames/6)*320;
    }
    async decode(){}
  }
  const context=vm.createContext({Station:station,Image:Atlas,URL});
  for(const script of ["tracks.js","motions.js"])vm.runInContext(fs.readFileSync(path.join(folder,script),"utf8"),context);
  const normal={cx:195,cy:149,scale:27,c:Math.cos(.105),s:Math.sin(.105),elev:Math.sin(.9),liftScale:Math.cos(.9)};
  const arena=Object.assign(Object.create(S.Arena.prototype),normal,{w:390,h:280});
  // A cast with no beneficiaries must still frame the caster. An off-centre
  // group must frame everyone even when the main target is across the board.
  const caster={x:-2,z:3}, group=[{id:2,x:-1,z:-2},{id:3,x:3,z:-2},{id:4,x:2,z:2}];
  for(const slug of Object.keys(station.castTracks)){
    const clips=await station.loadHeroMotionAtlas(slug,slug,new URL("file:///station/cast/roster/frames/"));
    assert.equal(clips["普"].camera,undefined);assert.equal(clips["技"].camera,undefined);
    const clip=clips["终"];
    for(const recipients of [[],group]){
      const motion={clip,spent:0,event:{...caster,motionTarget:recipients[0],motionTargets:recipients}};
      const opening=clip.camera(arena,motion);
      motion.spent=clip.impact;
      const impact=clip.camera(arena,motion);
      const orbit=Math.hypot(opening.c-impact.c,opening.s-impact.s);
      assert.ok(opening.elev<normal.elev-.15 && orbit>.05,slug+" changes pitch and orbits");
      const atImpact=Object.assign(Object.create(S.Arena.prototype),impact);
      for(const p of [caster,...recipients]){
        const [x,y]=atImpact.proj(p.x,0,p.z);
        assert.ok(x>0 && x<arena.w && y>0 && y<arena.h,slug+" frames each actual participant");
      }
      motion.spent=clip.duration;
      const end=clip.camera(arena,motion);
      for(const key of Object.keys(normal))assert.ok(Math.abs(end[key]-normal[key])<1e-7,slug+" restores "+key);
    }
  }
});
