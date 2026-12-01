/* Fixed-step rigid-body simulation. The renderer consumes trajectories; gameplay
   receives contacts and independently settled dice before the next physics step. */
(function (root) {
  "use strict";
  const Station = root.Station || (root.Station = {});
  const C = root.CANNON || (typeof require === "function" && require("./vendor/cannon.min.js"));
  const STEP = 1 / 120;
  const down = new C.Quaternion();
  down.setFromEuler(-Math.PI / 2, 0, 0);
  const upright = new C.Quaternion();
  upright.setFromEuler(Math.PI / 2, 0, 0);
  const identity = new C.Quaternion();
  const isDie = u => u.kind === "die" || u.kind === "hero";
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const headings = [];
  for (let i=0;i<4;i++) for(let j=0;j<4;j++) for(let k=0;k<4;k++) {
    const q=new C.Quaternion();
    q.setFromEuler(i*Math.PI/2,j*Math.PI/2,k*Math.PI/2);
    if(!headings.some(r=>Math.abs(r.x*q.x+r.y*q.y+r.z*q.z+r.w*q.w)>0.99999)) headings.push(q);
  }
  function topFace(q) {
    const {x,y,z,w}=q;
    const ux=2*(x*y+w*z), uy=1-2*(x*x+z*z), uz=2*(y*z-w*x);
    const heights=[uy,ux,uz,-uz,-ux,-uy]; let best=0;
    for(let i=1;i<6;i++) if(heights[i]>heights[best]+0.00001) best=i;
    return best+1;
  }
  function heightOf(u) {
    return isDie(u)?u.size:(u.kind==="pod"?1.10:(u.radius>=1?1.80:u.radius>=.88?1.50:1.20));
  }
  function vec(x,y,z){return new C.Vec3(x,y,z)}
  function makeCylinder(body,r,h,segments) {
    body.addShape(new C.Cylinder(r,r,h,segments),vec(0,0,0),upright);
  }

  class Physics {
    constructor(size, pillars=[], useBoundingBoxes=false) {
      this.size = size;
      this.records = new Map();
      this.world = new C.World();
      const world=this.world;
      world.gravity.set(0,-18,0);world.allowSleep=true;
      world.broadphase=new C.SAPBroadphase(world);world.broadphase.axisIndex=0;
      // A wall's enclosing sphere reaches across most of the board. In a
      // rollout the tighter box test avoids many empty narrow-phase calls.
      world.broadphase.useBoundingBoxes=useBoundingBoxes;
      world.solver.iterations=12;
      // This release clamps the solver's tangent lambda in impulse units.
      // Divide a sliding piece's Coulomb force across its support manifold,
      // then integrate it over the fixed step. Otherwise a flat die locks
      // to the floor almost instantly and cannot shove another die.
      const solve=world.solver.solve;
      world.solver.solve=function(dt,w){
        const groups=new Map();
        for(const eq of w.frictionEquations){
          const piece=eq.bi.ground?eq.bj:eq.bj.ground?eq.bi:null;
          if(!piece?.fixedRotation)continue;
          if(!groups.has(piece))groups.set(piece,[]);
          groups.get(piece).push(eq);
        }
        for(const eqs of groups.values())for(const eq of eqs){
          const fraction=2*dt/eqs.length;
          eq.minForce*=fraction;eq.maxForce*=fraction;
        }
        return solve.call(this,dt,w);
      };
      world.defaultContactMaterial.friction=.30;
      world.defaultContactMaterial.restitution=.56;
      world.defaultContactMaterial.contactEquationStiffness=2e7;
      this.materials=new Map();
      this.surface=this.material(1);
      const floor=new C.Body({mass:0,material:this.surface});
      floor.addShape(new C.Plane());floor.quaternion.copy(down);floor.ground=true;world.addBody(floor);
      for(const sign of [-1,1]){
        const end=size/2+.2;
        this.wall(sign*end,0,.2,size/2+.4);
        this.wall(0,sign*end,size/2+.4,.2);
      }
      for(const [x,z,r] of pillars) {
        const pillar=new C.Body({mass:0,material:this.surface,position:vec(x,1.4,z)});
        makeCylinder(pillar,r,2.8,16);world.addBody(pillar);
      }
      this.pillars=pillars;
      this.hits=[];
    }
    material(bounce) {
      if(this.materials.has(bounce))return this.materials.get(bounce);
      const material = new C.Material("surface-"+bounce);
      this.materials.set(bounce,material);
      for(const [factor,other] of this.materials){
        this.world.addContactMaterial(new C.ContactMaterial(material,other,{
          friction:.30,restitution:clamp(.56*Math.sqrt(bounce*factor),.12,.88),
          contactEquationStiffness:2e7,contactEquationRelaxation:3
        }));
      }
      return material;
    }
    wall(x,z,hx,hz) {
      const body=new C.Body({mass:0,material:this.surface,position:vec(x,3.5,z)});
      body.addShape(new C.Box(vec(hx,4,hz)));this.world.addBody(body);
    }
    add(unit) {
      if(this.records.has(unit.id))return this.records.get(unit.id);
      const die=isDie(unit), height=heightOf(unit);
      const body=new C.Body({mass:unit.mass||1,material:this.material(die?(unit.bounce||1):.8),
        position:vec(unit.x,unit.y>0?unit.y:height/2,unit.z),fixedRotation:!die,
        allowSleep:true,sleepSpeedLimit:0,linearDamping:.52,angularDamping:.64});
      if(die){body.addShape(new C.Box(vec(unit.size/2,unit.size/2,unit.size/2)))}
      else makeCylinder(body,unit.radius,height,12);
      if(die&&Array.isArray(unit.q))body.quaternion.set(...unit.q);
      body.updateMassProperties();body.stationId=unit.id;
      const rec={unit,body,quiet:24,settled:true,sliding:false,supported:true,height};
      this.records.set(unit.id,rec);
      body.addEventListener("collide",event=>{
        const eq=event.contact, other=event.body;
        if(other.stationId==null || eq.getImpactVelocityAlongNormal()<.65)return;
        const a=unit.id,b=other.stationId;
        if(a<b)this.hits.push([a,b]);else this.hits.push([b,a]);
        const partner=this.records.get(b);
        if(partner&&isDie(unit)&&isDie(partner.unit)){
          for(const entry of [rec,partner]){
            if(entry.sliding){
              entry.sliding=false;entry.body.fixedRotation=false;entry.body.updateMassProperties();
            }
          }
        }
      });
      this.world.addBody(body);body.sleep();
      this.write(rec);
      return rec;
    }
    write(rec) {
      const {unit,body:b}=rec, p=b.position, q=b.quaternion;
      unit.x=p.x;unit.y=p.y;unit.z=p.z;
      unit.q=[q.x,q.y,q.z,q.w];
    }
    wakeAbove(rec) {
      const {body,unit,height}=rec;
      for(const entry of this.records.values()){
        if(entry===rec)continue;
        const p=entry.body.position, base=body.position;
        if(p.y<=base.y+.12 || p.y>base.y+height/2+entry.height*.89+.12)continue;
        if(Math.hypot(p.x-base.x,p.z-base.z)>(unit.radius||unit.size*.71)+(entry.unit.radius||entry.unit.size*.71)+.08)continue;
        entry.body.wakeUp();entry.settled=false;entry.quiet=0;
      }
    }
    remove(id) {
      const rec=this.records.get(id);if(!rec)return;
      this.wakeAbove(rec);
      this.world.removeBody(rec.body);this.records.delete(id);
    }
    lift(id){this.remove(id)}
    isSupported(id){return this.records.get(id)?.settled===true}
    teleport(id,x,z) {
      const rec=this.records.get(id);if(!rec)return;
      this.wakeAbove(rec);const b=rec.body;
      b.position.set(x,rec.height/2,z);b.aabbNeedsUpdate=true;
      b.velocity.setZero();b.angularVelocity.setZero();b.sleep();rec.settled=true;
      this.write(rec);
    }
    sync(units) {
      const live=new Set(units.filter(u=>u.hp>0&&!u.held).map(u=>u.id));
      for(const id of this.records.keys())if(!live.has(id))this.remove(id);
      for(const u of units){
        if(!live.has(u.id))continue;
        const rec=this.records.get(u.id);
        if(!rec)this.add(u);
        else{
          rec.unit=u;
          if(Math.abs(rec.body.position.x-u.x)+Math.abs(rec.body.position.z-u.z)>.0005)this.teleport(u.id,u.x,u.z);
        }
      }
    }
    push(id,vx,vz) {
      const r=this.records.get(id);if(!r)return;
      r.body.wakeUp();r.settled=false;r.quiet=0;
      if(isDie(r.unit)){r.sliding=true;r.body.fixedRotation=true;r.body.angularVelocity.setZero();r.body.updateMassProperties()}
      r.body.velocity.x=vx;r.body.velocity.z=vz;
    }
    throwDie(unit,shot,random=Math.random) {
      this.remove(unit.id);
      const rec=this.add(unit), b=rec.body;
      const p=clamp(Number(shot.power)||0,0,1);
      const length=Math.hypot(shot.dx,shot.dz)||1;
      const dx=shot.dx/length, dz=shot.dz/length, spread=(2*random()-1)*p*Math.PI/6;
      const dirX=dx*Math.cos(spread)-dz*Math.sin(spread),dirZ=dx*Math.sin(spread)+dz*Math.cos(spread);
      const drop=1.2+1.6*p,T=Math.sqrt(2*drop/18);
      const speed=10*p/T*(unit.force||unit.power||1);
      let vx=dirX*speed,vz=dirZ*speed, x=shot.x-10*p*dx,z=shot.z-10*p*dz;
      // Clip the virtual flight against the side walls before adding the body.
      const limit=this.size/2-unit.size*.86-.025;
      let enter=0,leave=T;
      for(const [start,v] of [[x,vx],[z,vz]]){
        if(Math.abs(v)<1e-7){if(Math.abs(start)>limit)enter=Infinity;continue}
        const a=(-limit-start)/v,b=(limit-start)/v;
        enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
      }
      const flight=enter<=leave?enter:T;
      x+=vx*flight;z+=vz*flight;
      if(enter>leave){if(x>limit&&vx>0||x<-limit&&vx<0)vx=0;if(z>limit&&vz>0||z<-limit&&vz<0)vz=0}
      b.position.set(clamp(x,-limit,limit),unit.size/2+Math.max(.06,drop-9*flight*flight),clamp(z,-limit,limit));
      const yaw=random()*Math.PI*2,tilt=new C.Quaternion();
      tilt.setFromAxisAngle(vec(Math.cos(yaw),0,Math.sin(yaw)),random()*Math.PI/12);
      tilt.mult(headings[Math.min(23,Math.floor(random()*24))],b.quaternion);
      // If the throw starts over a pillar, contact its roof rather than spawning inside it.
      for(const [px,pz,rad] of this.pillars){
        if(Math.hypot(b.position.x-px,b.position.z-pz)<rad+unit.size*.50)b.position.y=Math.max(b.position.y,2.8+unit.size*.87);
      }
      // A short pull at the centre of a tall enemy (or a stack) can start
      // inside its hull. Enter immediately above that support instead, so the
      // first impulse is a real contact, never a penetration correction.
      b.computeAABB();
      const halfY=b.position.y-b.aabb.lowerBound.y;
      for(const other of this.records.values()){
        if(other===rec)continue;
        const ob=other.body;ob.computeAABB();
        if(!ob.aabb.overlaps(b.aabb))continue;
        const footprint=isDie(other.unit)?other.unit.size*.71:other.unit.radius;
        if(Math.hypot(b.position.x-ob.position.x,b.position.z-ob.position.z)>unit.size*.70+footprint)continue;
        b.position.y=Math.max(b.position.y,ob.aabb.upperBound.y+halfY+.004);b.computeAABB();
      }
      const spin=random()*Math.PI*2, axis=vec(Math.cos(spin),random()*.5-.25,Math.sin(spin));
      axis.normalize();axis.scale(3+7*p,b.angularVelocity);
      b.velocity.set(vx,-18*flight,vz);b.aabbNeedsUpdate=true;
      b.fixedRotation=false;b.updateMassProperties();b.wakeUp();rec.settled=false;rec.quiet=0;
      this.write(rec);
    }
    frame(t) {
      return {t,poses:Array.from(this.records.values(),({unit})=>({id:unit.id,x:unit.x,y:unit.y,z:unit.z,q:unit.q.slice()}))};
    }
    settle(onStep,record=true) {
      const frames=record?[this.frame(0)]:[];
      const awake=()=>Array.from(this.records.values()).some(r=>!r.settled||r.body.sleepState!==C.Body.SLEEPING);
      let latePoses,displayPoses,omitted=0,lastMovement=240,lastEvent=0;
      let step=0;
      while(awake()) {
        step++;this.hits.length=0;
        for(const r of this.records.values()){
          r.body.linearDamping=r.supported?.52:.02;
          r.body.angularDamping=r.supported?.64:.02;
          r.supported=r.body.sleepState===C.Body.SLEEPING;
        }
        this.world.step(STEP);
        for(const eq of this.world.contacts){
          if(eq.ni.y>.14&&eq.bj.stationId!=null)this.records.get(eq.bj.stationId).supported=true;
          if(eq.ni.y<-.14&&eq.bi.stationId!=null)this.records.get(eq.bi.stationId).supported=true;
        }
        const settles=[];
        let recovered=false;
        for(const r of this.records.values()){
          const {body:b,unit}=r;
          if(b.sleepState===C.Body.SLEEPING && r.settled)continue;
          r.settled=false;
          const limit=this.size/2-(isDie(unit)?unit.size*.5:unit.radius);
          b.position.x=clamp(b.position.x,-limit,limit);b.position.z=clamp(b.position.z,-limit,limit);
          if(step>=240&&step%60===0){
            displayPoses??=new Map();
            const previous=displayPoses.get(b),q=b.quaternion;
            if(!previous||previous.p.distanceTo(b.position)>.015||
                Math.abs(previous.q.x*q.x+previous.q.y*q.y+previous.q.z*q.z+previous.q.w*q.w)<Math.cos(.03/2))lastMovement=step;
            if(previous){previous.p.copy(b.position);previous.q.copy(q)}
            else displayPoses.set(b,{p:b.position.clone(),q:q.clone()});
          }
          // A cylinder pushed against the board edge can carry a large outward
          // velocity while its centre is clamped and a die rests wedged against
          // it. Observe the last full second of real poses, including rotation.
          // This only changes the original solver's 40-second failure path.
          let jammed=false;
          if(step>=4680){
            latePoses??=new Map();
            let sample=latePoses.get(b);
            if(!sample){sample={step,p:b.position.clone(),q:b.quaternion.clone(),still:true};latePoses.set(b,sample)}
            const q=b.quaternion,s=sample.q;
            sample.still=sample.still&&sample.p.distanceTo(b.position)<.012&&Math.abs(q.x*s.x+q.y*s.y+q.z*s.z+q.w*s.w)>Math.cos(.025/2);
            if(step>4800&&step-sample.step>=120&&sample.still)
              jammed=this.world.contacts.some(eq=>eq.bi===b||eq.bj===b);
          }
          const slow=b.velocity.length()<.08&&b.angularVelocity.length()<.14;
          const tail=step>=720&&b.velocity.length()<.25&&b.angularVelocity.length()<.40;
          // A piece can rest on static friction against a pillar a few millimetres
          // above the floor. Give a motionless near-floor hull the same resting test.
          if(!r.supported&&step>=1440&&slow){
            b.computeAABB();
            r.supported=b.aabb.lowerBound.y<=.01;
          }
          r.quiet=r.supported&&slow?r.quiet+1:0;
          if(r.quiet>=24||(r.supported&&tail)||jammed){
            recovered||=jammed;
            r.settled=true;b.sleep();
            if(isDie(unit)){b.fixedRotation=false;b.updateMassProperties();r.sliding=false;settles.push({id:unit.id,face:topFace(b.quaternion)})}
          }
          this.write(r);
          if(!Number.isFinite(unit.x+unit.y+unit.z+unit.q[3])||(step>4800&&!r.settled))throw Error("骰子未能稳定，请重新出手");
        }
        const contacts=this.hits.sort((a,b)=>a[0]-b[0]||a[1]-b[1]).filter((a,i,s)=>!i||s[i-1][0]!==a[0]||s[i-1][1]!==a[1]);
        if(recovered&&!omitted){
          // Only the previously failing branch can compress idle replay time.
          // Keep every earlier contact, settlement and visibly moving sample.
          const keep=Math.max(lastEvent,lastMovement)+60;
          omitted=Math.max(0,step-keep-12);
          if(record&&omitted)while(frames.length&&frames.at(-1).t>keep*STEP)frames.pop();
        }
        let more=true;
        if(contacts.length||settles.length){
          lastEvent=step;
          if(onStep)more=onStep({contacts,settles,step:step-omitted})!==false;
        }
        if(record&&(step%4===0||!more||!awake()))frames.push(this.frame((step-omitted)*STEP));
        if(!more)break;
      }
      frames.duration=(step-omitted)*STEP;
      return frames;
    }
  }
  Station.Physics=Physics;
  Physics.topFace=topFace;
})(globalThis);

