(() => {
  "use strict";
  const S = globalThis.Station ||= {};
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
  S.heroStats = function(loadout) {
    const {name, level = 1, curio, engraved, cone = 0, eye = 0, ring = 0} = loadout;
    const base = S.heroes[name];
    if (!base) throw Error("队员不存在：" + name);
    const faces = base.faces.slice();
    if (engraved) faces[faces.indexOf("普")] = "技";
    const stats = {...base, level, curio, engraved, cone, eye, ring, faces, maxHp: base.maxHp + 2*(level-1) + (eye ? eye+1 : 0), strength: base.strength + level-1};
    switch (curio) {
      case "博士之袍": faces[faces.lastIndexOf("普")] = "终"; break;
      case "人造陨石球": stats.mass *= 1.38; stats.size *= 1.15; stats.bounce *= .90; break;
      case "福灵胶": stats.bounce *= 1.28; stats.mass *= .84; break;
      case "碎星芳饵": stats.power *= 1.22; stats.size *= .9; break;
    }
    return stats;
  };

  const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
  const within = (a,b,r) => dist(a,b) <= r + 1e-4;
  const closest = (source, targets, far=false) => targets.slice().sort((a,b) => {
    const delta = dist(source,a)-dist(source,b);
    return (far ? -1 : 1) * (Math.abs(delta) <= 1e-8 ? a.id-b.id : delta);
  })[0];
  const round = n => Math.round(n*1000)/1000;
  const robeBonus = unit => unit.curio==="博士之袍" ? energy.robe : 0;
  function giveEnergy(game, unit, amount, reason) {
    const before = unit.energy;
    unit.energy = Math.max(0, Math.min(unit.maxEnergy, before+amount));
    const delta = unit.energy-before;
    if(delta) game.event("energy",unit,unit,reason,unit.name+" · "+reason+" "+(delta>0?"+":"")+delta+"（"+unit.energy+"/"+unit.maxEnergy+"）",delta,
      {energyBefore:before,energyAfter:unit.energy,maxEnergy:unit.maxEnergy,energyReason:reason});
    return delta;
  }
  function heal(game, actor, unit, amount, name) {
    const gain = Math.min(unit.maxHp-unit.hp, amount);
    unit.hp += gain;
    if (gain) game.event("heal", actor, unit, name, unit.name+" 恢复 "+gain+" 生命", gain);
  }
  function slow(game, actor, target) {
    if (target.slow || target.hp<=0) return;
    target.slow = true;
    target.next = round(target.next + target.interval * .20);
    game.event("status", actor, target, "迟缓", target.name+" 迟缓 · 下次行动 "+target.next);
  }
  // A simultaneous hit set applies shields/health to all recipients before testing either side's defeat.
  function hitGroup(game, actor, hits, name, onHitEnergy=energy.hit) {
    if (game.result) return;
    for (const [target, baseAmount, source=actor] of hits) {
      if (target.hp<=0 || baseAmount<=0) continue;
      const mirroredAttack=game.mode==="镜" && source?.kind==="die" && source.side===1 && target.side===0;
      const amount=mirroredAttack ? Math.max(1,Math.round(baseAmount*game.challenge.attack)) : baseAmount;
      const blocked = Math.min(target.shield,amount);
      target.shield -= blocked;
      target.hp = Math.max(0,target.hp - amount + blocked);
      game.event("hit", source, target, name, target.name+" 受到 "+amount+" 点"+(blocked?"（盾抵挡 "+blocked+"）":""),amount);
      if (target.kind==="die" && target.hp>0) giveEnergy(game,target,onHitEnergy+robeBonus(target),"受击回能");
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
          giveEnergy(game,source,energy.kill,"击倒回能");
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
      const amount=giveEnergy(game,actor,energy.charge,"终结面蓄能");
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
      giveEnergy(game,actor,energy.ultimateRefund,"终结技回能");
    } else {
      const basic=type==="普";
      giveEnergy(game,actor,(basic?energy.basic:energy.skill)+robeBonus(actor),basic?"普攻回能":"战技回能");
    }
    function deal(hits) {
      if(hits.length) hitGroup(game,actor,hits,name);
      else game.event("miss",actor,null,name,"范围内无目标");
    }
    if(type==="普") return deal(near?[[near,2+actor.cone]]:[]);
    const strength=actor.strength;
    const extra=Number(actor.cone>0);
    const ult=type==="终";
    switch(actor.name) {
      case "三月七": {
        if(!ult) {
          const target=closest(actor,allies.filter(u=>u!==actor))||actor;
          const value=strength+(target!==actor?actor.ring:0);
          target.shield=Math.max(target.shield,value);
          target.shieldUntil=target.activations+1;
          game.event("shield",actor,target,name,target.name+" 获得 "+target.shield+" 点护盾",target.shield);
        } else {
          const area=enemies.filter(u=>within(actor,u,4.1));
          deal(area.map(u=>[u,3]));
          const target=closest(actor,area.filter(u=>u.hp>0));
          if(target && !game.result) {
            if(target.role==="首") slow(game,actor,target);
            else {target.frozen=true;game.event("status",actor,target,"冻结",target.name+" 冻结 · 跳过下次主动");}
          }
        }
        break;
      }
      case "丹恒": {
        const target=ult?closest(actor,enemies,true):near;
        deal(target?[[target,ult?(target.slow?8:6):strength+extra]]:[]);
        if(!ult && target && within(actor,target,3.6) && !game.result) slow(game,actor,target);
        break;
      }
      case "黑塔": {
        const area=enemies.filter(u=>within(actor,u,4.1));
        const nearest=closest(actor,area);
        deal(area.map(u=>[u,ult?5:strength+(u.hp*2>=u.maxHp?2:0)+(u===nearest?extra:0)]));
        break;
      }
      case "艾丝妲": {
        if(ult) {
          for(const unit of allies.filter(u=>u.kind==="die"&&!u.haste&&within(actor,u,5.8))) {
            unit.next=round(game.time+(unit.next-game.time)*.7);
            unit.haste=true;
            game.event("status",actor,unit,"加速",unit.name+" 加速 · 下次行动 "+unit.next);
          }
        } else {
          let target=near;
          if(!target) {deal([]);break;}
          for(let i=0;i<3 && target && !game.result;i++) {
            deal([[target,i===0?strength+extra:1]]);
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
        const group=ult?injured.filter(u=>within(actor,u,5.8)):[closest(actor,injured)].filter(Boolean);
        if(!group.length) game.event("miss",actor,null,name,"范围内无伤员");
        for(const target of group) {
          heal(game,actor,target,ult?strength+3:strength,name);
          if(!ult && target.kind==="die") target.healTicks=2;
        }
        break;
      }
      case "开拓者": {
        if(!near || !within(actor,near,ult?7.5:5.2)) {deal([]);break;}
        const splash=enemies.filter(u=>u!==near && within(near,u,ult?3.8:2.7));
        deal([[near,strength+(ult?4:extra)],...splash.map(u=>[u,ult?4:2])]);
        break;
      }
    }
  }
  S.combat = {dist,within,closest,round,giveEnergy,heal,slow,hitGroup,castFace};
})();
