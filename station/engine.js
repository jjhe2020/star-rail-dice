(() => {
  "use strict";
  const S = globalThis.Station ||= {};
  const {dist, within, closest, round, castFace, hitGroup, heal, shield} = S.combat;
  const point = ([x,z]) => ({x,z});
  const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
  const normal = (x,z, fallback={dx:0,dz:1}) => {
    const n=Math.hypot(x,z);
    return n>1e-8 ? {dx:x/n,dz:z/n}:fallback;
  };
  const alive = u=>u.hp>0;
  // Project the die's real eight corners. A tilted cube can block an incoming
  // cylinder at a corner even when their inscribed circles do not touch.
  const footprints=new WeakMap();
  function dieOutline(unit) {
    const previous=footprints.get(unit);
    if(previous && previous.pose===unit.q) return previous.polygon;
    const [qx,qy,qz,qw]=unit.q, half=unit.size/2, corners=[];
    for(const x of [-half,half]) for(const y of [-half,half]) for(const z of [-half,half]) {
      const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x);
      corners.push({x:x+qw*tx+qy*tz-qz*ty,z:z+qw*tz+qx*ty-qy*tx});
    }
    corners.sort((a,b)=>a.x-b.x || a.z-b.z);
    const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
    function chain(points) {
      const hull=[];
      for(const p of points){
        while(hull.length>1 && cross(hull.at(-2),hull.at(-1),p)<=1e-10) hull.pop();
        hull.push(p);
      }
      hull.pop();return hull;
    }
    const polygon=[...chain(corners),...chain(corners.reverse())];
    footprints.set(unit,{pose:unit.q,polygon});
    return polygon;
  }
  function dieBlocks(unit,p,radius) {
    if(!within(unit,p,unit.size*.87+radius)) return false;
    const outline=dieOutline(unit),x=p.x-unit.x,z=p.z-unit.z;
    let inside=true;
    for(let i=0;i<outline.length;i++){
      const a=outline[i],b=outline[(i+1)%outline.length];
      const dx=b.x-a.x,dz=b.z-a.z;
      const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
      if(Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<radius) return true;
      if(dx*(z-a.z)-dz*(x-a.x)<0) inside=false;
    }
    return inside;
  }
  function randomStream(seed) {
    function random() {
      let t=random.state=(random.state+0x6d2b79f5)>>>0;
      t=Math.imul(t^(t>>>15),t|1);
      t^=t+Math.imul(t^(t>>>7),t|61);
      return ((t^(t>>>14))>>>0)/4294967296;
    }
    random.state=seed>>>0;
    return random;
  }

  class Engine {
    constructor({boardId="清1", data=S.levels, roster, seed=1, recordFrames=true, difficulty, attempt=0,
      curveVersion=difficulty==null?1:S.Difficulty.currentVersion, strengthSeed=seed, batch=7, singleCurrency=false}) {
      this.data=data;
      this.curveVersion=S.Difficulty.isSupported(curveVersion)?curveVersion:S.Difficulty.currentVersion;
      this.strengthSeed=strengthSeed>>>0;
      this.batch=batch;
      this.challenge=S.Difficulty.profile(difficulty??1,{curveVersion:this.curveVersion,strengthSeed:this.strengthSeed,batch,singleCurrency});
      this.difficulty=this.challenge.level;
      this.attempt=attempt;
      this.boardId=boardId;
      this.mode=boardId==="镜像"?"镜":boardId[0];
      this.layout=this.mode==="镜"?{...data.mirror,title:"镜像对抗",prompt:"击倒对方的三月七和丹恒。对方被撞翻也可能还击。"}:data.layouts[boardId];
      if(!this.layout) throw Error("未知阵位："+boardId);
      this.rules=this.mode==="镜"?{kind:"镜像",goal:"击倒敌方两枚骰子"}:data.modes[this.mode];
      this.side=this.mode==="会"?23:15;
      this.units=[];this.index=new Map();this.clocks=[];this.nextId=1;
      this.time=0;this.throwCount=0;this.result=null;this.log=[];this.lastControl=null;
      this.progress={wave:1,kills:0,score:0,car:0,points:[0,0]};
      this.fires=[];this.spawnSerial=0;this.sp=[1,1];this.active=null;
      this.rollRng=randomStream(seed);this.skillRng=randomStream(seed^0xa32158ee);
      this.recordFrames=recordFrames;this.track=null;this.clock=0;
      this.phys=new S.Physics(this.side,this.layout.pillars);
      if(this.mode==="镜") {
        ["三月七","丹恒","三月七","丹恒"].forEach((name,i)=>{
          const load=i<2 && roster?.find(m=>m.name===name);
          const die=this.addHero(load||{name},+(i>=2),this.layout.positions[i],this.layout.first[i]);
          if(die.side===1){
            die.hp=die.maxHp=Math.round(die.maxHp*this.challenge.health);
            die.interval=round(die.interval/this.challenge.tempo);
          }
        });
      } else {
        const names=["三月七","丹恒","黑塔","艾丝妲","娜塔莎","开拓者"];
        const party=roster || (this.mode==="会"?names:names.slice(0,3)).map(name=>({name}));
        if(!party.length || party.length>6) throw Error("出战队伍需要一至六人");
        const positions=this.mode==="会"?data.placements.largeHero:data.placements.hero;
        party.forEach((load,i)=>this.addHero(load,0,positions[i],data.placements.heroFirst[i]));
        if(this.layout.waves) this.spawnWave();
        else this.layout.enemies.forEach((p,i)=>this.addEnemy(this.rules.roles[i],point(p),this.rules.hp[i],this.rules.first[i],this.rules.interval[i]));
        if(this.layout.pod) this.entity({name:"救援舱",kind:"pod",side:0,...point(this.layout.pod),maxHp:14,mass:1.3,bounce:.8,radius:.88,height:1.10});
        if(this.rules.tickFirst) this.addClock("objective",this.mode==="车"?"发车":"占点",this.rules.tickFirst,this.rules.tickInterval);
        if(this.rules.spawnFirst) this.addClock("spawn","增援",this.rules.spawnFirst,this.rules.spawnInterval);
        if(this.layout.permanentFire) {
          const [x,z,radius]=this.layout.permanentFire;
          this.fires.push({x,z,radius,next:10,ticks:Infinity});
        }
      }
      this.phys.sync(this.units);this.advance();
    }
    entity(fields) {
      const u={id:this.nextId++,shield:0,shieldUntil:0,activations:0,haste:false,slow:false,frozen:false,healTicks:0,
        held:false,removed:false,next:Infinity,q:[0,0,0,1],...fields};
      u.hp=u.maxHp;
      u.y=(u.kind==="die"?u.size:u.height)/2;
      this.units.push(u);this.index.set(u.id,u);return u;
    }
    addHero(load,side,p,next) {
      const stats=S.heroStats(load);
      next=round(next*stats.interval/S.heroes[load.name].interval);
      return this.entity({...stats,kind:"die",side,...point(p),radius:stats.size/2,force:stats.power,
        face:1,energy:stats.startEnergy,shield:stats.traits.openingShield||0,shieldUntil:stats.traits.openingShield?1:0,next});
    }
    addEnemy(role,pos,maxHp,first,interval) {
      const elite=role==="精"||role==="援",boss=role==="首";
      maxHp=Math.max(1,Math.round(maxHp*this.challenge.health));
      interval=round(interval/this.challenge.tempo);
      const u=this.entity({kind:"enemy",role,name:this.data.enemyNames[role],side:1,...pos,maxHp,interval,next:round(this.time+first),
        radius:boss?1.05:elite?.9:.7,height:boss?1.8:elite?1.5:1.2,mass:boss?2.4:elite?1.55:.95,bounce:.80,cycle:0});
      this.spawnSerial++;
      this.prepare(u,true);
      return u;
    }
    addClock(kind,name,next,interval) {this.clocks.push({id:this.nextId++,kind,name,next,interval,side:2});}
    onBoard() {return this.units.filter(u=>alive(u)&&!u.held);}
    queue() {
      return [...this.units.filter(u=>alive(u)&&Number.isFinite(u.next)),...this.clocks].sort((a,b)=>a.next-b.next || a.id-b.id);
    }
    event(type,actor,target,name,text,amount=0,extra={}) {
      const mark=target||actor;
      const entry={type,t:this.clock,at:this.time,actor:actor?.id??null,target:target?.id??null,id:mark?.id??null,x:mark?.x,z:mark?.z,
        name,text,amount,...extra};
      this.log.push(entry);
      if(this.track) this.track.events.push(entry);
    }
    beginTrack() {this.clock=0; this.track={frames:[],events:[],duration:0};this.frame();}
    endTrack() {
      const track=this.track;
      this.frame();track.duration=this.clock;this.track=null;return track;
    }
    frame() {
      if(!this.track||!this.recordFrames) return;
      this.track.frames.push({t:this.clock,poses:this.onBoard().map(u=>({id:u.id,x:u.x,y:u.y,z:u.z,q:u.q.slice()}))});
    }
    // More than one roll can occur between player inputs (support collapse, an enemy push or a mirror turn).
    simulate(thrown=null) {
      const pairs=new Set(), strikes=new Set();
      const restPositions=new Map(this.onBoard()
        .filter(u=>u.kind==="die" && u.side===0 && u!==thrown)
        .map(u=>[u.id,{x:u.x,z:u.z}]));
      let activeFirst=!!thrown, elapsed=0;
      const start=this.clock;
      const frames=this.phys.settle(({contacts,settles,step})=>{
        elapsed=step/120;
        this.clock=start+elapsed;
        if(thrown) {
          for(const [a,b] of contacts) {
            this.contact(this.index.get(a),this.index.get(b),pairs,strikes);
            if(this.result) return false;
          }
        }
        const order=settles.slice().sort((a,b)=>Number(activeFirst&&a.id===thrown?.id)-Number(activeFirst&&b.id===thrown?.id)||a.id-b.id);
        for(const s of order) {
          const u=this.index.get(s.id);
          if(!u || !alive(u)||u.held||u.kind!=="die") continue;
          // Removing a unit that supported this die can invalidate another settlement from this same solver tick.
          if(this.phys.isSupported && !this.phys.isSupported(u.id)) continue;
          const force=activeFirst && u===thrown;
          if(force) activeFirst=false;
          const old=u.face;u.face=s.face;
          const previous=restPositions.get(u.id);
          const distance=previous?dist(previous,u):0;
          if(previous) restPositions.set(u.id,{x:u.x,z:u.z});
          if(force || old!==s.face) {
            this.event("face",u,u,"落面",u.name+" "+old+"→"+s.face+" · "+(force?"主动落稳":"碰撞翻面"),0,{face:s.face,oldFace:old,active:force});
            castFace(this,u,s.face);
            if(this.result) return false;
          } else if(distance>=.16) {
            const label="①②③④⑤⑥"[s.face-1];
            this.event("slide",u,u,"平移",u.name+" 位置改变，面号仍为"+label,0,{oldFace:old,face:s.face,active:false,distance});
          }
        }
        return true;
      },this.recordFrames);
      if(this.track && this.recordFrames && frames) {
        for(const f of frames) this.track.frames.push({t:start+f.t,poses:f.poses});
      }
      this.clock=start+Math.max(elapsed,frames?.duration||frames?.at(-1)?.t||0);
    }
    contact(a,b,pairs,strikes) {
      if(!a||!b||!alive(a)||!alive(b)) return;
      if(a.kind==="enemy"&&b.kind==="enemy") {
        const key=Math.min(a.id,b.id)+"/"+Math.max(a.id,b.id);
        if(pairs.has(key)) return;
        pairs.add(key);this.event("contact",a,b,"敌棋互撞",a.name+" 与 "+b.name+" 相撞 · 各受 2 点");
        hitGroup(this,a,[[a,2],[b,2]],"敌棋互撞"); return;
      }
      if(a.side===b.side) return;
      const hits=[];
      for(const [source,target] of [[a,b],[b,a]]) {
        if(source.name==="开拓者" && source.eidolon>=1 && target.kind!=="pod" && !strikes.has(source.id)){
          strikes.add(source.id);shield(this,source,source,2,"星魂 · 碰撞护盾");
        }
        if(source.kind==="die"&&source.name==="丹恒"&&!strikes.has(source.id)&&target.kind!=="pod") {
          strikes.add(source.id);this.event("contact",source,target,"破敌锋芒","丹恒 · 破敌锋芒");
          hits.push([target,2,source]);
        }
      }
      if(hits.length) hitGroup(this,hits[0][0]===b?a:b,hits,"破敌锋芒");
    }
    liftUnit(u) {
      if(u.held||this.result) return;
      u.oldX=u.x;u.oldZ=u.z;
      u.controlBeforeLift=this.circleState();
      const restingHeight=u.y;
      this.frame();this.clock+=.14;
      u.y=restingHeight+1.3;this.frame();u.y=restingHeight;
      this.clock+=.04;
      this.phys.lift(u.id);u.held=true;
      this.event("lift",u,u,"待投",u.name+" 已提起");this.frame();
      this.simulate();
    }
    lift() {
      if(!this.active||this.active.held||this.result) return {frames:[],events:[],duration:0};
      const checkpoint=this.checkpoint();
      this.beginTrack();
      try {
        this.liftUnit(this.active);
        return this.endTrack();
      } catch(err) {
        this.restore(checkpoint);
        throw err;
      }
    }
    launch(u,input) {
      const before=u.held?u.controlBeforeLift:this.circleState();
      this.liftUnit(u);if(this.result) return;
      const dir=normal(input.dx,input.dz);
      const params={x:clamp(input.x,-this.side/2,this.side/2),z:clamp(input.z,-this.side/2,this.side/2),...dir,power:clamp(input.power,0,1)};
      this.phys.sync(this.units);
      u.held=false;
      this.phys.throwDie(u,params,this.rollRng);
      this.event("throw",u,null,"投掷",u.name+" · 投掷 "+Math.round(params.power*100)+"%",0,{x:params.x,z:params.z});
      this.frame();this.simulate(u);
      if(!this.result && before) this.rememberControl(u,before);
      u.controlBeforeLift=null;
    }
    shot(input) {
      if(!this.active||this.result) return {frames:[],events:[],duration:0};
      if(!input || !["x","z","dx","dz","power"].every(k=>Number.isFinite(input[k]))) throw Error("无效的投掷方向或力道");
      const checkpoint=this.checkpoint();
      this.beginTrack();
      try {
        const actor=this.active;
        this.throwCount++;
        this.launch(actor,input);
        this.finishTurn(actor,true);
        this.active=null;
        this.advance();
        return this.endTrack();
      } catch(err) {
        this.restore(checkpoint);
        throw err;
      }
    }
    // A counterfactual starts at a decision boundary, where all unheld bodies
    // have settled. Only the caller's scenario seeds can drive its two streams.
    forkForPlanning(seed) {
      if(!Number.isInteger(seed)) throw Error("试投需要独立的整数种子");
      const fork=Object.create(Engine.prototype);
      for(const key of ["data","boardId","mode","layout","rules","side","difficulty","attempt","strengthSeed","batch","curveVersion",
        "time","throwCount","nextId","spawnSerial"]) fork[key]=this[key];
      fork.challenge={...this.challenge};
      fork.units=structuredClone(this.units);
      fork.index=new Map(fork.units.map(u=>[u.id,u]));
      fork.active=fork.index.get(this.active?.id)??null;
      fork.progress=structuredClone(this.progress);fork.sp=this.sp.slice();
      fork.clocks=this.clocks.map(c=>({...c}));fork.fires=this.fires.map(f=>({...f}));
      fork.lastControl=this.lastControl?{...this.lastControl}:null;
      fork.result=this.result?structuredClone(this.result):null;
      fork.rollRng=randomStream(seed);fork.skillRng=randomStream(seed^0xa32158ee);
      fork.planning=true;fork.recordFrames=false;fork.log=[];fork.track=null;fork.clock=0;
      fork.phys=new S.Physics(this.side,this.layout.pillars,true);
      // Re-throwing moves a die to the end of the physics body's insertion order.
      // Keep that order when recreating resting stacks and simultaneous contacts.
      for(const id of this.phys.records.keys())fork.phys.add(fork.index.get(id));
      return fork;
    }
    checkpoint() {
      return {units:this.units.map(u=>({...u,q:u.q.slice()})),data:{
        activeId:this.active?.id??null,time:this.time,throwCount:this.throwCount,progress:structuredClone(this.progress),sp:this.sp.slice(),
        fires:this.fires.map(f=>({...f})),clocks:this.clocks.map(c=>({...c})),logSize:this.log.length,roll:this.rollRng.state,
        skill:this.skillRng.state,spawnSerial:this.spawnSerial,nextId:this.nextId,lastControl:this.lastControl}};
    }
    restore({units,data:s}) {
      this.track=null;this.result=null;this.units=units;this.index=new Map(units.map(u=>[u.id,u]));
      this.active=this.index.get(s.activeId);this.time=s.time;this.throwCount=s.throwCount;this.progress=s.progress;this.sp=s.sp;
      this.fires=s.fires;this.clocks=s.clocks;this.log.length=s.logSize;this.rollRng.state=s.roll;this.skillRng.state=s.skill;
      this.spawnSerial=s.spawnSerial;this.nextId=s.nextId;this.lastControl=s.lastControl;
      this.phys=new S.Physics(this.side,this.layout.pillars,!!this.planning);this.phys.sync(this.units);
    }
    advance() {
      while(!this.result) {
        const u=this.queue()[0];if(!u) throw Error("行动条没有可用单位");
        this.time=u.next;u.next=round(u.next+u.interval);
        if(u.kind==="objective") {this.objectiveTick();continue;}
        if(u.kind==="spawn") {this.reinforce();continue;}
        u.haste=false;u.slow=false;
        if(u.frozen) {
          u.frozen=false;this.event("status",u,u,"冻结",u.name+" 因冻结跳过行动");this.finishTurn(u,false);continue;
        }
        u.activations++;
        if(u.healTicks) {heal(this,u,u,1,"持续治疗");u.healTicks--;}
        if(u.kind==="die" && u.side===0) {
          this.active=u;
          this.event("turn",u,null,"行动","轮到 "+u.name);
          if(this.throwCount>0) this.liftUnit(u);
          break;
        }
        if(u.kind==="die") {
          const respond=this.planning?S.Tactician?.quickPlan:S.Tactician?.plan;
          this.launch(u,respond?.(this,{actor:u})||this.suggest(u));
        }
        else this.enemyTurn(u);
        this.finishTurn(u,true);
      }
    }
    finishTurn(u,normalTurn) {
      if(this.result) return;
      const fires=this.fires.filter(f=>f.next<=this.time);
      if(fires.length) {
        const burns=this.onBoard().filter(v=>v.kind==="die"&&fires.some(f=>within(v,f,f.radius)));
        for(const f of fires) {f.next=round(this.time+10);f.ticks--;}
        this.fires=this.fires.filter(f=>f.ticks>0);
        if(burns.length) {this.event("fire",null,burns[0],"地火","到期火地灼烧");hitGroup(this,null,burns.map(v=>[v,2]),"地火",S.energyRules.fireHit);}
      }
      if(this.result) return;
      if(normalTurn && u.shield && u.shieldUntil<=u.activations) {
        u.shield=0;this.event("shield",u,u,"护盾到期",u.name+" 的护盾到期");
      }
      if(this.mode==="清" && !this.onBoard().some(v=>v.side===1) && this.progress.wave<3) {
        this.progress.wave++;this.spawnWave();this.phys.sync(this.units);
        this.event("spawn",null,null,"增援","第 "+this.progress.wave+" 波敌军进入战场");this.frame();
      }
    }
    checkResult(clock=false) {
      if(this.result) return;
      const live=this.units.filter(alive),party=live.filter(u=>u.side===0&&u.kind==="die"),enemies=live.filter(u=>u.side===1);
      let win=false, reason="";
      if(!party.length) reason=enemies.length?"小队全员退场":"双方同时倒下";
      else if(this.mode==="舱" && !live.some(u=>u.kind==="pod")) reason="救援舱破损";
      else {
        switch(this.mode) {
          case "镜": if(!enemies.length) reason="镜像小队已击破";break;
          case "清": if(this.progress.kills>=9) reason="三波敌军清除";break;
          case "会": if(!enemies.length) reason="泊位十敌全部清除";break;
          case "精": case "首": if(!enemies.some(u=>u.role===this.mode)) reason=this.data.enemyNames[this.mode]+" 已击破";break;
          case "舱": if(this.progress.score>=6) reason="救援舱守住，积分达标";break;
          case "车": if(clock&&this.progress.car===4) reason="调度车抵达第四段";break;
          case "站": if(clock&&this.progress.points.every(n=>n===3)) reason="东西两站同步通联";break;
        }
        win=!!reason;
      }
      if(reason) {
        const last=this.log.findLast(e=>["hit","objective"].includes(e.type));
        const source=this.index.get(last?.actor);
        const evidence=last?.type==="hit"?(source?source.name+"「"+last.name+"」":last.name)+" · "+last.text:last?.text;
        const detail=[this.goal().text,evidence,win&&clock?this.lastControl?.text:null].filter(Boolean).join(" · ");
        const allies=this.units.filter(u=>u.side===0 && u.kind==="die");
        const remaining={hp:round(allies.reduce((n,u)=>n+Math.max(0,u.hp),0)),maxHp:round(allies.reduce((n,u)=>n+u.maxHp,0)),
          standing:party.length,party:allies.length,sp:this.sp[0]};
        this.result={win,reason,detail,throws:this.throwCount,boardId:this.boardId,difficulty:this.difficulty,remaining};
        this.event("end",null,null,win?"任务完成":"任务失利",reason);
      }
    }
    occupants(center,radius) {
      const units=this.onBoard().filter(u=>u.kind!=="pod"&&within(u,center,radius));
      return [units.filter(u=>u.side===0).length,units.filter(u=>u.side===1).length];
    }
    control([a,b]) {return a&&!b?1:b&&!a?-1:0;}
    circleState() {
      if(this.mode==="车") return [this.occupants(point(this.layout.route[this.progress.car]),3)];
      if(this.mode==="站") return this.layout.points.map(p=>this.occupants(point(p),2.55));
      return null;
    }
    rememberControl(actor,before) {
      const after=this.circleState();
      for(let i=0;i<after.length;i++) {
        const old=before[i],now=after[i],marker=this.mode==="车"?"车圈":i?"东站":"西站";
        if(this.control(now)===1 && this.control(old)!==1) {
          this.lastControl={slot:i,text:actor.name+" 投出后，"+marker+"由我 "+old[0]+" 敌 "+old[1]+" 变为我 "+now[0]+" 敌 "+now[1]};
        } else if(this.lastControl?.slot===i && this.control(now)!==1) this.lastControl=null;
      }
    }
    objectiveTick() {
      const countsNow=this.circleState();
      if(this.lastControl && this.control(countsNow[this.lastControl.slot])!==1) this.lastControl=null;
      if(this.mode==="车") {
        const old=this.progress.car, counts=this.occupants(point(this.layout.route[old]),3);
        this.progress.car=clamp(old+this.control(counts),0,4);
        this.event("objective",null,null,"调度",["车圈 我 "+counts[0]+" / 敌 "+counts[1],this.progress.car===old?"停驻":this.progress.car>old?"前进一段":"后退一段","行程 "+this.progress.car+"/4"].join(" · "),0,point(this.layout.route[this.progress.car]));
      } else {
        this.layout.points.forEach((p,i)=>this.progress.points[i]=clamp(this.progress.points[i]+this.control(this.occupants(point(p),2.55)),0,3));
        this.event("objective",null,null,"占点","双台结算 · 西 "+this.progress.points[0]+"/3　东 "+this.progress.points[1]+"/3");
      }
      this.clock+=.16;this.frame();this.checkResult(true);this.lastControl=null;
    }
    goal() {
      const g=this.progress,live=this.units.filter(alive),pod=this.units.find(u=>u.kind==="pod");
      let text,detail,values;
      switch(this.mode) {
        case "清": text="第 "+g.wave+"/3 波 · 击倒 "+g.kills+"/9";values=[g.kills,9];break;
        case "精": case "首": {const boss=this.units.find(u=>u.role===this.mode);text=(boss?.name||"主敌")+"　"+(boss?.hp??0)+"/"+(boss?.maxHp??0);values=[boss?.hp??0,boss?.maxHp??0];break;}
        case "会": text="剩余驻军 "+live.filter(u=>u.side===1).length+"/10";values=[g.kills,10];break;
        case "镜": text="我方 "+live.filter(u=>u.side===0).length+" 人 · 对方 "+live.filter(u=>u.side===1).length+" 人";values=[g.kills,2];break;
        case "舱": text="舱 "+(pod?.hp??0)+"/14 · 守卫积分 "+g.score+"/6";detail="齿狼值 3 分";values=[g.score,6];break;
        case "车": {const counts=this.occupants(point(this.layout.route[g.car]),3);text="已过 "+g.car+"/4 段";detail="车圈我 "+counts[0]+" 敌 "+counts[1]+" · "+["下次后退","下次停驻","下次前进"][this.control(counts)+1];values=[g.car,4];break;}
        case "站": text="西 "+g.points[0]+"/3 · 东 "+g.points[1]+"/3";detail=this.layout.points.map((p,i)=>(i?"东":"西")+" · "+["失守","持平","我方独占"][this.control(this.occupants(point(p),2.55))+1]).join("　");values=[...g.points];break;
      }
      return {title:this.rules.kind,text,detail:detail||this.rules.goal,values};
    }

    clearAt(p,r,ignore=null) {
      const bound=this.side/2-r;
      if(Math.abs(p.x)>bound||Math.abs(p.z)>bound) return false;
      if(this.layout.pillars.some(([x,z,pr])=>Math.hypot(x-p.x,z-p.z)<r+pr+.02)) return false;
      return this.onBoard().every(u=>u===ignore || (u.kind==="die"?!dieBlocks(u,p,r+.02):!within(p,u,r+u.radius+.02)));
    }
    vacant(pos,r,max=this.side*1.5,ignore=null,grid=false) {
      if(this.clearAt(pos,r,ignore)) return pos;
      if(grid) {
        const candidates=[];
        const edge=Math.floor((this.side/2-r)*4)/4;
        for(let x=-edge;x<=edge;x+=.25) for(let z=-edge;z<=edge;z+=.25) candidates.push({x,z});
        candidates.sort((a,b)=>dist(pos,a)-dist(pos,b)||a.x-b.x||a.z-b.z);
        return candidates.find(p=>this.clearAt(p,r,ignore));
      }
      for(let offset=.25;offset<=max;offset+=.25) {
        for(let i=0;i<16;i++) {
          const p={x:pos.x+offset*Math.cos(i*Math.PI/8),z:pos.z+offset*Math.sin(i*Math.PI/8)};
          if(this.clearAt(p,r,ignore)) return p;
        }
      }
    }
    spawnWave() {
      const n=this.progress.wave-1;
      const roles=this.rules.roles[n].split("/");
      this.layout.waves[n].forEach((p,i)=>{
        const spawn=n?this.vacant(point(p),.70,this.side*1.5,null,true):point(p);
        if(!spawn) throw Error("无可用波次入场位置");
        this.addEnemy(roles[i],spawn,3,this.rules.first[i],this.rules.interval[i]);
      });
    }
    reinforce() {
      if(this.onBoard().filter(u=>u.side===1).length>=3) return;
      const n=this.spawnSerial+1,role=n%4===3?"援":n%3===1?"远":"近";
      const gates=this.layout.gates;
      const spawn=this.vacant(point(gates[(n-3)%gates.length]),role==="援"?.9:.7);
      if(!spawn) return;
      const hp=role==="援"?9:this.rules.hp[role==="远"?1:0];
      const u=this.addEnemy(role,spawn,hp,4.3+n%3+(role==="援"?2.1:.565),role==="援"?10.5:11.3);
      this.phys.add(u);this.event("spawn",u,u,"增援",u.name+" 自入口增援");this.frame();
    }
    prepare(u,first=false) {
      if(!["精","援","首"].includes(u.role)||u.hp<=0) return;
      const targets=this.onBoard().filter(v=>v.side===0);
      const aim=closest(u,targets,u.role==="首"&&u.cycle===0);
      const dir=aim?normal(aim.x-u.x,aim.z-u.z,u.heading):u.heading||{dx:0,dz:1};
      u.heading=dir;
      if(aim) {
        const limited=n=>clamp(n,-this.side/2+u.radius,this.side/2-u.radius);
        u.lock=u.role==="首"&&u.cycle===0?{x:aim.x,z:aim.z}:{x:limited(aim.x-1.7*dir.dx),z:limited(aim.z-1.7*dir.dz)};
      } else u.lock={x:u.x,z:u.z};
      if(first||u.role==="首"||u.cycle===2) {
        const turns=this.units.filter(v=>v.side===0&&v.kind==="die"&&alive(v)).map(v=>v.next+(v.frozen?v.interval:0));
        if(turns.length) u.next=round(Math.max(u.next,Math.max(...turns)+.15));
      }
    }
    walk(u,dir,limit) {
      const from={x:u.x,z:u.z};
      if(limit<=0) return from;
      let done=0;
      for(let d=.05;d<limit+.05;d+=.05) {
        const v=Math.min(d,limit),next={x:from.x+v*dir.dx,z:from.z+v*dir.dz};
        if(!this.clearAt(next,u.radius,u)) {
          let left=done,right=v;
          for(let n=0;n<7;n++){
            const mid=(left+right)/2;
            if(this.clearAt({x:from.x+mid*dir.dx,z:from.z+mid*dir.dz},u.radius,u))left=mid;
            else right=mid;
          }
          done=left;break;
        }
        done=v;if(v===limit) break;
      }
      return {x:from.x+done*dir.dx,z:from.z+done*dir.dz};
    }
    intent(u) {
      if(!u||u.kind!=="enemy"||!alive(u)||u.frozen) return null;
      const targets=this.onBoard().filter(v=>v.side===0);
      let spec={name:"",shape:"target",x:u.x,z:u.z,dx:0,dz:1,radius:2.45,damage:2,targets:[],angle:360,locked:false,strong:false,visible:false,landing:{x:u.x,z:u.z}};
      const forward=u.heading||{dx:0,dz:1};
      if(u.role==="首"&&u.cycle===0) {
        Object.assign(spec,u.lock,{name:"净炎之雨",shape:"circle",radius:1.85,damage:8,strong:true,locked:true,visible:true});
      } else if(u.role==="精"||u.role==="首") {
        const boss=u.role==="首",leap=boss||u.cycle===2;
        const center=leap?u.lock:this.walk(u,forward,2);
        const landing=leap?(this.vacant(center,u.radius,1.50,u)||{x:u.x,z:u.z}):center;
        Object.assign(spec,center,forward,{name:boss?"咆哮之火":leap?"战争的践踏":"侵略的铁蹄",shape:"fan",radius:boss?3.65:leap?2.95:2.65,angle:boss?160:leap?116:100,damage:leap?8:3,strong:leap,locked:leap,visible:true,landing});
      } else {
        const ranged=u.role==="远",heavy=u.role==="援",strong=heavy&&u.cycle===2;
        let destination=closest(u,targets);
        if(this.mode==="舱") destination=this.units.find(v=>v.kind==="pod" && alive(v))||destination;
        if(this.mode==="车") destination=point(this.layout.route[this.progress.car]);
        if(this.mode==="站") destination=this.layout.points.map(point).sort((a,b)=>dist(u,a)-dist(u,b))[0];
        const dir=destination?normal(destination.x-u.x,destination.z-u.z):forward;
        const stop=this.rules.spawnFirst ? .75 : ranged ? 3 : 1.6;
        const landing=destination?this.walk(u,dir,Math.min(ranged?1.05:strong?2.1:2,Math.max(0,dist(u,destination)-stop))):{x:u.x,z:u.z};
        Object.assign(spec,landing,dir,{name:ranged?"无影虚击":heavy?(strong?"砍伐指令":"解体指令"):"狩猎之刃",radius:ranged?7:strong?2.65:2.45,damage:strong?6:2,strong,visible:heavy,landing});
      }
      const inRange=targets.filter(v=>{
        if(!within(v,spec,spec.radius)) return false;
        if(spec.shape!=="fan"||dist(v,spec)<1e-7) return true;
        return ((v.x-spec.x)*spec.dx+(v.z-spec.z)*spec.dz)/dist(v,spec)>=Math.cos(spec.angle*Math.PI/360)-1e-7;
      });
      const selected=spec.shape==="target"?[closest(spec,inRange)].filter(Boolean):inRange;
      spec.targets=selected.map(v=>v.id);
      spec.damage=Math.max(1,Math.round(spec.damage*this.challenge.attack));
      return spec;
    }
    enemyTurn(u) {
      const spec=this.intent(u);if(!spec) return;
      this.event("enemy",u,null,spec.name,u.name+" · "+spec.name,0,{x:spec.x,z:spec.z,shape:spec.shape,strong:spec.strong});
      if(dist(u,spec.landing)>1e-6) {
        this.frame();this.clock+=.20;
        this.phys.teleport(u.id,spec.landing.x,spec.landing.z);this.frame();
      }
      const targets=spec.targets.map(id=>this.index.get(id));
      if(spec.name==="净炎之雨") this.fires.push({x:spec.x,z:spec.z,radius:1.85,ticks:2,next:round(this.time+10)});
      if(targets.length) hitGroup(this,u,targets.map(v=>[v,spec.damage]),spec.name,spec.strong?S.energyRules.heavyHit:S.energyRules.hit);
      else this.event("miss",u,null,spec.name,"攻击范围内无目标");
      if(this.result) return;
      for(const v of targets.filter(alive)) {
        const dir=normal(v.x-u.x,v.z-u.z,u.heading);
        const speed=(spec.strong?4.2:u.role==="精"?3:2.4)/v.mass;
        this.phys.push(v.id,dir.dx*speed,dir.dz*speed);
      }
      this.simulate();
      if(this.lastControl && this.control(this.circleState()[this.lastControl.slot])!==1) this.lastControl=null;
      if(!this.result && alive(u)) {u.cycle=(u.cycle+1)%(u.role==="首"?2:3);this.prepare(u);}
    }
    suggest(u=this.active) {
      if(!u) return null;
      const old={x:u.oldX??u.x,z:u.oldZ??u.z};
      const enemies=this.onBoard().filter(v=>v.side!==u.side&&v.kind!=="pod");
      const friends=this.onBoard().filter(v=>v.side===u.side&&v!==u&&v.kind==="die");
      const diagonal=u.side?1:-1;
      const aim=(p,power,dir=normal(diagonal,diagonal))=>({x:p.x,z:p.z,...dir,power});
      if(this.mode==="镜") {
        const target=closest(old,enemies);if(!target) return aim(old,.221);
        const candidates=[target];
        for(const r of [.6,1.3,2.1]) for(let i=0;i<8;i++) candidates.push({x:target.x+r*Math.cos(i*Math.PI/4),z:target.z+r*Math.sin(i*Math.PI/4)});
        candidates.push(...friends);
        const edge=this.side/2-u.size/2;
        const options=candidates.map(p=>({x:clamp(p.x,-edge,edge),z:clamp(p.z,-edge,edge)}));
        const score=p=>6-dist(p,target)+1.5*enemies.filter(v=>within(v,p,2.7)).length+2*friends.filter(v=>within(v,p,1.1)).length-(this.layout.pillars.some(([x,z,r])=>dist(p,{x,z})<r+u.size/2+.2)?8:0);
        return aim(options.sort((a,b)=>score(b)-score(a))[0],.221);
      }
      if(this.mode==="车"||this.mode==="站") {
        let circles;
        if(this.mode==="车") circles=[{p:point(this.layout.route[this.progress.car]),radius:3}];
        else circles=this.layout.points.map((p,i)=>({p:point(p),radius:2.55,value:this.progress.points[i]})).sort((a,b)=>a.value-b.value||this.control(this.occupants(a.p,a.radius))-this.control(this.occupants(b.p,b.radius)));
        for(const {p,radius} of circles) {
          const threats=enemies.filter(v=>within(v,p,radius)).sort((a,b)=>dist(b,p)-dist(a,p)||a.id-b.id);
          if(threats.length) {
            const v=threats[0];return aim(v,.43,normal(v.x-p.x,v.z-p.z,{dx:1,dz:0}));
          }
          if(!friends.some(v=>within(v,p,radius))) {
            const candidates=[[0,0],[.6,0],[-.6,0],[0,.6],[0,-.6]].map(([dx,dz])=>({x:p.x+dx,z:p.z+dz}));
            const clearance=t=>Math.min(...this.layout.pillars.map(([x,z,r])=>dist(t,{x,z})-r));
            candidates.sort((a,b)=>clearance(b)-clearance(a));
            return aim(candidates[0],.22);
          }
        }
      }
      if(this.mode==="舱") {
        const pod=this.units.find(v=>v.kind==="pod");
        if(pod && pod.hp<=7) {
          const threat=enemies.slice().sort((a,b)=>a.next-b.next).find(v=>this.intent(v)?.targets.includes(pod.id));
          if(threat) {
            const away=normal(pod.x-threat.x,pod.z-threat.z);
            if(["娜塔莎","三月七"].includes(u.name)) return aim({x:pod.x+.7*away.dx,z:pod.z+.7*away.dz},.25,away);
            return aim(threat,.38,{dx:-away.dx,dz:-away.dz});
          }
        }
      }
      if(u.name==="丹恒") {
        let pair=null,gap=5.5;
        for(let i=0;i<enemies.length;i++) for(let j=i+1;j<enemies.length;j++) {
          const a=enemies[i],b=enemies[j],d=dist(a,b);
          if(d<gap) {pair=dist(old,a)<=dist(old,b)?[a,b]:[b,a];gap=d;}
        }
        if(pair) return aim(pair[0],.48,normal(pair[1].x-pair[0].x,pair[1].z-pair[0].z));
      }
      const target=(["首","精"].includes(this.mode)?enemies.find(v=>v.role===this.mode):null)||closest(old,enemies);
      if(target) {
        const candidates=[target];
        if(["黑塔","开拓者"].includes(u.name)) for(const v of enemies) if(v!==target&&within(v,target,2.7)) candidates.push({x:(v.x+target.x)/2,z:(v.z+target.z)/2});
        const score=p=>enemies.filter(v=>within(v,p,2.7)).length;
        return aim(candidates.sort((a,b)=>score(b)-score(a)||dist(a,target)-dist(b,target))[0],.35);
      }
      const fallback=this.layout.route?point(this.layout.route[this.progress.car]):this.layout.points?this.layout.points.map(point).sort((a,b)=>dist(a,old)-dist(b,old))[0]:closest(old,friends)||old;
      return aim(fallback,.22);
    }
  }
  S.Engine=Engine;
})();
