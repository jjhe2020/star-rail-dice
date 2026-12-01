(function (S) {
  'use strict';
  const tiers=[['普','basic'],['技','skill'],['终','ultimate']];
  const fps=30,cellW=480,cellH=320,cols=6;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  function smooth(n){n=clamp(n,0,1);return n*n*(3-2*n)}
  const hues={march:'#9bdcf6',herta:'#bf9ee9',asta:'#ffc08c',natasha:'#91debe',stelle:'#f2c87c'};

  // Camera keys at wind-up and release. Angles are radians; focus is the
  // share of the distance from the caster to the intended subject.
  const shots={
    march:  {orbit:[-.36,.12],pitch:[.35,.69],zoom:[1.51,1.12],focus:[.18,.64],floor:[.79,.72]},
    herta:  {orbit:[.28,-.09],pitch:[.42,.31],zoom:[1.15,1.32],focus:[.31,.55],floor:[.77,.79]},
    stelle: {orbit:[-.39,.11],pitch:[.38,.29],zoom:[1.27,1.47],focus:[.25,.64],floor:[.70,.64]},
    asta:   {orbit:[.52,.11],pitch:[.40,.78],zoom:[1.59,1.10],focus:[.10,.58],floor:[.77,.69]},
    natasha:{orbit:[-.48,-.08],pitch:[.34,.63],zoom:[1.48,1.10],focus:[.14,.60],floor:[.77,.71]}
  };

  function view(arena,motion,clip) {
    const event=motion.event, src=arena.drawn.get(event.actor)||arena.snap.get(event.actor);
    if(!src)return;
    const {track,slug,key}=clip,hit=track.hit;
    const time=motion.spent*fps/1000;
    const frame=clamp(time<hit?time:Math.max(hit,time-clip.hold),0,track.frames-.001);
    const pose=Math.floor(frame);
    const origin=arena.proj(event.x??src.x,0,event.z??src.z);
    const recipients=(event.motionTargets||[]).map(r=>{
      const u=arena.drawn.get(r.id)||arena.snap.get(r.id);
      return {...r,point:arena.proj(r.x,(u?.y??.5)+.45,r.z),floor:arena.proj(r.x,.04,r.z)};
    });
    const primary=recipients[0];
    const face=motion.shot?.face ?? (primary && Math.abs(primary.point[0]-origin[0])>5
      ? Math.sign(primary.point[0]-origin[0]) : (origin[0]<arena.w*.60?1:-1));
    const ult=key==='ultimate', melee=slug==='herta'||slug==='stelle';
    const slam=ult&&slug==='herta';
    const aim=slam?primary?.floor:primary?.point;
    const flip=x=>face>0?x:1-x;
    const ground=track.grounds?.[0]||track.ground, tip=track.tips[hit];
    // The full flip occupies .94 of its cell above ground, including the raised hammer.
    // Fit the whole arc once for this camera, keeping the contact point on the board.
    const clearance=(Math.min(origin[1],aim?.[1]??origin[1])-5)/.94;
    const sideRoom=(x,anchor)=>Math.min((x-5)/(flip(anchor)-.20),(arena.w-x-5)/(.80-flip(anchor)));
    let width=Math.max(1,slam?Math.min(arena.w*1.16,clearance*cellW/cellH,
      sideRoom(origin[0],ground[0]),aim?sideRoom(aim[0],tip[0]):Infinity):
      Math.min(arena.w*(ult?.66:.57),arena.h*(ult?1.19:1.02),arena.scale*(ult?10.2:8.8)));
    if(ult&&!slam){
      // The sprite is planted on the caster's square. Reserve room for its
      // raised weapon, and for Stelle's feet below the bat when it connects.
      width=Math.min(width,Math.max(1,(origin[1]-4)*cellW/cellH/(ground[1]-.025)));
      if(melee&&aim)width=Math.min(width,Math.max(1,(arena.h-4-aim[1])*cellW/cellH/(.97-tip[1])));
    }
    const height=width*cellH/cellW;
    const baseX=origin[0]-width*flip(ground[0]),baseY=origin[1]-height*ground[1];
    // Melee reaches the recorded victim on contact. Ranged and support casts
    // remain planted and their arrow, shell or beam spans the actual distance.
    const approach=f=>slam?smooth((f-12)/28)*(1-smooth((f-hit-6)/(track.frames-hit-7))):
      smooth((f-hit*.24)/(hit*.76))*(1-smooth((f-hit-2)/Math.max(1,track.frames-hit-3)));
    const launch=melee&&aim?approach(frame):0;
    const dx=aim?aim[0]-width*flip(tip[0])-baseX:0, dy=aim?aim[1]-height*tip[1]-baseY:0;
    let left=baseX+dx*launch,top=baseY+dy*launch;
    // Allow the weapon to leave the viewport; keep the caster readable at the rim.
    if(!ult&&(!melee||launch<.01)){
      left=clamp(left,-width*.12,arena.w-width*.88);
      top=clamp(top,-height*.12,arena.h-height*.78);
    }
    const at=pair=>[left+width*flip(pair[0]),top+height*pair[1]];
    const tipAt=n=>{
      const i=clamp(Math.round(n),0,track.frames-1),p=at(track.tips[i]);
      if(slam&&aim){const delta=approach(i)-launch;p[0]+=dx*delta;p[1]+=dy*delta}
      return p;
    };
    const shadow=at(track.grounds?.[pose]||ground);
    const foot=track.feet?at(track.feet[pose]):shadow;
    const shadowScale=slam?1-.42*clamp((shadow[1]-foot[1])/(height*.52),0,1):1;
    const targets=recipients.filter((r,i,all)=>all.findIndex(x=>x.id===r.id)===i);
    return {arena,motion,clip,slug,key,hit,frame,time,pose,origin,face,width,height,left,top,
      foot,shadow,shadowScale,targets,recipients,primary,tipAt,tip:tipAt(pose),hue:hues[slug],
      opacity:clamp(Math.min((frame+1)/2.4,(track.frames-frame)/2.6),0,1)};
  }

  function drawGround(arena,motion,clip){
    const s=motion.stage=view(arena,motion,clip);
    if(!s)return;
    const g=arena.g;
    g.save();g.globalAlpha*=s.opacity;
    const v=g.createRadialGradient(...s.origin,0,...s.origin,Math.max(arena.w,arena.h)*.9);
    v.addColorStop(0,'rgba(9,22,30,.08)');v.addColorStop(1,s.key==='ultimate'?'rgba(6,14,27,.66)':'rgba(6,18,25,.34)');
    g.fillStyle=v;g.fillRect(0,0,arena.w,arena.h);
    g.fillStyle='rgba(8,16,26,.4)';g.beginPath();g.ellipse(...s.shadow,s.width*.079*s.shadowScale,s.height*.018*s.shadowScale,0,0,Math.PI*2);g.fill();
    S.heroCastEffects.ground(g,s);g.restore();
  }
  function draw(arena,motion,atlas){
    const s=motion.stage;if(!s)return;
    const g=arena.g;g.save();g.globalAlpha*=s.opacity;
    S.heroCastEffects.paint(g,s,'back');
    g.save();g.translate(s.face>0?s.left:s.left+s.width,s.top);g.scale(s.face,1);
    g.drawImage(atlas,(s.pose%cols)*cellW,Math.floor(s.pose/cols)*cellH,cellW,cellH,0,0,s.width,s.height);
    g.restore();S.heroCastEffects.paint(g,s,'front');g.restore();
  }
  function planShot(arena,{event,clip}){
    const caster={x:event.x,z:event.z},unique=new Map();
    for(const p of event.motionTargets||[])unique.set(p.id,p);
    if(event.motionTarget)unique.set(event.motionTarget.id,event.motionTarget);
    const targets=[...unique.values()];
    const primary=event.motionTarget||targets[0]||caster;
    const center=targets.length?{
      x:targets.reduce((sum,p)=>sum+p.x,0)/targets.length,
      z:targets.reduce((sum,p)=>sum+p.z,0)/targets.length
    }:caster;
    // Strike the primary with the hammer/bat. The other three casts open out
    // toward the group that receives the arrows, speed boost or healing.
    const subject=clip.slug==='herta'||clip.slug==='stelle'?primary:center;
    const dx=subject.x-caster.x,dz=subject.z-caster.z;
    const baseYaw=Math.atan2(arena.s,arena.c),face=dx*arena.c-dz*arena.s>=0?1:-1;
    const axis=Math.hypot(dx,dz)>.2?Math.atan2(-dz*face,dx*face):baseYaw;
    const yawOffset=Math.atan2(Math.sin(axis-baseYaw),Math.cos(axis-baseYaw));
    return {caster,subject,points:[caster,...targets],face,yawOffset};
  }

  function camera(arena,motion){
    const {clip,spent}=motion,keys=shots[clip.slug];
    const shot=motion.shot ||= planShot(arena,motion);
    const release=smooth((spent/clip.impact-.16)/.90);
    const value=pair=>mix(pair[0],pair[1],release);
    // The portrait masks the cut to the opening angle. Ease back to the
    // unmodified board only after contact and the first reaction have read.
    const remaining=clip.duration-spent,returnTime=Math.min(490,clip.duration-clip.impact-90);
    const strength=smooth(remaining/returnTime);
    const yaw=Math.atan2(arena.s,arena.c)+(shot.yawOffset+shot.face*value(keys.orbit))*strength;
    const pitch=mix(Math.atan2(arena.elev,arena.liftScale),value(keys.pitch),strength);
    const c=Math.cos(yaw),s=Math.sin(yaw),elev=Math.sin(pitch),liftScale=Math.cos(pitch);
    const focus=value(keys.focus),fx=mix(shot.caster.x,shot.subject.x,focus),fz=mix(shot.caster.z,shot.subject.z,focus);
    const floor=value(keys.floor);
    let minX=0,maxX=0,minDepth=0,maxDepth=0;
    for(const p of shot.points){
      const dx=p.x-fx,dz=p.z-fz,lateral=dx*c-dz*s,depth=(dx*s+dz*c)*elev;
      minX=Math.min(minX,lateral);maxX=Math.max(maxX,lateral);
      minDepth=Math.min(minDepth,depth);maxDepth=Math.max(maxDepth,depth);
    }
    // Fit the whole formation first, then pan within the spare room. A
    // corner-to-corner cast can fill the width even during the opening close-up.
    const fit=Math.min(arena.scale*value(keys.zoom),arena.w*.68/Math.max(.01,maxX-minX),
      arena.h*.35/Math.max(.01,maxDepth-minDepth));
    const centerX=clamp(arena.w*.5,arena.w*.16-fit*minX,arena.w*.84-fit*maxX);
    const centerY=clamp(arena.h*floor,arena.h*.53-fit*minDepth,arena.h*.88-fit*maxDepth);
    const scale=mix(arena.scale,fit,strength);
    const age=spent-clip.impact;
    const kick=clip.slug==='herta'&&age>=0&&age<240 ? Math.cos(age*.056)*Math.exp(-age/65)*Math.min(5,arena.h*.012):0;
    return {c,s,elev,liftScale,scale,
      cx:mix(arena.cx,centerX-scale*(fx*c-fz*s),strength),
      cy:mix(arena.cy,centerY-scale*(fx*s+fz*c)*elev,strength)+kick};
  }

  S.loadHeroMotionAtlas=async function(name,slug,folder){
    const result={};
    await Promise.all(tiers.map(async ([tier,key])=>{
      const track=S.castTracks[slug][key], atlas=new Image();
      atlas.src=new URL(slug+'-'+key+'.webp',folder).href;
      await atlas.decode();
      if(atlas.naturalWidth!==cols*cellW||atlas.naturalHeight!==Math.ceil(track.frames/cols)*cellH ||
         track.tips.length!==track.frames||track.hit<0||track.hit>=track.frames)
        throw new Error(name+'的'+tier+'动作图集与时间轴不匹配');
      const hold=key==='ultimate' && ['herta','stelle'].includes(slug)?2:0;
      const clip={slug,key,track,hold,duration:(track.frames+hold)*1000/fps,impact:track.hit*1000/fps,
        hitTimes:slug==='asta'&&key==='skill'?track.contacts.map(frame=>frame*1000/fps):undefined,
        camera:key==='ultimate'?camera:undefined,
        drawGround:(arena,motion)=>drawGround(arena,motion,clip),
        draw:(arena,motion)=>draw(arena,motion,atlas)};
      result[tier]=clip;
    }));
    return result;
  };
})(globalThis.Station);
