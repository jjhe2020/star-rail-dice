"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const file of ["levels","difficulty","physics","combat-rules","engine","journey"]) require("../station/"+file+".js");
const S=globalThis.Station;
const R=S.combat;
const build=(boardId="精1",roster,seed=41)=>new S.Engine({boardId,roster,seed,recordFrames:false});
const party=(...names)=>names.map(name=>({name}));
const auto=(engine,ceiling=180)=>{
  while(!engine.result && engine.throwCount<ceiling) engine.shot(engine.suggest());
  assert.ok(engine.result,"unresolved board "+engine.boardId);
  return engine.result;
};

test("levels, engraving, curio order and relics produce the specified loadout",()=>{
  const h=S.heroStats({name:"黑塔",level:4,engraved:true,curio:"博士之袍",eye:2});
  assert.deepEqual(h.faces,["技","终","技","技","技","终"]);
  assert.equal(h.maxHp,22);assert.equal(h.strength,5);
  const player=S.heroStats({name:"开拓者",curio:"人造陨石球"});
  assert.ok(Math.abs(player.mass-1.6836)<1e-10);assert.ok(Math.abs(player.size-1.265)<1e-10);
  assert.equal(S.heroes["黑塔"].faces[0],"普");
});

test("physical settlement order lets an old die fund the active die in the same tick",()=>{
  const e=build(),[march,dan,herta,elite,guard]=e.units;
  Object.assign(elite,{x:0,z:0,hp:6,maxHp:6});Object.assign(guard,{x:6,z:-5});
  for(const c of [march,dan,herta])Object.assign(c,{x:0,z:1,energy:0});
  e.sp[0]=0;
  const sequence=o=>{e.phys.settle=cb=>{for(const settles of o)cb({contacts:[],settles,step:1});return []};e.simulate(herta)};
  sequence([[{id:herta.id,face:4},{id:march.id,face:3}]]);
  assert.equal(elite.hp,0);assert.equal(e.sp[0],0);
  assert.equal(march.energy,20);assert.equal(herta.energy,40);
  assert.equal(e.log.filter(x=>x.type==="skill")[0].actor,march.id);
});

test("an empty ultimate charges; sliding or returning to the old passive face cannot spend it",()=>{
  const e=build(),dan=e.units[1];dan.energy=85;
  const roll=(face,active)=>{
    e.phys.settle=cb=>{cb({contacts:[],settles:[{id:dan.id,face}],step:1});return []};e.simulate(active?dan:null);
  };
  roll(5,true);assert.equal(dan.energy,dan.maxEnergy);
  assert.equal(e.log.findLast(x=>x.type==="charge").amount,15);
  roll(5,false);assert.equal(dan.energy,dan.maxEnergy);
  const hp=e.units.filter(u=>u.side===1).reduce((a,b)=>a+b.hp,0);
  roll(6,false);assert.equal(dan.energy,5);
  assert.ok(e.units.filter(u=>u.side===1).reduce((a,b)=>a+b.hp,0)<hp);
});

test("personal capacities, integer energy events, robe exceptions and mirror parity",()=>{
  const caps={三月七:120,丹恒:100,黑塔:110,艾丝妲:120,娜塔莎:90,开拓者:120};
  const e=build("精1",Object.keys(caps).map(name=>({name,level:4,curio:name==="娜塔莎"?"博士之袍":null})));
  for(const die of e.units.filter(u=>u.kind==="die")) {
    assert.equal(die.maxEnergy,caps[die.name]);
    assert.equal(die.energy,die.maxEnergy*3/5);
    assert.equal(S.heroStats({name:die.name}).maxEnergy,die.maxEnergy);
  }
  const mirror=build("镜像");
  assert.deepEqual(mirror.units.map(u=>[u.energy,u.maxEnergy]),[[72,120],[60,100],[72,120],[60,100]]);
  const n=e.units.find(u=>u.name==="娜塔莎"),target=e.units.find(u=>u.kind==="enemy");
  n.energy=0;
  R.castFace(e,n,1);assert.equal(n.energy,30);
  e.sp[0]=0;R.castFace(e,n,4);assert.equal(n.energy,30);
  e.sp[0]=1;R.castFace(e,n,4);assert.equal(n.energy,70);
  n.shield=5;
  R.hitGroup(e,target,[[n,2]],"轻击");assert.equal(n.energy,90);assert.equal(n.hp,n.maxHp);
  R.castFace(e,n,6);assert.equal(n.energy,5);
  R.castFace(e,n,6);assert.equal(n.energy,25);
  R.hitGroup(e,n,[[target,target.hp]],"试击");assert.equal(n.energy,35);
  const events=e.log.filter(x=>x.type==="energy"&&x.target===n.id);
  assert.deepEqual(events.map(x=>x.amount),[30,40,20,-90,5,20,10]);
  for(const x of events) {
    assert.equal(x.energyAfter-x.energyBefore,x.amount);
    assert.ok(Number.isInteger(x.energyAfter)&&x.energyAfter>=0&&x.energyAfter<=x.maxEnergy);
  }
});

test("heavy hits, environmental burns and multi-hit casts use their own energy rules",()=>{
  const e=build("首1",party("艾丝妲","黑塔")),[asta,herta]=e.units;
  for(const u of [asta,herta]){u.energy=0;u.shield=30;u.held=false;u.x=0;u.z=0;}
  const boss=e.units.find(u=>u.role==="首");
  e.simulate=()=>{};
  e.intent=()=>({name:"净炎之雨",strong:true,shape:"circle",x:0,z:0,landing:{x:boss.x,z:boss.z},targets:[asta.id,herta.id],damage:8});
  e.enemyTurn(boss);
  assert.deepEqual([asta.energy,herta.energy],[15,15]);
  e.time=10;e.fires[0].next=10;e.finishTurn(asta,false);
  assert.deepEqual([asta.energy,herta.energy],[20,20]);
  for(const u of e.units.filter(u=>u.kind==="enemy")){u.hp=u.maxHp=30;u.x=0;u.z=2;}
  R.castFace(e,asta,3);
  assert.equal(asta.energy,50);assert.equal(e.log.filter(x=>x.type==="hit"&&x.name==="流星群落").length,3);
});

test("mirror attack scaling follows the source of each damage including reciprocal Dan Heng hits",()=>{
  const e=new S.Engine({boardId:"镜像",difficulty:20,recordFrames:false}),[march,dan,rMarch,rDan]=e.units;
  for(const u of e.units)u.held=false;
  const scaled=Math.round(2*e.challenge.attack);
  R.castFace(e,rMarch,1);
  assert.equal(e.log.findLast(x=>x.type==="hit").amount,scaled);
  R.castFace(e,march,1);
  assert.equal(e.log.findLast(x=>x.type==="hit").amount,2);
  const before=[dan.hp,rDan.hp];
  e.contact(dan,rDan,new Set(),new Set());
  assert.deepEqual([dan.hp,rDan.hp],[Math.max(0,before[0]-scaled),Math.max(0,before[1]-2)]);
  assert.deepEqual(e.log.filter(x=>x.type==="hit"&&x.name==="破敌锋芒").map(x=>[x.actor,x.target,x.amount]),
    [[dan.id,rDan.id,2],[rDan.id,dan.id,scaled]]);
});

test("contact limits, simultaneous mirror deaths and early encounter victory",()=>{
  const e=build("会1"),[a,b,c]=e.units.filter(u=>u.kind==="enemy");
  const dan=e.units[1],pairs=new Set(),strikes=new Set(),start=[a.hp,b.hp,c.hp];
  e.contact(dan,a,pairs,strikes);e.contact(dan,b,pairs,strikes);
  e.contact(a,b,pairs,strikes);e.contact(b,a,pairs,strikes);e.contact(b,c,pairs,strikes);
  assert.deepEqual([a.hp,b.hp,c.hp],[start[0]-4,start[1]-4,start[2]-2]);
  const mirror=build("镜像"),[left,ld,right,rd]=mirror.units;
  left.hp=right.hp=0;ld.hp=rd.hp=2;
  mirror.contact(ld,rd,new Set(),new Set());
  assert.equal(mirror.result.win,false);assert.equal(mirror.result.reason,"双方同时倒下");
  const boss=build("首1");boss.time=50;const hero=boss.units[0],target=boss.units.find(u=>u.role==="首");
  boss.fires=[{x:hero.x,z:hero.z,radius:3,ticks:2,next:10}];
  R.hitGroup(boss,hero,[[target,target.hp]],"终结技");
  boss.finishTurn(hero,true);assert.equal(hero.hp,hero.maxHp);assert.equal(boss.result.win,true);
});

test("area health thresholds and cone bonus, bounce repeats, AoE range edges",()=>{
  const e=build("舱1",[{name:"黑塔",level:4,cone:2},{name:"艾丝妲"},{name:"开拓者",level:2}]);
  const [h,a,t]=e.units;const [first,second]=e.units.filter(u=>u.kind==="enemy");
  Object.assign(h,{x:0,z:0});Object.assign(first,{x:1,z:0,hp:5,maxHp:10});Object.assign(second,{x:2,z:0,hp:4,maxHp:10});
  R.castFace(e,h,3);
  const hits=e.log.filter(e=>e.type==="hit");assert.deepEqual(hits.map(x=>x.amount),[8,5]);
  const p=build("精1",party("艾丝妲"));Object.assign(p.units[1],{x:0,z:0});Object.assign(p.units[2],{x:7,z:7});
  Object.assign(p.units[0],{x:0,z:1});R.castFace(p,p.units[0],3);
  assert.equal(p.units[1].hp,25);
  const q=build("精1",[{name:"开拓者",level:2}]);
  Object.assign(q.units[0],{x:0,z:0});Object.assign(q.units[1],{x:5.2,z:0});Object.assign(q.units[2],{x:7.9,z:0});
  R.castFace(q,q.units[0],3);assert.equal(q.units[1].hp,24);assert.equal(q.units[2].hp,2);
});

test("healing and shielding a pod, timed statuses, fire per tick, and freeze immunity",()=>{
  const e=build("舱1",[{name:"三月七",ring:2},{name:"娜塔莎"}]);
  const [m,n]=e.units,p=e.units.find(u=>u.kind==="pod");
  p.hp=7;e.sp[0]=2;
  Object.assign(m,{x:p.x,z:p.z});Object.assign(n,{x:p.x,z:p.z+1});
  R.castFace(e,m,5);assert.equal(p.shield,6);
  R.castFace(e,n,4);assert.equal(p.hp,11);assert.equal(p.healTicks,0);
  m.hp=6;m.shield=3;m.healTicks=2;m.shieldUntil=m.activations+1;e.time=10;
  e.fires=[1,2].map(()=>({x:m.x,z:m.z,radius:1,next:10,ticks:2}));
  e.finishTurn(m,false);
  assert.equal(m.hp,6);assert.equal(m.shield,1);assert.equal(m.healTicks,2);assert.equal(e.fires[0].ticks,1);
  const boss=build("首1");Object.assign(boss.units[0],{energy:boss.units[0].maxEnergy,x:0,z:-3.2});
  const target=boss.units.find(u=>u.role==="首"),before=target.next;
  R.castFace(boss,boss.units[0],6);
  assert.equal(target.frozen,false);assert.equal(target.next,R.round(before+2.1));
});

test("exclusive control, contested and empty clocks, capped progress, reinforcements",()=>{
  const c=build("车1"),hero=c.units[0],enemy=c.units.find(u=>u.kind==="enemy");
  c.units.forEach(u=>{u.x=6;u.z=6});const car=c.layout.route[0];Object.assign(hero,{x:car[0],z:car[1]});Object.assign(enemy,{x:car[0],z:car[1]});
  c.objectiveTick();assert.equal(c.progress.car,0);
  enemy.x=6;c.objectiveTick();assert.equal(c.progress.car,1);
  hero.x=6;Object.assign(enemy,{x:c.layout.route[1][0],z:c.layout.route[1][1]});c.objectiveTick();assert.equal(c.progress.car,0);
  const d=build("站1"),[west,east]=d.layout.points;
  d.units.forEach(u=>{u.x=6;u.z=6});Object.assign(d.units[0],{x:west[0],z:west[1]});Object.assign(d.units[3],{x:east[0],z:east[1]});
  d.progress.points=[2,2];d.objectiveTick();assert.deepEqual(d.progress.points,[3,1]);
  d.progress.points=[2,2];Object.assign(d.units[1],{x:east[0],z:east[1]});d.objectiveTick();assert.deepEqual(d.progress.points,[3,2]);
  const f=build("舱1");f.time=10;f.units[1].next=18.2;f.reinforce();
  assert.equal(f.spawnSerial,3);assert.equal(f.units.at(-1).role,"援");assert.equal(f.units.at(-1).next,18.35);
  f.reinforce();assert.equal(f.spawnSerial,3);
  const pod=f.units.find(u=>u.kind==="pod"),heavy=f.units.at(-1);f.progress.score=3;
  R.hitGroup(f,f.units[0],[[pod,20],[heavy,10]],"测试");
  assert.equal(f.result.win,false);assert.equal(f.progress.score,6);
});

test("enemy telegraphs distinguish locked ground and shifting weak fans",()=>{
  const e=build("精1"),boss=e.units.find(u=>u.role==="精");
  let it=e.intent(boss),old={x:it.x,z:it.z};boss.x+=1;
  let moved=e.intent(boss);assert.ok(Math.hypot(old.x-moved.x,old.z-moved.z)>.01);
  boss.cycle=2;e.prepare(boss);it=e.intent(boss);boss.x-=2;
  moved=e.intent(boss);assert.deepEqual([it.x,it.z],[moved.x,moved.z]);assert.equal(moved.locked,true);
  boss.frozen=true;assert.equal(e.intent(boss),null);
});

test("seed and input replay across grouped enemy turns; enabling frames leaves outcomes identical",()=>{
  const first=build("精1",undefined,77);
  const second=new S.Engine({boardId:"精1",seed:77,recordFrames:true});
  for(let i=0;i<5;i++) {
    const aim=first.suggest();first.shot(aim);const seq=second.shot(aim);
    assert.ok(seq.frames.length>0);assert.ok(seq.events.length>0);
    for(let j=1;j<seq.frames.length;j++)assert.ok(seq.frames[j-1].t<=seq.frames[j].t+1e-8);
    for(const unit of first.units) {
      const other=second.index.get(unit.id);
      assert.deepEqual([unit.hp,unit.face,unit.energy],[other.hp,other.face,other.energy]);
      assert.ok(Math.hypot(unit.x-other.x,unit.z-other.z)<.00001);
    }
  }
});

test("all 31 campaign layouts can conclude through regular physics and skill actions",()=>{
  const roster=Object.keys(S.heroes).map((name,i)=>({name,level:i<3?2:1}));
  for(const id of Object.keys(S.levels.layouts)){
    const e=build(id,roster,123);
    assert.equal(auto(e).win,true,id);
    assert.ok(e.log.some(event=>event.type==="face"),id);
  }
});

test("mirror practice can produce both a player victory and a defeat through real casts",()=>{
  for(const [seed,win] of [[415,true],[123,false]]) {
    const e=new S.Engine({boardId:"镜像",difficulty:1,curveVersion:1,seed,recordFrames:false});
    assert.equal(auto(e).win,win);
    assert.ok(e.log.some(x=>x.type==="skill"&&e.index.get(x.actor).side===1));
  }
});

test("complete 30 boards on a legal campaign, including all seven modes, through real throws",()=>{
  const J=S.Journey,s=J.initial(148,"run-verified",1);
  s.difficultyCurve=1; // Replay the archived starter-strength combat fixture.
  const route=["01A","02C","03A","04B","05B","06C","07C","08B","09B","10B","11D","12A"];
  J.recruit(s,"娜塔莎");J.claim(s,"博士之袍");J.equip(s,"博士之袍","娜塔莎");
  const count=new Set();let boards=0,throws=0,retries=0;
  for(const card of route){
    if(s.batch===2) J.etch(s,"三月七");
    if(s.batch===3) J.equip(s,"天倾","丹恒");
    if(s.batch===5) J.recruit(s,"开拓者");
    if(s.batch===9) J.recruit(s,"艾丝妲");
    if(s.pending) {J.takeRelic(s,"圣骑的沉默誓环");J.equip(s,"圣骑的沉默誓环","三月七");}
    if(s.batch===11){J.claim(s,"人造陨石球");J.equip(s,"人造陨石球","开拓者");}
    J.accept(s,card);
    while(s.phase==="playing"){
      const e=new S.Engine({...J.config(s),recordFrames:false});
      const alternative=retries>0&&s.last?.win===false;
      while(!e.result&&e.throwCount<200){
        const aim=e.suggest();
        if(alternative&&e.throwCount%3===0) aim.power*=.82;
        e.shot(aim);
      }
      assert.ok(e.result);
      J.outcome(s,J.fightKey(s),e.result);
      throws+=e.throwCount;
      if(s.phase==="lost") {
        retries++;assert.ok(retries<=4,card+" "+e.boardId+" "+e.result.reason);
        J.startNext(s);continue;
      }
      count.add(e.mode);boards++;
      if(s.phase==="between")J.startNext(s);
    }
    if(s.phase==="receipt")J.nextBatch(s);
  }
  assert.equal(s.phase,"complete");assert.equal(boards,30);assert.equal(s.receipts.length,12);
  assert.equal(count.size,7);assert.ok(throws>200);
  console.log("# 12 委托 / "+boards+" 盘 / "+throws+" 次真实主动投掷 / "+retries+" 次重试 / 7 种主线目标");
});
test("legal three, four and six person campaigns can complete every final contract by throwing",()=>{
  const J=S.Journey;
  const lead=["01A","02B","03A","04C","05D","06D","07C","08A","09B","10B","11D"];
  let fights=0,retries=0;
  function playContract(s,id) {
    J.accept(s,id);
    let attempt=0;
    while(s.phase==="playing") {
      const battle=new S.Engine({...J.config(s),recordFrames:false});
      while(!battle.result&&battle.throwCount<160) {
        const aim=battle.suggest();
        if(attempt && battle.throwCount%3===0) aim.power*=Math.max(.35,1-attempt*.13);
        battle.shot(aim);
      }
      assert.ok(battle.result,id+" "+battle.boardId);
      J.outcome(s,J.fightKey(s),battle.result);fights++;
      if(s.phase==="lost"){
        retries++;attempt++;assert.ok(attempt<7,s.members.length+" 人 "+id+" "+battle.boardId);J.startNext(s);
      } else if(s.phase==="between"){attempt=0;J.startNext(s);}
    }
  }
  for(const size of [3,4,6]) {
    const s=J.initial(743+size,"crew-"+size,1);
    s.difficultyCurve=1;
    if(size>3)J.recruit(s,"娜塔莎");
    J.claim(s,"博士之袍");J.equip(s,"博士之袍",size>3?"娜塔莎":"丹恒");
    for(const id of lead) {
      if(s.batch===2)J.etch(s,"三月七");
      if(s.batch===3)J.equip(s,"天倾","黑塔");
      if(s.pending){J.takeRelic(s,"圣骑的沉默誓环");J.equip(s,"圣骑的沉默誓环","三月七");}
      if([5,9,11].includes(s.batch)){
        if(size===6&&s.batch<11)J.recruit(s,s.batch===5?"开拓者":"艾丝妲");
        else{
          const curio=["人造陨石球","福灵胶","碎星芳饵"].find(n=>!s.items[n]);
          J.claim(s,curio);J.equip(s,curio,s.batch===5?"三月七":s.batch===9?"丹恒":"黑塔");
        }
      }
      playContract(s,id);J.nextBatch(s);
    }
    J.takeRelic(s,"圣骑的沉默誓环");
    assert.equal(s.members.length,size);
    for(const card of S.levels.cards.filter(c=>c.batch===12)){
      const branch=structuredClone(s);playContract(branch,card.id);
      assert.equal(branch.phase,"complete");assert.equal(branch.receipts.length,12);
      assert.equal(branch.receipts.at(-1).outcomes.length,3);
    }
  }
  console.log("# 3 种合法阵容 × 全五种终局，含前十一批和重试共 "+fights+" 盘；重试 "+retries+" 次");
});
test("a real aimed throw changes a teammate's physical top and triggers that die's own skill",()=>{
  const e=build("清1",undefined,4),dan=e.units[1];
  const replay=e.shot({x:dan.x,z:dan.z,dx:1,dz:0,power:.45});
  const face=replay.events.find(v=>v.type==="face"&&!v.active);
  assert.equal(face.actor,dan.id);assert.notEqual(face.face,face.oldFace);
  assert.ok(replay.events.some(v=>v.actor===dan.id&&["skill","charge","blocked"].includes(v.type)));
  const unchanged=build("清1",undefined,5),partner=unchanged.units[1];
  const shifted=unchanged.shot({x:partner.x,z:partner.z,dx:1,dz:0,power:.45});
  const slide=shifted.events.find(v=>v.type==="slide"&&v.actor===partner.id);
  assert.ok(slide&&slide.distance>=.16);assert.equal(slide.face,slide.oldFace);
  assert.ok(!shifted.events.some(v=>v.actor===partner.id&&["skill","charge","blocked"].includes(v.type)));
});
test("locked fan hits at the angular boundary, misses outside, and locked fire stays behind a rescued ally",()=>{
  const e=build("精1"),elite=e.units.find(u=>u.role==="精");
  elite.cycle=2;elite.heading={dx:1,dz:0};elite.lock={x:0,z:0};
  for(const [i,angle] of [0,58,59].entries()) {
    Object.assign(e.units[i],{x:2*Math.cos(angle*Math.PI/180),z:2*Math.sin(angle*Math.PI/180)});
  }
  const fan=e.intent(elite);assert.equal(fan.angle,116);
  assert.deepEqual(fan.targets,[e.units[0].id,e.units[1].id]);
  const b=build("首1"),fire=b.units.find(u=>u.role==="首"),dan=b.units[1],march=b.units[0];
  const marker={...fire.lock};
  Object.assign(dan,{x:7,z:-7});Object.assign(march,marker);
  const it=b.intent(fire);
  assert.deepEqual([it.x,it.z],[marker.x,marker.z]);
  assert.ok(!it.targets.includes(dan.id));assert.ok(it.targets.includes(march.id));
  b.phys.sync(b.units);b.time=15;b.enemyTurn(fire);
  assert.equal(dan.hp,dan.maxHp);assert.equal(march.hp,march.maxHp-8);
  const flame=b.fires.at(-1);assert.deepEqual([flame.next,flame.ticks],[25,2]);
  Object.assign(march,marker);b.time=24.99;b.finishTurn(fire,false);assert.equal(march.hp,march.maxHp-8);
  b.time=25.11;b.finishTurn(fire,false);
  assert.equal(march.hp,march.maxHp-10);assert.equal(flame.next,35.11);
});

test("future actor scheduling handles reacted shields, slow, haste and frozen queued members",()=>{
  const e=build("精1",party("艾丝妲","丹恒","三月七")),[asta,dan,march,elite]=e.units;
  e.time=10;asta.energy=asta.maxEnergy;asta.x=dan.x=0;asta.z=dan.z=0;
  dan.interval=10;dan.next=16;R.slow(e,march,dan);assert.equal(dan.next,18);
  R.castFace(e,asta,6);assert.equal(dan.next,15.6);
  asta.energy=asta.maxEnergy;R.castFace(e,asta,6);R.slow(e,march,dan);assert.equal(dan.next,15.6);
  dan.frozen=true;dan.next=20;elite.cycle=2;elite.next=18;e.prepare(elite);
  assert.equal(elite.next,30.15);
  const q=build("精1",party("三月七")),[solo]=q.units;
  R.castFace(q,solo,5);assert.equal(solo.shieldUntil,2);
  q.finishTurn(solo,true);assert.equal(solo.shield,4);
  solo.activations++;q.finishTurn(solo,true);assert.equal(solo.shield,0);
});

test("new waves appear after the last possible skill, while victory cuts off burning and reinforcements",()=>{
  const e=build("清1");
  const wave=e.units.filter(u=>u.kind==="enemy");
  R.hitGroup(e,e.active,wave.map(u=>[u,3]),"清空波次");
  assert.equal(e.progress.wave,1);assert.equal(e.onBoard().filter(u=>u.side===1).length,0);assert.equal(e.result,null);
  const before=e.sp[0];R.castFace(e,e.units[1],1);assert.equal(e.sp[0],before+1);
  e.finishTurn(e.active,true);
  assert.equal(e.progress.wave,2);assert.equal(e.onBoard().filter(u=>u.side===1).length,3);
  const f=build("舱1");const firstEnemy=f.units.find(u=>u.side===1);
  f.time=10;f.reinforce();f.time=18.2;f.reinforce();assert.equal(f.spawnSerial,3);
  let n=4;
  for(;n<=8;n++) {
    const enemy=f.onBoard().find(u=>u.side===1);
    enemy.hp=0;f.phys.remove(enemy.id);
    f.time=10+(n-3)*8.2;f.reinforce();
    const expected=n%4===3?"援":n%3===1?"远":"近";
    assert.equal(f.units.at(-1).role,expected);assert.equal(f.units.at(-1).next>=f.time+4.3,true);
  }
  assert.equal(firstEnemy.hp,0);
});

