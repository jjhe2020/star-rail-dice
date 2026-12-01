(() => {
  'use strict';
  const S=globalThis.Station,J=S.Journey,D=S.levels;
  const store=new S.Storage(), app=document.querySelector('#app'), overlay=document.querySelector('#overlay'), toastNode=document.querySelector('#toast');
  const view={page:'title',hero:'三月七',armTab:'队伍',slotFilter:'',practiceBoard:null,newDifficulty:10,practiceDifficulty:10,card:null,board:0,wave:0};
  const shortGoal={清:'击倒三波九敌',精:'击破践踏者',首:'击破外宇宙之炎',舱:'守住救援舱 · 取得 6 分',车:'护送调度车通过四段',站:'两站同刻达到 3 格',会:'清空十名驻军',镜:'击倒两枚镜像骰'};
  const phaseLabel={board:'委托板',playing:'作战中',between:'盘前简报',lost:'委托失利',receipt:'委托结算',complete:'已撤离'};
  const symbols={清:'✦',精:'♜',首:'♛',车:'⇥',站:'⚑',舱:'✚',会:'✥',镜:'◇'};
  const epilogues={车:'最后一辆调度车越过第四道刻线，舱门边的接应灯亮了。',站:'两座中继同时亮起。驾驶员解开发车键的保险。',首:'外宇宙之炎倒下，科员沿着刚刚腾空的路穿过闸门。',会:'左右泊位最后一盏红灯熄灭，驾驶员收到靠站许可。',舱:'救援舱抵达接引标线，舱里的人听见开门的声音。'};
  const chapterLines={1:'医疗科员：「收到。」',4:'丹恒：「最后一副担架过门了。」　医疗科员：「去收容舱段。手上的灯快没电了。」',8:'医疗科员：「我们看见轨道了。月台那边能看见我们吗？」',11:'三月七：「我来回信。这次该让那头的人看到灯了。」'};
  const number=n=>String(n).padStart(2,'0');
  const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const img=(kind,name,skill)=>`<img src="${h(S.art(kind,name,skill))}" alt="${h(skill||name||'空间站「黑塔」')}" draggable="false">`;
  const button=(action,label,css='',value='',disabled=false)=>`<button type="button" class="${css}" data-action="${action}" data-value="${h(value)}" ${disabled?'disabled':''}>${h(label)}</button>`;
  let screen=null,busy=false,settlement=null,remotePending=false,toastTimer;
  const danHengPractice=new URLSearchParams(location.search).get('practice')==='danheng';
  function toast(text){toastNode.textContent=text;toastNode.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove('show'),3600)}
  function refreshScale(){document.documentElement.style.setProperty('--text-zoom',store.settings.fontScale/100);document.body.classList.toggle('reduce',!!store.settings.reducedMotion)}
  function closeDialog(){if(overlay.open)overlay.close();delete overlay.dataset.transit}
  function dialog(title,html){overlay.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${h(title)}</h2>${button('close','关闭','close')}</div><div class="dialog-content">${html}</div>`;if(!overlay.open)overlay.showModal()}
  const ui={h,img,button,dialog};
  function stageSession(active){try{store.session?.setItem('station.view.active',active?'1':'0')}catch{}}
  function toPage(page){
    if(screen){screen.destroy();screen=null}
    if(page==='practice')view.practiceSeed=randomSeed();
    view.page=page;closeDialog();stageSession(!['title','practice','practice-result','practice-fight'].includes(page));S.terminalAudio.set(!['playing','practice-fight'].includes(page),store.settings);
    render();window.scrollTo(0,0);
  }
  function validPage(){return store.state?.phase||'title'}
  function resume(){
    view.practiceBoard=null;
    if(!store.state)return toPage('title');
    toPage(validPage());
  }
  function topbar(dark=false){
    return `<header class="topbar ${dark?'dark':''}"><div class="top-inner"><button class="brand" data-action="title"><i>✧</i><span>模拟宇宙<small>空间站「黑塔」</small></span></button><nav aria-label="导航">${button('help','操作指南','quiet')}${button('settings','设置','quiet')}</nav></div></header>`;
  }
  function warning(){return store.notice?`<p class="save-notice" role="status">${h(store.notice)}</p>`:''}
  function starfield(){return '<div class="stars" aria-hidden="true">'+Array.from({length:75},(_,i)=>`<i style="left:${(i*43.71)%100}%;top:${(i*i*1.7+i*.7)%100}%;opacity:${.2+i%6*.1};width:${i%13===0?3:1}px;height:${i%13===0?3:1}px"></i>`).join('')+'</div>'}
  function journeyDifficulty(s){
    return '难度 '+J.difficultyOf(s)+' · '+S.Difficulty.curveLabel(J.curveOf(s))+(s.offerVersion===1?'':' · 三币旧规则');
  }
  function enemyStats(low,high=low){
    return [['敌方生命','health'],['伤害','attack'],['行动频率','tempo']].map(([label,key])=>{
      const a=low[key].toFixed(2),b=high[key].toFixed(2);
      return label+' ×'+(a===b?a:a+'–'+b);
    }).join('　');
  }
  function difficultyStats(level,field){
    if(field==='practiceDifficulty')return enemyStats(S.Difficulty.profile(level,{curveVersion:S.Difficulty.currentVersion,strengthSeed:view.practiceSeed,batch:7}));
    const {low,high}=S.Difficulty.range(level,S.Difficulty.currentVersion,true);
    return enemyStats(low,high);
  }
  function difficultyPicker(field){
    const level=view[field], id='choose-'+field;
    const options=Array.from({length:20},(_,i)=>{
      const n=i+1, label=({1:' · 入门',10:' · 标准',20:' · 极限'})[n]||'';
      return `<option value="${n}" ${n===level?'selected':''}>${n}${label}</option>`;
    }).join('');
    return `<div class="difficulty-picker"><label for="${id}">作战难度</label><select id="${id}" data-difficulty="${field}">${options}</select><small>${field==='practiceDifficulty'?'按第 7 批强度演练':'全程倍率含单资源挑战的敌方生命与伤害 +4%。重试沿用同一编制。'}${field==='newDifficulty'?' <a href="完整游戏设计/体验/三资源等值基准.md" target="_blank" rel="noopener">资源基准 ↗</a>':''}</small><output for="${id}" aria-live="polite">${difficultyStats(level,field)}</output></div>`;
  }
  document.addEventListener('change',e=>{
    const field=e.target.dataset?.difficulty;
    if(field==='newDifficulty'||field==='practiceDifficulty'){
      view[field]=S.Difficulty.normalize(e.target.value);
      e.target.parentElement.querySelector('output').textContent=difficultyStats(view[field],field);
    }
  });
  function title(){
    const s=store.state;
    return topbar(true)+`<main class="title-scene">${starfield()}<div class="orbit" aria-hidden="true"></div><div class="cover-art">${img('portrait','三月七')}</div><div class="title-wrap"><div class="title-copy"><p class="kicker ivory">空间站「黑塔」　/　撤离演算</p><h1>空间站<br><em>撤离</em></h1><p class="tagline">投出一枚角色骰，撞翻同伴，<br>为最后一班撤离车打开通路。</p>${s?'':difficultyPicker('newDifficulty')}<div class="launch">${button(s?'resume':'new',s?(s.phase==='complete'?'查看撤离记录　 →':'继续旅程　 →'):'进入空间站　 →','gold')}${button('practice-menu','单场练习','ghost')}${button('cast-gallery','角色试招','ghost')}${s?button('new-preview','新旅程','ghost'):''}</div>${s?`<p class="saved">●　已保存 · ${journeyDifficulty(s)} · 第 ${s.batch} 批 / ${phaseLabel[s.phase]}</p>`:''}${warning()}</div><div class="title-bottom"><div class="trip">${J.zones.map((z,i)=>`<span><i>${['Ⅰ','Ⅱ','Ⅲ'][i]}</i>${z}</span>`).join('')}</div><p>单人战术　·　鼠标 / 触屏 / 键盘</p></div></div></main>`;
  }
  function shell(inner){return topbar()+`<main class="desk">${warning()}${inner}</main>`}
  function teamStrip(s){return '<div class="party-mini">'+s.members.map(m=>`<span title="${h(m.name)} · 星魂 ${m.eidolon}">${img('avatar',m.name)}<small>${m.eidolon}</small></span>`).join('')+'</div>'}
  function rewardStrip(label,reward,shares){
    return `<div class="reward-strip"><h3>${h(label)}</h3>${S.currencyRow(reward,true,shares)}</div>`;
  }
  function rewardFocus(preview){
    return preview.shares ? (preview.focus.length===1 ? '单资源挑战' : '双资源委托') : preview.focus.map(key=>S.currencyNames[key]).join('、')+'优先';
  }
  function threatLabel(preview){
    if(!preview.shares)return '';
    return preview.focus.length===1 ? '敌方生命与伤害 +4%' : '标准敌方强度';
  }
  function missionRewards(id,s){
    const preview=J.rewardPreview(id,s);
    return `<div class="mission-rewards"><div class="reward-caption"><small>委托合计</small><b>${rewardFocus(preview)}</b></div>${S.currencyRow(preview.total,false,preview.shares)}${preview.shares?`<small class="contract-threat">${threatLabel(preview)}</small>`:''}</div>`;
  }
  function rewardTable(preview,selected){
    const keys=J.currencies.filter(key=>preview.total[key]>0);
    const columns=keys.map(key=>`<th scope="col" data-currency="${key}">${S.currencyIcon(key)}${S.currencyNames[key]}${preview.shares?`<small>每盘 ${preview.shares[key]} 份</small>`: ''}</th>`).join('');
    const amounts=values=>keys.map(key=>`<td>${values[key]}</td>`).join('');
    const rows=preview.boards.map((r,i)=>`<tr class="${selected===i?'current':''}"><th scope="row">第 ${i+1} 盘</th>${amounts(r)}</tr>`).join('');
    return `<table class="preview-rewards"><caption>胜利奖励 · ${rewardFocus(preview)}</caption><thead><tr><th scope="col">盘次</th>${columns}</tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">委托合计</th>${amounts(preview.total)}</tr></tfoot></table>`;
  }
  function board(s){
    const chapter=Math.floor((s.batch-1)/4),cards=J.offers(s);
    return shell(`<div class="brief-hero"><div><p class="kicker ivory">模拟宇宙　/　空间站撤离</p><h1>${J.zones[chapter]}</h1><p>${['基座疏散开始。附近三路均可接通，等候现场确认。','隔舱门已开启。接应担架队，护送转运车辆通过中庭。','人群已到月台外侧。解除封锁，接引最后一班车。'][chapter]}</p></div>${img('station','空间站「黑塔」')}</div><div class="route-track">${J.zones.map((z,i)=>`<div class="${i===chapter?'here':i<chapter?'done':''}"><span>${['Ⅰ','Ⅱ','Ⅲ'][i]}　${z}</span><div>${[1,2,3,4].map(j=>{const n=i*4+j;return `<i title="第 ${n} 批" class="${n===s.batch?'current':n<s.batch?'passed':''}"></i>`}).join('')}</div></div>`).join('')}</div>
    <div class="pagehead"><div><p class="kicker">第 ${number(s.batch)} / 12 批　·　<span class="run-grade">${journeyDifficulty(s)}</span></p><h2>选择委托</h2></div><div class="team-call">${teamStrip(s)}${button('armory','队伍整备','line')}</div></div>
    <div class="mission-grid n${cards.length}">${cards.map(c=>`<article class="mission"><div class="mission-map"><canvas width="320" height="152" data-map="${c.boards[0]}" aria-label="${c.name}初始战场"></canvas><span>${number(c.boards.length)} 盘</span></div><div class="mission-body"><small>委托 ${c.id}</small><h3>${c.name}</h3><div class="sequence">${c.boards.map(id=>D.modes[id[0]].kind).join(' → ')}</div><p>${shortGoal[c.boards.at(-1)[0]]}</p>${missionRewards(c.id,s)}${button('inspect-card','查看委托　 →','line',c.id)}</div></article>`).join('')}</div>
    <div class="desk-foot"><span>当前持有</span>${S.currencyRow(s.wallet)}${button('history','调度记录','quiet')}</div>`);
  }
  function showCard(id,index=0,wave=0){
    const s=store.state,c=J.offers(s).find(card=>card.id===id);if(!c)return;
    view.card=id;view.board=index;view.wave=wave;
    const code=c.boards[index],layout=D.layouts[code],mode=D.modes[code[0]];
    const preview=J.rewardPreview(id,s),challenge=J.cardChallenge(s,id);
    dialog(c.name,`<p class="brief-intel">${c.intel}</p><p class="contract-level">${journeyDifficulty(s)}${preview.shares?'　·　'+threatLabel(preview):''}<br>本卡${enemyStats(challenge)}</p><div class="tabs dark-tabs">${c.boards.map((b,i)=>button('detail-board',(i+1)+' · '+D.modes[b[0]].kind,i===index?'on':'',i)).join('')}</div><div class="detail-map"><canvas width="500" height="235" id="detail-map" aria-label="${layout.title}俯视图"></canvas><span>${layout.title}</span></div>${layout.waves?'<div class="map-waves">'+[0,1,2].map(i=>button('detail-wave','第 '+(i+1)+' 波',i===wave?'on':'',i)).join('')+'</div>':''}<p><strong>目标　</strong>${mode.goal}</p><p>${layout.prompt}</p>${rewardTable(preview,index)}${button('accept','接取委托并出发　 →','primary',id)}`);
    S.preview(document.querySelector('#detail-map'),code,wave,s.members.length);
  }
  function resourceLine(record){
    const r=record?.remaining;
    if(!r)return '';
    return `　·　存活 ${r.standing}/${r.party}　·　剩余生命 ${r.hp}/${r.maxHp}　·　战技点 ${r.sp}${record.attempts>1?'　·　第 '+record.attempts+' 次尝试':''}`;
  }
  function resultInfo(record){return record?`<h3>${h(record.reason)}</h3><p>${h(record.detail)}</p><small>主动投掷 ${record.throws} 次${resourceLine(record)}</small>`:''}
  function resultPage(s){
    const l=s.lock,c=l?J.byCard.get(l.card):J.byCard.get(s.receipts.at(-1)?.card);
    if(s.phase==='between'||s.phase==='lost'){
      const lost=s.phase==='lost',next=c.boards[l.index],record=lost?s.last:l.outcomes.at(-1);
      return shell(`<div class="result-layout"><div class="result-visual ${lost?'lost':''}">${img('portrait',lost?'娜塔莎':'丹恒')}</div><div class="result-copy"><p class="kicker">${c.name}　/　第 ${lost?l.index+1:l.index} 盘　·　${journeyDifficulty(s)}</p><h1>${lost?'委托失利':'通路已打开'}</h1>${resultInfo(record)}${lost?'':rewardStrip('本盘已获得',record.reward,J.rewardPreview(c.id,s).shares)}<hr><p>${lost?'本盘没有资源入账。可满血重试本盘。回委托板改选将放弃本卡进度。':'下一盘 · '+D.layouts[next].title+'　/　'+shortGoal[next[0]]}</p><div class="actions">${button('next-board',lost?'重试本盘':'进入下一盘　 →','primary')}${button('armory','队伍整备','line')}${button('abandon-preview','回本批委托','line')}${button('practice-menu','单场练习','quiet')}</div></div></div>`);
    }
    return receipt(s);
  }
  function receipt(s){
    const r=s.receipts.at(-1), c=J.byCard.get(r.card);
    return shell(`<div class="result-layout"><div class="result-visual">${img('portrait','三月七')}</div><div class="result-copy"><p class="kicker">第 ${number(s.batch)} 批　/　委托结案　·　${journeyDifficulty(s)}</p><h1>${c.name}</h1><p class="lead">${c.report}</p>${rewardStrip('本盘已获得',r.outcomes.at(-1).reward,J.rewardPreview(c.id,s).shares)}${r.outcomes.length>1?rewardStrip('委托累计奖励',r.rewards):''}${chapterLines[s.batch]?'<blockquote>'+chapterLines[s.batch]+'</blockquote>':''}<div class="actions">${button('next-batch','进入第 '+(s.batch+1)+' 批委托　 →','primary')}${button('armory','队伍整备','line')}</div></div></div>`);
  }
  function historyContent(s){
    if(!s.receipts.length)return '<p>完成第一张委托后，站内回讯会保存在这里。</p>';
    return '<div class="records">'+s.receipts.map(r=>{const c=J.byCard.get(r.card),shares=J.rewardPreview(r.card,s).shares;return `<details><summary><b>${r.card}　${c.name}</b><span>${r.outcomes.length} 盘胜利</span></summary><p>${c.report}</p>${S.currencyRow(r.rewards,true)}${r.outcomes.map((o,i)=>`<div>第 ${i+1} 盘 · ${D.layouts[o.board].title}　${h(o.reason)}　${o.throws} 掷${resourceLine(o)}${S.currencyRow(o.reward,true,shares)}</div>`).join('')}</details>`}).join('')+'</div>';
  }
  function complete(s){
    const last=s.receipts.at(-1),card=J.byCard.get(last.card),type=card.boards.at(-1)[0];
    const recorded=Array.isArray(last.roster) && last.roster.length>0 && last.roster.every(m=>J.names.includes(m?.name));
    const party=(recorded?last.roster:J.hand(s)).map(m=>{
      const rank=m.eidolon==null?'旧版等级 '+m.level:'星魂 '+m.eidolon;
      const cone=m.lightCone ? m.lightCone.name+' · 叠影 '+m.lightCone.rank : m.cone ? '天倾 · 原阶数 '+m.cone : '未装备光锥';
      const gear=m.relics ? '遗器 '+m.relics.length+' / 6' : '原有遗器 '+(Number(!!m.eye)+Number(!!m.ring))+' 件';
      return `<div>${img('avatar',m.name)}<b>${h(m.name)} · ${h(rank)}</b><small>${h(cone)}<br>${h(gear)}</small></div>`;
    }).join('');
    const counts={舱:0,车:0,站:0,战:0};
    s.receipts.flatMap(r=>r.outcomes).forEach(o=>counts[o.board[0] in counts?o.board[0]:'战']++);
    return shell(`<section class="ending">${starfield()}<div class="arrival-lamps"><i></i><i></i><i></i><i></i></div><div><span class="kicker ivory">支援舱段　/　接引月台</span><h1>全员撤离</h1><p>${epilogues[type]}</p><blockquote>「接待中心，这里是月台。人到了。灯给下一班留着。」</blockquote></div>${img('station','空间站「黑塔」')}</section>
    <div class="pagehead"><div><p class="kicker">第 12 批　/　${card.name}　·　${journeyDifficulty(s)}</p><h2>撤离记录</h2></div>${button('title','返回标题','line')}</div><div class="final-result">${resultInfo(last.outcomes.at(-1))}${rewardStrip('末盘已获得',last.outcomes.at(-1).reward,J.rewardPreview(card.id,s).shares)}${rewardStrip('末次委托累计奖励',last.rewards)}${button('armory','队伍整备','line')}</div><div class="end-stats">${Object.entries(counts).map(([k,v])=>`<div><b>${v}</b><span>${({舱:'救援舱获救',车:'调度车抵达',站:'双站同步',战:'战场解围'})[k]}</span></div>`).join('')}</div><h3>末盘出战队员</h3><div class="ending-party">${party}</div><h3>十二份委托</h3>${historyContent(s)}<div class="actions">${button('new-preview','开始新的旅程','primary')}${button('practice-menu','单场练习','line')}</div>`);
  }
  function practice(){
    const ids=['清1','精1','首1','会1','舱1','车1','站1','镜像'];
    return shell(`<div class="pagehead"><div><p class="kicker">模拟宇宙 / 演练</p><h1>单场练习</h1></div>${button(store.state?'resume':'title',store.state?'返回旅程':'返回标题','line')}</div><p>选择战场，使用固定的初始队伍演练。旅程进度单独保存。</p>${difficultyPicker('practiceDifficulty')}<div class="practice-grid">${ids.map(id=>`<button data-action="practice-start" data-value="${id}"><i>${symbols[id[0]]}</i><div><b>${D.modes[id[0]]?.kind||'镜像对抗'}</b><small>${shortGoal[id[0]]}</small></div><span>→</span></button>`).join('')}</div>`);
  }
  function settingsDialog(){
    const p=store.settings;
    dialog('设置',`<form id="prefs">${[['master','主音量'],['music','环境音乐'],['sfx','战斗音效'],['fontScale','界面字号']].map(([k,label])=>`<label class="slider"><span>${label}</span><input type="range" name="${k}" min="${k==='fontScale'?100:0}" max="${k==='fontScale'?150:100}" step="5" value="${p[k]}"><output>${p[k]}%</output></label>`).join('')}${[['muted','静音'],['reducedMotion','减少动态效果'],['tutorial','首次提示']].map(([k,label])=>`<label class="toggle"><span>${label}</span><input type="checkbox" name="${k}" ${p[k]?'checked':''}></label>`).join('')}</form>${button('close','完成','primary')}`);
  }
  function helpDialog(){
    dialog('投掷指南',`<div class="help-step"><b>1</b><p><strong>先选想砸的位置。</strong>轮到谁就投谁。轻点敌棋可查看意图，红色区域标明即将落下的强招。</p></div><div class="help-step"><b>2</b><p><strong>向后回拉，松手。</strong>拉得越长，冲撞越强，散布也越宽。要把队友推出火地，就从危险的一侧斜撞她。</p></div><div class="help-step"><b>3</b><p><strong>等实体骰停稳。</strong>主动骰发动朝上的面。被撞的队友只要换了面号，也能出招。普攻供点，战技花点，普攻回 20 能量，成功发动战技回 30。个人能量蓄满后，落在终结面就能释放。</p></div><p>「辅助投一掷」让战术 AI 投一次；开启「自动战斗」可连续行动至本盘结束。也可随时切回手动，按战场提示自行定位与投掷。主线每盘自动保存盘前检查点。</p><a href="完整游戏设计/设计手册.html" target="_blank" rel="noopener">打开完整规则手册 ↗</a>`);
  }
  function render(){
    refreshScale();document.body.classList.toggle('battle-mode',['playing','practice-fight'].includes(view.page));
    if(view.page==='playing'||view.page==='practice-fight'){mountBattle();return}
    const s=store.state;
    if(view.page==='title')app.innerHTML=title();
    else if(view.page==='practice')app.innerHTML=practice();
    else if(view.page==='practice-result')app.innerHTML=shell(`<div class="paper exercise-end"><p class="kicker">单场练习　·　难度 ${view.practiceResult.difficulty}</p><h1>${view.practiceResult.win?'演练完成':'演练结束'}</h1>${resultInfo(view.practiceResult)}<div class="actions">${button('practice-start','再试本场','primary',view.practiceBoard)}${button('practice-menu','选择战场','line')}${button(s?'resume':'title',s?'返回旅程':'返回标题','line')}</div></div>`);
    else if(!s)app.innerHTML=title();
    else if(view.page==='board')app.innerHTML=board(s);
    else if(view.page==='armory')app.innerHTML=shell(S.armory(s,ui,view));
    else if(view.page==='complete')app.innerHTML=complete(s);
    else app.innerHTML=resultPage(s);
    app.querySelectorAll('[data-map]').forEach(canvas=>S.preview(canvas,canvas.dataset.map,0,s?.members.length||3));
  }
  function setPrefs(patch){store.updateSettings(patch);refreshScale();S.terminalAudio.set(!['playing','practice-fight'].includes(view.page),store.settings)}
  function mountBattle(){
    const isPractice=view.page==='practice-fight',s=store.state;
    const cfg=isPractice?{boardId:view.practiceBoard,roster:J.names.slice(0,view.practiceBoard[0]==='会'?6:3).map(name=>({name,eidolon:0})),
      seed:view.practiceSeed,strengthSeed:view.practiceSeed,curveVersion:S.Difficulty.currentVersion,batch:7,difficulty:view.practiceDifficulty,data:D}:J.config(s);
    const card=isPractice?null:J.byCard.get(s.lock.card),token=isPractice?null:J.fightKey(s);
    const engine=new S.Engine(cfg);engine.chapter=isPractice?0:card.chapter;engine.zone=isPractice?'训练场':J.zones[card.chapter-1];app.innerHTML='<main id="battle-host"></main>';
    settlement=null;
    const saveResult=result=>{
      if(isPractice){view.practiceResult=result;return}
      if(!settlement)settlement=store.transaction(d=>{J.outcome(d,token,result);return d}).catch(fail);
    };
    screen=new S.BattleScreen(document.querySelector('#battle-host'),{
      engine,title:card?.name||'单场练习',contractThreat:card?threatLabel(J.rewardPreview(card.id,s)):'',boardIndex:isPractice?0:s.lock.index,boardCount:card?.boards.length||1,practice:isPractice,
      settings:{...store.settings},seenTips:Object.keys(store.settings.seen).filter(k=>isPractice?k.startsWith('practice:'):!k.startsWith('practice:')).map(k=>isPractice?k.slice(9):k),
      onTip:key=>{const tag=(isPractice?'practice:':'')+key;if(!store.settings.seen[tag])setPrefs({seen:{...store.settings.seen,[tag]:true}})},
      onSettings:setPrefs,onOutcome:saveResult,onFinish:async result=>{saveResult(result);if(settlement)await settlement;if(isPractice)toPage('practice-result');else {resume();if(store.state.phase==='complete')S.transit(12,card,ui)}},
      onExit:async action=>{
        if(settlement){await settlement;resume();return}
        if(action==='retry'){toPage(isPractice?'practice-fight':'playing');return}
        if(action==='abandon'&&!isPractice){await change(J.abandon,[],'board');return}
        if(action==='practice'){toPage('practice');return}
        if(action==='journey'){resume();return}
        toPage('title');
      }
    });
  }
  function fail(error){toast(error.message||String(error));if(error.conflict)resume()}
  async function change(fn,args,page){
    await store.transaction(d=>{fn(d,...args);return d});closeDialog();
    toPage(page||validPage());
  }
  function randomSeed(){const arr=new Uint32Array(1);crypto.getRandomValues(arr);return arr[0]}
  async function start(){await store.transaction(()=>J.initial(randomSeed(),Date.now().toString(36)+'-'+randomSeed().toString(36),view.newDifficulty));view.hero='三月七';view.armTab='队伍';view.slotFilter='';toPage('board');dialog('医疗舱室来讯',`<div class="dialog-person">${img('avatar','三月七')}<div><p>医疗科员：「接待中心，听得见吗？门能开，担架过不去。」</p><p>三月七：「听见啦。给我们留盏灯！」</p></div></div>${button('close','查看委托　 →','primary')}`)}
  async function action(a,v){
    const s=store.state;
    if(a==='close'){closeDialog();return}
    if(a==='title'){toPage('title');return}
    if(a==='settings'){settingsDialog();return}
    if(a==='help'){helpDialog();return}
    if(a==='new'){await start();return}
    if(a==='new-preview'){dialog('开始新的撤离旅程？',difficultyPicker('newDifficulty')+'<p>新的旅程将替换本次撤离记录。界面设置与已读教程会保留。</p>'+button('new','重新出发','primary'));return}
    if(a==='resume'){resume();return}
    if(a==='practice-menu'){toPage('practice');return}
    if(a==='cast-gallery'){location.href='demo/cast/index.html';return}
    if(a==='practice-start'){view.practiceBoard=v;toPage('practice-fight');return}
    if(a==='board'){resume();return}
    if(a==='armory'){toPage('armory');return}
    if(a==='history'){dialog('调度记录',historyContent(s));return}
    if(a==='inspect-card'){showCard(v);return}
    if(a==='detail-board'){showCard(view.card,Number(v));return}
    if(a==='detail-wave'){showCard(view.card,view.board,Number(v));return}
    if(a==='accept'){await change(J.accept,[v]);return}
    if(a==='next-board'){await change(J.startNext,[]);return}
    if(a==='next-batch'){const previous=s.batch;await change(J.nextBatch,[]);S.transit(previous,null,ui);return}
    if(a==='abandon-preview'){dialog('放弃当前委托？',`<p>本卡已通过 ${s.lock.index} 盘。回板后可以重新整备，重新接取从第一盘开始。</p>${button('abandon','放弃并回本批','line')}`);return}
    if(a==='abandon'){await change(J.abandon,[]);return}
    if(view.page!=='armory')return;
    if(a==='arm-tab'||a==='show-hero'||a==='pick-hero'||a==='filter-slot'){
      closeDialog();
      if(a==='arm-tab')view.armTab=v;
      else if(a==='filter-slot')view.slotFilter=v;
      else {view.hero=v;view.armTab='队伍'}
      render();return;
    }
    if(S.armoryDialog(a,v,s,ui,view))return;
    const ops={warp:J.warp,buy:J.buy,'refresh-shop':J.refreshShop,'farm-relics':J.farmRelics,'upgrade-relic':J.upgradeRelic,'salvage-relic':J.salvageRelic,'equip-cone':J.equipCone,'equip-relic':J.equipRelic};
    if(!ops[a])return;
    const paired=a==='equip-cone'||a==='equip-relic'||a==='upgrade-relic';
    const args=paired ? v.split('|') : v ? [v] : [];
    if(a==='upgrade-relic')args[1]=Number(args[1]);
    let result;
    await store.transaction(d=>{result=ops[a](d,...args);return d});
    closeDialog();render();
    if(a==='warp')S.warpResult(result,ui);
    else if(a==='farm-relics')S.farmResult(result,ui,store.state);
    else if(a==='upgrade-relic')toast(result.name+'已强化至 '+result.level+' 级。');
    else if(a==='salvage-relic')toast('已分解'+result.name+'，获得 1 个遗失晶块。');
    else if(a==='buy')toast('已购买'+v+'，效果已应用于全队。');
    else if(a==='refresh-shop')toast('商品已刷新。');
    else toast(args[1]?'已装备给'+args[1]:'已卸下装备。');
  }
  document.addEventListener('click',async e=>{
    const el=e.target.closest('[data-action]');if(!el||busy||el.disabled||el.closest('#battle-host'))return;
    e.preventDefault();S.terminalAudio.set(true,store.settings);S.terminalAudio.activate(store.settings);busy=true;app.setAttribute('aria-busy','true');
    try{await action(el.dataset.action,el.dataset.value||'')}catch(err){fail(err)}finally{busy=false;app.setAttribute('aria-busy','false')}
  });
  overlay.addEventListener('input',e=>{if(!e.target.closest('#prefs'))return;const el=e.target,val=el.type==='checkbox'?el.checked:Number(el.value);setPrefs({[el.name]:val});if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.textContent=val+'%'});
  store.onRemote=async()=>{if(remotePending)return;remotePending=true;try{await store.queue;const rev=store.revision;await store.reload();if(store.revision!==rev){toast('本趟已在另一个页面更新。');if(!['title','practice','practice-fight','practice-result'].includes(view.page))resume();else if(view.page==='title')render()}}finally{remotePending=false}};
  store.open().then(async()=>{
    if(danHengPractice){
      toPage('practice');return;
    }
    let active=false;try{active=store.session?.getItem('station.view.active')==='1'}catch{}
    if(active&&store.state)resume();else render();
  }).catch(err=>{app.textContent='空间站启动失败。'+err.message});
})();
