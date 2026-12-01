"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
for(const f of ["levels","difficulty","physics","combat-rules","engine","tactician","arena"]) require("../station/"+f+".js");
const S=globalThis.Station, R=S.combat;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} ≠ ${b}`);
function battlefield(name,eidolon=6,gear={}){
  const other=name==="三月七"?"丹恒":"三月七";
  const game=new S.Engine({boardId:"会1",roster:[{name,eidolon,...gear},{name:other}],seed:523,recordFrames:false});
  const [actor,ally,...foes]=game.units;
  Object.assign(actor,{x:0,z:0,held:false});
  Object.assign(ally,{x:1,z:0,energy:0});
  foes.forEach((v,i)=>Object.assign(v,{x:i===0?0:i===1?2:8,z:i<2?1:6,hp:30,maxHp:30}));
  const cast=type=>{
    game.sp[0]=Math.max(game.sp[0],1);
    if(type==="终")actor.energy=actor.maxEnergy;
    R.castFace(game,actor,actor.faces.indexOf(type)+1);
  };
  return {game,actor,ally,foes,cast};
}

test("all six characters have six steps and E3 only raises skill strength",()=>{
  for(const name of Object.keys(S.heroes)){
    assert.equal(S.eidolons[name].length,6);
    const before=S.heroStats({name,eidolon:2}),after=S.heroStats({name,eidolon:3});
    assert.deepEqual(after,{...before,strength:before.strength+1,eidolon:3});
  }
});
test("every cone rank alters numeric combat stats; fractional hits and replay agree",()=>{
  for(let rank=1;rank<=5;rank++){
    const gear=name=>({lightCone:{name,rank}});
    const attack=battlefield("三月七",0,gear("天倾"));
    attack.cast("普");
    const amount=2+rank*.2;
    near(attack.foes[0].hp,30-amount);
    const defense=battlefield("三月七",0,gear("琥珀"));
    const start={...defense.actor},arena=Object.create(S.Arena.prototype);
    arena.snap=new Map([[start.id,start]]);
    R.hitGroup(defense.game,defense.foes[0],[[defense.actor,5]],"受击");
    const hit=defense.game.log.findLast(e=>e.type==="hit");
    near(hit.amount,Math.round(50/(1+rank*.1))/10);
    arena.applyEvent(hit);assert.equal(start.hp,defense.actor.hp);
    const health=S.heroStats({name:"三月七",...gear("物穰")});
    near(health.maxHp,13*(1+rank*.1));
    assert.deepEqual(health.faces,S.heroes["三月七"].faces);
  }
});
test("party curios coexist, blessings stack, and relic roll directions reach each combat attribute",()=>{
  const goods=["博士之袍","人造陨石球","福灵胶","碎星芳饵","锋镝","锋镝","坚壁","回春","疾行"];
  const party=["三月七","丹恒"].map(name=>({name,teamGoods:goods}));
  const game=new S.Engine({boardId:"精1",roster:party,seed:422,recordFrames:false});
  for(const die of game.units.filter(v=>v.kind==="die")){
    const base=S.heroes[die.name];
    assert.ok(die.faces.filter(f=>f==="终").length===base.faces.filter(f=>f==="终").length+1);
    near(die.mass,base.mass*1.38*.84);near(die.size,base.size*1.15*.9);
    near(die.force,base.power*1.22);near(die.bounce,base.bounce*.9*1.28);
    near(die.attack,1.16);near(die.defense,1.08);assert.ok(die.maxHp>base.maxHp && die.interval<base.interval);
    die.energy=0;R.castFace(game,die,die.faces.indexOf("普")+1);assert.equal(die.energy,30);
  }
  const stats=["attack","defense","strength","maxHp","interval","maxEnergy","startEnergy","mass","bounce","power","size"];
  const base=S.heroStats({name:"三月七"});
  const maxed={positive:{stat:"attack",value:2},negative:{stat:"mass",value:-.6},
    bonusRolls:[{stat:"attack",value:.6},{stat:"attack",value:.7},{stat:"mass",value:.5},{stat:"defense",value:.8},{stat:"defense",value:.6}]};
  const current=S.heroStats({name:"三月七",relics:[maxed]});
  near(current.attack,1.033);near(current.defense,1.014);near(current.mass,base.mass*.999);
  for(const stat of stats){
    const decrease=["interval","maxEnergy"].includes(stat);
    for(const positive of [true,false]){
      const other=stat==="strength"?"mass":"strength";
      const relic={positive:{stat:positive?stat:other,value:24},negative:{stat:positive?other:stat,value:-8}};
      const equipped=S.heroStats({name:"三月七",relics:[relic]});
      assert.ok((equipped[stat]-base[stat])*(decrease?-1:1)*(positive?1:-1)>0,stat);
    }
  }
  const relics=[{positive:{stat:"size",value:26},negative:{stat:"bounce",value:-6}},
    {positive:{stat:"mass",value:30},negative:{stat:"power",value:-4}}];
  const {game:f,actor:u}=battlefield("三月七",3,{relics});
  const body=f.phys.records.get(u.id).body;
  near(body.mass,u.mass);near(body.shapes[0].halfExtents.x,u.size/2);
  assert.equal(body.material,f.phys.material(u.bounce));near(u.force,u.power);
  const branch=f.forkForPlanning(836);
  assert.deepEqual(branch.index.get(u.id),u);near(branch.phys.records.get(u.id).body.mass,body.mass);
  assert.ok(Object.values(S.Tactician.quickPlan(f)).every(Number.isFinite));
});

test("三月七 shields herself with a basic, duplicates and cleanses a skill shield, then shields her team",()=>{
  const {actor,ally,foes,cast}=battlefield("三月七");
  cast("普");assert.equal(actor.shield,2);
  ally.slow=ally.frozen=true;cast("技");
  assert.equal(ally.shield,5);assert.equal(actor.shield,5);assert.ok(!ally.slow&&!ally.frozen);
  actor.shield=ally.shield=0;
  cast("终");assert.equal(foes[0].hp,23);assert.equal(actor.shield,5);assert.equal(ally.shield,5);
});
test("丹恒 slows on basic, gains energy on skill, advances on kill and strikes a second ultimate target",()=>{
  const {game,actor,foes,cast}=battlefield("丹恒");
  cast("普");assert.equal(foes[0].slow,true);actor.energy=0;
  cast("技");assert.equal(actor.energy,40);
  const next=actor.next;foes[0].hp=1;cast("普");assert.ok(actor.next<next);
  const start=game.log.length;cast("终");
  assert.deepEqual(game.log.slice(start).filter(e=>e.type==="hit").map(e=>e.amount),[8,4]);
});
test("黑塔 splashes on basic, follows up on wounded enemies, restores SP on kill and freezes on ultimate",()=>{
  const {game,foes,cast}=battlefield("黑塔");
  cast("普");assert.deepEqual(foes.slice(0,2).map(u=>u.hp),[28,29]);
  foes[1].hp=9;cast("技");assert.equal(foes[1].hp,4);
  foes[1].hp=1;const sp=game.sp[0];cast("普");assert.equal(game.sp[0],sp+2);
  foes[0].hp=16;cast("终");assert.equal(foes[0].hp,9);assert.equal(foes[0].frozen,true);
});
test("艾丝妲 charges an ally, advances after a skill, slows repeated hits and strengthens team advance",()=>{
  const {game,actor,ally,foes,cast}=battlefield("艾丝妲");
  cast("普");assert.equal(ally.energy,6);
  for(const u of foes.slice(1))Object.assign(u,{x:8,z:6});
  const before=actor.next;cast("技");near(actor.next,R.round(game.time+(before-game.time)*.9));assert.equal(foes[0].slow,true);
  const allyTurn=ally.next;cast("终");near(ally.next,R.round(game.time+(allyTurn-game.time)*.6));assert.equal(ally.energy,12);
});
test("娜塔莎 heals on basic, cleanses on skill, triggers first aid once and converts excess ultimate healing",()=>{
  const {game,actor,ally,foes,cast}=battlefield("娜塔莎");
  ally.hp-=3;cast("普");assert.equal(ally.hp,ally.maxHp-2);
  ally.frozen=true;cast("技");assert.equal(ally.frozen,false);
  actor.hp=7;R.hitGroup(game,foes[0],[[actor,2]],"命中");assert.equal(actor.hp,8);
  R.hitGroup(game,foes[0],[[actor,2]],"命中");assert.equal(actor.hp,6);
  cast("终");assert.equal(actor.hp,actor.maxHp);assert.equal(ally.shield,10);assert.equal(actor.shield,2);
});
test("开拓者 shields once per throw on contact, slows on skill, heals on kills and charges allies on ultimate",()=>{
  const {game,actor,ally,foes,cast}=battlefield("开拓者");
  const strikes=new Set();game.contact(actor,foes[0],new Set(),strikes);assert.equal(actor.shield,2);
  actor.shield=0;game.contact(actor,foes[1],new Set(),strikes);assert.equal(actor.shield,0);
  cast("技");assert.equal(foes[0].slow,true);
  actor.hp=7;foes[0].hp=1;cast("普");assert.equal(actor.hp,10);
  const start=game.log.length;cast("终");assert.equal(ally.energy,8);
  assert.equal(game.log.slice(start).find(e=>e.type==="hit").amount,11);
});
