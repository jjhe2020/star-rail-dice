(() => {
  "use strict";
  const S=globalThis.Station ||= {};
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const distance=(x,z,u)=>Math.sqrt((x-u.x)**2+(z-u.z)**2);
  const live=u=>u.hp>0&&!u.removed;
  const circle=(a,r,i=0)=>({x:a[0],z:a[1],r,i});
  const reach=(d,r)=>clamp((r+.65-d)/1.3,0,1);
  // Median travel after clearing the target, measured on an empty board with independent throws.
  function drift(p,u) {
    const rolling=p<=.20?p*6:p<=.38?1.20+(p-.20)*18.6:4.55+(p-.38)*15;
    return rolling*(u.force||1)*(.70+.30*u.bounce)+10*p*((u.force||1)-1);
  }
  function inspect(e,u){
    const pieces=e.units.filter(v=>live(v)&&!v.held&&v!==u);
    const foe=pieces.filter(v=>v.side!==u.side&&v.kind!=="pod");
    const ally=pieces.filter(v=>v.side===u.side);
    const pod=ally.find(v=>v.kind==="pod");
    const zones=e.mode==="车"?[circle(e.layout.route[e.progress.car],3)]:e.mode==="站"?e.layout.points.map((p,i)=>circle(p,2.55,i)):[];
    for(const z of zones){
      z.ours=ally.filter(v=>v.kind==="die"&&distance(z.x,z.z,v)<=z.r).length;
      z.foes=foe.filter(v=>distance(z.x,z.z,v)<=z.r);
      z.progress=e.mode==="站"?e.progress.points[z.i]:e.progress.car;
    }
    const orders=[];
    for(const v of foe){
      if(v.kind!=="enemy") continue;
      const i=e.intent(v);
      if(i) orders.push({...i,owner:v,urgency:1/(1+.13*Math.max(0,v.next-e.time)),cone:Math.cos(i.angle*Math.PI/360)});
    }
    const importance=new Map();
    for(const v of foe){
      const threat=orders.find(i=>i.owner===v);
      let w=1+(v.role===e.mode&&["首","精"].includes(e.mode)?1.7:0);
      if(pod && threat?.targets.includes(pod.id))w+=.65+(1-pod.hp/pod.maxHp)*1.3;
      if(v.role==="援"&&e.mode==="舱")w+=.4;
      if(zones.some(z=>z.foes.includes(v)))w+=.65;
      importance.set(v,w);
    }
    const faceOdds=who=>{
      const f=who.faces;
      return [f.filter(t=>t==="普").length/6,
        e.sp[who.side]>0?f.filter(t=>t==="技").length/6:0,
        who.energy>=who.maxEnergy?f.filter(t=>t==="终").length/6:0];
    };
    const friendly=new Map();
    for(const v of ally.filter(a=>a.kind==="die")){
      const [b,s,g]=faceOdds(v);
      const hasTarget=foe.some(w=>distance(v.x,v.z,w)<4);
      friendly.set(v,.55+b*S.combat.damageAmount(v,null,2+v.cone)+s*(hasTarget?3:1.3)+g*(hasTarget?4:2));
    }
    return {e,u,foe,ally,pieces,pod,zones,orders,importance,friendly,odds:faceOdds(u),bound:e.side/2-u.size*.54};
  }
  function hitValue(c,v,n,source=c.u){
    if(!v)return 0;
    n=S.combat.damageAmount(source,v,n);
    const hp=v.hp+v.shield;
    // Finishing a piece before its next activation saves a whole incoming action.
    return (Math.min(n,hp)+Math.min(1,n/hp)*.7+(n>=hp?2.8:0))*c.importance.get(v);
  }
  function danger(c,x,z){
    let loss=0;
    for(const o of c.orders){
      const d=distance(x,z,o),r=reach(d,o.radius);
      if(!r)continue;
      if(o.shape==="fan"&&d>.01&&((x-o.x)*o.dx+(z-o.z)*o.dz)/d<o.cone)continue;
      loss+=r*S.combat.damageAmount(o.owner,c.u,o.damage)*o.urgency*(o.shape==="target"?.63:1);
    }
    for(const f of c.e.fires)loss+=S.combat.damageAmount(null,c.u,2)*reach(distance(x,z,f),f.radius)/(1+.12*Math.max(0,f.next-c.e.time));
    return loss;
  }
  function placement(c,x,z){
    const {u,foe,ally,odds:[b,s,g]}=c;
    const ultBonus=u.eidolon>=5?2:0;
    let near=null,far=null,d=Infinity,furthest=-1,area=0,areaH=0,haste=0,allHeal=0;
    let shield=null,injured=null,sd=Infinity,hd=Infinity;
    for(const v of foe){
      const l=distance(x,z,v);
      if(l<d){near=v;d=l}if(l>furthest){far=v;furthest=l}
      const inside=reach(l,4.1);
      if(inside){area+=inside*hitValue(c,v,3+ultBonus);areaH+=inside*hitValue(c,v,u.strength+(v.hp*2>=v.maxHp?2:0));}
    }
    if(u.hp<u.maxHp){injured=u;hd=0}
    for(const v of ally){
      const l=distance(x,z,v);
      if(l<sd){shield=v;sd=l}
      if(v.hp<v.maxHp&&l<hd){injured=v;hd=l}
      if(v.kind==="die"&&!v.haste)haste+=reach(l,5.8)*clamp((v.next-c.e.time)/4,0,2);
      if(v.hp<v.maxHp)allHeal+=reach(l,5.8)*healValue(c,v,u.strength+3+ultBonus);
    }
    let skill=0,ultimate=0;
    switch(u.name){
      case "三月七":{
        const target=shield||u;
        const incoming=c.orders.reduce((n,o)=>n+(o.targets.includes(target.id)?S.combat.damageAmount(o.owner,target,o.damage)*o.urgency:0),0);
        const worth=target===c.pod?1.7:1;
        skill=Math.max(0,u.strength+(target!==u?u.ring:0)-target.shield)*worth*(.42+Math.min(1.6,incoming/3));
        ultimate=area+(near&&d<4.1?2.2:0);break;
      }
      case "丹恒":
        skill=hitValue(c,near,u.strength+Number(u.cone>0))+(near&&!near.slow?1.7*reach(d,3.6):0);
        ultimate=hitValue(c,far,(far?.slow?8:6)+ultBonus);break;
      case "黑塔":
        skill=areaH;ultimate=area*(ultBonus?7/5:1.65);break;
      case "艾丝妲":
        skill=hitValue(c,near,u.strength+Number(u.cone>0))+(near?1.8:0);ultimate=1+haste*1.7;break;
      case "娜塔莎":
        skill=injured?healValue(c,injured,u.strength)+(injured.kind==="die"&&injured.healTicks===0?1:0):0;
        ultimate=allHeal+healValue(c,u,u.strength+3+ultBonus);break;
      case "开拓者":{
        const a=hitValue(c,near,u.strength+Number(u.cone>0)), f=hitValue(c,near,u.strength+4+ultBonus);
        let splash=0,wider=0;
        if(near)for(const v of foe)if(v!==near){const gap=distance(near.x,near.z,v);splash+=reach(gap,2.7)*hitValue(c,v,2);wider+=reach(gap,3.8)*hitValue(c,v,4+ultBonus)}
        skill=reach(d,5.2)*(a+splash);ultimate=reach(d,7.5)*(f+wider);break;
      }
    }
    let value=b*hitValue(c,near,2+u.cone)+s*skill+g*ultimate;
    const dmg=danger(c,x,z), available=u.hp+u.shield;
    value-=dmg*(available<=5?.92:available<=9?.57:.29);
    // A held ally cannot contest. For a full station one extra friendly only matters if control is threatened.
    for(const a of c.zones){
      const hold=reach(distance(x,z,a),a.r-.17);
      const bonus=c.e.mode==="站"&&a.progress===3?.30:1;
      value+=hold*(a.ours?.85:(a.foes.length?5.7:14))*bonus;
    }
    return value;
  }
  function healValue(c,v,n){
    return Math.min(n,v.maxHp-v.hp)*(v===c.pod?1.9:v.hp/v.maxHp<.42?1.55:.8);
  }
  function reflect(x,b){
    if(x>b)return Math.max(-b,b-(x-b)*.55);
    if(x< -b)return Math.min(b,-b+(-b-x)*.55);
    return x;
  }
  function evaluate(c,shot,noise=0){
    const {u,bound}=c,{x,z,dx,dz,power:p}=shot;
    const roll=drift(p,u)*(1+noise*.27);
    const lateral=noise*(.18+4*p*p);
    const ex=reflect(x+dx*roll-dz*lateral,bound),ez=reflect(z+dz*roll+dx*lateral,bound);
    let score=placement(c,ex,ez);
    const back=4.5*p, length=back+Math.max(.1,roll),sx=x-back*dx,sz=z-back*dz;
    let best=0,second=0,first=Infinity;
    for(const v of c.pieces){
      const along=(v.x-sx)*dx+(v.z-sz)*dz;
      const t=clamp(along,0,length);
      const gap=distance(sx+t*dx,sz+t*dz,v);
      const radius=u.size*.55+v.radius, chance=clamp((radius+.40-gap)/(.60+1.6*p*p),0,1);
      if(!chance)continue;
      const contact=chance*(1-.17*t/length);
      let gain=0;
      if(v.kind==="die"){
        if(v.side===u.side) gain=c.friendly.get(v)*(.12+.84*Math.min(1,p/.44));
        else gain=-1.35*Math.min(1,p/.4);
      }
      if(v.side!==u.side){
        if(u.name==="丹恒")gain+=hitValue(c,v,2);
        const push=(.55+5.3*p)*u.mass/(u.mass+v.mass)*2;
        if(v.kind==="enemy")for(const w of c.foe){
          if(w===v||w.kind!=="enemy")continue;
          const along2=(w.x-v.x)*dx+(w.z-v.z)*dz;
          if(along2<=0||along2>push+v.radius+w.radius)continue;
          const t2=Math.min(push,along2),gap2=distance(v.x+t2*dx,v.z+t2*dz,w);
          const chance2=clamp((v.radius+w.radius+.35-gap2)/.9,0,1)*clamp(p/.38,0,1);
          gain+=chance2*(hitValue(c,v,2,null)+hitValue(c,w,2,null))*.66;
        }
        for(const a of c.zones){
          if(!a.foes.includes(v))continue;
          const after=distance(reflect(v.x+push*dx,bound),reflect(v.z+push*dz,bound),a);
          gain+=clamp((after-a.r+.35)/.95,0,1)*(a.ours?7.6:4.5);
        }
        if(c.pod){
          const before=distance(v.x,v.z,c.pod),after=distance(v.x+push*dx,v.z+push*dz,c.pod);
          if(before<4)gain+=clamp(after-before,-2,2)*.85;
        }
      }
      if(v===c.pod&&p>.35)gain-=1.25;
      const impact=contact*gain;
      if(impact>best){second=best;best=impact}else if(impact>second)second=impact;
      if(impact<0)score+=impact;
      first=Math.min(first,t/length);
    }
    score+=best+second*.36;
    for(const [px,pz,r] of c.e.layout.pillars){
      const t=clamp((px-sx)*dx+(pz-sz)*dz,0,length);
      const gap=Math.hypot(px-sx-t*dx,pz-sz-t*dz);
      if(gap<r+u.size*.42&&t/length<first+.15)score-=1.6+2.6*p;
    }
    return score-p*(.55+.40*p)-.008*distance(x,z,u);
  }
  function candidates(c,attempt){
    const {u,foe,ally,pieces,zones,bound}=c;
    const anchors=[...foe,...ally,...zones];
    const output=[],seen=new Set();
    function add(x,z,dx,dz,power){
      const norm=Math.hypot(dx,dz);if(norm<.0001)return;
      x=clamp(x,-bound,bound);z=clamp(z,-bound,bound);dx/=norm;dz/=norm;
      const key=[Math.round(x*7),Math.round(z*7),Math.round(dx*7),Math.round(dz*7),Math.round(power*100)].join("/");
      if(!seen.has(key)){seen.add(key);output.push({x,z,dx,dz,power})}
    }
    // Include the current position and useful open ground between enemies, allies, or the two marker circles.
    anchors.push({x:u.oldX??u.x,z:u.oldZ??u.z});
    for(let i=0;i<foe.length;i++)for(let j=i+1;j<foe.length;j++){
      const a=foe[i],b=foe[j];if(distance(a.x,a.z,b)<6)anchors.push({x:(a.x+b.x)/2,z:(a.z+b.z)/2});
    }
    const heading=(attempt%5)*.31+Math.PI*.25;
    for(let i=0;i<anchors.length;i++){
      const a=anchors[i],angles=[heading+(i%4)*Math.PI*.5];
      if(a.id||i<4){
        const nearest=pieces.filter(v=>v!==a).sort((v,w)=>distance(a.x,a.z,v)-distance(a.x,a.z,w));
        for(const v of nearest.slice(0,2))angles.push(Math.atan2(v.z-a.z,v.x-a.x));
        for(const zone of zones)angles.push(Math.atan2(a.z-zone.z,a.x-zone.x));
        if(c.pod&&a!==c.pod)angles.push(Math.atan2(a.z-c.pod.z,a.x-c.pod.x));
      }
      for(const angle of angles){
        const dx=Math.cos(angle),dz=Math.sin(angle);
        for(const power of [.09,.28,.48,.72]){
          add(a.x,a.z,dx,dz,power);
          if(power<=.28){const roll=drift(power,u);add(a.x-roll*dx,a.z-roll*dz,dx,dz,power)}
        }
      }
    }
    return {list:output,add};
  }
  // Actions with close aim points can reach different places; actions with very
  // similar landings and impact paths make poor branches of the same decision.
  function different(a,b){
    const apart=Math.hypot(a.x-b.x,a.z-b.z);
    return apart>1.45 || Math.abs(a.power-b.power)>.24 ||
      (Math.max(a.power,b.power)>.22 && a.dx*b.dx+a.dz*b.dz<.53);
  }
  function strategyShots(c){
    const {e,u,pod,foe,ally,zones,orders,bound}=c,shots=[];
    const aim=(x,z,dx,dz,power)=>{
      const n=Math.hypot(dx,dz);
      return {x:clamp(x,-bound,bound),z:clamp(z,-bound,bound),dx:n>1e-6?dx/n:0,dz:n>1e-6?dz/n:1,power};
    };
    // A short drop parks a piece. Approach from the centre side to keep the launch away from walls.
    const park=p=>aim(p.x,p.z,p.x,p.z,.035);
    const push=(v,away,power)=>aim(v.x,v.z,v.x-away.x,v.z-away.z,power);
    if(pod){
      // Park closer to an attacker's predicted landing than the pod. A surface between two attackers can intercept both.
      const threats=orders.filter(o=>o.shape==="target"&&o.targets.includes(pod.id)).sort((a,b)=>a.owner.next-b.owner.next);
      if(threats.length){
        const first=threats[0],gap=distance(pod.x,pod.z,first)||1;
        if(threats.length>1){
          const other=threats[1],d=distance(pod.x,pod.z,other)||1;
          shots.push(park({x:pod.x+1.05*((first.x-pod.x)/gap+(other.x-pod.x)/d),z:pod.z+1.05*((first.z-pod.z)/gap+(other.z-pod.z)/d)}));
        }
        shots.push(park({x:pod.x+1.35*(first.x-pod.x)/gap,z:pod.z+1.35*(first.z-pod.z)/gap}));
        shots.push(push(first.owner,pod,.43));
      }
    }
    for(const zone of zones){
      if(zone.foes.length){
        // Eject the defender closest to the border. Recoil can leave our own die in the circle.
        const blocker=zone.foes.reduce((a,b)=>distance(zone.x,zone.z,a)>=distance(zone.x,zone.z,b)?a:b);
        shots.push(push(blocker,zone,.36));
      } else if(zone.ours===0 && (e.mode==="车"||zone.progress<3)){
        shots.push(park(zone));
      }
    }
    if(e.mode==="车"&&e.progress.car<3){
      const a=zones[0],b=circle(e.layout.route[e.progress.car+1],3);
      // A single parked die can hold the overlap for two consecutive departures.
      shots.push(park({x:(a.x+b.x)/2,z:(a.z+b.z)/2}));
      if(a.ours&&!a.foes.length)shots.push(park(b));
    }
    for(const o of orders){
      if(!o.strong||!o.locked)continue;
      const endangered=ally.filter(v=>v.kind==="die"&&v.next>o.owner.next&&o.targets.includes(v.id)&&v.hp+v.shield<=o.damage);
      if(endangered.length){
        const v=endangered[0];
        shots.push(push(v,o,.48));
      }
    }
    if(u.name==="丹恒"){
      const target=foe.find(v=>v.hp+v.shield<=2&&(v.role===e.mode||foe.length===1));
      if(target)shots.push(aim(target.x,target.z,target.x,target.z,.055));
    }
    return shots;
  }

  function rankShots(c,attempt,alternatives){
    const choices=candidates(c,attempt),shortlist=[],rated=[];
    function consider(shot){
      const score=evaluate(c,shot);
      if(alternatives)rated.push({shot,score});
      if(shortlist.length===5&&score<=shortlist[4].score)return;
      let i=shortlist.findIndex(a=>score>a.score);if(i<0)i=shortlist.length;
      shortlist.splice(i,0,{score,shot});if(shortlist.length>5)shortlist.pop();
    }
    for(const shot of choices.list)consider(shot);
    const mark=choices.list.length;
    for(const {shot} of shortlist.slice(0,3)){
      const {x,z,dx,dz,power}=shot,heading=Math.atan2(dz,dx);
      for(const da of [-.22,0,.22])for(const dp of [-.09,.09]){
        const p=clamp(power+dp,.025,.92),a=heading+da;
        choices.add(x,z,Math.cos(a),Math.sin(a),p);
      }
      for(const v of [-.55,.55]){choices.add(x-v*dz,z+v*dx,dx,dz,power);choices.add(x+v*dx,z+v*dz,dx,dz,power)}
    }
    for(let i=mark;i<choices.list.length;i++)consider(choices.list[i]);
    const robust=o=>o.score*.4+.3*(evaluate(c,o.shot,-1)+evaluate(c,o.shot,1));
    const local=shortlist.map(o=>({shot:o.shot,prior:robust(o)})).sort((a,b)=>b.prior-a.prior)[0];
    if(!alternatives)return [local];
    const beam=[local];
    function addBranch(shot,strategic=false){
      if(beam.length>=5||!shot||beam.some(({shot:b})=>strategic
        ? Math.hypot(shot.x-b.x,shot.z-b.z)<.35&&Math.abs(shot.power-b.power)<.07&&shot.dx*b.dx+shot.dz*b.dz>.9
        : !different(shot,b)))return;
      beam.push({shot,prior:robust({shot,score:evaluate(c,shot)}),strategic});
    }
    for(const shot of strategyShots(c))addBranch(shot,true);
    if(beam.length<4)addBranch(c.e.suggest(c.u));
    for(const o of rated.sort((a,b)=>b.score-a.score)){
      if(beam.length>=4)break;
      addBranch(o.shot);
    }
    return beam;
  }
  function quickPlan(e,options={}){
    const u=options.actor||e.active;
    if(!u||!live(u)||e.result)return null;
    return rankShots(inspect(e,u),options.attempt??e.attempt??0,false)[0].shot;
  }

  // Evaluate the resulting public board, including objectives that settle only
  // at their clock and the health of pieces that will actually get another turn.
  function positionValue(e){
    const mode=e.mode,g=e.progress;
    let score=0,army=0,life=0;
    for(const v of e.units){
      if(v.side===0){
        if(v.kind==="pod"){
          score+=1.35*v.hp+Math.min(7,v.hp)*1.65+.8*v.shield;
        }else if(live(v)){
          army++;life+=v.hp;
          score+=.48*v.hp+.22*v.shield+.012*v.energy+1.5*v.hp/v.maxHp;
        }
      }else{
        const primary=(mode==="首"||mode==="精")&&v.role===mode;
        if(mode==="清"||mode==="舱")score+=(v.maxHp-v.hp)*(mode==="清"?.74:.85);
        else if(primary)score-=1.65*v.hp;
        else score-=(mode==="会"||mode==="镜"?1.12:.58)*v.hp;
        if(!live(v))continue;
        if(v.frozen)score+=2.4;
        if(v.kind==="enemy"){
          const order=e.intent(v);
          if(!order)continue;
          const urgency=1/(1+.38*Math.max(0,v.next-e.time));
          for(const id of order.targets){
            const target=e.index.get(id),hp=target.hp+target.shield;
            const damage=S.combat.damageAmount(v,target,order.damage);
            const risk=Math.min(damage,hp)*.50+(damage>=hp?6:0);
            score-=urgency*risk*(target.kind==="pod"?2.4:1);
          }
        }
      }
    }
    score+=army*4+Math.min(life,14)*.5+Math.min(army,2)*3.2;
    score+=Math.min(2,e.sp[0])*.95+Math.min(5,e.sp[0])*.16;
    if(mode==="舱")score+=g.score*6;
    if(mode==="清"||mode==="会")score+=g.kills*2;
    if(mode==="站"||mode==="车"){
      score+=mode==="站"?7*(g.points[0]+g.points[1])+3*Math.min(...g.points):12*g.car;
      if(!e.result){
        const circles=e.circleState();
        for(let i=0;i<circles.length;i++){
          const [ours,theirs]=circles[i],full=mode==="站"&&g.points[i]===3;
          score+=ours&&!theirs?(full?1:7):theirs&&!ours?-5:ours?1:0;
        }
      }
    }
    if(e.result)score+=e.result.win?35:-80;
    return score;
  }
  function shouldSearch(c){
    if(c.e.mode==="镜" || c.u.eidolon>0)return true;
    const low=c.u.hp+c.u.shield<=c.u.maxHp*.55;
    const threatened=c.orders.some(o=>o.targets.length&&o.owner.next-c.e.time<4);
    return low||threatened||c.e.mode==="舱"||c.e.mode==="精"||c.e.mode==="首"||
      (c.zones.length>0&&c.e.clocks.some(k=>k.kind==="objective"&&k.next-c.e.time<3.6))||
      c.e.throwCount%4===0;
  }
  // Common random numbers: candidates face the same independent hypothetical
  // starts. None of these seeds are derived from the battle seed or RNG states.
  function scenarioSeeds(e){
    const turn=Math.imul(1+e.throwCount,0x9e3779b1)^Math.imul(e.active.id,0x85ebca6b)^e.boardId.charCodeAt(0);
    return [(turn^0xb7e15162)>>>0,(Math.imul(turn^0xc0ffee,0x27d4eb2d)^0x4f6cdd1d)>>>0];
  }
  function robustMean(samples){
    const mean=(samples[0]+samples[1])*.5;
    return .75*mean+.25*Math.min(...samples);
  }
  function* planSteps(e,options={}){
    const u=options.actor||e.active;
    if(!u||!live(u)||e.result)return null;
    if(e.planning||u!==e.active||u.side!==0)return quickPlan(e,options);
    const c=inspect(e,u),attempt=options.attempt??e.attempt??0;
    const deep=shouldSearch(c),beam=rankShots(c,attempt,deep);
    if(!deep||beam.length<2)return beam[0].shot;
    const seeds=scenarioSeeds(e),base=positionValue(e);
    // Compare all root moves after one real throw. Spend the second ply on the
    // leading alternatives, with its action chosen from each resulting board.
    const contenders=[];
    for(const b of beam){
      const futures=[];
      for(const seed of seeds){
        const branch=e.forkForPlanning(seed);
        try{
          branch.shot(b.shot);
          futures.push({branch,value:positionValue(branch)-base});
        }catch(error){
          if(!String(error.message).includes("骰子未能稳定"))throw error;
          futures.push({branch:null,value:-90});
        }
        yield;
      }
      const prior=.68*clamp(b.prior-beam[0].prior,b.strategic?-2:-7,2);
      contenders.push({shot:b.shot,futures,prior,value:prior+robustMean(futures.map(f=>f.value))});
    }
    contenders.sort((a,b)=>b.value-a.value);
    let best=contenders[0].shot,bestValue=-Infinity;
    // An interception or a departure setup often has its first payoff only
    // after the following throw. Keep these branches through the full horizon.
    const finalists=c.pod||c.zones.length?contenders:contenders.slice(0,2);
    for(const b of finalists){
      const samples=[];
      for(const f of b.futures){
        let next=f.value;
        if(f.branch&&!f.branch.result){
          try{
            f.branch.shot(quickPlan(f.branch));
            next=positionValue(f.branch)-base;
          }catch(error){
            if(!String(error.message).includes("骰子未能稳定"))throw error;
            next=-90;
          }
          yield;
        }
        samples.push(.47*f.value+.53*next);
      }
      const value=robustMean(samples)+b.prior;
      if(value>bestValue){best=b.shot;bestValue=value}
    }
    return best;
  }
  function plan(e,options={}){
    const steps=planSteps(e,options);
    let step=steps.next();
    while(!step.done)step=steps.next();
    return step.value;
  }
  S.Tactician={plan,quickPlan,planSteps};
  S.Engine.prototype.plan=function(options){return plan(this,options)};
})();
