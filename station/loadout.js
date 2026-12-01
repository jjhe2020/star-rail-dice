(() => {
  'use strict';
  const S = globalThis.Station, J = S.Journey;
  const tabs = ['队伍', '跃迁', '碎片商店', '遗器'];
  const currencyNames = S.currencyNames = {jade:'星琼', fragments:'宇宙碎片', power:'开拓力'};
  const icon = S.currencyIcon = key => `<img class="currency-icon" src="station/assets/${key}.png" alt="" draggable="false">`;
  const amount = (key, value, gain, shares) =>
    `<span class="currency" data-currency="${key}">${icon(key)}<span>${currencyNames[key]}</span><b>${gain && value ? '+' : ''}${value}</b>${shares ? `<small>每盘 ${shares[key]} 份</small>` : ''}</span>`;
  S.currencyRow = (values, gain = false, shares = null) => {
    const keys=Object.keys(currencyNames).filter(k=>(gain||shares) ? values[k]>0 : true);
    return `<div class="currency-row">${keys.map(k => amount(k,values[k],gain,shares)).join('')}</div>`;
  };
  const statText = (roll, h) => `<span class="roll ${roll.value > 0 ? 'up' : 'down'}">${h(J.statNames[roll.stat])} <b>${roll.value > 0 ? '+' : ''}${roll.value}%</b></span>`;
  function rolls(r,h) {
    const extra=r.bonusRolls.map((roll,i)=>
      `<span class="relic-bonus"><small>${3*(i+1)} 级</small>${statText(roll,h)}</span>`).join('');
    return `<div class="relic-rolls">${statText(r.positive,h)}${statText(r.negative,h)}${extra}</div>`;
  }
  const crystalIcon = '<img class="currency-icon" src="station/assets/lost-crystal.png" alt="" draggable="false">';
  const crystalCount = n => `<span class="currency crystal-count">${crystalIcon}<span>遗失晶块</span><b>${n}</b></span>`;
  const heldCone = (s, who) => Object.keys(s.cones).find(name => s.cones[name].holder === who);
  const holding = (s, slot, who) => s.relics.find(r => r.slot === slot && r.holder === who);
  const kindLabel = def => def.kind === 'curio' ? '奇物' : '祝福';
  const goodsMarks = {
    attack:'攻', close:'攻', far:'攻', execute:'攻', opening:'攻', healthy:'攻', comeback:'攻', guarded:'攻', impaired:'攻', elite:'攻',
    defense:'守', brace:'守', bulwark:'守', openingShield:'守', maxHp:'生', killHeal:'生',
    maxEnergy:'能', startEnergy:'能', castEnergy:'能', hitEnergy:'能', killEnergy:'能', charge:'能', refund:'能',
    strength:'技', interval:'速', mass:'重', bounce:'弹', power:'力', size:'形'
  };
  const catalog = Object.values(J.goods), curios = catalog.filter(def => def.kind === 'curio').length;
  const returnLabels = {board:'返回委托板', between:'返回盘前简报', lost:'返回重试', receipt:'返回委托结算', complete:'返回撤离记录'};

  function relicCard(r,ui,s) {
    const {h,button:b}=ui, next=J.nextRelicUpgrade(r);
    let actions='';
    if(s) {
      const equip=b('equip-relic-preview',r.holder?'调配':'装备','line',r.id);
      const enhance=next ? b('upgrade-relic','强化至 '+next.level+' 级 · '+next.cost+' 晶块','line',r.id+'|'+r.level,s.crystals<next.cost) : '';
      const salvage=b('salvage-relic-preview','分解','quiet',r.id);
      actions=`<div class="relic-actions">${equip}${enhance}${salvage}</div>`;
    }
    return `<article class="relic-card" data-relic="${h(r.id)}"><div class="gear-meta"><small>${h(r.slot)} · ${r.level} 级${next?'':'（已满级）'}</small><small>${r.holder?h(r.holder)+'已装备':'背包'}</small></div><h3>${h(r.name)}</h3>${rolls(r,h)}${actions}</article>`;
  }
  function faces(stats) {
    return '<div class="face-rack">'+stats.faces.map((f,i)=>`<span class="face face-${f}"><small>${'①②③④⑤⑥'[i]}</small>${f}</span>`).join('')+'</div>';
  }
  function character(s, ui, view) {
    const {h,img,button:b} = ui, roster = J.hand(s);
    const name = J.names.includes(view.hero) ? view.hero : s.members[0].name;
    const current = roster.find(m=>m.name === name), stats = S.heroStats(current || {name});
    const rank = current?.eidolon || 0, profile = J.roles[name];
    const attributes = [['生命',stats.maxHp],['攻击倍率','×'+stats.attack.toFixed(2)],['防御倍率','×'+stats.defense.toFixed(2)],['战技强度',stats.strength],['开场能量 / 上限',stats.startEnergy+' / '+stats.maxEnergy],['行动间隔',Number(stats.interval.toFixed(2))],['质量',stats.mass.toFixed(2)],['弹性',stats.bounce.toFixed(2)],['出手力道',stats.power.toFixed(2)],['边长',stats.size.toFixed(2)]];
    const cone = current && heldCone(s,name);
    const skills = '<div class="skills">'+stats.skills.map((skill,i)=>`<div>${img('skill',name,skill)}<span><small>${['普攻','战技','终结技'][i]}</small><b>${h(skill)}</b></span></div>`).join('')+'</div>';
    const members = J.names.map(n=>{
      const member = s.members.find(m=>m.name === n);
      return `<button class="member ${name===n?'selected':''}" data-action="pick-hero" data-value="${h(n)}" aria-pressed="${name===n}">${img('avatar',n)}<span><b>${h(n)}</b><small>${member?'星魂 '+member.eidolon:'未获得'}</small></span></button>`;
    }).join('');
    const souls = S.eidolons[name].map((desc,i)=>`<li class="${rank>i?'unlocked':''}"><b>星魂 ${i+1}</b><span>${h(desc)}</span><small>${rank>i?'已激活':'未激活'}</small></li>`).join('');
    const slots = current && J.slots.map(slot=>{
      const relic = holding(s,slot,name);
      return `<button class="slot ${relic?'filled-slot':''}" data-action="pick-slot" data-value="${h(slot)}"><small>${h(slot)}${relic?' · '+relic.level+' 级':''}</small><b>${relic ? h(relic.name) : '空位'}</b>${relic ? rolls(relic,h) : '<span>选择遗器　›</span>'}</button>`;
    }).join('');
    return `<div class="armory-grid"><div class="member-list" aria-label="角色名册">${members}</div><article class="character"><div class="char-top"><div><span class="kicker">${profile[0]}　/　${profile[1]}</span><h2>${name}</h2><p>${profile[2]}</p><b>${current ? '星魂 '+rank+' / 6' : '未获得 · 可通过跃迁加入队伍'}</b></div>${img('portrait',name)}</div><div class="char-body">${faces(stats)}${skills}<div class="attribute-grid">${attributes.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div><details class="soul-detail"><summary>星魂效果　<span>${rank} / 6</span></summary><ol class="souls">${souls}</ol></details>${current ? `<div class="section-heading"><h3>光锥</h3>${b('arm-tab','调配光锥','quiet','跃迁')}</div><p class="gear-line">${cone ? h(cone)+' · 叠影 '+s.cones[cone].rank : '未装备光锥'}</p><div class="section-heading"><h3>遗器</h3><small>${s.relics.filter(r=>r.holder===name).length} / 6 已装备</small></div><div class="slot-grid">${slots}</div>` : b('arm-tab','前往跃迁','primary','跃迁')}</div></article></div>`;
  }
  function warpPage(s, ui) {
    const {h,img,button:b} = ui;
    const cones = Object.entries(J.cones).map(([name,def])=>{
      const owned=s.cones[name];
      return `<article class="cone-card"><img class="cone-image" src="${h(S.art('gear',name))}" alt="" draggable="false"><small>光锥 · ${owned ? '叠影 '+owned.rank+' / 5' : '未获得'}</small><h3>${h(name)}</h3><p>${h(def.desc)}</p>${owned ? `<div class="section-heading"><small>${owned.holder ? h(owned.holder)+'已装备' : '背包'}</small>${b('equip-cone-preview','调配光锥','line',name)}</div>` : ''}</article>`;
    }).join('');
    return `<section class="warp-banner"><div><p class="kicker ivory">星琼跃迁</p><h2>角色与光锥</h2><p>池中有 ${J.names.length} 名角色和 ${Object.keys(J.cones).length} 张光锥，每项被抽到的概率相同。重复获得可提升星魂或叠影，满阶后每次返还 ${J.overflowRefund} 星琼。</p>${b('warp','跃迁一次 · '+J.warpCost+' 星琼','gold','',s.wallet.jade<J.warpCost)}</div>${img('portrait','丹恒')}</section><div class="section-heading"><h3>光锥图鉴</h3><small>已获得 ${Object.keys(s.cones).length} / ${Object.keys(J.cones).length}</small></div><div class="progression-grid">${cones}</div>`;
  }
  function goodsCard(name, s, ui, offered) {
    const {h,img,button:b} = ui, def = J.goods[name], count = s.teamGoods[name] || 0;
    const effect = Object.keys(def.trait || def.bonus || def.scale || {})[0];
    const mark = def.face || goodsMarks[effect] || (def.kind === 'curio' ? '◇' : '✦');
    const art = def.art ? img('curio',def.art) : `<span class="goods-emblem"><b>${h(mark)}</b></span>`;
    const ownedLabel = def.kind === 'curio' ? (count ? '已持有' : '限购一件') : (count ? '已生效 '+count+' 层' : '可叠层');
    return `<article class="goods-card"><div class="goods-art ${def.kind}" aria-hidden="true">${art}</div><div class="goods-body"><small>${kindLabel(def)} · 全队 · ${ownedLabel}</small><h3>${h(name)}</h3><p>${h(def.desc)}</p>${offered ? b('buy','购买 · '+def.price+' 宇宙碎片','line',name,s.wallet.fragments<def.price) : ''}</div></article>`;
  }
  function shopPage(s, ui) {
    const b=ui.button, cost=s.shop.refreshCost, owned=Object.keys(s.teamGoods).filter(n=>s.teamGoods[n]>0);
    return `<div class="shop-heading"><div><h2>碎片商店</h2><p>货池有 ${curios} 种奇物、${catalog.length-curios} 种祝福。每次上架三件，购买后换货。连续刷新每次加价 10，最高 100，购买后恢复为 10。</p></div>${b('refresh-shop','刷新 · '+cost+' 宇宙碎片','line','',s.wallet.fragments<cost)}</div><div class="progression-grid goods-grid">${s.shop.offers.map(n=>goodsCard(n,s,ui,true)).join('')}</div><div class="section-heading"><h3>全队生效中</h3><small>${owned.length} 种</small></div>${owned.length ? '<div class="progression-grid goods-grid">'+owned.map(n=>goodsCard(n,s,ui,false)).join('')+'</div>' : '<p class="empty-inventory">尚未获得奇物或祝福。</p>'}`;
  }
  function relicPage(s, ui, view) {
    const {h,button:b}=ui, filter=view.slotFilter || '', inventory=s.relics.filter(r=>!filter||r.slot===filter).slice().reverse();
    const farm=`<article class="farm-option"><div><h3>金色遗器 ×2 · 遗失晶块 ×1</h3><p>部位随机，初始为 1 级。</p></div>${b('farm-relics','刷取 · '+J.relicCost+' 开拓力','primary','',s.wallet.power<J.relicCost)}</article>`;
    return `<div class="shop-heading"><h2>遗器刷取</h2>${crystalCount(s.crystals)}</div>${farm}<p class="relic-guide">每次花 1 个晶块，依次升至 6、11、15 级，升满累计 3 个。在 3、6、9、12、15 级各新增一条正属性，可与已有属性相同。分解任意等级的遗器可得 1 个晶块。</p><div class="section-heading"><h3>遗器背包</h3><small>共 ${s.relics.length} 件</small></div><div class="slot-filters">${['',...J.slots].map(slot=>b('filter-slot',slot||'全部',filter===slot?'on':'',slot)).join('')}</div>${inventory.length ? '<div class="progression-grid">'+inventory.map(r=>relicCard(r,ui,s)).join('')+'</div>' : `<p class="empty-inventory">${filter ? '尚未获得'+h(filter)+'遗器。' : '尚未获得遗器。'}</p>`}`;
  }
  S.armory = (s,ui,view) => {
    const tab=tabs.includes(view.armTab)?view.armTab:tabs[0], b=ui.button;
    const pane=tab==='队伍'?character(s,ui,view):tab==='跃迁'?warpPage(s,ui):tab==='碎片商店'?shopPage(s,ui):relicPage(s,ui,view);
    return `<div class="pagehead"><div><span class="kicker">空间站「黑塔」 / 出发准备</span><h1>队伍整备</h1></div>${b('board',returnLabels[s.phase],'line')}</div>${S.currencyRow(s.wallet)}<nav class="tabs progression-tabs" aria-label="整备分页">${tabs.map(t=>b('arm-tab',t,t===tab?'on':'',t)).join('')}</nav>${pane}`;
  };
  S.warpResult = (r,ui) => {
    const {h,dialog,img,button:b}=ui, hero=r.kind==='character', type=hero?'角色':'光锥';
    const label=r.refund?'已达上限':r.isNew?'首次获得':hero?'星魂提升':'叠影提升';
    const rank=(hero?'星魂 ':'叠影 ')+r.rank+(hero?' / 6':' / 5');
    const next=hero ? b('show-hero','查看角色','line',r.name) : b('equip-cone-preview','调配光锥','line',r.name);
    dialog('跃迁结果',`<div class="warp-result">${hero ? img('avatar',r.name) : img('gear',r.name)}<div><small>${label}　·　${type}</small><h3>${h(r.name)}</h3><p>${rank}</p></div></div>${r.refund ? '<p class="earned">额外重复已转化为 '+r.refund+' 星琼。</p>' : hero && !r.isNew ? '<p>'+h(S.eidolons[r.name][r.rank-1])+'</p>' : ''}<div class="actions">${b('close','完成','primary')}${next}</div>`);
  };
  S.farmResult = (items,ui,s) => {
    ui.dialog('获得遗器',`<p class="crystal-result">${crystalIcon} 遗失晶块 +1</p><div class="reward-relics">${items.map(r=>relicCard(r,ui,s)).join('')}</div>${ui.button('close','完成','primary')}`);
  };
  S.armoryDialog = (action,value,s,ui,view) => {
    const {h,button:b,img,dialog}=ui;
    if(action==='salvage-relic-preview') {
      const item=s.relics.find(r=>r.id===value);
      if(!item)return false;
      const holder=item.holder ? '将从'+h(item.holder)+'身上卸下并分解。' : '';
      dialog('分解'+item.name+'？',`${relicCard(item,ui)}<p>${holder}分解后移除此遗器，获得 1 个遗失晶块。</p><div class="actions">${b('salvage-relic','分解并获得 1 个晶块','line',item.id)}${b('close','保留遗器','primary')}</div>`);
      return true;
    }
    if(action==='pick-slot') {
      const name=view.hero, equipped=holding(s,value,name), choices=s.relics.filter(r=>r.slot===value);
      const items=choices.map(r=>`<article class="relic-card">${relicCardBody(r)}${b('equip-relic',r.holder===name?'卸下':r.holder?'从'+r.holder+'移交给'+name:equipped?'替换当前遗器':'装备给'+name,'line',r.id+'|'+(r.holder===name?'':name))}</article>`).join('');
      dialog(name+' · '+value,choices.length ? `<div class="reward-relics">${items}</div>` : '<p>背包中还没有该部位的遗器。</p>'+b('arm-tab','前往遗器兑换','primary','遗器'));
      return true;
    }
    const isRelic=action==='equip-relic-preview';
    if(!isRelic && action!=='equip-cone-preview')return false;
    const item=isRelic ? s.relics.find(r=>r.id===value) : s.cones[value];
    if(!item)return false;
    const name=isRelic?item.name:value, act=isRelic?'equip-relic':'equip-cone';
    const options=s.members.map(m=>{
      const other=isRelic ? holding(s,item.slot,m.name)?.name : heldCone(s,m.name);
      return `<button data-action="${act}" data-value="${h(value+'|'+m.name)}" ${item.holder===m.name?'disabled':''}>${img('avatar',m.name)}<span><b>${h(m.name)}</b><small>${item.holder===m.name?'已装备':other?'替换 '+h(other):'空位'}</small></span></button>`;
    }).join('');
    const details=isRelic ? relicCard(item,ui,false) : `<p>叠影 ${item.rank} / 5　·　${h(J.cones[name].desc)}</p>`;
    dialog('调配'+name,`${details}<div class="equip-options">${options}</div>${item.holder ? b(act,'从'+item.holder+'卸下','line',value+'|') : ''}`);
    return true;
    function relicCardBody(r) {
      return `<div class="gear-meta"><small>${h(r.slot)} · ${r.level} 级</small><small>${h(r.holder||'背包')}</small></div><h3>${h(r.name)}</h3>${rolls(r,h)}`;
    }
  };
})();
