(() => {
  'use strict';
  const S=globalThis.Station,J=S.Journey;
  function skillset(name,stats,img,h){
    return '<div class="skills">'+stats.skills.map((skill,i)=>`<div>${img('skill',name,skill)}<span><small>${['普攻','战技','终结技'][i]}</small><b>${h(skill)}</b></span></div>`).join('')+'</div>';
  }
  function faces(stats){return '<div class="face-rack">'+stats.faces.map((f,i)=>`<span class="face face-${f}"><small>${'①②③④⑤⑥'[i]}</small>${f}</span>`).join('')+'</div>'}
  function comparison(target){
    const a=S.heroStats(target);
    return '生命 '+a.maxHp+'　战技 '+a.strength+'　质量 '+a.mass.toFixed(2)+'　弹性 '+a.bounce.toFixed(2)+'　力道 '+a.power.toFixed(2)+'　边长 '+a.size.toFixed(2);
  }
  S.armory=(s,ui,view)=>{
    const {button:b,h,img}=ui;
    const roster=J.hand(s),selected=view.hero||s.members[0].name;
    const current=roster.find(m=>m.name===selected);
    const preview=current||{name:selected,level:Math.ceil(s.batch/4)};
    const stats=S.heroStats(preview);
    const rectabs=['队伍与招募','装备','自定义骰'];
    const tab=view.armTab||rectabs[0];
    let inner='';
    if(tab===rectabs[0]){
      const profile=J.roles[selected];
      const attributes=[['生命',stats.maxHp],['开场能量 / 上限',stats.startEnergy+' / '+stats.maxEnergy],['战技强度',stats.strength],['行动间隔',stats.interval],['质量',stats.mass.toFixed(2)],['弹性',stats.bounce.toFixed(2)],['出手力道',stats.power.toFixed(2)],['边长',stats.size.toFixed(2)]];
      inner=`<div class="armory-grid"><div class="member-list">${J.names.map(name=>{const m=roster.find(p=>p.name===name);return `<button class="member ${selected===name?'selected':''}" data-action="pick-hero" data-value="${name}">${img('avatar',name)}<span><b>${name}</b><small>${J.roles[name][1]} · ${m?'等级 '+m.level:'待招募'}</small></span></button>`}).join('')}</div><div class="character"><div class="char-top"><div><span class="kicker">${profile[0]}　/　${profile[1]}</span><h2>${selected}</h2><p>${profile[2]}</p><b>${current?'出战席位 '+(roster.indexOf(current)+1):'入队后等级 '+preview.level}</b></div>${img('portrait',selected)}</div><div class="char-body">${faces(stats)}${skillset(selected,stats,img,h)}<div class="attribute-grid">${attributes.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div><div class="char-actions">${current?b('open-equipped','查看与调配装备','line',selected):b('recruit-preview',s.freeRecruit?'免费招募':s.supply?'消耗 1 补给招募':'补给不足','primary',selected,!s.freeRecruit&&!s.supply)}</div></div></div></div>`;
    }else if(tab===rectabs[1]){
      inner=`<div class="equipment-grid">${Object.entries(J.items).map(([name,def])=>{
        const own=s.items[name],curio=def.slot==='curio',open=own||curio;
        return `<article class="item ${open?'':'sealed'}"><div class="item-icon">${img(curio?'curio':'gear',name)}</div><div><small>${({curio:'奇物',cone:'光锥',eye:'头部遗器',ring:'手部遗器'})[def.slot]} · ${own?(own.holder||'背包')+(own.rank>1?' · 已强化':''):open?'待领取':'旅程奖励'}</small><h3>${name}</h3><p>${def.desc}</p>${own?b('equip-preview','调配装备','line',name):curio?b('claim-preview',s.freeCurio?'免费领取':s.supply?'消耗 1 补给领取':'补给不足','line',name,!s.freeCurio&&!s.supply):'<small>'+ (def.slot==='cone'?'第 2 胜获得':'第 5 胜首选，第 9 胜补齐')+'</small>'}</div></article>`}).join('')}</div>`;
    }else {
      const open=s.etch==='open'&&s.batch===2;
      inner=`<div class="paper etch"><h2>编辑一个实体面</h2><p>将一名队员编号最小的普攻面改为战技面。本趟生效，每趟一次。博士之袍的换面效果随后计算。</p>${open?'<div class="etch-choices">'+roster.map(m=>`<button data-action="etch-preview" data-value="${m.name}">${img('avatar',m.name)}<b>${m.name}</b>${faces(S.heroStats({...m,engraved:true}))}</button>`).join('')+'</div>'+b('skip-etch-preview','放弃本次编辑','line'):'<p class="notice">'+({locked:'第 1 批完成后开放。',used:'已刻印在 '+(s.members.find(m=>m.engraved)?.name||'队员')+' 的骰子上。',skipped:'本趟已放弃编辑。',expired:'本趟编辑机会已结束。'})[s.etch]+'</p>'}</div>`;
    }
    return `<div class="pagehead"><div><span class="kicker">空间站「黑塔」 / 出发准备</span><h1>队伍整备</h1></div>${b('board','返回委托板','line')}</div><div class="arm-summary"><b>出战　${roster.length}/6</b><b>通用补给　${s.supply}</b>${s.freeRecruit?'<span>首名招募免费</span>':''}${s.freeCurio?'<span>首件奇物免费</span>':''}</div>${s.pending?`<div class="pending"><b>${s.pending==='relic'?'领取首件遗器':'强化一件遗器'}</b>${b('relic-preview','选择遗器','primary')}</div>`:''}<div class="tabs">${rectabs.map(t=>b('arm-tab',t,t===tab?'on':'',t)).join('')}</div>${inner}`;
  };
  S.armoryDialog=(action,value,s,ui)=>{
    const {button:b,img,dialog,h}=ui;
    const items=s.items;
    const roster=J.hand(s);
    if(action==='recruit-preview'){
      const level=Math.ceil(s.batch/4);dialog('招募'+value,`<div class="dialog-person">${img('avatar',value)}<p>${J.roles[value][2]}<br>入队等级 ${level}，占第 ${roster.length+1} 席。</p></div>${b('recruit',s.freeRecruit?'免费招募':'消耗 1 补给招募','primary',value)}`);
    }else if(action==='claim-preview'){
      dialog('领取'+value,`<div class="dialog-person">${img('curio',value)}<p>${J.items[value].desc}</p></div>${b('claim',s.freeCurio?'免费领取':'消耗 1 补给领取','primary',value)}`);
    }else if(action==='equip-preview'){
      const slot=J.items[value].slot;
      dialog('调配'+value,`<p>${J.items[value].desc}</p><div class="equip-options">${roster.map(m=>{
        const old=Object.entries(items).find(([n,it])=>J.items[n].slot===slot&&it.holder===m.name)?.[0];
        const after={...m,[slot]:slot==='curio'?value:items[value].rank},beforeStats=S.heroStats(m),afterStats=S.heroStats(after);
        return `<button data-action="equip" data-value="${value}|${m.name}">${img('avatar',m.name)}<span><b>${m.name}</b>　${old===value?'已佩戴':old?'替换'+old:'空位'}<small>${comparison(m)} → ${comparison(after)}</small>${beforeStats.faces.join('')!==afterStats.faces.join('')?'<small>'+beforeStats.faces.join(' ')+' → '+afterStats.faces.join(' ')+'</small>':''}</span></button>`}).join('')}</div>${items[value].holder?b('equip','卸下，放回背包','line',value+'|'):''}`);
    }else if(action==='etch-preview'){
      const m=roster.find(x=>x.name===value);dialog('编辑'+value+'的骰面',`<p>当前骰面</p>${faces(S.heroStats(m))}<p>替换后</p>${faces(S.heroStats({...m,engraved:true}))}${b('etch','替换此面','primary',value)}`);
    }else if(action==='skip-etch-preview'){dialog('放弃本趟编辑机会？','<p>也可以关掉此窗口，在本批选关期间再决定。</p>'+b('etch','确认放弃','line',''))}
    else if(action==='relic-preview'){
      dialog(s.pending==='relic'?'领取一件遗器':'强化一件遗器',`<div class="equip-options">${J.relics.map(name=>`<button data-action="relic" data-value="${name}">${img('gear',name)}<span><b>${name}</b><small>${J.items[name].desc}</small></span></button>`).join('')}</div>`);
    }else return false;
    return true;
  };
})();
