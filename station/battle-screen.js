(function (Station) {
  'use strict';

  const FACE_NUM = '①②③④⑤⑥';
  const FACE_TYPES = ['普', '技', '终'];
  const FACE_LABELS = ['普攻', '战技', '终结技'];
  const DEFAULT_SETTINGS = {master:75, music:40, sfx:80, muted:false, reducedMotion:false, fontScale:100, tutorial:true};
  const HERO_COLOR = {'三月七':'#dfa8c7','丹恒':'#82c4b6','黑塔':'#b9a8d7','艾丝妲':'#eab399','娜塔莎':'#94c7b0','开拓者':'#e2bd87'};
  const CAST_THEME={
    '三月七':['#cceeff','#dd92d6','#25254b','冰','存护',659.25,'sine',[1,1.5,2,2.38]],
    '丹恒':['#b7fff0','#ce785d','#123733','风','巡猎',246.94,'triangle',[1,1.5,2.25,1.5]],
    '黑塔':['#e7d5ff','#9978e4','#2f1f52','冰','智识',329.63,'triangle',[2,1.5,1,.75]],
    '艾丝妲':['#ffe7c1','#e3a4d6','#30244b','火','同谐',493.88,'sine',[1,1.25,1.5,2]],
    '娜塔莎':['#cbffe4','#e6be8e','#183d3d','物理','丰饶',392,'sine',[1,1.25,1.5,1.25]],
    '开拓者':['#ffe0a3','#a9bfff','#282b4c','物理','毁灭',196,'sawtooth',[1,.75,1,2]]
  };
  const GOAL_RULES = {
    清:'清除三波敌人，每波三名。当前波全灭后，剩余骰子仍会结算，随后下一波入场。',
    精:'击倒虚卒•践踏者即可过关。躲开锁定地面的跃击和持续灼烧的火地。',
    首:'击倒外宇宙之炎即可过关。首领交替使用锁地落火与横扫，提早把队友撞出红区。',
    会:'击倒全部十名驻军。五名近战、四名远程与一名精英，从开场就可以相互碰撞。',
    舱:'保护 14 生命的救援舱，累计 6 分。击倒杂兵得 1 分，击倒齿狼得 3 分。舱可推走、受盾和治疗；舱毁或全队倒下即败。',
    车:'让车走完四段。每到调度刻，当前车圈仅友方时前进一站，仅敌方时退一站，争夺或空圈则停驻。',
    站:'让西、东两站在同一结算刻均达三格。每站独有友方时 +1，独有敌方时 −1，争夺或空站则保持。',
    镜:'击倒对方的三月七和丹恒。镜像也能因碰撞翻面出招；敌我各自使用战技点与个人能量。同次双方全灭计我方负。'
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(text, action, className = '') {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function art(kind, name, skill) {
    if (Station.art) return Station.art(kind, name, skill);
    const folder = {avatar:'头像', portrait:'角色', skill:'行迹', curio:'奇物', enemy:'敌人', gear:'装备'}[kind];
    return '完整游戏设计/美术/' + folder + '/' + name + (skill ? '/' + skill : '') + '.png';
  }

  function picture(kind, name, alt = '', skill) {
    const image = el('img','bs-img');
    image.alt = alt;
    image.draggable = false;
    image.src = art(kind, name, skill);
    return image;
  }

  function faceMark(value) { return FACE_NUM[value-1] || '·'; }
  function number(value) { return Number.isFinite(value) ? Number(value.toFixed(2)).toString() : '—'; }
  function energyMeter(unit) {
    const meter=el('span','bs-energy');
    meter.dataset.energyId=unit.id;
    meter.append(el('i'),el('span'));
    writeEnergy(meter,unit.energy,unit.maxEnergy);
    return meter;
  }
  function writeEnergy(meter,value,max) {
    const cap=max||1, full=value>=cap;
    meter.style.setProperty('--energy',Math.min(100,100*value/cap)+'%');
    meter.classList.toggle('is-full',full);
    meter.lastChild.textContent=(full?'终结就绪　':'能量 ')+value+'/'+cap;
  }
  function hpBar(unit) {
    const track = el('span','bs-hpbar');
    const fill = el('i');
    fill.style.width = Math.max(0, Math.min(100, 100*unit.hp/unit.maxHp))+'%';
    track.append(fill);
    return track;
  }

  function skillSummary(unit, index) {
    const s = unit.strength;
    const cone = unit.cone || 0, mainHit = s + Number(cone > 0);
    if(index===0) return '攻击最近敌人，造成 '+(2+cone)+' 点伤害。全队增加 1 点战技点，本人恢复 '+(Station.energyRules.basic+(unit.curio==='博士之袍'?Station.energyRules.robe:0))+' 点能量。';
    const descriptions = {
      '三月七':['给最近的另一名友方 '+(s+(unit.ring||0))+' 点盾，也可保护救援舱。独自留在盘上时，为自己加 '+s+' 点盾。','周围 4.1 内每名敌人受 3。最近的幸存者冻结，首领改为迟缓。'],
      '丹恒':['最近敌人受 '+mainHit+'。距离不超过 3.6 时使其迟缓。','最远敌人受 6，目标已经迟缓时伤害提高至 8。'],
      '黑塔':['周围 4.1 内各敌受 '+s+'，每名命中前半血及以上的敌人额外受 2。'+(cone?'最近目标另受 1。':''),'周围 4.1 内各敌受 5。'],
      '艾丝妲':['最近敌人受 '+mainHit+'，再在距离 4 以内弹射最多两次，每跳 1。','周围 5.8 内友方骰的下次行动剩余等待缩短 30%。'],
      '娜塔莎':['最近伤员即时恢复 '+s+'。角色骰还会在后两次正常行动开始时各回 1。','周围 5.8 内受伤的友方各恢复 '+(s+3)+'，救援舱也能受疗。'],
      '开拓者':['在 5.2 内打最近敌人 '+mainHit+'，目标周围 2.7 内其他敌人各受 2。','在 7.5 内打最近敌人 '+(s+4)+'，目标周围 3.8 内其他敌人各受 4。']
    };
    return descriptions[unit.name]?.[index-1] || '';
  }

  class BattleSound {
    constructor(settings) {
      this.settings=settings;this.ctx=null;this.voices=[];this.paused=false;this.lastHit=-2;
      this.speed=1;this.lead=null;this.dialogue=null;
    }
    enable() {
      if(this.paused) return;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if(!Audio) return;
      try {
        if(!this.ctx){
          this.ctx=new Audio();
          this.mix=this.ctx.createGain(); this.mix.gain.value=0;this.mix.connect(this.ctx.destination);
          this.bed=this.ctx.createGain();this.bed.gain.value=0;this.bed.connect(this.mix);
          this.effects=this.ctx.createGain(); this.effects.connect(this.mix);
          this.castBus=this.ctx.createGain();this.castBus.connect(this.mix);
          this.voiceBus=this.ctx.createGain();this.voiceBus.connect(this.mix);
          for(const pitch of [98,147.2]){
            const osc=this.ctx.createOscillator(); osc.type='sine'; osc.frequency.value=pitch; osc.connect(this.bed); osc.start(); this.voices.push(osc);
          }
          this.apply();
        }
        if(this.ctx.state==='suspended') this.ctx.resume().catch(()=>{});
      } catch { /* Audio may be unavailable on a muted device. */ }
    }
    apply() {
      if(!this.ctx) return;
      const t=this.ctx.currentTime;
      this.mix.gain.setTargetAtTime(this.settings.muted||this.paused?0:this.settings.master/100,t,.025);
      this.bed.gain.setTargetAtTime(.016*this.settings.music/100,t,.08);
      const level=this.settings.sfx/100, fade=this.dialogue ? .025 : .11;
      this.effects.gain.setTargetAtTime((this.dialogue ? .09 : .15)*level,t,fade);
      this.castBus.gain.setTargetAtTime((this.dialogue ? .31 : .82)*level,t,fade);
      this.voiceBus.gain.setTargetAtTime(.94*level,t,.02);
    }
    setPaused(paused) {
      if(this.paused===paused)return;
      this.paused=paused;this.apply();
      // Freeze the sample read heads (including impact tails) with the board.
      if(this.ctx)(paused?this.ctx.suspend():this.ctx.resume()).catch(()=>{});
    }
    async prepare(heroes) {
      if(!this.ctx||!heroes.length)return;
      await Promise.allSettled([Station.castAudio?.prepare(this.ctx,heroes),
        Station.battleVoices?.prepare(this.ctx,heroes)]);
    }
    dialoguePlaying() {
      return !!this.dialogue&&this.ctx?.state==='running'&&!this.settings.muted&&
        this.settings.master>0&&this.settings.sfx>0;
    }
    speak(buffer,phase,delay=0) {
      const ctx=this.ctx,previous=this.dialogue;
      if(!ctx||!buffer||this.paused||this.settings.muted||!this.settings.master||!this.settings.sfx)return;
      if(previous){
        previous.gain.gain.setTargetAtTime(0,ctx.currentTime,.006);
        previous.source.stop(ctx.currentTime+.027);
        this.dialogue=null;
      }
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;
      source.connect(gain);gain.connect(this.voiceBus);
      source.onended=()=>{
        source.disconnect();gain.disconnect();
        if(this.dialogue?.source===source){this.dialogue=null;this.apply()}
      };
      this.dialogue={source,gain,phase};this.apply();
      const at=ctx.currentTime+Math.max(delay,previous ? .024 : 0);
      source.start(at);
    }
    castVoice(hero,tier) {
      if(!this.ctx||this.paused||this.settings.muted||!this.settings.master||!this.settings.sfx)return;
      const phase=({普:'basic',技:'skill',终:'release'})[tier];
      if(phase)this.speak(Station.battleVoices?.get(this.ctx,hero,phase),phase);
    }
    timeVoicedCutin(cut) {
      const speech=cut.speech;
      speech.rate=this.speed;
      speech.began=this.ctx.currentTime-cut.spent/(1000*this.speed);
      speech.contactAt=speech.began+(cut.length+speech.impact)/(1000*this.speed);
    }
    updateUltimate(cut,hero,impact,reduced,closing) {
      const bank=Station.battleVoices,ctx=this.ctx;
      if(!cut.speech){
        const release=ctx&&bank?.get(ctx,hero,'release');
        if(!release){cut.speech={released:true};return}
        const accent=bank.accent?.(hero)??release.duration*.8;
        cut.speech={release,accent,impact};
        if(!reduced&&ctx.state==='running'){
          cut.speech.clock=()=>ctx.state==='running' ? ctx.currentTime : null;
          this.timeVoicedCutin(cut);
        }
      }
      const speech=cut.speech;
      if(speech.released)return;
      // Cue just the attack. A long phrase can start inside the fixed portrait;
      // a short attack cry can begin in the swing. Neither extends the cut-in.
      const untilHit=((closing?0:Math.max(0,cut.length-cut.spent))+impact)/(1000*this.speed);
      if(closing||(!reduced&&untilHit<=speech.accent)){
        speech.released=true;
        const delay=cut.skipped?0:Math.max(0,untilHit-speech.accent);
        this.speak(speech.release,'release',delay);
      }
    }
    stopLead(phase) {
      const voice=this.lead;
      if(!voice||(phase&&voice.phase!==phase))return;
      this.lead=null;
      const t=this.ctx.currentTime;
      voice.gain.gain.cancelScheduledValues(t);
      voice.gain.gain.setTargetAtTime(0,t,.006);
      voice.source.stop(t+.03);
    }
    sample(hero,tier,phase,seconds=0,elapsed=0) {
      const ctx=this.ctx,buffer=ctx&&Station.castAudio?.get(ctx,hero,tier,phase);
      if(!buffer||this.paused)return false;
      const isLead=phase==='windup'||phase==='intro';
      if(isLead)this.stopLead();
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;
      // At high replay speeds use the attack end of the wind-up. Keep the
      // weight and pitch of the impact while it still lands on the board frame.
      const rate=phase==='windup'?Math.min(1.55,this.speed*buffer.duration/seconds):
        phase==='intro'?Math.min(1.4,this.speed):Math.min(1.22,this.speed**.16);
      const offset=phase==='windup'?Math.max(0,buffer.duration-(seconds-elapsed)*rate/this.speed):0;
      source.playbackRate.value=rate;
      source.connect(gain);gain.connect(this.castBus);
      if(offset>0){
        gain.gain.setValueAtTime(0,ctx.currentTime);
        gain.gain.linearRampToValueAtTime(1,ctx.currentTime+.006);
      }
      const voice={source,gain,phase,hero,tier,seconds};
      source.onended=()=>{
        source.disconnect();gain.disconnect();if(this.lead===voice)this.lead=null;
      };
      source.start(0,Math.min(offset,buffer.duration));
      if(isLead)this.lead=voice;
      return true;
    }
    setSpeed(rate,motion,cut) {
      if(rate===this.speed)return;
      this.speed=rate;
      if(cut?.speech?.clock&&!cut.skipped)this.timeVoicedCutin(cut);
      if(this.lead?.phase==='intro')this.lead.source.playbackRate.value=Math.min(1.4,rate);
      if(this.lead?.phase==='windup'&&motion){
        // Speed is changed from the pause dialog. Re-cue the remaining stroke
        // on resume against its exact motion time, without replaying its start.
        const {hero,tier,seconds}=this.lead;
        this.stopLead();
        if(motion.spent<motion.clip.impact)this.sample(hero,tier,'windup',seconds,motion.spent/1000);
      }
    }
    windup(hero,tier,clip,rate) {
      this.speed=rate;
      if(clip.impact>0)this.sample(hero,tier,'windup',clip.impact/1000);
    }
    tone(freq, end, length, delay=0, gain=1, wave='sine') {
      if(!this.ctx || this.paused || this.settings.muted) return;
      const t=this.ctx.currentTime+delay, oscillator=this.ctx.createOscillator(), envelope=this.ctx.createGain();
      oscillator.type=wave; oscillator.frequency.setValueAtTime(freq,t);
      oscillator.frequency.exponentialRampToValueAtTime(end,t+length);
      envelope.gain.setValueAtTime(.001,t); envelope.gain.exponentialRampToValueAtTime(gain,t+.007);
      envelope.gain.exponentialRampToValueAtTime(.001,t+length);
      oscillator.connect(envelope); envelope.connect(this.effects);
      oscillator.onended=()=>{oscillator.disconnect(); envelope.disconnect()};
      oscillator.start(t); oscillator.stop(t+length+.015);
    }
    cue(kind) {
      if(!this.ctx) return;
      switch(kind){
        case 'lift': this.tone(180,330,.12,0,.4); break;
        case 'release': this.tone(260,95,.10,0,.65,'triangle'); break;
        case 'hit': if(this.ctx.currentTime-this.lastHit>.095){this.lastHit=this.ctx.currentTime;this.tone(130,56,.065,0,.6,'triangle')}break;
        case 'heal': this.tone(433,630,.17,0,.4); break;
        case 'charge': this.tone(373,585,.18,0,.5); break;
        case 'clock': this.tone(320,400,.09,0,.5);this.tone(410,480,.13,.1,.4);break;
        case 'danger': this.tone(226,190,.1,0,.45,'triangle');this.tone(226,186,.13,.15,.4,'triangle');break;
        case 'win': this.tone(392,405,.19);this.tone(493,523,.20,.14);this.tone(587,659,.35,.28);break;
        case 'loss': this.tone(277,235,.23);this.tone(207,174,.36,.18);break;
      }
    }
    cast(hero,tier,opening=false){
      const theme=CAST_THEME[hero];if(!theme)return;
      const pitch=theme[5],wave=theme[6],notes=theme[7];
      if(opening){
        notes.forEach((r,i)=>this.tone(pitch*r*.60,pitch*r*.77,.25,i*.075,.25,wave));
      }else if(tier==='终'){
        this.tone(pitch*.28,pitch*.145,.29,0,.49,'triangle');
        notes.slice(1).forEach((r,i)=>this.tone(pitch*r,pitch*r*.82,.19+i*.04,i*.044,.25,wave));
      }else{
        this.tone(pitch*.63,pitch*(tier==='技'?1.15:.85),tier==='技'?.17:.09,0,.34,wave);
        if(tier==='技')this.tone(pitch*1.35,pitch*.92,.13,.075,.23,'sine');
      }
    }
    castImpact(event){
      if(!event.hero||!event.tier)return;
      const bounce=event.castName==='流星群落';
      if(event.impactIndex&&!bounce)return;
      // Dan Heng's collision talent has its own cue and no cast animation.
      if(event.castName==='破敌锋芒'){this.cast(event.hero,event.tier);return}
      this.stopLead('windup');
      const phase=bounce&&event.impactIndex?'bounce'+event.impactIndex:'impact';
      if(this.sample(event.hero,event.tier,phase))return;
      if(!event.modelImpact){
        this.cast(event.hero,event.tier);
        return;
      }
      if(!this.ctx||this.paused||this.settings.muted)return;
      this.tone(124,48,.16,0,.55,'sine');
      this.tone(237,108,.075,.008,.16,'triangle');
      const ctx=this.ctx,t=ctx.currentTime,duration=.145;
      if(!this.windBuffer){
        this.windBuffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*duration),ctx.sampleRate);
        const samples=this.windBuffer.getChannelData(0);
        for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
      }
      const gust=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),envelope=ctx.createGain();
      gust.buffer=this.windBuffer;filter.type='bandpass';filter.Q.value=.85;
      filter.frequency.setValueAtTime(3100,t);
      filter.frequency.exponentialRampToValueAtTime(780,t+duration);
      envelope.gain.setValueAtTime(.001,t);
      envelope.gain.exponentialRampToValueAtTime(.42,t+.013);
      envelope.gain.exponentialRampToValueAtTime(.001,t+duration);
      gust.connect(filter);filter.connect(envelope);envelope.connect(this.effects);
      gust.onended=()=>{gust.disconnect();filter.disconnect();envelope.disconnect()};
      gust.start(t);
    }
    close(){this.stopLead();if(this.dialogue){this.dialogue.source.stop();this.dialogue=null}this.voices.forEach(v=>{try{v.stop()}catch{}}); if(this.ctx)this.ctx.close().catch(()=>{}); this.ctx=null}
  }

  class BattleScreen {
    constructor(container, options, hooks) {
      this.host=container;
      if(!options.engine){
        const settings=options.settings||{};
        options={...options,engine:new Station.Engine({...options,recordFrames:true}),title:options.cardLabel,
          boardIndex:(options.index||1)-1,boardCount:options.total,seenTips:Object.keys(settings.seen||{}),
          onFinish:hooks?.finish,onOutcome:hooks?.settle,onSettings:hooks?.settings,onTip:hooks?.tutorialSeen,
          onExit:action=>hooks?.[{abandon:'abandon',retry:'retry',title:'leave',practice:'practice',journey:'journey'}[action]]?.()};
      }
      this.engine=options.engine; this.options=options;
      this.settings={...DEFAULT_SETTINGS,...options.settings};
      this.seen=new Set(options.seenTips??Object.keys(this.settings.seen||{}).filter(k=>this.settings.seen[k]));
      this.playbackSpeed=1;
      this.sound=new BattleSound(this.settings);
      this.abort=new AbortController(); this.destroyed=false; this.busy=false;
      this.pendingShot=null; this.hintVisible=false; this.selectedId=null; this.eventHistory=[];
      this.outcome=null; this.phase='ready'; this.playTimer=null; this.dialog=null;
      this.auto=false;this.autoTimer=null;
      this.renderShell();
      this.arena=new Station.Arena(this.nodes.canvas,{
        onShot:shot=>this.throwShot(shot),
        onAim:shot=>this.aiming(shot),
        onLift:()=>this.lift(),
        onInspect:(id,detail)=>this.inspectFromBoard(id,detail)
      });
      this.arena.setState(this.engine,{canAim:true});
      this.wireGlobal();
      this.refresh();
      const type=this.mode();
      if(this.showTip('first-throw','按住想砸的地方，向后拉，再松手。',this.engine.layout?.prompt||'试着把当前角色投在队友身旁。')) return;
      if(['车','舱','站'].includes(type)) this.showTip('goal-'+type, this.engine.goal().title, GOAL_RULES[type]);
    }
    mode(){return this.engine.boardId[0]}
    get units(){return this.engine.units}
    find(id){return this.units.find(u=>u.id===id)}
    get active(){return this.engine.active}
    node(role){return this.root.querySelector('[data-b="'+role+'"]')}

    renderShell() {
      this.root=el('section','bs-root'); this.root.dataset.page='battle';
      this.root.innerHTML=`
        <header class="bs-head">
          <div class="bs-heading"><div data-b="breadcrumb" class="bs-kicker"></div><h1 data-b="title"></h1></div>
          <div class="bs-head-tools"><button type="button" data-b="auto" aria-pressed="false">自动战斗</button><button type="button" data-b="sound"></button><button type="button" data-b="pause" aria-label="暂停战斗">Ⅱ <span>暂停</span></button></div>
        </header>
        <div class="bs-layout">
          <div class="bs-playfield">
            <div class="bs-order"><button data-b="sequence" type="button" class="bs-order-label" title="展开行动顺序">行动顺序 <b>›</b></button><div data-b="queue" class="bs-queue"></div></div>
            <div class="bs-table">
              <canvas data-b="canvas" tabindex="0" aria-label="战术棋盘。按住落点，向后回拉后释放。键盘可用方向键和 Enter。"></canvas>
              <div data-b="notice" class="bs-notice" role="status" hidden></div>
              <div data-b="readout" class="bs-readout" hidden></div>
              <div data-b="tooltip" class="bs-board-tooltip" hidden></div>
            </div>
            <div class="bs-controls"><span data-b="inputline"></span><button type="button" data-b="help" title="操作与规则">操作说明</button></div>
            <div class="bs-party" data-b="party" aria-label="出战队伍"></div>
          </div>
          <aside class="bs-command">
            <button type="button" data-b="objective" class="bs-objective"></button>
            <section class="bs-active" data-b="active"></section>
            <div class="bs-action-pair"><button type="button" data-b="assist" class="bs-assist">辅助投一掷 <b>↗</b></button><button type="button" data-b="hint" class="bs-hint">查看建议</button></div>
            <div data-b="tip" class="bs-tip" role="status" hidden></div>
            <section class="bs-log-preview"><div class="bs-section-cap"><strong>战况</strong><button type="button" data-b="log">战报与敌情 ›</button></div><div data-b="latest" aria-live="polite"></div></section>
          </aside>
        </div>
        <div data-b="cinema" class="bs-cinema" hidden></div>
        <div data-b="modalwrap" class="bs-modal-wrap" hidden></div>`;
      this.host.replaceChildren(this.root);
      this.nodes={};
      this.root.querySelectorAll('[data-b]').forEach(e=>this.nodes[e.dataset.b]=e);
      this.nodes.title.textContent=this.options.title||this.engine.layout?.title||'镜像对抗';
      this.nodes.breadcrumb.textContent=(this.options.practice?'单场练习':'委托战斗')+'　/　第 '+((this.options.boardIndex||0)+1)+' / '+(this.options.boardCount||1)+' 盘　·　难度 '+(this.engine.difficulty||1)+(this.engine.curveVersion===1?' · 旧版曲线':'');
      const actions={pause:()=>this.openPause(),auto:()=>this.setAuto(!this.auto),sound:()=>this.updateSettings({muted:!this.settings.muted}),
        help:()=>this.openHelp(),objective:()=>this.openGoal(),sequence:()=>this.openSequence(),
        assist:()=>this.requestPlan('assist'),hint:()=>this.toggleHint(),log:()=>this.openJournal()};
      for(const [name,action] of Object.entries(actions)) this.nodes[name].addEventListener('click',action);
      this.applySettings();
    }
    wireGlobal(){
      const signal=this.abort.signal;
      const audio=()=>this.sound.enable();
      this.root.addEventListener('pointerdown',audio,{signal,capture:true});
      this.root.addEventListener('keydown',audio,{signal,capture:true});
      document.addEventListener('keydown',e=>{
        if(this.destroyed||e.defaultPrevented)return;
        if(!this.dialog&&!this.nodes.cinema.hidden&&['Enter',' '].includes(e.key)&&!this.nodes.cinema.contains(document.activeElement)){
          e.preventDefault();this.arena.skipCutin();return;
        }
        if(!this.dialog&&!this.nodes.cinema.hidden&&e.key==='Tab'){
          const buttons=[...this.nodes.cinema.querySelectorAll('button')];
          const current=buttons.indexOf(document.activeElement),step=e.shiftKey?-1:1;
          e.preventDefault();buttons[(current+step+buttons.length)%buttons.length]?.focus({preventScroll:true});return;
        }
        if(this.dialog && e.key==='Tab'){
          const nodes=[...this.nodes.modalwrap.querySelectorAll('button:not(:disabled),input,select,[tabindex="0"]')];
          const first=nodes[0],last=nodes[nodes.length-1];
          if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}
          if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
        }
        if(e.key==='Escape'){
          e.preventDefault();
          if(this.dialog)this.closeDialog();
          else if(this.hintVisible)this.toggleHint();
          else this.openPause();
        }
      },{signal});
      const suspend=()=>{if(!this.destroyed&&!this.dialog&&(!this.outcome||this.busy))this.openPause(true)};
      document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()},{signal});
      window.addEventListener('blur',suspend,{signal});
    }
    applySettings(){
      this.root.style.setProperty('--bs-scale', Number(this.settings.fontScale||100)/100);
      this.root.classList.toggle('bs-reduced',!!this.settings.reducedMotion);
      this.nodes.sound.textContent=this.settings.muted?'声音关':'声音开';
      this.nodes.sound.setAttribute('aria-label',this.settings.muted?'开启声音':'静音');
      this.nodes.sound.setAttribute('aria-pressed',String(!this.settings.muted));
      this.sound.apply();
    }
    updateSettings(patch){
      Object.assign(this.settings,patch); this.applySettings();
      this.options.onSettings?.(patch);
      if(patch.muted===false)this.sound.enable();
      if(patch.tutorial===false)this.nodes.tip.hidden=true;
    }
    seenTip(key){return this.seen.has(key)}
    showTip(key,title,body){
      if(!this.settings.tutorial||this.seenTip(key))return false;
      this.seen.add(key);
      this.options.onTip?.(key);
      const box=this.nodes.tip;
      box.replaceChildren(el('strong','',title),el('span','',body),button('知道了',()=>{box.hidden=true},'bs-tip-close'));
      box.hidden=false;return true;
    }
    refresh(){
      if(this.destroyed)return;
      const engine=this.engine, goal=engine.goal(), active=this.active;
      this.nodes.objective.replaceChildren(el('span','bs-kicker','本盘目标　›'),el('strong','',goal.title),el('span','bs-goal-text',goal.text));
      if(goal.detail)this.nodes.objective.append(el('small','',goal.detail));
      this.nodes.queue.replaceChildren();
      const queue=engine.queue().slice(0,6);
      queue.forEach((item,index)=>{
        const unit=this.find(item.id);
        const cell=button('',()=>{if(unit)this.openUnit(unit);else this.openGoal()},'bs-queue-item');
        cell.classList.toggle('is-enemy',item.side===1);
        cell.classList.toggle('is-first',index===0);
        cell.title=item.name+'　行动值 '+number(item.next);
        cell.setAttribute('aria-label',cell.title);
        if(unit && (unit.kind==='die'||unit.kind==='enemy'))cell.append(picture(unit.kind==='die'?'avatar':'enemy',unit.name));
        else cell.append(el('b','',item.name.includes('援')?'＋':'◈'));
        cell.append(el('small','',number(item.next)));
        this.nodes.queue.append(cell);
      });
      const turn=this.nodes.active; turn.replaceChildren();
      if(active){
        const head=el('div','bs-turn-id');
        const portrait=button('',()=>this.openUnit(active),'bs-turn-avatar');portrait.setAttribute('aria-label','查看'+active.name+'详情');
        const splash=document.createElement('picture'),source=document.createElement('source');
        source.media='(min-width: 741px)';source.srcset=art('portrait',active.name);
        splash.append(source,picture('avatar',active.name));portrait.append(splash);
        const txt=el('div');txt.append(el('span','bs-kicker','当前行动'),el('h2','',active.name));
        const resources=el('div','bs-turn-res');resources.append(energyMeter(active));
        txt.append(resources);head.append(portrait,txt);turn.append(head);
        const skills=el('div','bs-skills');
        active.skills.forEach((name,i)=>{
          const skill=button('',()=>this.openUnit(active,i),'bs-skill');
          skill.append(picture('skill',active.name,'',name),el('span','',FACE_LABELS[i]),el('small','',active.faces.filter(v=>v===FACE_TYPES[i]).length+' 面'));
          skill.setAttribute('aria-label',FACE_LABELS[i]+' '+name+'，查看效果');skill.title=name;skills.append(skill);
        });
        turn.append(skills);
      }
      const points=el('div','bs-sp');points.append(el('span','','共享战技点'),el('strong','',engine.sp[0]));
      if(this.mode()==='镜')points.append(el('span','','敌方点数'),el('strong','',engine.sp[1]));
      turn.append(points);
      this.nodes.party.replaceChildren(...this.units.filter(u=>u.side===0&&u.kind==='die').map(unit=>{
        const cell=button('',()=>this.openUnit(unit),'bs-member');
        cell.dataset.member=unit.id;cell.classList.toggle('is-active',active?.id===unit.id);cell.classList.toggle('is-out',unit.hp<=0);
        cell.style.setProperty('--member-color',HERO_COLOR[unit.name]||'#99c2bd');
        cell.append(picture('avatar',unit.name));
        const txt=el('span','bs-member-text');txt.append(el('strong','',unit.name),el('small','',unit.hp<=0?'退场':unit.hp+'/'+unit.maxHp+(unit.shield?'　盾 '+unit.shield:'')),hpBar(unit),energyMeter(unit));
        cell.append(txt);return cell;
      }));
      this.nodes.assist.disabled=this.busy||!!engine.result;
      this.nodes.hint.disabled=this.nodes.assist.disabled;
      this.nodes.hint.textContent=this.hintVisible?'收起建议':'查看建议';
      this.nodes.inputline.textContent=active?'轮到'+active.name+'　·　按住落点，反向回拉，松手投掷':'行动结算';
      this.updateLatest();
      this.updateAuto();
    }
    updateAuto(){
      const node=this.nodes.auto;
      node.textContent=this.auto?'停止自动':'自动战斗';node.setAttribute('aria-pressed',String(this.auto));
      node.disabled=!!this.outcome||!Station.Tactician?.plan;
      this.nodes.assist.disabled=this.busy||this.auto||!!this.outcome;
      this.nodes.hint.disabled=this.nodes.assist.disabled;
    }
    setAuto(enabled){
      this.cancelPlan();
      this.auto=!!enabled;clearTimeout(this.autoTimer);
      this.arena.cancel();this.arena.showHint(null);this.hintVisible=false;
      this.updateAuto();
      if(!this.busy&&!this.dialog)this.arena.setState(this.engine,{canAim:!this.auto&&!this.outcome});
      this.scheduleAuto();
    }
    scheduleAuto(){
      clearTimeout(this.autoTimer);
      if(!this.auto||this.busy||this.dialog||this.outcome||this.destroyed)return;
      this.autoTimer=setTimeout(()=>{
        if(!this.auto||this.busy||this.dialog||this.outcome||this.destroyed||document.hidden)return;
        this.requestPlan('auto');
      },this.settings.reducedMotion?70:290/this.playbackSpeed);
    }
    updateLatest(){
      const entries=[];
      for(let i=this.eventHistory.length-1;i>=0 && entries.length<2;i--){
        const event=this.eventHistory[i];
        if(!['lift','turn','throw','face','energy'].includes(event.type))entries.unshift(event);
      }
      this.nodes.latest.replaceChildren();
      if(!entries.length){this.nodes.latest.append(el('p','','全队就位，行动时钟等待第一掷。'));return}
      entries.forEach(entry=>this.nodes.latest.append(el('p','',entry.text)));
    }
    cancelPlan(){
      if(!this.decision)return;
      this.decision=null;
      this.nodes.inputline.textContent='按住落点，反向回拉，松手投掷';
      this.nodes.hint.textContent='查看建议';
    }
    async requestPlan(action){
      if(this.busy||this.dialog||this.outcome||this.destroyed)return;
      if(this.decision){this.decision.action=action;return}
      const job=this.decision={action};
      try{
        let shot=this.plannedShot;
        if(!shot){
          this.nodes.inputline.textContent='正在比较投法与后续行动…';
          const search=Station.Tactician.planSteps(this.engine);
          let next,simulated=0;
          do{
            const deadline=performance.now()+10;
            do{
              next=search.next();
              if(!next.done)simulated++;
            }while(!next.done&&performance.now()<deadline);
            if(!next.done){
              await new Promise(resolve=>setTimeout(resolve,0));
              if(this.decision!==job){search.return();return}
            }
          }while(!next.done);
          this.plannedShot=shot=next.value;
          this.plannedTrials=simulated;
        }
        this.decision=null;
        if(!shot){if(this.auto)this.setAuto(false);return}
        if(job.action==='hint'){
          this.hintVisible=true;this.arena.showHint(shot);
          this.nodes.hint.textContent='收起建议';
          const method=this.plannedTrials?'推演 '+this.plannedTrials+' 次假想投掷':'按盘面直接估分';
          this.nodes.inputline.textContent='建议落点已标在棋盘上 · 力道 '+Math.round(shot.power*100)+'% · '+method;
        }else this.throwShot(shot);
      }catch(error){
        this.cancelPlan();
        if(this.auto)this.setAuto(false);
        this.nodes.notice.hidden=false;this.nodes.notice.textContent='投法推演中断，可手动投掷或重新请求建议。';
        console.error('投法推演中断',error);
      }
    }
    toggleHint(){
      if(this.busy||this.dialog||this.engine.result)return;
      if(!this.hintVisible&&this.decision?.action!=='hint'){this.requestPlan('hint');return}
      this.cancelPlan();this.hintVisible=false;this.arena.showHint(null);
      this.nodes.hint.textContent='查看建议';this.nodes.inputline.textContent='按住落点，反向回拉，松手投掷';
    }
    aiming(shot){
      if(this.destroyed)return;
      this.nodes.readout.hidden=!shot;
      if(!shot && this.hintVisible && !this.arena?.hint){
        this.hintVisible=false;this.nodes.hint.textContent='查看建议';
        this.nodes.inputline.textContent='按住落点，反向回拉，松手投掷';
      }
      if(shot){
        this.cancelPlan();
        this.nodes.readout.textContent='力道 '+Math.round(shot.power*100)+'%　／　散布 ±'+Math.round(30*shot.power)+'°';
        this.nodes.tooltip.hidden=true;
        if(this.hintVisible){this.hintVisible=false;this.arena.showHint(null);this.nodes.hint.textContent='查看建议'}
      }
    }
    async lift(){
      if(this.destroyed||this.busy||this.dialog||!this.active||this.active.held)return;
      this.sound.cue('lift');
      await this.perform('lift',()=>this.engine.lift());
    }
    async throwShot(shot) {
      if(!shot||this.destroyed||this.dialog||this.outcome)return;
      if(this.busy){if(this.phase==='lift')this.pendingShot=shot;return}
      this.sound.enable();this.sound.cue('release');
      this.nodes.tip.hidden=true;
      await this.perform('shot',()=>this.engine.shot(shot));
    }
    async perform(phase,advance){
      this.cancelPlan();this.plannedShot=null;
      this.busy=true;this.phase=phase;this.nodes.assist.disabled=true;this.nodes.hint.disabled=true;
      this.nodes.notice.hidden=true;this.nodes.tooltip.hidden=true;this.nodes.readout.hidden=true;
      this.hintVisible=false;this.arena.showHint(null);
      this.arena.setState(this.engine,{canAim:false});
      let playback;
      try{playback=advance()}catch(error){
        this.busy=false;this.phase='ready';this.pendingShot=null;
        console.error('投掷结算中断',error);
        this.setAuto(false);this.arena.setState(this.engine,{canAim:true});this.refresh();
        this.nodes.notice.textContent='本次投掷中断，已恢复盘面，请重新出手。';this.nodes.notice.hidden=false;
        return;
      }
      if(this.engine.result&&!this.outcome){
        this.outcome=this.engine.result;this.auto=false;this.updateAuto();
        this.options.onOutcome?.(this.outcome);
      }
      if(this.destroyed)return;
      const events=playback?.events||[];
      this.cutinArt=new Map();
      for(const event of events){
        if(event.type!=='skill'||event.category!=='终'||this.cutinArt.has(event.actor))continue;
        const actor=this.find(event.actor);
        if(actor)this.cutinArt.set(event.actor,picture('portrait',actor.name,actor.name));
      }
      const throwId=this.engine.throwCount;
      let cursor=0;
      const showEvent=event=>{cursor++;this.feedback(event,throwId)};
      this.nodes.inputline.textContent=phase==='lift'?'提起当前骰，等待落点':'骰子已出手，棋盘正在结算';
      try{
        if(playback?.frames?.length){
          const heroes=[...new Set(events.filter(e=>e.type==='skill').map(e=>this.find(e.actor)?.name).filter(Boolean))];
          const preparing=[this.sound.prepare(heroes)];
          if(!this.settings.reducedMotion && Station.loadCastMotions){
            const pack=this.arena.castMotions ||= {};
            preparing.push(...heroes.filter(name=>!pack[name]).map(async name=>{
              try{Object.assign(pack,await Station.loadCastMotions([name]))}
              catch(error){console.warn(name+'模型演出加载失败，使用基础演出',error)}
            }));
          }
          await Promise.all(preparing);
          if(this.destroyed)return;
          this.sound.setSpeed(this.playbackSpeed);
          const speed=()=>this.settings.reducedMotion?Math.max(12,playback.duration/.14):this.playbackSpeed;
          await this.arena.play(playback.frames,{speed,events,finalState:this.engine,
            presentationSpeed:()=>this.playbackSpeed,reducedMotion:this.settings.reducedMotion,
            onCastVoice:(hero,tier)=>this.sound.castVoice(hero,tier),
            onMotionStart:(...args)=>this.sound.windup(...args),
            dialoguePlaying:()=>this.sound.dialoguePlaying(),
            waitForDialogueEnd:!!this.outcome,
            onEvent:showEvent,onCutin:(event,progress)=>this.cutin(event,progress)});
        }
      } finally {
        if(!this.destroyed){
          while(cursor<events.length)showEvent(events[cursor]);
          this.busy=false;this.phase='ready';
          this.arena.setState(this.engine,{canAim:!this.outcome&&!this.dialog&&!this.auto});
          this.refresh();
          if(this.outcome){this.finishAfterPlayback();return}
          if(phase==='shot')this.contextTip(events);
          if(this.pendingShot && !this.dialog){const pending=this.pendingShot;this.pendingShot=null;this.throwShot(pending)}
          else this.scheduleAuto();
        }
      }
    }
    cutin(event,progress=0){
      const layer=this.nodes.cinema;
      const cut=this.arena.playback?.cutin;
      if(cut&&!cut.speech?.released){
        const hero=this.find(cut.event.actor)?.name;
        const windup=this.settings.reducedMotion?0:this.arena.castMotions?.[hero]?.终?.impact||0;
        this.sound.updateUltimate(cut,hero,windup,this.settings.reducedMotion,!event);
      }
      if(!event){
        this.sound.stopLead('intro');
        const hadFocus=layer.contains(document.activeElement);
        layer.hidden=true;layer.replaceChildren();
        if(hadFocus&&this.cinemaFocus?.isConnected)this.cinemaFocus.focus({preventScroll:true});
        return;
      }
      if(progress===0){
        const actor=this.find(event.actor),theme=CAST_THEME[actor?.name];
        if(!theme)return;
        this.cinemaFocus=document.activeElement;
        layer.hidden=false;layer.dataset.hero=actor.name;layer.dataset.caster=actor.id;layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');
        layer.setAttribute('aria-label',actor.name+' · '+event.name);
        for(const [i,key] of ['--shine','--accent','--deep'].entries())layer.style.setProperty(key,theme[i]);
        const rays=el('div','bs-cinema-orbit'), sigil=picture('skill',actor.name,'',event.name);
        sigil.classList.add('bs-cinema-sigil');
        const portrait=this.cutinArt?.get(event.actor)||picture('portrait',actor.name,actor.name);portrait.classList.add('bs-cinema-art');
        const text=el('div','bs-cinema-copy'),meta=el('div','bs-cinema-path');
        meta.append(el('b','','终结技'),el('span','',(actor.side?'敌方　':'')+theme[3]+'　／　'+theme[4]));
        text.append(meta,el('h2','',event.name),el('p','',actor.name));
        const tools=el('div','bs-cinema-tools');
        if(this.auto)tools.append(button('停止自动',e=>{this.setAuto(false);e.currentTarget.remove()}));
        tools.append(button('暂停',()=>this.openPause()),button('跳过演出　›',()=>this.arena.skipCutin(),'bs-cinema-skip'));
        layer.replaceChildren(rays,sigil,portrait,text,tools);
        if(!this.sound.sample(actor.name,'终','intro'))this.sound.cast(actor.name,'终',true);
      }
      const still=this.settings.reducedMotion,entry=still?1:Math.min(1,progress/.18),leave=still?1:Math.min(1,(1-progress)/.18);
      layer.style.setProperty('--vis',still?1:Math.min(.40+.60*entry,leave));
      layer.style.setProperty('--slide',still?'0px':((entry-1)*-60+(1-leave)*-24)+'px');
      layer.style.setProperty('--growth',still?1:1+.055*progress);
      layer.style.setProperty('--orbit',still?'0deg':(-7+progress*14)+'deg');
    }
    feedback(event,throwId){
      if(this.destroyed||!event?.text)return;
      this.eventHistory.push({...event,throwId});
      if(event.type==='energy'){
        this.root.querySelectorAll('[data-energy-id="'+event.target+'"]').forEach(m=>writeEnergy(m,event.energyAfter,event.maxEnergy));
      }
      this.sound.castImpact(event);
      const cue=event.hero?null:({
        hit:'hit',contact:'hit',heal:'heal',shield:'heal',charge:'charge',
        objective:'clock',fire:'danger',enemy:'danger'
      })[event.type];
      if(cue)this.sound.cue(cue);
      if(['face','skill','blocked','miss','charge','objective','defeat','contact','enemy','fire'].includes(event.type)){
        const announcement=this.nodes.notice;
        announcement.replaceChildren();
        const caster=this.find(event.actor);
        if(caster?.kind==='die' && (event.type==='skill'||event.name==='破敌锋芒')) {
          announcement.append(picture('skill',caster.name,'',event.name));
        }
        announcement.append(el('span','',event.text));announcement.hidden=false;
        clearTimeout(this.noticeTimer);
        this.noticeTimer=window.setTimeout(()=>{if(!this.outcome)announcement.hidden=true},1800);
      }
      this.updateLatest();
    }
    contextTip(events){
      const insufficient=events.find(e=>e.text?.includes('战技点不足'));
      if(insufficient && this.showTip('sp-empty','普攻为全队增加 1 点战技点。','撞翻队友也能供点，先停稳的技能先结算。'))return;
      const changed=events.find(e=>e.type==='face' && e.oldFace!==e.face && e.active===false && this.find(e.actor)?.side===0);
      if(changed && this.showTip('friend-flip','队友换了实体面，再出一招。',changed.text))return;
      const slide=events.find(e=>e.type==='slide' && this.find(e.actor)?.side===0);
      if(slide && this.showTip('friend-slide','队友滑开时，留意朝上的面号。',slide.text))return;
      const charge=events.find(e=>e.type==='charge'||e.text?.includes('蓄能'));
      if(charge && this.showTip('charged','终结面可以先蓄能。',charge.text))return;
      const enemy=this.units.find(u=>u.side===1&&u.hp>0&&u.kind==='enemy'&&this.engine.intent(u)?.strong);
      if(enemy){const intent=this.engine.intent(enemy);this.showTip('danger','留意 '+enemy.name+' 的强招。',intent.locked?'危险区已经锁在地面。下一掷可以把队友推出去。':'点选敌棋查看预计命中者。')}
    }
    finishAfterPlayback(){
      if(this.finished||this.destroyed)return;
      this.finished=true;this.nodes.notice.hidden=false;
      const left=this.outcome.remaining;
      this.nodes.notice.textContent=this.outcome.reason+'　·　'+this.outcome.throws+' 掷'+(left?'　·　剩余生命 '+left.hp+'/'+left.maxHp+'　·　战技点 '+left.sp:'');
      this.sound.cue(this.outcome.win?'win':'loss');
      this.playTimer=window.setTimeout(()=>{
        if(!this.destroyed)this.options.onFinish?.(this.outcome);
      },this.settings.reducedMotion?30:480);
    }
    inspectFromBoard(id,detail={}){
      if(this.destroyed||this.busy||this.dialog)return;
      const unit=this.find(id);this.nodes.tooltip.hidden=!unit;
      if(!unit)return;
      const intent=unit.kind==='enemy'?this.engine.intent(unit):null;
      this.nodes.tooltip.textContent=unit.name+'　'+unit.hp+'/'+unit.maxHp+(intent?'　'+intent.name+' · '+intent.damage+' 伤害':'');
      if(detail.type==='select'){
        if(detail.ids?.length>1)this.openOverlaps(detail.ids);else this.openUnit(unit);
      }
    }
    openOverlaps(ids){
      const body=el('div','bs-dialog-stack');
      ids.map(id=>this.find(id)).filter(Boolean).forEach(unit=>body.append(button(unit.name+'　'+unit.hp+'/'+unit.maxHp,()=>this.openUnit(unit),'bs-row-button')));
      this.openDialog('选择叠放的棋子',body);
    }
    openUnit(unit,focusSkill){
      if(!unit||this.destroyed)return;
      this.arena.setInspect(unit.id);
      const body=el('div','bs-details');
      const top=el('div','bs-detail-top');
      if(unit.kind==='die'||unit.kind==='enemy')top.append(picture(unit.kind==='die'?'avatar':'enemy',unit.name));
      const stats=el('div');stats.append(el('strong','',unit.side===0?'我方':'敌方'),el('p','','生命 '+unit.hp+'/'+unit.maxHp+'　护盾 '+(unit.shield||0)));
      if(unit.kind==='die')stats.append(el('p','','个人能量 '+unit.energy+'/'+unit.maxEnergy+'　当前面 '+faceMark(unit.face)));
      if(Number.isFinite(unit.next))stats.append(el('small','','下次行动值 '+number(unit.next)));
      top.append(stats);body.append(top);
      const flags=[];
      if(unit.frozen)flags.push('冻结');if(unit.slow)flags.push('迟缓');if(unit.haste)flags.push('加速');
      if(unit.healTicks)flags.push('持续治疗 '+unit.healTicks+' 次');
      if(flags.length)body.append(el('p','bs-badge-line',flags.join('　·　')));
      if(unit.kind==='die'){
        const faces=el('div','bs-face-list');
        unit.faces.forEach((value,i)=>{
          const f=el('span','bs-face-tile'+(i+1===unit.face?' current':''));
          const idx=FACE_TYPES.indexOf(value),s=unit.skills[idx];
          if(s)f.append(picture('skill',unit.name,'',s));
          f.append(el('small','',faceMark(i+1)+' '+value)); faces.append(f);
        });
        body.append(faces);
        unit.skills.forEach((name,i)=>{
          const row=el('section','bs-ability'+(focusSkill===i?' selected':''));
          row.append(picture('skill',unit.name,'',name));
          const info=el('div');info.append(el('strong','',FACE_LABELS[i]+' · '+name),el('p','',skillSummary(unit,i)));row.append(info);body.append(row);
        });
        if(unit.name==='丹恒'){
          const row=el('section','bs-ability');row.append(picture('skill','丹恒','','破敌锋芒'));
          const inf=el('div');inf.append(el('strong','','碰撞技 · 破敌锋芒'),el('p','','每掷首次有效碰到敌方时造成 2 点伤害。'));row.append(inf);body.append(row);
        }
        const gear=[unit.curio, unit.cone?'天倾':null, unit.eye?'莳者的复明义眼':null, unit.ring?'圣骑的沉默誓环':null].filter(Boolean);
        if(gear.length)body.append(el('p','','携带　'+gear.join('　／　')));
      } else if(unit.kind==='enemy'){
        const intent=this.engine.intent(unit);
        if(intent){
          body.append(el('h3','','下一招 · '+intent.name),el('p','','伤害 '+intent.damage+'　范围 '+number(intent.radius)+(intent.angle?'　扇角 '+number(intent.angle)+'°':'')),
            el('p','',intent.locked?'已锁定地面。移出危险区可以避开这次攻击。':'预告随棋盘位置更新，实际到线时判定。'),
            el('p','','预计命中　'+((intent.targets||[]).map(id=>this.find(id)?.name).filter(Boolean).join('、') || '当前无人处于预计命中区')));
        }else body.append(el('p','','当前没有可执行的预告。'));
      }else body.append(el('p','','救援舱可受盾、治疗和推移。生命归零立即失守。'));
      if(unit.hp>0&&!unit.held){
        body.append(button('在棋盘上定位',()=>{
          this.closeDialog();this.arena.setInspect(unit.id);
          this.arena.markEvent?.({id:unit.id,actor:unit.id,x:unit.x,z:unit.z,text:unit.name});
        },'bs-secondary'));
      }
      this.openDialog(unit.name,body);
    }
    openSequence(){
      const body=el('div','bs-dialog-stack');
      body.append(el('p','','当前行动值 '+number(this.engine.time)+'。思考、投掷与播放期间，任务时钟保持在本次行动刻。'));
      this.engine.queue().slice(0,15).forEach(item=>{
        const row=el('div','bs-seq-row');row.append(el('span','',item.name),el('b','',number(item.next)));body.append(row);
      });
      this.openDialog('行动顺序',body);
    }
    openGoal(){
      const goal=this.engine.goal(),body=el('div','bs-dialog-stack');
      body.append(el('p','bs-big-stat',goal.text));
      if(goal.detail)body.append(el('p','',goal.detail));
      body.append(el('p','',GOAL_RULES[this.mode()]||''),el('p','',this.engine.layout?.prompt||''));
      const p=this.engine.challenge;
      if(p)body.append(el('p','','本盘敌方生命 ×'+p.health.toFixed(2)+'　伤害 ×'+p.attack.toFixed(2)+'　行动频率 ×'+p.tempo.toFixed(2)));
      this.openDialog(goal.title,body);
    }
    openJournal(){
      const body=el('div','bs-dialog-stack');
      const enemies=this.units.filter(u=>u.side===1&&u.hp>0);
      body.append(el('h3','','敌情 · '+enemies.length+' 名'));
      const enemyList=el('div','bs-enemy-list');
      enemies.forEach(u=>{const b=button('',()=>this.openUnit(u),'bs-enemy-button');b.append(picture(u.kind==='die'?'avatar':'enemy',u.name),el('span','',u.name+'　'+u.hp+'/'+u.maxHp));enemyList.append(b)});
      body.append(enemyList,el('h3','','战斗记录'));
      if(!this.eventHistory.length)body.append(el('p','','等待第一掷。'));
      let last=null;
      for(const entry of this.eventHistory.slice().reverse()){
        if(entry.throwId!==last){last=entry.throwId;body.append(el('h4','','第 '+last+' 掷'))}
        const line=button(entry.text,()=>{
          this.closeDialog();
          this.arena.markEvent?.(entry);
          this.nodes.notice.textContent=entry.text;this.nodes.notice.hidden=false;
        },'bs-log-row');
        body.append(line);
      }
      this.openDialog('战报与敌情',body);
    }
    openHelp(){
      const body=el('div','bs-dialog-stack');
      for(const [title,text] of [
        ['手势','按住棋子或空地作为落点，反向回拉。拉得越长，力道越大，散布越宽。轻点查看棋子详情。'],
        ['键盘','Tab 移到棋盘，方向键移动准星，Enter 锚定。方向键调整来向，+ / − 调力，Enter 出手，Esc 取消。'],
        ['借队友出招','主动骰停稳会发动朝上的面。被碰的骰从①翻到③，即使同是普攻也会追加。只滑开时，队友移到新位置，仍然保持原来的面号。'],
        ['战技点和能量','普攻供全队 1 点，战技需要 1 点。普攻、战技、受击、击败对手和落到终结面都能回复个人能量。角色能量已满时，再次落到终结面便释放。'],
        ['自动战斗','启用后自动为下一名我方行动者选择落点、方向和力度，直到本盘结束。可以随时关闭或暂停。'],
        ['本盘目标',GOAL_RULES[this.mode()]||'']
      ]){body.append(el('h3','',title),el('p','',text))}
      this.openDialog('操作与规则',body);
    }
    openPause(interrupted=false){
      if(this.destroyed||this.outcome&&!this.busy)return;
      const body=el('div','bs-dialog-stack');
      if(this.outcome){
        body.append(el('p','','本盘结果已保存。'),button('继续结算演出',()=>this.closeDialog(),'bs-primary'));
        this.openDialog('战斗演出已暂停',body);return;
      }
      body.append(el('p','',interrupted?'窗口已离开，棋盘已暂停。':'当前卡已过 '+(this.options.boardIndex||0)+' 盘。离开后可从本盘开局继续。'));
      const controls=el('div','bs-pause-actions');
      controls.append(button('继续战斗',()=>this.closeDialog(),'bs-primary'),button('声音与显示',()=>this.openSettings(),'bs-secondary'),
        button('重试本盘',()=>this.confirmExit('retry'),'bs-secondary'));
      if(this.options.practice){
        controls.append(button('返回委托旅程',()=>this.exit('journey'),'bs-secondary'),button('选择其他练习',()=>this.exit('practice'),'bs-secondary'));
      }else{
        controls.append(button('单场练习',()=>this.exit('practice'),'bs-secondary'),button('放弃委托，返回本批',()=>this.confirmExit('abandon'),'bs-secondary'));
      }
      controls.append(button('返回标题',()=>this.exit('title'),'bs-secondary'));
      body.append(controls);
      this.openDialog('暂停战斗',body);
    }
    openSettings(){
      const body=el('div','bs-dialog-stack');
      const slider=(key,label,min,max,step)=>{
        const row=el('label','bs-slider');
        const value=el('b','',this.settings[key]+'%'),input=el('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=this.settings[key];
        input.setAttribute('aria-label',label);
        input.oninput=()=>{value.textContent=input.value+'%';this.updateSettings({[key]:Number(input.value)})};
        row.append(el('span','',label),input,value);body.append(row);
      };
      slider('master','主音量',0,100,1);slider('music','环境音乐',0,100,1);slider('sfx','战斗音效',0,100,1);slider('fontScale','界面字号',100,150,10);
      for(const [key,label] of [['muted','静音'],['reducedMotion','减少动态效果'],['tutorial','首次操作提示']]){
        const row=el('label','bs-check');const box=el('input');box.type='checkbox';box.checked=this.settings[key];box.onchange=()=>this.updateSettings({[key]:box.checked});
        row.append(box,el('span','',label));body.append(row);
      }
      const speed=el('label','bs-check');const select=el('select');
      [1,2,4].forEach(f=>select.add(new Option(f+'×',f)));
      select.value=this.playbackSpeed;select.onchange=()=>this.playbackSpeed=Number(select.value);
      speed.append(el('span','','本盘回放速度'),select);body.append(speed);
      this.openDialog('声音与显示',body);
    }
    confirmExit(action){
      const body=el('div','bs-dialog-stack');
      const count=this.options.boardIndex||0;
      body.append(el('p','',action==='abandon'?'本卡已过 '+count+' 盘。返回本批后可重新整备、改选委托；再次接取会从第一盘开始。':'本盘将从初始布阵重打，保留此前通过的盘面和队伍成长。'));
      const actions=el('div','bs-pause-actions');actions.append(button(action==='retry'?'重试本盘':'返回本批委托',()=>this.exit(action),'bs-primary'),button('保留当前战斗',()=>this.closeDialog(),'bs-secondary'));body.append(actions);
      this.openDialog(action==='retry'?'重新摆盘':'放弃当前委托',body);
    }
    exit(action){if(this.destroyed)return;this.cancelPlan();this.auto=false;clearTimeout(this.autoTimer);this.options.onExit?.(action)}
    openDialog(title,body){
      if(this.destroyed||this.outcome&&!this.busy)return;
      if(!this.dialog)this.previousFocus=document.activeElement;
      this.cancelPlan();
      clearTimeout(this.autoTimer);
      this.pendingShot=null;this.nodes.tooltip.hidden=true;
      this.arena.setPaused(true);this.sound.setPaused(true);
      const wrap=this.nodes.modalwrap; wrap.hidden=false;
      const panel=el('section','bs-dialog');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',title);
      const header=el('header','bs-dialog-head'),close=button('×',()=>this.closeDialog(),'bs-dialog-close');
      close.setAttribute('aria-label','关闭，返回战斗');header.append(el('h2','',title),close);
      body.classList.add('bs-dialog-body');panel.append(header,body);
      wrap.replaceChildren(panel);
      wrap.onclick=e=>{if(e.target===wrap)this.closeDialog()};
      this.dialog=panel;close.focus({preventScroll:true});
    }
    closeDialog(){
      if(!this.dialog)return;
      this.nodes.modalwrap.hidden=true;this.nodes.modalwrap.replaceChildren();this.dialog=null;
      this.sound.setPaused(false);this.sound.setSpeed(this.playbackSpeed,this.arena.playback?.motion,this.arena.playback?.cutin);
      this.arena.setPaused(false);
      this.arena.setInspect(null);
      if(!this.busy)this.arena.setState(this.engine,{canAim:!this.outcome&&!this.auto});
      this.scheduleAuto();
      if(this.previousFocus?.isConnected)this.previousFocus.focus({preventScroll:true});
    }
    destroy(){
      if(this.destroyed)return;
      this.cancelPlan();
      this.destroyed=true;clearTimeout(this.playTimer);clearTimeout(this.noticeTimer);clearTimeout(this.autoTimer);this.abort.abort();this.sound.close();
      this.arena?.destroy();this.root.remove();
    }
  }
  Station.BattleSound=BattleSound;
  Station.BattleScreen=BattleScreen;
})(globalThis.Station ||= {});
