(() => {
  'use strict';
  const S=globalThis.Station;
  const chapter={
    4:{title:'隔舱门开启',speaker:'丹恒',line:'最后一副担架过门了。',closing:'医疗科员：「去收容舱段。手上的灯快没电了。」',set:'gate'},
    8:{title:'收容中庭已接通',speaker:'医疗科员',line:'我们看见轨道了。',closing:'月台那边能看见我们吗？',set:'ring'},
    11:{title:'支援舱段 · 月台待命',speaker:'三月七',line:'我来回信。',closing:'这次该让那头的人看到灯了。',set:'signal'}
  };
  const finals={
    车:['车辆抵达','调度车越过第四道刻线。接应者转过身，月台舱门已经亮了。','train'],
    站:['双台同步','西站和东站同时亮起。发送键终于接通了月台。','signal'],
    首:['封锁解除','落火标记在月台前消失，科员沿着清出的路快步穿过闸门。','gate'],
    会:['泊位清空','东西泊位依次传来回讯。最后一名守军倒下，驾驶员收到靠站许可。','ring'],
    舱:['救援舱抵达','救援舱靠上接引标线。先传来轮锁扣紧的声音，舱门随即打开。','capsule']
  };
  class TerminalAudio {
    constructor(){this.ctx=null;this.settings=null;this.on=false;this.tone=null;this.bed=null}
    activate(settings){this.settings=settings;if(settings.muted)return;
      try {if(!this.ctx){
        this.ctx=new AudioContext();this.bed=this.ctx.createGain();this.bed.gain.value=0;this.bed.connect(this.ctx.destination);
        for(const hz of [82.41,123.47]){const oscillator=this.ctx.createOscillator();oscillator.frequency.value=hz;oscillator.connect(this.bed);oscillator.start()}
      }if(this.ctx.state==='suspended')this.ctx.resume().catch(()=>{})}catch{}this.volume()
    }
    volume(){if(!this.ctx||!this.settings)return;const p=this.settings;
      this.bed.gain.setTargetAtTime(this.on&&!p.muted&&!document.hidden?p.master*p.music*.000001:0,this.ctx.currentTime,.12)}
    set(active,settings){this.on=active;this.settings=settings;this.volume()}
    chime(final){if(!this.ctx||!this.settings||this.settings.muted)return;
      const t=this.ctx.currentTime;
      for(const [i,hz] of (final?[329.63,440,523.25,659.25]:[329.63,440]).entries()){
        const osc=this.ctx.createOscillator(),gain=this.ctx.createGain(),start=t+i*.18,p=this.settings;
        osc.frequency.value=hz;gain.gain.setValueAtTime(.00001,start);gain.gain.exponentialRampToValueAtTime(Math.max(.00002,p.master*p.sfx*.000009),start+.018);gain.gain.exponentialRampToValueAtTime(.00001,start+.75);
        osc.connect(gain);gain.connect(this.ctx.destination);osc.onended=()=>{gain.disconnect();osc.disconnect()};osc.start(start);osc.stop(start+.8);
      }
    }
  }
  S.terminalAudio=new TerminalAudio();
  document.addEventListener('visibilitychange',()=>S.terminalAudio.volume());
  S.transit=(batch,card,ui)=>{
    const final=batch===12, kind=final&&card.boards.at(-1)[0], f=final&&finals[kind];
    const scene=final?{title:f[0],speaker:'调度台',line:f[1],closing:'医疗科员：「接待中心，这里是月台。人到了。灯给下一班留着。」',set:f[2]}:chapter[batch];
    if(!scene)return;
    const zone=final?'月台':batch===4?'收容舱段':'支援舱段';
    const picture=scene.speaker==='丹恒'||scene.speaker==='三月七'?ui.img('avatar',scene.speaker):ui.img('station','空间站「黑塔」');
    ui.dialog(scene.title,`<div class="transit-film set-${scene.set}" aria-label="${scene.title}"><div class="hangar"></div><div class="platform"></div><div class="tram"></div><div class="station-door"></div><div class="signal-lights"><i></i><i></i><i></i><i></i></div><span>${zone}</span></div><div class="radio-line">${picture}<div><small>${scene.speaker}</small><p>${scene.line}</p></div></div><p class="radio-tail">${scene.closing}</p>${ui.button('close',final?'查看撤离记录　 →':'继续调度　 →','primary')}`);
    document.querySelector('#overlay').dataset.transit='true';S.terminalAudio.chime(final);
  };
})();
