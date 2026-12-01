/* The camera projects the very same quaternion and dimensions used by the
   rigid-body world. All pointer positions are unprojected onto its ground plane. */
(function(root){
  "use strict";
  const S=root.Station || (root.Station={});
  const TAU=2*Math.PI, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const colorOf={"三月七":"#dc99c4","丹恒":"#85d4c1","黑塔":"#c2a3eb","艾丝妲":"#efab94","娜塔莎":"#8ecdb3","开拓者":"#e3bc75"};
  const unitColor=u=>u.side===1?"#ee8f86":colorOf[u.name]||"#8bd0c0";
  const die=u=>u.kind==="die"||u.kind==="hero";
  const impactTypes=new Set(["hit","heal","shield","status"]);
  function scoreEvents(events,units){
    let cast=null;
    return events.map(event=>{
      const e={...event},actor=units.get(e.actor);
      if(e.type==="skill"&&die(actor||{})){
        cast={name:e.name,actor:e.actor,tier:e.category,hero:actor.name,count:0,previous:null,release:e};
        e.ultimate=e.category==="终";
      }else if(["enemy","throw","face","fire","lift","turn","blocked","charge","contact"].includes(e.type)){
        cast=e.type==="contact"&&e.name==="破敌锋芒"&&die(actor||{})?
          {name:e.name,actor:e.actor,tier:"技",hero:actor.name,count:0,previous:null}:null;
      }
      if(cast&&e.actor===cast.actor&&impactTypes.has(e.type)&&(e.type==="status"||e.name===cast.name)){
        e.castName=cast.name;e.tier=cast.tier;e.hero=cast.hero;e.impactIndex=cast.count++;
        if(cast.release){
          const recipient={id:e.target,x:e.x,z:e.z};
          (cast.release.motionTargets ||= []).push({...recipient,type:e.type});
          cast.release.motionTarget ||= recipient;
        }
        if(cast.name==="流星群落"){e.previous=cast.previous;cast.previous=e.target}
      }
      return e;
    });
  }
  const FACE=[
    {n:[0,1,0],u:[1,0,0],v:[0,0,1]},
    {n:[1,0,0],u:[0,0,-1],v:[0,-1,0]},
    {n:[0,0,1],u:[1,0,0],v:[0,-1,0]},
    {n:[0,0,-1],u:[-1,0,0],v:[0,-1,0]},
    {n:[-1,0,0],u:[0,0,1],v:[0,-1,0]},
    {n:[0,-1,0],u:[-1,0,0],v:[0,0,1]}
  ];
  function turn(q,v){
    const [x,y,z,w]=q,[a,b,c]=v;
    const tx=2*(y*c-z*b),ty=2*(z*a-x*c),tz=2*(x*b-y*a);
    return [a+w*tx+y*tz-z*ty,b+w*ty+z*tx-x*tz,c+w*tz+x*ty-y*tx];
  }
  function unitCopy(u){return {...u,q:u.q?[...u.q]:[0,0,0,1],skills:u.skills?.slice(),faces:u.faces?.slice()}}
  function polygon(g,points,fill,stroke,width=1){
    if(!points.length)return;g.beginPath();g.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
    g.closePath();if(fill){g.fillStyle=fill;g.fill()}if(stroke){g.lineWidth=width;g.strokeStyle=stroke;g.stroke()}
  }
  function path(g,points,color,width=1){
    if(!points.length)return;g.beginPath();g.moveTo(...points[0]);for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
    g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }
  function capsule(g,x,y,w,h,r,fill,stroke) {
    g.beginPath();
    if(g.roundRect)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h);
    if(fill){g.fillStyle=fill;g.fill()}if(stroke){g.lineWidth=1;g.strokeStyle=stroke;g.stroke()}
  }
  function imageUrl(kind,name,skill) {
    if(S.art)return S.art(kind,name,skill);
    const base="完整游戏设计/美术/";
    return kind==="skill"?base+"行迹/"+name+"/"+skill+".png":base+({enemy:"敌人",avatar:"头像"}[kind])+"/"+name+".png";
  }
  class Arena {
    constructor(canvas, options={}){
      this.canvas=canvas;this.opts=options;this.g=canvas.getContext("2d");
      this.images=new Map();this.textures=new Map();this.snap=new Map();this.poses=null;
      this.step=null;this.aim=null;this.hint=null;this.keyboard=null;this.inspectId=null;this.hover=null;
      this.hits=[];this.labels=[];this.effects=[];this.sides=15;this.drag=null;this.canAim=false;
      this.playback=null;this.paused=false;this.dead=false;this.raf=0;this.lastPaint=0;this.fxTime=0;
      this.c=Math.cos(.105);this.s=Math.sin(.105);
      this.elev=Math.sin(.90);this.liftScale=Math.cos(.90);
      this.canvas.tabIndex=0;this.canvas.style.touchAction="none";
      this.canvas.setAttribute("role","application");
      this.canvas.setAttribute("aria-label","战场。按住落点反向拖动投掷。方向键选点，回车锚定，方向键调整来向，加减调力度，回车投出，退出键取消。");
      this.abort=new AbortController();const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:this.abort.signal});
      this.observer=new ResizeObserver(()=>{this.resize();this.invalidate()});this.observer.observe(canvas);
      listen(canvas,"pointerdown",e=>this.down(e));listen(canvas,"pointermove",e=>this.move(e));listen(canvas,"pointerup",e=>this.up(e));
      listen(canvas,"pointercancel",()=>this.cancel());listen(canvas,"lostpointercapture",()=>{if(this.drag)this.cancel()});
      listen(canvas,"pointerleave",()=>{if(!this.drag&&this.hover!==null){this.hover=null;this.opts.onInspect?.(null,{type:"hover",ids:[]});this.invalidate()}});
      listen(canvas,"keydown",e=>this.key(e));listen(window,"blur",()=>this.cancel());
      this.resize();
    }
    resize(){
      const rect=this.canvas.getBoundingClientRect();this.w=Math.max(1,rect.width);this.h=Math.max(1,rect.height);
      const dpr=Math.min(2,window.devicePixelRatio||1);
      if(this.canvas.width!==Math.round(this.w*dpr)||this.canvas.height!==Math.round(this.h*dpr)){
        this.canvas.width=Math.round(this.w*dpr);this.canvas.height=Math.round(this.h*dpr);
      }
      this.dpr=dpr;const span=this.sides*(this.c+this.s);
      this.scale=Math.max(.01,Math.min((this.w-18)/(span+1.5),(this.h-18)/(span*this.elev+2.6)))*(this.opts.zoom||1);
      this.cx=this.w/2;this.cy=this.h/2+this.scale*.58;
    }
    proj(x,y,z){return [this.cx+this.scale*(x*this.c-z*this.s),this.cy+this.scale*((x*this.s+z*this.c)*this.elev-y*this.liftScale)]}
    unproj(px,py){
      const a=(px-this.cx)/this.scale,b=(py-this.cy)/(this.scale*this.elev);
      return {x:a*this.c+b*this.s,z:-a*this.s+b*this.c};
    }
    valid(p){return Math.abs(p.x)<=this.sides/2&&Math.abs(p.z)<=this.sides/2}
    screenPoint(e){const r=this.canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
    pick(x,y){
      return this.hits.filter(item=>(x-item.x)**2/(item.rx**2)+(y-item.y)**2/(item.ry**2)<=1).reverse().map(item=>item.id);
    }
    refreshIntents(game){
      this.intents=new Map();
      game.units.filter(u=>u.kind==="enemy"&&u.hp>0).forEach(u=>{
        const intent=game.intent?.(u);if(intent)this.intents.set(u.id,{...intent,targets:[...(intent.targets||[])]});
      });
    }
    setState(game,options={}){
      this.game=game;this.sides=game.side||15;this.layout=game.layout||{};this.mode=game.boardId?.[0]||"";
      this.chapter=game.chapter||0;
      this.progress={...game.progress,points:[...(game.progress?.points||[])]};
      this.fires=(game.fires||[]).map(f=>({...f}));this.active=typeof game.active==="object"?game.active?.id:game.active;
      this.canAim=options.canAim!==false;this.snap=new Map(game.units.map(u=>[u.id,unitCopy(u)]));
      this.refreshIntents(game);this.poses=null;this.resize();this.invalidate();
    }
    setInspect(id){this.inspectId=id??null;this.invalidate()}
    showHint(shot){this.hint=shot&&{...shot};this.invalidate()}
    setPaused(v){this.paused=!!v;if(this.paused)this.cancel();this.invalidate()}
    cancel(){
      if(this.drag&&this.canvas.hasPointerCapture(this.drag.id))this.canvas.releasePointerCapture(this.drag.id);
      this.drag=null;this.aim=null;this.keyboard=null;this.opts.onAim?.(null);this.invalidate();
    }
    down(e){
      if(e.button!==0||this.dead||this.paused||!this.game)return;
      if(!e.isPrimary){this.cancel();return}
      if(this.drag)return;
      this.canvas.focus({preventScroll:true});
      const [px,py]=this.screenPoint(e),ids=this.pick(px,py);let aim=this.unproj(px,py);
      if(ids.length){const u=this.snap.get(ids[0]);if(u)aim={x:u.x,z:u.z}}
      if(!this.valid(aim)&&!ids.length)return;
      this.keyboard=null;this.hint=null;this.drag={id:e.pointerId,px,py,aim,ids,started:false,threshold:e.pointerType==="touch"?10:5};
      this.canvas.setPointerCapture(e.pointerId);e.preventDefault();
    }
    projectedShot(px,py){
      const d=this.drag;const dx=d.px-px,dy=d.py-py;
      const delta=this.unproj(this.cx+dx,this.cy+dy),len=Math.hypot(delta.x,delta.z);
      if(len<1e-6)return null;
      // Available ray length is measured within the viewport, including the area
      // outside the table over which a captured pointer may continue the drag.
      const r=this.canvas.getBoundingClientRect(),screenLen=Math.hypot(dx,dy);
      const sx=-dx/screenLen,sy=-dy/screenLen;
      const x0=r.left+d.px,y0=r.top+d.py;
      const edgeX=sx>0?(window.innerWidth-x0)/sx:sx<0?-x0/sx:Infinity;
      const edgeY=sy>0?(window.innerHeight-y0)/sy:sy<0?-y0/sy:Infinity;
      const reach=Math.min(10,Math.max(.25,Math.min(edgeX,edgeY)*len/screenLen));
      return {x:d.aim.x,z:d.aim.z,dx:delta.x/len,dz:delta.z/len,power:clamp(len/reach,0,1)};
    }
    move(e){
      const [px,py]=this.screenPoint(e),d=this.drag;
      if(!d){
        if(e.pointerType!=="mouse"||this.paused||this.playback)return;
        const ids=this.pick(px,py),id=ids[0]??null;
        if(id!==this.hover){this.hover=id;this.opts.onInspect?.(id,{type:"hover",ids});this.invalidate()}
        return;
      }
      if(e.pointerId!==d.id)return;
      if(Math.hypot(px-d.px,py-d.py)<d.threshold){
        this.aim=null;if(d.started)this.opts.onAim?.(null);this.invalidate();return;
      }
      if(!d.started){
        if(!this.canAim||this.paused)return;
        d.started=true;
        this.hover=null;this.inspectId=null;this.opts.onInspect?.(null,{type:"hover",ids:[]});
        this.opts.onLift?.();
      }
      this.aim=this.projectedShot(px,py);this.opts.onAim?.(this.aim);this.invalidate();
    }
    up(e){
      const d=this.drag;if(!d||e.pointerId!==d.id)return;
      this.move(e);
      const shot=d.started&&this.aim?{...this.aim}:null;
      this.drag=null;this.aim=null;
      if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);
      this.opts.onAim?.(null);
      if(shot&&!this.paused)this.opts.onShot?.(shot);
      else if(!d.started)this.opts.onInspect?.(d.ids[0]??null,{type:"select",ids:d.ids});
      this.invalidate();
    }
    key(e){
      if(e.key==="Escape"&&(this.drag||this.keyboard||this.hint)){e.preventDefault();this.hint=null;this.cancel();return}
      if(!this.canAim||this.paused||this.playback)return;
      const keys=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter","+","-","=","_"];
      if(!keys.includes(e.key))return;e.preventDefault();
      const k=this.keyboard||={x:0,z:0,angle:-Math.PI/2,power:.30,locked:false};
      const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if(e.key==="Enter"){
        if(!k.locked){k.locked=true;this.opts.onLift?.()}
        else {const shot={...this.aim};this.keyboard=null;this.aim=null;this.opts.onAim?.(null);this.opts.onShot?.(shot);this.invalidate();return}
      } else if(dirs[e.key]){
        const [x,z]=dirs[e.key];
        if(k.locked){k.angle+=(x||z)*Math.PI/12}
        else{const limit=this.sides/2-.3;k.x=clamp(k.x+x*.5,-limit,limit);k.z=clamp(k.z+z*.5,-limit,limit)}
      }else{k.power=clamp(k.power+(["+","="].includes(e.key)?.1:-.1),.01,1)}
      this.hint=null;this.aim={x:k.x,z:k.z,dx:Math.cos(k.angle),dz:Math.sin(k.angle),power:k.power};
      this.opts.onAim?.(this.aim);this.invalidate();
    }
    load(url){
      if(!url)return null;
      if(!this.images.has(url)){
        const img=new Image();img.onload=()=>{if(!this.dead){this.textures.clear();this.invalidate()}};img.src=url;this.images.set(url,img);
      }
      const img=this.images.get(url);return img.complete&&img.naturalWidth?img:null;
    }
    invalidate(){
      if(this.raf||this.dead)return;
      this.raf=requestAnimationFrame(t=>{this.raf=0;this.paint(t)});
    }
    markEvent(event){
      if(!event)return;
      this.effects.push({event,start:this.fxTime,duration:920});this.invalidate();
    }
    async play(frames,options={}){
      if(this.dead)return;
      this.stopPlayback();
      this.hint=null;
      if(options.finalState?.units)for(const u of options.finalState.units)if(!this.snap.has(u.id))this.snap.set(u.id,unitCopy(u));
      const events=scoreEvents(options.events||[],this.snap);
      const duration=Math.max(frames?.at(-1)?.t||0,events.at(-1)?.t||0,options.duration||0);
      if(!duration)return;
      await new Promise(resolve=>{
        const now=performance.now();
        this.playback={frames:frames||[],events,idx:0,eventIndex:0,elapsed:0,last:now,resolve,options,duration,cutin:null,hold:0};
        this.invalidate();
      });
    }
    stopPlayback(){
      if(!this.playback)return;
      const old=this.playback;this.playback=null;this.poses=null;if(old.cutin)old.options.onCutin?.(null);old.resolve();
    }
    skipCutin(){if(this.playback?.cutin){this.playback.cutin.skipped=true;this.playback.cutin.spent=this.playback.cutin.length;this.invalidate()}}
    applyEvent(e){
      const actor=this.snap.get(e.actor),target=this.snap.get(e.target);
      if(e.type==="face"&&actor)actor.face=e.face;
      if(e.type==="energy"&&target)target.energy=e.energyAfter;
      if(e.type==="heal"&&target)target.hp=Math.min(target.maxHp,S.combat.round(target.hp+e.amount));
      if(e.type==="shield"&&target)target.shield=e.amount;
      if(e.type==="hit"&&target){
        const blocked=Math.min(target.shield||0,e.amount);
        target.shield=S.combat.round((target.shield||0)-blocked);
        target.hp=Math.max(0,S.combat.round(target.hp-e.amount+blocked));
      }
      if(e.type==="objective"&&this.layout.route){
        const idx=this.layout.route.findIndex(([x,z])=>Math.abs(x-e.x)+Math.abs(z-e.z)<.001);
        if(idx>=0)this.progress.car=idx;
      }
    }
    playbackFrame(now){
      const p=this.playback;if(!p)return;
      const speed=typeof p.options.speed==="function"?p.options.speed():p.options.speed;
      const delta=clamp(now-p.last,0,120);p.last=now;
      if(this.paused)return;
      const rate=p.options.presentationSpeed?.()||1;
      if(p.cutin){
        const cut=p.cutin, speech=cut.speech;
        const audioTime=!cut.skipped?speech?.clock?.():null;
        cut.spent=audioTime!=null?Math.max(cut.spent,(audioTime-speech.began)*1000*rate):cut.spent+delta*rate;
        if(cut.spent<cut.length){p.options.onCutin?.(cut.event,cut.spent/cut.length);return}
        p.options.onCutin?.(null);p.cutin=null;
        if(!cut.skipped&&speech?.clock&&Number.isFinite(speech.contactAt))
          p.voicedCast={event:cut.event,speech};
      }
      if(p.motion){
        // Give each authored bounce a visible contact frame even on a slow
        // display at 4×. Resume the clip clock after the hit is delivered.
        const nextContact=p.motion.clip.hitTimes?.[p.motion.nextHit||0];
        const speech=p.motion.speech;
        if(speech&&speech.rate!==rate)p.motion.speech=null;
        const audioTime=p.motion.speech&&p.motion.spent<p.motion.clip.impact?speech.clock():null;
        // A busy canvas can miss several frames while audio keeps playing.
        // Use the same clock as the cut-in up to contact, then recover normally.
        const advanced=audioTime!=null?Math.max(p.motion.spent,p.motion.clip.impact+(audioTime-speech.contactAt)*1000*rate):
          p.motion.spent+delta*rate;
        p.motion.spent=p.motion.spent<nextContact?Math.min(advanced,nextContact):advanced;
        if(p.motion.spent<p.motion.clip.impact)return;
        if(p.motion.spent>=p.motion.clip.duration){
          // A slow frame at 4× can cross both contact and recovery at once.
          // Keep the clip through its recorded hit before releasing the actor.
          if(p.eventIndex===p.motionIndex)p.motion.spent=p.motion.clip.impact;
          else p.motion=null;
        }
      }
      if(p.hold>0){p.hold=Math.max(0,p.hold-delta*rate);if(p.hold>0)return}
      // Hold simulation time on the cast. Its recorded hits land at the authored
      // contact frame, and the next cast waits for the current recovery to finish.
      let t=p.motion?p.elapsed:Math.min(p.duration,p.elapsed+delta/1000*(speed||1));
      while(p.eventIndex<p.events.length&&p.events[p.eventIndex].t<=t+.000001){
        const event=p.events[p.eventIndex];
        if(p.motion && event.type==="skill" && p.motionIndex!==p.eventIndex)break;
        if(p.motion && event.type==="hit" && p.motion.event.name===event.castName &&
          p.motion.spent<p.motion.clip.hitTimes?.[event.impactIndex])break;
        if(event.type==="skill" && p.motionIndex!==p.eventIndex){
          const hero=this.snap.get(event.actor)?.name;
          if(p.presented!==p.eventIndex){
            if(p.options.dialoguePlaying?.()){t=event.t;break}
            if(event.ultimate&&p.options.onCutin){
              p.presented=p.eventIndex;p.cutin={event,spent:0,length:p.options.reducedMotion?215:1250};
              p.options.onCutin(event,0);t=event.t;break;
            }
            p.options.onCastVoice?.(hero,event.category);
          }
          const clip=!p.options.reducedMotion && this.castMotions?.[hero]?.[event.category];
          if(clip){
            p.motionIndex=p.eventIndex;p.motion={clip,event,spent:0};
            if(p.voicedCast?.event===event)p.motion.speech=p.voicedCast.speech;
            p.voicedCast=null;
            p.options.onMotionStart?.(hero,event.category,clip,rate);t=event.t;break;
          }
        }
        p.eventIndex++;this.applyEvent(event);
        if(impactTypes.has(event.type)||["charge","contact","objective","enemy","fire"].includes(event.type)){
          const duration=p.options.reducedMotion?260:event.tier==="终"?920:event.tier==="技"?730:550;
          const modelStrike=p.motion && p.motion.event.actor===event.actor && p.motion.event.name===event.castName;
          if(modelStrike){
            (p.motion.contacts ||= []).push({event,at:p.motion.spent});
            if(event.type==="hit"&&p.motion.clip.hitTimes)p.motion.nextHit=event.impactIndex+1;
          }
          if(modelStrike && event.hero==="丹恒" && event.tier==="终" && event.type==="hit" &&
            event.impactIndex===0 && event.target===p.motion.event.motionTarget?.id)event.modelImpact=true;
          this.effects.push({event,start:this.fxTime,duration,reduced:!!p.options.reducedMotion,modelStrike});
        }
        p.options.onEvent?.(event);
        const baseBounce=event.castName==="流星群落"&&!p.motion?.clip.hitTimes;
        if(event.tier && (event.tier==="终" || baseBounce)){
          const nextImpact=p.events.slice(p.eventIndex).find(e=>e.type!=="energy"&&e.type!=="defeat");
          const last=nextImpact?.castName!==event.castName||nextImpact.actor!==event.actor;
          if(last||baseBounce){
            p.hold=p.options.reducedMotion?40:event.tier==="终"?530:165;t=event.t;break;
          }
        }
      }
      p.elapsed=t;
      while(p.idx+1<p.frames.length&&p.frames[p.idx+1].t<=t)p.idx++;
      const f=p.frames[p.idx],f2=p.frames[p.idx+1];
      if(f){this.poses=new Map();
        const a=f2?clamp((t-f.t)/Math.max(.00001,f2.t-f.t),0,1):0, target=new Map((f2?.poses||[]).map(u=>[u.id,u]));
        for(const u of f.poses){
          const v=target.get(u.id);if(!v||!a){this.poses.set(u.id,u);continue}
          const q0=u.q||[0,0,0,1],q1=v.q||q0;
          const sign=q0.reduce((s,x,i)=>s+x*q1[i],0)<0?-1:1;
          const q=q0.map((x,i)=>x+(sign*q1[i]-x)*a),len=Math.hypot(...q)||1;
          this.poses.set(u.id,{...u,x:u.x+(v.x-u.x)*a,y:u.y+(v.y-u.y)*a,z:u.z+(v.z-u.z)*a,q:q.map(x=>x/len)});
        }
      }
      p.options.onTime?.(t);
      if(!p.hold&&!p.cutin&&!p.motion&&p.eventIndex===p.events.length&&p.elapsed>=p.duration&&
        !(p.options.waitForDialogueEnd&&p.options.dialoguePlaying?.()))this.stopPlayback();
    }
    destroy(){
      this.dead=true;this.abort.abort();this.observer.disconnect();cancelAnimationFrame(this.raf);this.stopPlayback();this.images.clear();this.textures.clear();
    }
    paint(now){
      if(this.dead||!this.game)return;
      const rate=this.playback?.options.presentationSpeed?.()||1;
      if(!this.paused&&!this.playback?.cutin)this.fxTime+=clamp(now-this.lastPaint,0,120)*rate;
      this.lastPaint=now;this.playbackFrame(now);
      const g=this.g;g.setTransform(this.dpr,0,0,this.dpr,0,0);g.clearRect(0,0,this.w,this.h);g.lineJoin="round";g.lineCap="round";
      const motion=this.playback?.motion;
      const camera=motion?.clip.camera?.(this,motion);
      if(camera){
        const {cx,cy,scale,c,s,elev,liftScale}=this;
        Object.assign(this,camera);
        try{this.drawBoard(motion)}
        finally{Object.assign(this,{cx,cy,scale,c,s,elev,liftScale})}
      }else this.drawBoard(motion);
      if(this.playback||this.effects.length)this.invalidate();
    }
    drawBoard(motion){
      const g=this.g;
      this.hits=[];this.labels=[];this.drawFloor();this.drawRim();this.drawZones();
      const entities=[];
      const records=this.poses?Array.from(this.poses.values()).map(p=>({...this.snap.get(p.id),...p})):Array.from(this.snap.values()).filter(u=>u.hp>0&&!u.held);
      this.drawn=new Map(records.map(u=>[u.id,u]));
      if(motion)motion.clip.drawGround?.(this,motion);
      const visible=motion?records.filter(u=>u.id!==motion.event.actor):records;
      for(const u of visible){if(u.kind)this.shadow(u)}
      for(const [x,z,r] of this.layout.pillars||[])entities.push({x,z,r,kind:"pillar",y:1.4});
      entities.push(...visible.filter(u=>u.kind));
      entities.sort((a,b)=>(a.x*this.s+a.z*this.c)-(b.x*this.s+b.z*this.c)||a.y-b.y);
      for(const u of entities){
        const react=motion?.clip.react && u.id!=null && u.id===motion.event.motionTarget?.id;
        if(react){g.save();motion.clip.react(this,motion)}
        if(u.kind==="pillar")this.pillar(u,records);else if(die(u))this.dice(u);else this.token(u);
        if(react)g.restore();
      }
      this.placeLabels();
      if(this.aim||this.hint)this.drawAim(this.aim||this.hint);
      if(motion)motion.clip.draw(this,motion);
      this.effects=this.effects.filter(f=>this.fxTime-f.start<f.duration).slice(-25);
      for(const fx of this.effects)this.effect(fx,this.fxTime);
    }
    disk(x,z,r,y,fill,stroke,width=1){
      const [px,py]=this.proj(x,y,z),g=this.g;
      g.beginPath();g.ellipse(px,py,r*this.scale,r*this.scale*this.elev,0,0,TAU);
      if(fill){g.fillStyle=fill;g.fill()}if(stroke){g.lineWidth=width;g.strokeStyle=stroke;g.stroke()}
    }
    text(x,y,txt,color,size,bold=false){
      const g=this.g;g.font=(bold?"700 ":"500 ")+size+"px 'Microsoft YaHei UI','Microsoft YaHei',sans-serif";
      g.fillStyle=color;g.textAlign="center";g.textBaseline="middle";g.fillText(txt,x,y);
    }
    drawFloor(){
      const g=this.g,H=this.sides/2,s=this.scale;
      const background=g.createRadialGradient(this.cx,this.cy,0,this.cx,this.cy,Math.max(this.w,this.h)*.66);
      const rimColors=[
        ["#23333c","#10212b","#0b1822"],["#36505a","#1e323b","#101f2b"],
        ["#293856","#1c273e","#101926"],["#493e33","#292d30","#151e27"]
      ][this.chapter]||["#23333c","#10212b","#0b1822"];
      background.addColorStop(0,rimColors[0]);background.addColorStop(.73,rimColors[1]);background.addColorStop(1,rimColors[2]);
      g.fillStyle=background;g.fillRect(0,0,this.w,this.h);
      // Chamfered chassis with a real lowered side face.
      const bevel=(h,y)=>[[-h+.6,-h],[h-.6,-h],[h,-h+.6],[h,h-.6],[h-.6,h],[-h+.6,h],[-h,h-.6],[-h,-h+.6]].map(([x,z])=>this.proj(x,y,z));
      polygon(g,bevel(H+.38,-.38),"#0b151e","#364a55",1.3);
      polygon(g,bevel(H+.40,-.08),"#48545a","#849497",1.15);
      polygon(g,bevel(H+.21,-.06),"#192c37","#ccba91",.85);
      const plane=g.createLinearGradient(this.cx,this.cy-s*H,this.cx,this.cy+s*H);
      const deck=[["#253b49","#324953"],["#3c535d","#344f59"],["#26394e","#32425c"],["#363f46","#465051"]][this.chapter]||["#253b49","#324953"];
      plane.addColorStop(0,deck[0]);plane.addColorStop(1,deck[1]);
      polygon(g,bevel(H,0),plane,"#516568",1.0);
      const floor=(x,z)=>this.proj(x,0,z);
      const n=Math.floor(H);for(let i=-n;i<=n;i++){
        const major=i%3===0;
        for(const pair of [[[i,-H+.12],[i,H-.12]],[[-H+.12,i],[H-.12,i]]]){
          path(g,pair.map(([x,z])=>floor(x,z)),major?"#486068":"#3c535e",major?1:.6);
        }
      }
      // Brushed plates, recessed channels, access hatches and edge lamps form the station deck.
      const plate=(x,z,w,h)=>[[-w,-h],[w,-h],[w,h],[-w,h]].map(([a,b])=>floor(x+a,z+b));
      for(const z of [-H+.85,H-.85]){
        for(let x=-H+1.4;x<H-1;x+=2.5){
          polygon(g,plate(x,z,.92,.28),"#354a53","#516366",.7);
          for(let n=-2;n<=2;n++)path(g,[floor(x+n*.22-.10,z+.14),floor(x+n*.22+.10,z-.14)],"#253c47",1.2);
        }
      }
      for(const side of [-1,1]){
        for(let z=-H+1.0;z<=H-.8;z+=2.25){
          path(g,[floor(side*(H+.18),z),floor(side*(H+.18),z+.75)],side<0?"#88b7ba":"#d3bc88",Math.max(1.4,s*.055));
        }
      }
      for(const x of [-H+.52,H-.52])for(const z of [-H+.55,H-.55]){this.disk(x,z,.10,.02,"#101e26","#9eafa9",.8)}
      for(const x of [-H*.48,H*.48])for(const z of [-H*.51,H*.51]){
        const line=.14;path(g,[floor(x-line,z),floor(x+line,z)],"#74878a",.8);path(g,[floor(x,z-line),floor(x,z+line)],"#74878a",.8);
      }
    }
    drawRim(){
      const chapter=this.chapter;if(!chapter)return;
      const g=this.g,H=this.sides/2,P=(x,y,z)=>this.proj(x,y,z),s=this.scale;
      const line=(a,b,ink,width)=>path(g,[P(...a),P(...b)],ink,width);
      const quad=(pts,tint,stroke,w=.9)=>polygon(g,pts.map(p=>P(...p)),tint,stroke,w);
      if(chapter===1){
        // Medical bulkhead on the back lip: two recessed sliding leaves, safety
        // cross and a persistent white-green lamp over the centre seam.
        const z=-H-.23;
        for(const x of [-H*.57,H*.57]){
          const width=Math.min(1.5,H*.18),h=1.12;
          quad([[x-width,0,z],[x-width,h*.76,z],[x-width+.22,h,z],[x+width-.22,h,z],[x+width,h*.76,z],[x+width,0,z]],"#768c91","#adbbb8");
          for(const sign of [-1,1]){
            const a=x+sign*.04,b=x+sign*(width-.18);
            quad([[a,.08,z+.025],[a,h*.77,z+.025],[b,h*.77,z+.025],[b,.08,z+.025]],"#304c57","#475e65");
            line([a,h*.22,z+.030],[b,h*.22,z+.030],"#93b6b3",Math.max(1,s*.045));
          }
          line([x-width*.58,h*.88,z+.04],[x+width*.58,h*.88,z+.04],"#c7f4d9",Math.max(1.5,s*.075));
          for(const side of [-1,1])line([x+side*width*.91,.18,z+.04],[x+side*width*.91,.62,z+.04],"#b8ead6",Math.max(1,s*.048));
        }
        for(const x of [-H+.82,H-.82]){
          const w=.50,z0=H-1.3;
          quad([[x-w,.014,z0-w],[x+w,.014,z0-w],[x+w,.014,z0+w],[x-w,.014,z0+w]],"#789594","#b5c5b9");
          line([x-.32,.025,z0],[x+.32,.025,z0],"#e0e8d4",Math.max(1,s*.15));
          line([x,.025,z0-.32],[x,.025,z0+.32],"#e0e8d4",Math.max(1,s*.15));
        }
      }else if(chapter===2){
        // The collection gallery is behind glass along the north rail. Its
        // cyan lamps and specimen silhouettes never occupy playable ground.
        const z=-H-.25;
        for(let i=-2;i<=2;i++){
          const x=i*H*.37,W=H*.16,h=.96;
          quad([[x-W,.04,z],[x-W,h,z],[x+W,h,z],[x+W,.04,z]],"#284453","#8aaab3");
          quad([[x-W,h,z],[x-W+.14,h+.12,z-.18],[x+W+.14,h+.12,z-.18],[x+W,h,z]],"#829ca7","#aac5cc",.6);
          const px=P(x,h*.51,z+.02),d=s*.24;
          polygon(g,[[px[0],px[1]-d],[px[0]+d*.55,px[1]],[px[0],px[1]+d*.56],[px[0]-d*.55,px[1]]],
            ["#9cc8e7","#b7a4c6","#add1c6","#b9bde0","#8eb9c7"][i+2],"#d4e8ee",.65);
          quad([[x-W,.04,z+.04],[x-W,h,z+.04],[x+W,h,z+.04],[x+W,.04,z+.04]],"#7ebed121");
          line([x-W*.79,.17,z+.06],[x+W*.79,.17,z+.06],"#86d3de",Math.max(1,s*.044));
          line([x+W*.31,.19,z+.06],[x+W*.6,.87,z+.06],"#91bec259",1.4);
        }
        for(const side of [-1,1]){
          const x=side*(H-.5);
          line([x,.018,-H+.7],[x,.018,H-.7],"#7c9fb2",1);
          for(let z0=-H+1.3;z0<H;z0+=1.45)line([x,.02,z0],[x,.02,z0+.50],"#8ecbd7",Math.max(1.1,s*.055));
        }
        g.save();g.setLineDash([3,6]);this.disk(0,0,H*.74,.01,null,"#86a1b347",.9);g.restore();
      }else if(chapter===3){
        // Rails and platform edge use a different material from the objective's
        // luminous route. The five inset signal housings follow actual car progress.
        for(const side of [-1,1]){
          const x=side*(H-.48);
          for(let z=-H+.68;z<H-.38;z+=.62){
            line([x-.28,.014,z],[x+.28,.014,z],"#24333c",Math.max(1.4,s*.105));
          }
          for(const off of [-.18,.18])line([x+off,.02,-H+.5],[x+off,.02,H-.5],"#a4acac",Math.max(1.05,s*.050));
          const inner=x-side*.50;
          for(let z=-H+.86;z<H-.8;z+=.72){
            quad([[inner,.022,z],[inner-side*.20,.022,z+.18],[inner-side*.20,.022,z+.43],[inner,.022,z+.25]],"#c4a979");
          }
        }
        for(let i=0;i<5;i++){
          const x=(i-2)*H*.36,z=-H-.20,h=.49,on=this.layout.route?i<=this.progress.car:true;
          quad([[x-.55,0,z],[x-.55,h,z],[x+.55,h,z],[x+.55,0,z]],"#4d575c","#87959a");
          line([x-.37,h*.62,z+.04],[x+.37,h*.62,z+.04],on?"#efc579":"#4d625e",Math.max(2,s*.105));
        }
      }
    }
    drawZones(){
      const g=this.g,layout=this.layout,progress=this.progress,scale=this.scale;
      for(const fire of this.fires){
        const {x,z,radius:r}=fire;this.disk(x,z,r,.014,"#c2703d41","#d7a06b",1.4);
        const [px,py]=this.proj(x,.014,z);g.save();g.clip();g.strokeStyle="#df9a656e";g.lineWidth=2;
        for(let i=-2*r*scale;i<2*r*scale;i+=Math.max(6,scale*.30))path(g,[[px+i-r*scale,py+r*scale],[px+i+r*scale,py-r*scale]],"#db966571",1.6);
        g.restore();
      }
      if(layout.route){
        const route=layout.route,car=clamp(progress.car||0,0,4);
        for(const delta of [-.14,.14])path(g,route.map(([x,z])=>this.proj(x,.015,z+delta)),"#a7baba",2);
        for(let i=0;i<route.length;i++){const [x,z]=route[i];this.disk(x,z,.3,.025,i<=car?"#f2d799":"#536b74","#c7cbb8",1);const [px,py]=this.proj(x,.03,z);this.text(px,py,String(i),i<=car?"#26383d":"#e6eae6",Math.max(8,scale*.3),true)}
        const [x,z]=route[car];this.disk(x,z,3,.01,"#e6c36f23","#f2d399",1.9);const [px,py]=this.proj(x,.15,z);this.text(px,py,"车","#fff1c6",Math.max(10,scale*.38),true);
      }
      if(layout.points)layout.points.forEach(([x,z],i)=>{
        this.disk(x,z,2.55,.014,"#8cd2ba23","#a5cfbd",1.7);
        const [px,py]=this.proj(x,.02,z);this.text(px,py,(i?"东":"西")+" "+(progress.points?.[i]||0)+"/3","#d4f1da",Math.max(10,scale*.38),true);
        g.setLineDash([4,5]);this.disk(x,z,2.35,.014,null,"#9fcdb494",1);g.setLineDash([]);
      });
      const ins=this.drag?.started?null:(this.inspectId??this.hover);
      for(const [id,intent] of this.intents||[]){
        if(!intent.visible&&ins!==id)continue;
        const u=this.snap.get(id);if(!u||u.hp<=0||(this.poses&&!this.poses.has(id)))continue;
        const color=intent.strong?"#ff8c77":"#dfaf8f",r=intent.radius||1.3;
        if(intent.shape==="circle"){this.disk(intent.x,intent.z,r,.025,"#f6756033",color,2);this.disk(intent.x,intent.z,.19,.025,null,color,1)}
        else if(intent.shape==="fan"){
          const angle=Math.atan2(intent.dz,intent.dx),half=intent.angle>Math.PI*2?intent.angle*Math.PI/360:intent.angle/2;
          const pts=[this.proj(intent.x,.03,intent.z)];for(let n=0;n<=34;n++){const a=angle-half+2*half*n/34;pts.push(this.proj(intent.x+r*Math.cos(a),.03,intent.z+r*Math.sin(a)))}
          polygon(g,pts,intent.strong?"#d5635544":"#d08e6533",color,1.35);
        }else if(intent.targets?.length){
          const target=this.snap.get(intent.targets[0]);if(target){
            this.disk(target.x,target.z,(target.radius||.55)+.2,.02,null,color,intent.strong?2:1.2);
            if(ins===id||intent.strong){g.setLineDash([4,5]);path(g,[this.proj(u.x,.05,u.z),this.proj(target.x,.05,target.z)],color,1.2);g.setLineDash([])}
          }
        }
        if(ins===id&&intent.landing){
          const land=intent.landing;
          g.setLineDash([3,4]);
          path(g,[this.proj(u.x,.03,u.z),this.proj(land.x,.03,land.z)],"#f8dfb9",1.6);
          this.disk(land.x,land.z,u.radius,.015,null,"#e3c7a4",1);
          g.setLineDash([]);
        }
        if(intent.strong||ins===id){
          const [ix,iy]=this.proj(intent.x,.04,intent.z);
          const label=intent.locked?"锁地 · "+intent.damage:intent.shape==="fan"?"随行 · "+intent.damage:"预计 "+intent.damage;
          const w=Math.max(35,g.measureText(label).width+9);
          capsule(g,ix-w/2,iy+6,w,15,2,"#352629db");
          this.text(ix,iy+13,label,"#ffdeba",10,true);
        }
      }
    }
    shadow(u){
      const r=u.radius||u.size*.68||.6;this.disk(u.x+.12,u.z+.16,r*1.08,.02,"#0e172e55");
      if(u.id===this.active&&!this.playback)this.disk(u.x,u.z,r*1.47,.022,"#cfb67416","#f2d493",2.1);
      if((this.inspectId??this.hover)===u.id)this.disk(u.x,u.z,r*1.23,.025,null,"#eaf5ec",1.5);
    }
    pillar(u,records){
      const g=this.g,{x,z,r}=u;
      // Ghost the superstructure when it would cover a piece; its collision footprint stays solid.
      const [px,py]=this.proj(x,1.4,z);
      const obscures=records.some(v=>{const [vx,vy]=this.proj(v.x,v.y||.6,v.z);
        return v.x*this.s+v.z*this.c<x*this.s+z*this.c&&Math.abs(vx-px)<(r+.42)*this.scale&&Math.abs(vy-py)<(r+1.0)*this.scale});
      this.disk(x,z,r+.11,.03,"#172d38","#95a2a3",1.15);g.save();if(obscures)g.globalAlpha=.35;
      const ring=(rad,h)=>Array.from({length:8},(_,i)=>{const a=TAU*(i+.5)/8;return this.proj(x+rad*Math.cos(a),h,z+rad*Math.sin(a))});
      const lower=ring(r,0),mid=ring(r*.82,.36),upper=ring(r*.82,2.52),cap=ring(r,2.66),top=ring(r,2.8);
      for(let i=0;i<8;i++){
        const j=(i+1)%8,a=(i+1)*TAU/8;
        if(Math.sin(a)*this.c+Math.cos(a)*this.s<0)continue;
        polygon(g,[lower[i],lower[j],mid[j],mid[i]],"#4a5b63","#273d48",.8);
        polygon(g,[mid[i],mid[j],upper[j],upper[i]],i%2?"#394e59":"#51636a","#31414a",1);
        path(g,[[mid[i][0]*.5+mid[j][0]*.5,mid[i][1]*.5+mid[j][1]*.5],[upper[i][0]*.5+upper[j][0]*.5,upper[i][1]*.5+upper[j][1]*.5]],i%2?"#799091":"#43545c",1.4);
        polygon(g,[upper[i],upper[j],cap[j],cap[i]],"#63757b");
        polygon(g,[cap[i],cap[j],top[j],top[i]],"#b8a17d");
      }
      polygon(g,top,"#71838a","#bcc2b9",1);polygon(g,ring(r*.71,2.805),"#52676e","#a2afa9",1);g.restore();
    }
    texture(u,n){
      const index=n-1,type=u.faces?.[index]||"普";const skill=u.skills?.["普技终".indexOf(type)];
      const key=[u.name,u.side,type,n,skill].join("-");
      if(this.textures.has(key))return this.textures.get(key);
      const el=document.createElement("canvas");el.width=el.height=128;const g=el.getContext("2d"),col=unitColor(u);
      const grad=g.createLinearGradient(0,0,126,128);grad.addColorStop(0,col);grad.addColorStop(.14,"#3b5266");grad.addColorStop(.75,"#233348");grad.addColorStop(1,col);
      g.fillStyle=grad;g.fillRect(0,0,128,128);g.lineWidth=5;g.strokeStyle=col;g.strokeRect(4,4,120,120);
      const icon=skill?this.load(imageUrl("skill",u.name,skill)):null;
      if(icon)g.drawImage(icon,23,23,82,82);
      else{g.font="bold 57px sans-serif";g.fillStyle="white";g.textAlign="center";g.fillText(type,64,86)}
      g.fillStyle="#102233";g.fillRect(6,6,29,30);g.fillRect(91,91,29,30);
      g.fillStyle="white";g.font="bold 25px sans-serif";g.textAlign="center";g.fillText(String(n),20,30);g.font="bold 23px sans-serif";g.fillText(type,105,114);
      this.textures.set(key,el);return el;
    }
    dice(u){
      const g=this.g,q=u.q||[0,0,0,1],half=(u.size||1)/2,y=u.y??half;
      const world=v=>{const a=turn(q,v);return this.proj(u.x+a[0]*half,y+a[1]*half,u.z+a[2]*half)};
      const view=[this.s*this.liftScale,this.elev,this.c*this.liftScale];
      for(let i=0;i<6;i++){
        const face=FACE[i],n=turn(q,face.n),light=n.reduce((sum,val,j)=>sum+val*view[j],0);
        if(light<.0001)continue;
        const points=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>world(face.n.map((v,j)=>v+a*face.u[j]+b*face.v[j])));
        const [p0,p1,,p3]=points;g.save();g.transform((p1[0]-p0[0])/128,(p1[1]-p0[1])/128,(p3[0]-p0[0])/128,(p3[1]-p0[1])/128,...p0);
        g.drawImage(this.texture(u,i+1),0,0);g.fillStyle="rgba(0,8,22,"+((1-light)*.34)+")";g.fillRect(0,0,128,128);g.restore();polygon(g,points,null,unitColor(u),.85);
      }
      const [x,py]=this.proj(u.x,y,u.z);
      const radius=Math.max(12,this.scale*half*1.56);this.hits.push({id:u.id,x,y:py,rx:radius,ry:radius});
      this.queueLabel(u,x,py+radius+4,(u.side?"敌·":"")+u.name);
    }
    token(u){
      const g=this.g,r=u.radius||.75,height=u.kind==="pod"?1.1:r>=1?1.8:r>=.88?1.5:1.2, floorY=(u.y??height/2)-height/2;
      const [x,y]=this.proj(u.x,floorY,u.z),s=this.scale;
      if(u.kind==="pod"){
        const corners=(w,h,dy)=>[[-w,-h],[w,-h],[w,h],[-w,h]].map(([a,b])=>this.proj(u.x+a,floorY+dy,u.z+b));
        const low=corners(.65,.83,0),high=corners(.65,.83,.7);polygon(g,[low[2],low[3],high[3],high[2]],"#406874","#85b5b5",1);
        polygon(g,[low[1],low[2],high[2],high[1]],"#324e60","#77acae",1);polygon(g,high,"#91b7b5","#c5e2d6",1.3);
        const [cx,cy]=this.proj(u.x,floorY+.76,u.z);this.text(cx,cy,"✚","#204b4c",s*.76,true);
      }else{
        this.disk(u.x,u.z,r,floorY+.01,"#3f3542","#de9a88",1);
        this.disk(u.x,u.z,r*.94,floorY+.18,"#775153","#f4b5a1",1.4);
        const img=this.load(imageUrl("enemy",u.name)),h=height*1.64*s,w=h*(img?img.naturalWidth/img.naturalHeight:1);
        if(img)g.drawImage(img,x-w/2,y-h-s*.10,w,h);
        else{this.disk(u.x,u.z,r*.55,floorY+height*.6,"#ae807c","#eab1a2",1);this.text(x,y-s*height*.5,"敌","#ffe8d1",Math.max(12,s*.46),true)}
      }
      const nominal=u.kind==="pod"?s*.9:s*height*1.25;
      this.hits.push({id:u.id,x,y:y-nominal*.61,rx:Math.max(14,s*r*1.25),ry:Math.max(17,nominal*.86)});
      const short=u.kind==="pod"?"救援舱":u.name.replace("虚卒•","").replace("自动机兵•","");
      this.queueLabel(u,x,y+s*r*this.elev+3,short);
    }
    queueLabel(u,x,y,label){this.labels.push({u,x,y,label})}
    placeLabels(){
      const g=this.g,busy=[],s=this.scale;
      for(const {u,x,y,label} of this.labels){
        const selected=(this.inspectId??this.hover)===u.id||u.id===this.active;
        const font=clamp(s*.28,9,12);g.font="600 "+font+"px 'Microsoft YaHei',sans-serif";
        const w=Math.max(29,g.measureText(label).width+12),h=font+(die(u)?14:9);
        let px=clamp(x-w/2,2,this.w-w-2),py=clamp(y,1,this.h-h-2),lift=0;
        while(lift<3&&busy.some(b=>px<b.x+b.w&&px+w>b.x&&py<b.y+b.h&&py+h>b.y)){py+=h-1;lift++}
        py=clamp(py,2,this.h-h-2);busy.push({x:px,y:py,w,h});
        capsule(g,px,py,w,h,3,"#0e1b26dd",selected?"#eacb89":null);
        this.text(px+w/2,py+font*.60+1,label,selected?"#fff0c6":"#e1e9eb",font,true);
        const pct=clamp(u.hp/Math.max(1,u.maxHp||u.hp),0,1),barW=w-8;
        const barY=py+font+4;
        g.fillStyle="#4c535a";g.fillRect(px+4,barY,barW,2);
        g.fillStyle=u.side?"#df958a":unitColor(u);g.fillRect(px+4,barY,barW*pct,2);
        if(u.shield>0){g.fillStyle="#9fd3e3";g.fillRect(px+4,barY+2,barW*Math.min(1,u.shield/u.maxHp),1.5)}
        if(die(u)){
          g.fillStyle="#52606a";g.fillRect(px+4,py+h-4,barW,2);
          g.fillStyle=u.energy>=u.maxEnergy?"#ffdf87":"#c7af83";g.fillRect(px+4,py+h-4,barW*clamp((u.energy||0)/(u.maxEnergy||1),0,1),2);
        }
        this.hits.push({id:u.id,x:px+w/2,y:py+h/2,rx:w*.56,ry:h*.68});
      }
    }
    drawAim(shot){
      const g=this.g,{x,z,dx,dz}=shot, power=clamp(shot.power,0,1),r=10*power,angle=Math.atan2(dz,dx),arc=power*Math.PI/6;
      const ox=x-dx*r,oz=z-dz*r,pts=[this.proj(ox,.04,oz)];
      for(let i=0;i<=28;i++){
        const a=angle-arc+2*arc*i/28;
        pts.push(this.proj(ox+r*Math.cos(a),.04,oz+r*Math.sin(a)));
      }
      polygon(g,pts,"#91e5df31","#9ce7df",1.3);
      const start=this.proj(ox,.05,oz),tip=this.proj(x,.05,z);
      g.setLineDash([6,4]);path(g,[start,tip],"#e3f9e9",1.5);g.setLineDash([]);
      this.disk(x,z,.42,.06,null,"#f0ffdf",2);
      const [px,py]=tip;path(g,[[px-8,py],[px+8,py]],"#f4fbd6",1);path(g,[[px,py-8],[px,py+8]],"#f4fbd6",1);
      const t=Math.round(power*100)+"%   ±"+Math.round(power*30)+"°",w=80;
      const left=clamp(px-w/2,3,this.w-w-3), top=clamp(py-39,2,this.h-22);
      capsule(g,left,top,w,20,3,"#10232ae8","#8dcbbd");this.text(left+w/2,top+10,t,"#e3f6d9",11,true);
    }
    heroImpact(e,from,x,y,t,reduced,modelStrike){
      if(modelStrike && (e.hero==="丹恒"||e.hero==="黑塔") && e.tier==="终")return;
      const g=this.g,grade=e.tier==="终"?1.5:e.tier==="技"?1.08:.73;
      const size=clamp(this.scale,16,53)*grade*(reduced?.73:1);
      const colors={
        "三月七":["#a3edff","#d8a6fd"],"丹恒":["#82efda","#df8264"],"黑塔":["#cfb0ff","#72d9ff"],
        "艾丝妲":["#eab1ff","#ffd289"],"娜塔莎":["#a6f4dc","#ffd9a9"],"开拓者":["#ffd377","#99c3ff"]
      };
      const [light,accent]=colors[e.hero];const ult=e.tier==="终",basic=e.tier==="普";
      const pulse=Math.sin(Math.PI*t),fade=Math.min(1,(1-t)*3),impact=clamp((t-.18)/.58,0,1);
      const outline=(pts,color,w=1)=>path(g,pts,color,w);
      const ring=(cx,cy,rx,ry,tilt,first,last,color,width)=>{
        if(rx<=0||ry<=0)return;
        g.beginPath();g.ellipse(cx,cy,rx,ry,tilt,first,last);g.strokeStyle=color;g.lineWidth=width;g.stroke();
      };
      const star=(px,py,r,col)=>{
        const pts=[];for(let i=0;i<8;i++){const a=i*Math.PI/4-Math.PI/2,L=i%2?r*.22:r;pts.push([px+Math.cos(a)*L,py+Math.sin(a)*L])}
        polygon(g,pts,col);
      };
      const diamond=(px,py,w,h,col,stroke)=>polygon(g,[[px,py-h],[px+w,py],[px,py+h],[px-w,py]],col,stroke,1);
      const drawArrow=(ax,ay,bx,by,col,w)=>{
        const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy)||1,nx=dx/len,ny=dy/len;
        outline([[ax,ay],[bx,by]],col,w);
        polygon(g,[[bx+nx*3,by+ny*3],[bx-nx*6-ny*2.7,by-ny*6+nx*2.7],[bx-nx*6+ny*2.7,by-ny*6-nx*2.7]],"#f1ffff");
      };
      const [sx,sy]=from,dx=x-sx,dy=y-sy;
      const beam=(color,width,arrival=.48,offset=0)=>{
        const head=clamp(t/arrival,0,1),tail=clamp((t-.24)/arrival,0,1);
        if(head>tail)outline([[sx+dx*tail,sy+dy*tail+offset],[sx+dx*head,sy+dy*head+offset]],color,width);
      };
      g.save();g.globalCompositeOperation="lighter";g.globalAlpha*=fade;
      const halo=size*(.46+pulse*.61),glow=g.createRadialGradient(x,y,0,x,y,halo);
      glow.addColorStop(0,light+"89");glow.addColorStop(.30,light+"36");glow.addColorStop(1,light+"00");g.fillStyle=glow;g.fillRect(x-halo,y-halo,halo*2,halo*2);
      if(reduced){diamond(x,y,size*.42,size*.58,light+"50",light);g.restore();return}
      if(e.type==="status"&&e.name==="冻结"){
        for(let i=0;i<6;i++){const a=i*TAU/6,bx=x+Math.cos(a)*size*.55,by=y+Math.sin(a)*size*.55;outline([[x,y],[bx,by]],light,1.6)}
      }else if(e.type==="status"&&e.name==="迟缓"){
        ring(x,y,size*.35,size*.35,0,.1,TAU,accent,1.7);outline([[x,y-size*.22],[x,y],[x+size*.17,y+size*.07]],"#edfbf9",2);
      }else if(e.hero==="三月七"){
        if(e.type==="shield"){
          for(let i=0;i<4;i++){
            const a=i*Math.PI/2+Math.PI/4+.14*t,rad=size*(.24+.16*pulse);
            g.beginPath();g.ellipse(x+Math.cos(a)*rad,y+Math.sin(a)*rad,rad*.94,rad*.50,a,0,TAU);
            g.fillStyle=(i%2?accent:light)+"66";g.fill();g.lineWidth=1.7;g.strokeStyle="#e6faff";g.stroke();
          }
          diamond(x,y,size*.14,size*.17,"#fff1ff");ring(x,y,size*.65,size*.8,.16,.12,TAU-.15,light,1.5);
        }else if(ult){
          for(let i=0;i<7;i++){
            const a=i*TAU/7,px=x+Math.cos(a)*size*.42,py=y+Math.sin(a)*size*.22,q=clamp(1-t*2+i*.055,0,1);
            if(q>0)drawArrow(px-size*(.55+q*.4),py-size*(1.23+q*.6),px-q*size*.55,py-q*size*1.23,i%2?light:accent,2.2);
            if(t>.22)diamond(px,py-size*.16,size*.083,size*(.15+impact*.14),light+"ab","#edfaff");
          }
          ring(x,y+size*.16,size*(.35+.53*impact),size*(.14+.26*impact),0,0,TAU,accent,1.5);
        }else{beam(light,4);beam("#ffffff",1.2);if(t>.18)star(x,y,size*.38*pulse,accent)}
      }else if(e.hero==="丹恒"){
        const a=Math.atan2(dy,dx),vx=Math.cos(a),vy=Math.sin(a),nx=-vy,ny=vx;
        if(t<.72 && !modelStrike){
          const tip=clamp(t/.36,0,1),cx=sx+dx*tip,cy=sy+dy*tip,L=size*(ult?1.06:.58),wide=size*(ult?.13:.08);
          polygon(g,[[cx+vx*L,cy+vy*L],[cx+nx*wide,cy+ny*wide],[cx-vx*L*1.6,cy-vy*L*1.6],[cx-nx*wide,cy-ny*wide]],light+"cf","#e6fff2",1);
          beam(light,ult?3:1.8,.38,-3);if(!basic)beam("#9ee8d6",1,.40,5);
        }
        if(ult){for(let i=0;i<5;i++){
          const a=i*2.3+.4,px=x+Math.cos(a)*size*(.11+t*.81),py=y+Math.sin(a)*size*.42+t*size*.28,r=size*(.07+.022*(i%3));
          polygon(g,[[px-r,py-r*.13],[px-r*.31,py-r*.24],[px-r*.25,py-r],[px+r*.53,py-r*.2],[px+r,py-r*.32],[px+r*.39,py+r*.44],[px-r*.23,py+r*.63]],accent+"d9");
        }}else if(t>.22)star(x,y,size*.25*pulse,light);
      }else if(e.hero==="黑塔"){
        if(basic){ring(x,y,size*.54,size*.34,-.62,-2.8,1.0,light,3);star(x,y,size*.26*pulse,"#fff5ff")}
        else{
          const count=ult?7:4;
          for(let i=0;i<count;i++){
            const a=i*TAU/count+.2,bx=x+Math.cos(a)*size*.48,by=y+Math.sin(a)*size*.21,h=size*(.18+pulse*(i%2?.48:.77));
            const w=size*(ult?.15:.105);
            polygon(g,[[bx,by],[bx-w,by-h*.59],[bx-w*.48,by-h],[bx+w*.66,by-h*.47]],light+"9b","#eadcff",1.4);
            outline([[bx,by],[bx-w*.48,by-h]],accent,1);
          }
          if(ult){
            for(let i=0;i<2;i++)ring(x,y-size*.18,size*(.63+i*.12),size*(.24+i*.05),-.48+i*.8,-2.6+t,2.6+t,i?accent:light,1.3);
            if(!e.impactIndex&&t<.73){
              const cy=y-size*(.28+Math.max(0,.47-t)*2.4),w=size*.55,h=size*.61;
              polygon(g,[[x-w,cy-h*.23],[x-w*.48,cy-h*.63],[x+w*.48,cy-h*.63],[x+w,cy-h*.23],[x,cy+h]],"#9165d999","#eadbff",1.5);
              outline([[x-w,cy-h*.23],[x+w,cy-h*.23]],"#f5d5ff",1.3);outline([[x-w*.48,cy-h*.63],[x-w*.29,cy-h*.23],[x,cy+h],[x+w*.29,cy-h*.23],[x+w*.48,cy-h*.63]],accent,1.3);
            }
          }
        }
      }else if(e.hero==="艾丝妲"){
        if(ult){
          const pts=[];for(let i=0;i<5;i++){const a=i*TAU/5+t*.16;pts.push([x+Math.cos(a)*size*.60,y+Math.sin(a)*size*.37])}
          outline([pts[0],pts[2],pts[4],pts[1],pts[3]],accent,1);pts.forEach(([px,py],i)=>star(px,py,size*(i%2?.07:.12),i%2?light:"#fffbe7"));
          ring(x,y,size*.78,size*.30,-.44,-2.4,3.4,light,1.8);ring(x,y,size*.74,size*.23,.73,-2.9,2.5,accent,1.2);
        }else{beam(accent,basic?3.5:5,.42);beam("#fcf4ff",1.4,.42);
          if(!basic){const q=clamp(t/.42,0,1);drawArrow(x+size*(1-q+.28),y-size*(1-q+.74),x+size*(1-q),y-size*(1-q),light,2.5)}
          star(x,y,size*(.08+pulse*.39),light);}
      }else if(e.hero==="娜塔莎"){
        if(e.type==="heal"){
          if(ult){
            const bx=x+size*.11,by=y-size*(.1+(1-t)*.81),r=size*.16;
            polygon(g,[[bx-r,by-r*.7],[bx+r,by-r*.7],[bx+r,by+r*.7],[bx-r,by+r*.7]],accent+"99",accent);
            outline([[bx,by-r],[bx,by+r*.7]],light,2);ring(bx-r*.38,by-r*.88,r*.44,r*.25,.4,0,TAU,light,1.5);ring(bx+r*.38,by-r*.88,r*.44,r*.25,-.4,0,TAU,light,1.5);
          }
          for(let i=0;i<(ult?6:3);i++){const a=i*2.4+.5,px=x+Math.cos(a)*size*(.28+i*.055),py=y+Math.sin(a)*size*.34-t*size*.39,h=size*(i%2?.055:.093);outline([[px-h,py],[px+h,py]],light,2.1);outline([[px,py-h],[px,py+h]],"#e7ffe8",2.1)}
          ring(x,y+size*.19,size*(.25+impact*.45),size*(.13+impact*.19),0,0,TAU,light,1.5);
        }else{const q=clamp(t/.49,0,1);if(q<1){const px=sx+q*dx,py=sy+q*dy-Math.sin(Math.PI*q)*size*.89;diamond(px,py,size*.09,size*.14,accent,light)}star(x,y,size*pulse*.25,accent)}
      }else{
        const sweep=clamp(t/.59,0,1),main=!e.impactIndex;
        for(let i=0;i<(ult?3:basic?1:2);i++){
          const r=size*(.69+i*.15),angle=-.70+.11*i;
          ring(x-size*.06,y+size*.08,r,r*.44,angle,-2.7+sweep*.9,-2.6+sweep*4.3,i%2?accent:light,(ult&&main?4.2:2.2)/(1+i*.5));
        }
        if(ult&&main){
          outline([[x-size*1.02,y+size*.72],[x+size*.08,y-size*.08],[x+size*.86,y-size*.72]],"#ffe2a6",3.4);
          for(let i=0;i<6;i++){const a=i*2.4+.2,r=size*(.27+impact*.64);star(x+Math.cos(a)*r,y+Math.sin(a)*r*.49,size*.073,i%2?accent:light)}
        }else star(x,y,size*pulse*.26,"#fff0cf");
      }
      g.restore();
    }
    effect(fx,now){
      const e=fx.event,src=this.drawn.get(e.actor)||this.snap.get(e.actor),dst=this.drawn.get(e.target)||this.snap.get(e.target);
      let where=dst||src;if(Number.isFinite(e.x)&&Number.isFinite(e.z)&&(!dst||!this.drawn.has(e.target)))where=e;
      if(!where)return;
      const life=(now-fx.start)/fx.duration,g=this.g;g.save();g.globalAlpha=Math.min(1,(1-life)*3);
      const healing=e.type==="heal"||e.type==="shield",hit=e.type==="hit",ink=healing?"#b3ebc9":hit?"#ffb094":"#f6d8a2";
      const [x,y]=this.proj(where.x,(where.y||.5)+.45,where.z);
      if(e.hero){
        const origin=this.drawn.get(e.previous)||this.snap.get(e.previous)||src||where;
        this.heroImpact(e,this.proj(origin.x,(origin.y||.5)+.51,origin.z),x,y,life,fx.reduced,fx.modelStrike);
      }else if(hit&&src&&dst&&src.id!==dst.id&&life<.45){
        const from=this.proj(src.x,src.y||.6,src.z),to=this.proj(dst.x,dst.y||.6,dst.z);
        path(g,[from,to],(src.side===1?"#e39c93":colorOf[src.name])||ink,Math.max(1,2*(1-life)));this.disk(dst.x,dst.z,(dst.radius||.55)+life*.9,.09,null,ink,1.8);
      }
      const k=this.scale*(.22+Math.sin(life*Math.PI)*.42);
      if(!e.hero&&e.type==="heal"&&e.amount){
        path(g,[[x-k*.4,y],[x+k*.4,y]],"#b8f2d6",2);
        path(g,[[x,y-k*.4],[x,y+k*.4]],"#b8f2d6",2);
      }else if(e.type==="enemy"&&e.name==="净炎之雨"){
        const h=k*(1-life)*1.7;path(g,[[x+k*.42,y-h-k],[x,y-h]],"#ffb370",3);
        this.disk(where.x,where.z,.45+life,.07,null,"#eaa16f",1.6);
      }
      const label=e.amount>0?((healing||e.type==="charge"?"+":hit?"−":"")+e.amount):"";
      if(label){g.lineWidth=3;g.strokeStyle="#1a2433";g.font="bold 17px sans-serif";g.textAlign="center";g.strokeText(label,x+6,y-10-life*17);this.text(x+6,y-10-life*17,label,ink,17,true)}
      else if(!this.playback){this.disk(where.x,where.z,(where.radius||.55)+.25+life*.48,.08,null,ink,2)}
      g.restore();
    }
  }
  S.Arena=Arena;
})(globalThis);

