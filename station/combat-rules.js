(() => {
  "use strict";
  const S = globalThis.Station ||= {};
  const goods=S.shopGoods ||= require("./shop-goods.js");
  const energy = S.energyRules = Object.freeze({
    basic:20, skill:30, hit:10, heavyHit:15, fireHit:5, kill:10,
    ultimateRefund:5, charge:20, robe:10
  });
  const capacity = {三月七:120, 丹恒:100, 黑塔:110, 艾丝妲:120, 娜塔莎:90, 开拓者:120};
  const templates = [
    ["三月七", "冰", "存护", 13, 8.4, 4, "普普普普技终", 1, 1, 1, 1, "极寒的弓矢", "可爱即是正义", "冰刻箭雨之时"],
    ["丹恒", "风", "巡猎", 14, 8.8, 4, "普普技技终终", .94, 1.08, 1.06, .96, "云骑枪术•朔风", "云骑枪术•疾雨", "洞天幻化，长梦一觉"],
    ["黑塔", "冰", "智识", 13, 9.2, 2, "普普技技技终", 1.12, .96, 1, 1.05, "看什么看", "一锤子买卖", "是魔法，我加了魔法"],
    ["艾丝妲", "火", "同谐", 12, 8.2, 2, "普普技技技终", .85, 1.12, 1.03, .94, "光谱射线", "流星群落", "星空祝言"],
    ["娜塔莎", "物理", "丰饶", 14, 9.6, 4, "普普普技技终", 1.06, .88, .97, 1, "仁慈的背面", "爱，救护与抉择", "新生之礼"],
    ["开拓者", "物理", "毁灭", 16, 9.3, 4, "普普技技技终", 1.22, .9, 1.06, 1.1, "再见安打", "安息全垒打", "星尘王牌"]
  ];
  S.heroes = Object.fromEntries(templates.map(([name, element, path, maxHp, interval, strength, faces, mass, bounce, power, size, ...skills]) =>
    [name, {name, element, path, maxHp, maxEnergy:capacity[name], startEnergy:capacity[name]*3/5,
      interval, strength, faces: [...faces], mass, bounce, power, size, skills}]));
  const skillRank = "战技强度 +1。";
  S.eidolons = {
    三月七:["普攻命中时，为自己施加 2 点护盾。","给其他目标施放战技时，也为自己施加同等护盾。",skillRank,"战技为目标解除冻结和迟缓。","终结技每个目标的基础伤害从 3 提高至 5。","终结技同时为周围 4.1 内的友方施加战技强度等值的护盾。"],
    丹恒:["普攻使命中的敌人迟缓。","战技命中已迟缓的目标时，额外恢复 10 能量。",skillRank,"击倒敌人时，自身下次行动的剩余等待缩短 25%。","终结技基础伤害 +2。","终结技同时对另一名距主目标最近的敌人造成 4 点基础伤害。"],
    黑塔:["普攻对主目标周围 2.7 内的另一名最近敌人造成 1 点基础伤害。","战技结束后，追击范围内生命比例最低、未满半血的敌人，造成 2 点基础伤害。",skillRank,"每击倒一名敌人，全队恢复 1 点战技点。","终结技基础伤害从 5 提高至 7。","终结技冻结命中后未满半血的敌人，首领改为迟缓。"],
    艾丝妲:["普攻命中时，为能量比例最低的另一名队员恢复 6 能量。","战技命中时，自身下次行动的剩余等待缩短 10%。",skillRank,"终结技为范围内的每名队员恢复 6 能量。","终结技的行动提前从 30% 提高至 40%。","同一次战技再次命中同一敌人时，使其迟缓。"],
    娜塔莎:["普攻命中时，为最近的伤员恢复 1 点生命。","战技同时解除治疗目标的冻结和迟缓。",skillRank,"每盘首次受击后生命低于一半且仍在场时，自身立即恢复 3 点生命。","终结技治疗量 +2。","终结技的溢出治疗转化为护盾，满生命友方也能获得护盾。"],
    开拓者:["每掷首次与敌人碰撞时，为自己施加 2 点护盾。","战技使命中的主目标迟缓。",skillRank,"每击倒一名敌人，自身恢复 3 点生命。","终结技主目标和扩散伤害各 +2。","终结技命中时，为所有在场队员恢复 8 能量。"]
  };
  const round = n => Math.round(n*1000)/1000;
  const oneDecimal = n => Math.round(n*10)/10;
  S.heroStats = function(loadout) {
    const {name, level = 1, curio, engraved, cone = 0, eye = 0, ring = 0,
      eidolon=0, lightCone=null, relics=[], teamGoods=curio?[curio]:[]} = loadout;
    const base = S.heroes[name];
    if (!base) throw Error("队员不存在：" + name);
    const faces = base.faces.slice();
    // Locked battles created by the first release retain their original loadout.
    if (engraved) faces[faces.indexOf("普")] = "技";
    const stats = {...base, level, cone, ring, faces, eidolon, lightCone, relics, teamGoods,
      maxHp: base.maxHp + 2*(level-1) + (eye ? eye+1 : 0), strength: base.strength+level-1+Number(eidolon>=3),
      attack:1,defense:1};
    const bonuses={},traits={};
    function add(key,value){bonuses[key]=(bonuses[key]||0)+value}
    const coneStat={天倾:"attack",琥珀:"defense",物穰:"maxHp"}[lightCone?.name];
    if(coneStat) add(coneStat,10*lightCone.rank);
    for(const item of relics){
      add(item.positive.stat,item.positive.value);
      add(item.negative.stat,-Math.abs(item.negative.value));
      for(const roll of item.bonusRolls||[])add(roll.stat,roll.value);
    }
    for(const name of teamGoods){
      const good=goods[name];
      if(!good)continue;
      if(good.face){
        const face=faces.lastIndexOf("普");
        if(face>=0)faces[face]=good.face;
      }
      if(good.bonus)for(const [key,value] of Object.entries(good.bonus))add(key,value);
      if(good.scale)for(const [key,value] of Object.entries(good.scale))stats[key]*=value;
      if(good.trait)for(const [key,value] of Object.entries(good.trait))traits[key]=(traits[key]||0)+value;
    }
    stats.traits=traits;
    const factor=key=>Math.max(.25,1+(bonuses[key]||0)/100);
    for(const key of ["attack","defense","size","mass","bounce","power"])stats[key]*=factor(key);
    stats.interval=round(base.interval/factor("interval"));
    stats.maxHp=Math.max(1,oneDecimal(stats.maxHp*factor("maxHp")));
    stats.strength=Math.max(.1,oneDecimal(stats.strength*factor("strength")));
    stats.maxEnergy=Math.max(1,Math.round(base.maxEnergy/factor("maxEnergy")));
    stats.startEnergy=Math.min(stats.maxEnergy,Math.round(stats.maxEnergy*.6*factor("startEnergy")));
    return stats;
  };

  const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
  const within = (a,b,r) => dist(a,b) <= r + 1e-4;
  const closest = (source, targets, far=false) => targets.slice().sort((a,b) => {
    const delta = dist(source,a)-dist(source,b);
    return (far ? -1 : 1) * (Math.abs(delta) <= 1e-8 ? a.id-b.id : delta);
  })[0];
  function damageAmount(source,target,baseAmount) {
    const offense=source?.traits,guard=target?.traits;
    let bonus=0,protection=0;
    if(offense){
      if(source.hp*2>source.maxHp)bonus+=offense.healthy||0;
      else if(source.hp*2<=source.maxHp)bonus+=offense.comeback||0;
      if(source.shield>0)bonus+=offense.guarded||0;
      if(target){
        if(target.hp===target.maxHp)bonus+=offense.opening||0;
        if(target.hp*2<=target.maxHp)bonus+=offense.execute||0;
        if(target.slow||target.frozen)bonus+=offense.impaired||0;
        if(["精","援","首"].includes(target.role))bonus+=offense.elite||0;
        if(offense.close||offense.far)bonus+=(within(source,target,3)?offense.close:offense.far)||0;
      }
    }
    if(guard)protection=(target.hp*2>target.maxHp?guard.bulwark:guard.brace)||0;
    return Math.max(.1,oneDecimal(baseAmount*(source?.attack||1)*(1+bonus/100)/((target?.defense||1)*(1+protection/100))));
  }
  function giveEnergy(game, unit, amount, reason) {
    const before = unit.energy;
    unit.energy = Math.max(0, Math.min(unit.maxEnergy, before+amount));
    const delta = unit.energy-before;
    if(delta) game.event("energy",unit,unit,reason,unit.name+" · "+reason+" "+(delta>0?"+":"")+delta+"（"+unit.energy+"/"+unit.maxEnergy+"）",delta,
      {energyBefore:before,energyAfter:unit.energy,maxEnergy:unit.maxEnergy,energyReason:reason});
    return delta;
  }
  function heal(game, actor, unit, amount, name) {
    const gain = oneDecimal(Math.min(unit.maxHp-unit.hp, amount));
    unit.hp = oneDecimal(unit.hp+gain);
    if (gain) game.event("heal", actor, unit, name, unit.name+" 恢复 "+gain+" 生命", gain);
  }
  function shield(game,actor,unit,amount,name) {
    unit.shield=Math.max(unit.shield,oneDecimal(amount));
    unit.shieldUntil=unit.activations+1;
    game.event("shield",actor,unit,name,unit.name+" 获得 "+unit.shield+" 点护盾",unit.shield);
  }
  function cleanse(game,actor,target) {
    if(!target.slow && !target.frozen) return;
    if(target.slow)target.next=round(Math.max(game.time,target.next-target.interval*.20));
    target.slow=target.frozen=false;
    game.event("status",actor,target,"净化",target.name+" 的冻结与迟缓已解除");
  }
  function advanceAction(game,actor,unit,fraction,name) {
    unit.next=round(game.time+(unit.next-game.time)*(1-fraction));
    game.event("status",actor,unit,name,unit.name+" 下次行动提前至 "+unit.next);
  }
  function slow(game, actor, target) {
    if (target.slow || target.hp<=0) return;
    target.slow = true;
    target.next = round(target.next + target.interval * .20);
    game.event("status", actor, target, "迟缓", target.name+" 迟缓 · 下次行动 "+target.next);
  }
  function freeze(game,actor,target) {
    if(target.role==="首") return slow(game,actor,target);
    target.frozen=true;game.event("status",actor,target,"冻结",target.name+" 冻结 · 跳过下次主动");
  }
  // A simultaneous hit set applies shields/health to all recipients before testing either side's defeat.
  function hitGroup(game, actor, hits, name, onHitEnergy=energy.hit) {
    if (game.result) return;
    for (const [target, baseAmount, source=actor] of hits) {
      if (target.hp<=0 || baseAmount<=0) continue;
      const mirroredAttack=game.mode==="镜" && source?.kind==="die" && source.side===1 && target.side===0;
      const base=mirroredAttack ? Math.max(1,Math.round(baseAmount*game.challenge.attack)) : baseAmount;
      const amount=damageAmount(source,target,base);
      const blocked = Math.min(target.shield,amount);
      target.shield = oneDecimal(target.shield-blocked);
      target.hp = Math.max(0,oneDecimal(target.hp - amount + blocked));
      game.event("hit", source, target, name, target.name+" 受到 "+amount+" 点"+(blocked?"（盾抵挡 "+blocked+"）":""),amount);
      if (target.kind==="die" && target.hp>0) {
        giveEnergy(game,target,onHitEnergy+(target.traits?.hitEnergy||0),"受击回能");
        if(target.name==="娜塔莎" && target.eidolon>=4 && !target.usedFirstAid && target.hp*2<target.maxHp){
          target.usedFirstAid=true;heal(game,target,target,3,"星魂 · 急救");
        }
      }
    }
    for (const [target,,source=actor] of hits) {
      if (target.hp===0 && !target.removed) {
        target.removed = true;
        target.held=false;
        game.phys.remove(target.id);
        if (target.side===1) {
          game.progress.kills++;
          if (game.mode==="舱") game.progress.score += target.role==="援"?3:1;
        }
        game.event("defeat", source, target, name, target.name+" 退场");
        if(source?.kind==="die" && source.hp>0 && source.side!==target.side && target.kind!=="pod") {
          giveEnergy(game,source,energy.kill+(source.traits?.killEnergy||0),"击倒回能");
          if(source.traits?.killHeal)heal(game,source,source,source.traits.killHeal,"击倒恢复");
          if(source.eidolon>=4){
            if(source.name==="丹恒")advanceAction(game,source,source,.25,"星魂 · 追击");
            if(source.name==="开拓者")heal(game,source,source,3,"星魂 · 战意");
            if(source.name==="黑塔"){
              game.sp[source.side]++;
              game.event("status",source,source,"星魂 · 收获","黑塔击倒敌人 · 战技点 +1");
            }
          }
        }
      }
    }
    game.checkResult();
  }
  function castFace(game, actor, face) {
    if (game.result || actor.hp<=0 || actor.held) return;
    const type = actor.faces[face-1];
    const name = actor.skills[["普","技","终"].indexOf(type)];
    const allies = game.onBoard().filter(u=>u.side===actor.side);
    const enemies = game.onBoard().filter(u=>u.side!==actor.side && u.kind!=="pod");
    const near = closest(actor,enemies);
    const initial = game.sp[actor.side];
    if(type==="技" && initial===0) {
      game.event("blocked",actor,actor,name,actor.name+" · "+name+" · 战技点不足");
      return;
    }
    if(type==="终" && actor.energy<actor.maxEnergy) {
      const amount=giveEnergy(game,actor,energy.charge+(actor.traits?.charge||0),"终结面蓄能");
      game.event("charge",actor,actor,name,actor.name+" · 终结面蓄能 +"+amount+"（"+actor.energy+"/"+actor.maxEnergy+"）",amount,
        {face,energyAfter:actor.energy,maxEnergy:actor.maxEnergy});
      return;
    }
    if(type!=="终") {
      game.sp[actor.side] += type==="普" ? 1 : -1;
    }
    const marker=type==="普"?" · 战技点 +1":type==="技"?" · 战技点 −1":" · 终结技";
    game.event("skill",actor,null,name,actor.name+" · "+name+marker,0,{face,category:type});
    if(type==="终") {
      giveEnergy(game,actor,-actor.maxEnergy,"终结技消耗");
      giveEnergy(game,actor,energy.ultimateRefund+(actor.traits?.refund||0),"终结技回能");
    } else {
      const basic=type==="普";
      giveEnergy(game,actor,(basic?energy.basic:energy.skill)+(actor.traits?.castEnergy||0),basic?"普攻回能":"战技回能");
    }
    function deal(hits) {
      if(hits.length) hitGroup(game,actor,hits,name);
      else game.event("miss",actor,null,name,"范围内无目标");
    }
    const e=actor.eidolon;
    if(type==="普"){
      const hits=near?[[near,2+actor.cone]]:[];
      if(near && e>=1 && actor.name==="黑塔"){
        const second=closest(near,enemies.filter(u=>u!==near&&within(near,u,2.7)));
        if(second) hits.push([second,1]);
      }
      deal(hits);
      if(!near||e<1||game.result) return;
      switch(actor.name){
        case "三月七": shield(game,actor,actor,2,"星魂 · 自守"); break;
        case "丹恒": slow(game,actor,near); break;
        case "艾丝妲": {
          const recipient=allies.filter(u=>u!==actor&&u.kind==="die").sort((a,b)=>a.energy/a.maxEnergy-b.energy/b.maxEnergy||a.id-b.id)[0];
          if(recipient)giveEnergy(game,recipient,6,"星魂 · 星火");
          break;
        }
        case "娜塔莎": {
          const injured=closest(actor,allies.filter(u=>u.hp<u.maxHp));
          if(injured)heal(game,actor,injured,1,"星魂 · 诊疗");
          break;
        }
      }
      return;
    }
    const strength=actor.strength;
    const extra=Number(actor.cone>0);
    const ult=type==="终";
    const ultBonus=e>=5?2:0;
    switch(actor.name) {
      case "三月七": {
        if(!ult) {
          const target=closest(actor,allies.filter(u=>u!==actor))||actor;
          const value=strength+(target!==actor?actor.ring:0);
          shield(game,actor,target,value,name);
          if(e>=2&&target!==actor)shield(game,actor,actor,value,"星魂 · 共护");
          if(e>=4)cleanse(game,actor,target);
        } else {
          const area=enemies.filter(u=>within(actor,u,4.1));
          if(e>=6)for(const unit of allies.filter(u=>within(actor,u,4.1)))shield(game,actor,unit,strength,"星魂 · 冰垒");
          deal(area.map(u=>[u,3+ultBonus]));
          const target=closest(actor,area.filter(u=>u.hp>0));
          if(target && !game.result) freeze(game,actor,target);
        }
        break;
      }
      case "丹恒": {
        const target=ult?closest(actor,enemies,true):near;
        const hits=target?[[target,ult?(target.slow?8:6)+ultBonus:strength+extra]]:[];
        if(target && !ult && e>=2 && target.slow)giveEnergy(game,actor,10,"星魂 · 风息");
        if(target && ult && e>=6){
          const second=closest(target,enemies.filter(u=>u!==target));
          if(second) hits.push([second,4]);
        }
        deal(hits);
        if(!ult && target && within(actor,target,3.6) && !game.result) slow(game,actor,target);
        break;
      }
      case "黑塔": {
        const area=enemies.filter(u=>within(actor,u,4.1));
        const nearest=closest(actor,area);
        deal(area.map(u=>[u,ult?5+ultBonus:strength+(u.hp*2>=u.maxHp?2:0)+(u===nearest?extra:0)]));
        if(!game.result && e>=2){
          const weak=area.filter(u=>u.hp>0&&u.hp*2<u.maxHp);
          if(!ult && weak.length){
            weak.sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id);
            hitGroup(game,actor,[[weak[0],2]],"星魂 · 转圈追击");
          }
          if(ult && e>=6) for(const target of weak)freeze(game,actor,target);
        }
        break;
      }
      case "艾丝妲": {
        if(ult) {
          for(const unit of allies.filter(u=>u.kind==="die"&&within(actor,u,5.8))) {
            if(!unit.haste){
              advanceAction(game,actor,unit,e>=5?.40:.30,"加速");
              unit.haste=true;
            }
            if(e>=4)giveEnergy(game,unit,6,"星魂 · 星愿");
          }
        } else {
          let target=near;
          if(!target) {deal([]);break;}
          if(e>=2)advanceAction(game,actor,actor,.10,"星魂 · 先机");
          const struck=new Set();
          for(let i=0;i<3 && target && !game.result;i++) {
            deal([[target,i===0?strength+extra:1]]);
            if(e>=6 && struck.has(target.id) && !game.result)slow(game,actor,target);
            struck.add(target.id);
            if(i<2 && !game.result) {
              const candidates=enemies.filter(u=>u!==target&&u.hp>0&&within(target,u,4));
              if(candidates.length) target=candidates[Math.floor(game.skillRng()*candidates.length)];
              else if(target.hp<=0) target=null;
            }
          }
        }
        break;
      }
      case "娜塔莎": {
        const injured=allies.filter(u=>u.hp<u.maxHp);
        const group=ult?(e>=6?allies:injured).filter(u=>within(actor,u,5.8)):[closest(actor,injured)].filter(Boolean);
        if(!group.length) game.event("miss",actor,null,name,"范围内无伤员");
        for(const target of group) {
          const amount=ult?strength+3+ultBonus:strength;
          const surplus=oneDecimal(amount-(target.maxHp-target.hp));
          heal(game,actor,target,amount,name);
          if(ult && e>=6 && surplus>0) shield(game,actor,target,surplus,"星魂 · 护理");
          if(!ult && e>=2)cleanse(game,actor,target);
          if(!ult && target.kind==="die") target.healTicks=2;
        }
        break;
      }
      case "开拓者": {
        if(!near || !within(actor,near,ult?7.5:5.2)) {deal([]);break;}
        const splash=enemies.filter(u=>u!==near && within(near,u,ult?3.8:2.7));
        if(ult && e>=6)for(const ally of allies.filter(u=>u.kind==="die"))giveEnergy(game,ally,8,"星魂 · 同行");
        deal([[near,strength+(ult?4+ultBonus:extra)],...splash.map(u=>[u,ult?4+ultBonus:2])]);
        if(!ult && e>=2 && !game.result)slow(game,actor,near);
        break;
      }
    }
  }
  function skillSummary(unit,index) {
    const s=unit.strength,legacy=Number(unit.cone>0),extra=unit.eidolon>=5?2:0;
    // The displayed outgoing damage is against a target with neutral defense.
    const dmg=base=>damageAmount(unit,null,base);
    if(index===0)return "攻击最近敌人，造成 "+dmg(2+unit.cone)+" 点伤害。全队增加 1 点战技点，本人恢复 "+(energy.basic+(unit.traits?.castEnergy||0))+" 能量。";
    const descriptions={
      三月七:["为最近的另一名友方施加 "+(s+unit.ring)+" 点护盾，可保护救援舱。独自留在盘上时，为自己施加 "+s+" 点护盾。","周围 4.1 内每名敌人受到 "+dmg(3+extra)+" 点伤害。最近的幸存者冻结，首领改为迟缓。"],
      丹恒:["最近敌人受到 "+dmg(s+legacy)+" 点伤害。距离不超过 3.6 时使其迟缓。","最远敌人受到 "+dmg(6+extra)+" 点伤害，目标已经迟缓时提高至 "+dmg(8+extra)+"。"],
      黑塔:["周围 4.1 内各敌受到 "+dmg(s)+" 点伤害，命中前生命至少一半时提高至 "+dmg(s+2)+"。","周围 4.1 内各敌受到 "+dmg(5+extra)+" 点伤害。"],
      艾丝妲:["最近敌人受到 "+dmg(s+legacy)+" 点伤害，再在距离 4 内弹射最多两次，每跳 "+dmg(1)+"。","周围 5.8 内的友方骰下次行动剩余等待缩短 "+(extra?40:30)+"%。"],
      娜塔莎:["最近伤员恢复 "+s+" 生命，角色骰后两次正常行动开始时各恢复 1。","周围 5.8 内受伤友方各恢复 "+oneDecimal(s+3+extra)+" 生命，救援舱也能受疗。"],
      开拓者:["在 5.2 内打击最近敌人，造成 "+dmg(s+legacy)+" 点伤害，目标周围 2.7 内其他敌人各受 "+dmg(2)+"。","在 7.5 内打击最近敌人，造成 "+dmg(s+4+extra)+" 点伤害，目标周围 3.8 内其他敌人各受 "+dmg(4+extra)+"。"]
    };
    return descriptions[unit.name]?.[index-1]||"";
  }
  S.combat = {dist,within,closest,round,giveEnergy,damageAmount,heal,shield,slow,hitGroup,castFace,skillSummary};
})();
