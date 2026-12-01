(function (Station) {
  'use strict';
  const framesDir = new URL('frames/', document.currentScript.src);
  const fps = 30, cellWidth = 480, cellHeight = 320, columns = 6;
  // Contacts are measured at the spear tip in each rendered frame (top-left origin).
  const actions = [
    {tier:'普', file:'basic', frames:18, ground:[.23,.28,.916], contacts:[[9,.9505,.3741]]},
    {tier:'技', file:'skill', frames:30, ground:[.20,.36,.865], contacts:[
      [7,.8202,.1933], [14,.8565,.5927], [23,.9505,.3227]
    ]},
    {tier:'终', file:'ultimate', frames:48, contact:32}
  ];
  const limit = (v, low, high) => Math.max(low, Math.min(high, v));
  const smooth = v => {v=limit(v,0,1);return v*v*(3-2*v)};
  function camera(arena,motion) {
    const {event,spent}=motion, target=event.motionTarget;
    if(!target)return;
    // Look across the actual line between the two squares. A thrust directly
    // into screen depth is otherwise indistinguishable in a side-on atlas.
    const dx=target.x-event.x,dz=target.z-event.z,distance=Math.hypot(dx,dz);
    const face=dx*arena.c-dz*arena.s>=0?1:-1;
    const c=distance>1e-4?face*dx/distance:arena.c;
    const s=distance>1e-4?-face*dz/distance:arena.s;
    const scale=Math.min(arena.scale*1.25,arena.w*.58/Math.max(.1,distance));
    const travel=smooth((spent*fps/1000-23)/16);
    const entryRoom=Math.min(.22,distance*scale/arena.w*.32);
    const targetX=arena.w*(.5+face*(entryRoom*(1-travel)-.08*travel));
    return {s,c,scale,cx:targetX-scale*(target.x*c-target.z*s),
      cy:arena.h*.68-scale*(target.x*s+target.z*c)*arena.elev};
  }

  function piercingStage(arena,motion,action,actor) {
    const {event,spent}=motion,target=event.motionTarget;
    const origin=arena.proj(event.x??actor.x,0,event.z??actor.z);
    const ground=target?arena.proj(target.x,0,target.z):[origin[0]+arena.scale*2,origin[1]];
    const foe=target&&arena.snap.get(target.id);
    const face=ground[0]>=origin[0]?1:-1;
    const hit=action.contact,launch=26,land=39,track=Station.danHengTracks.ultimate;
    const realFrame=spent*fps/1000,frame=limit(realFrame,0,action.frames-1),pose=Math.floor(frame);
    const width=Math.min(arena.w*.54,arena.h*1.02,arena.scale*7.1),height=width*cellHeight/cellWidth;
    const radius=(foe?.radius||.75)*arena.scale;
    // The hit lands in the torso of the board rendering. Dice have much
    // shorter silhouettes than the standing enemies drawn on round bases.
    const torso=foe?.kind==='die'?(foe.y??.5)*arena.liftScale+.18:
      (foe?.radius>=1?1.8:foe?.radius>=.88?1.5:1.2)*.84;
    const aim=[ground[0],ground[1]-arena.scale*torso];
    const reach=i=>width*(track[i][0]-track[i][4]);
    const level=i=>height*(track[i][1]-track[i][5]);
    const entry=Math.min(face*(origin[0]-aim[0]),-reach(launch)-radius-width*.09);
    const exit=radius+width*.21;
    const launchTip=entry+reach(launch),exitTip=exit+reach(land);
    // On the striking frames we translate the whole figure by the measured
    // tip, so the steel point stays on a straight line through the target.
    // On either end we anchor the feet, allowing the hands to set/retract it.
    function footAt(i) {
      let along,y;
      if(i<launch) {
        const set=smooth(i/22);
        along=entry+width*.055*(1-set);
        y=origin[1]*(1-set)+(aim[1]-level(launch))*set;
      }else if(i<=land) {
        const tip=i<=hit?launchTip*(1-Math.pow((i-launch)/(hit-launch),1.64)):
          exitTip*(1-Math.pow(1-(i-hit)/(land-hit),1.5));
        along=tip-reach(i);
        y=aim[1]-level(i);
      }else{
        along=exit;
        y=aim[1]-level(land);
      }
      return [aim[0]+face*along,y];
    }
    function point(i,offset) {
      const [x,y]=footAt(i),row=track[i];
      return [x+face*width*(row[offset]-row[4]),y+height*(row[offset+1]-row[5])];
    }
    function tracked(t,offset) {
      t=limit(t,0,action.frames-1);
      const i=Math.floor(t),f=t-i,a=point(i,offset),b=point(Math.min(i+1,action.frames-1),offset);
      return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];
    }
    const foot=footAt(pose);
    const left=foot[0]-width*(face>0?track[pose][4]:1-track[pose][4]);
    const top=foot[1]-height*track[pose][5];
    return {arena,motion,action,frame,pose,realFrame,hit,hitsTarget:!!target,face,width,height,left,top,
      foot,origin,aim,target,tipAt:t=>tracked(t,0),buttAt:t=>tracked(t,2),
      visibility:limit(Math.min((realFrame+1)/2,(action.frames-realFrame)/3),0,1)};
  }

  function drawSparks(g, x, y, age, size) {
    if (age < 0 || age >= 1) return;
    g.save();
    g.translate(x,y);
    g.globalCompositeOperation='lighter';
    g.globalAlpha *= 1-age;
    g.strokeStyle='#a4ffe1';
    g.lineWidth=1.2;
    for (let i=0; i<7; i++) {
      const a=i*2.39+.41, r=size*(.14+age*.94);
      const dx=Math.cos(a), dy=Math.sin(a);
      g.beginPath();
      g.moveTo(dx*r,dy*r*.74);
      g.lineTo(dx*(r+size*.38*(1-age)),dy*(r+size*.38*(1-age))*.74);
      g.stroke();
    }
    g.fillStyle='#e8fff4';
    g.beginPath();
    const flash=size*(1-age)*.52;
    g.moveTo(0,-flash); g.lineTo(flash*.18,-flash*.12);
    g.lineTo(flash*1.4,0); g.lineTo(flash*.15,flash*.15);
    g.lineTo(0,flash); g.lineTo(-flash*.15,flash*.12);
    g.lineTo(-flash,0); g.lineTo(-flash*.12,-flash*.12);
    g.closePath(); g.fill();
    g.restore();
  }

  function stage(arena, motion, action) {
    const {event,spent} = motion;
    const actor=arena.drawn.get(event.actor)||arena.snap.get(event.actor);
    if (!actor) return;
    if(action.tier==='终')return piercingStage(arena,motion,action,actor);
    const origin=arena.proj(event.x ?? actor.x,0,event.z ?? actor.z);
    const target=event.motionTarget;
    const targetHeight=target ? (arena.snap.get(target.id)?.y ?? .5)+.45 : 0;
    const to=target ? arena.proj(target.x,targetHeight,target.z)
                    : [origin[0]+arena.scale*2,origin[1]-arena.scale];
    let face=to[0]>=origin[0]?1:-1;
    // Keep the target contact exact even when a cast happens against the rim.
    if(to[0]<arena.w*.22)face=-1;
    if(to[0]>arena.w*.78)face=1;
    const [hit,tipX,tipY]=action.contacts.at(-1);
    const realFrame=spent*fps/1000;
    const frame=realFrame<hit?realFrame:Math.max(hit,realFrame-(action.holdFrames||0));
    const pose=Math.min(Math.floor(frame),action.frames-1);
    const anchorX=face>0?tipX:1-tipX;
    const [aimX,aimY]=to;
    const margin=8;
    const track=Station.danHengTracks.skillTip;
    const sideRoom=face>0?aimX-margin:arena.w-margin-aimX;
    const width=Math.max(1,Math.min(arena.w*.76,arena.h*1.03,sideRoom/tipX,
      Math.max(arena.h*.28,(aimY-margin)*1.5/tipY)));
    const height=width*cellHeight/cellWidth;
    const left=aimX-width*anchorX,top=Math.max(aimY-height*tipY,margin);
    const xAt=x=>left+width*(face>0?x:1-x);
    const yAt=y=>top+height*y;
    function trackPoint(t, offset=0) {
      const time=limit(t,0,track.length-1);
      const i=Math.floor(time), j=Math.min(i+1,track.length-1), f=time-i;
      const x=track[i][offset]*(1-f)+track[j][offset]*f;
      const y=track[i][offset+1]*(1-f)+track[j][offset+1]*f;
      return [xAt(x),yAt(y)];
    }
    const rise=limit(frame/hit,0,1);
    const foot=[xAt(action.ground[0]+rise*(action.ground[1]-action.ground[0])),yAt(action.ground[2])];
    return {arena,motion,action,frame,pose,realFrame,hit,hitsTarget:!!target,face,width,height,left,top,xAt,yAt,
      foot,origin,aim:to,target,tipAt:t=>trackPoint(t),buttAt:t=>trackPoint(t,2),
      visibility:limit(Math.min((frame+1)/2,(action.frames-frame)/3),0,1)};
  }

  function drawGround(arena,motion,action) {
    const state=stage(arena,motion,action);
    motion.stage=state;
    if(!state)return;
    const {foot:[footX,footY],width,height,visibility}=state,g=arena.g;
    g.save();
    g.globalAlpha=visibility;
    const focus=g.createRadialGradient(footX,footY-height*.37,width*.10,footX,footY-height*.37,width*.97);
    focus.addColorStop(0,'rgba(11,32,37,.12)');
    focus.addColorStop(1,action.tier==='终'?'rgba(2,12,20,.78)':'rgba(4,18,26,.40)');
    g.fillStyle=focus; g.fillRect(0,0,arena.w,arena.h);
    g.fillStyle='rgba(6,22,30,.45)';
    g.beginPath(); g.ellipse(footX,footY,width*.10,height*.022,0,0,Math.PI*2); g.fill();
    if(action.tier==='终')Station.danHengUltimate.floor(g,state);
    g.restore();
  }

  function drawPose(g,state,atlas,pose) {
    const {face,width,height,left,top}=state;
    g.save();
    g.translate(face>0?left:left+width,top);
    g.scale(face,1);
    g.drawImage(atlas,pose%columns*cellWidth,Math.floor(pose/columns)*cellHeight,
      cellWidth,cellHeight,0,0,width,height);
    g.restore();
  }
  function draw(arena,motion,action,atlas,wake) {
    const state=motion.stage;
    if(!state)return;
    const {frame,pose,visibility}=state,g=arena.g;
    g.save();
    g.globalAlpha=visibility;
    const effect=action.tier==='终'?Station.danHengUltimate.paint:
      action.tier==='技'?Station.drawDanHengSkillWind:null;
    if(effect)effect(g,state,'back',wake);
    drawPose(g,state,atlas,pose);
    if(effect)effect(g,state,'front',wake);
    else {
      const [contact,x,y]=action.contacts[0];
      drawSparks(g,state.xAt(x),state.yAt(y),(frame-contact)/5,state.width*.068);
    }
    g.restore();
  }

  Station.loadDanHengMotions = async function () {
    const clips={};
    const wake=new Image();
    wake.src=new URL('spear-wake.webp',framesDir).href;
    const wakeReady=wake.decode();
    const atlasReady=actions.map(async action=>{
      const atlas=new Image();
      atlas.src=new URL(action.file+'.webp',framesDir).href;
      await atlas.decode();
      if(atlas.naturalWidth!==columns*cellWidth ||
         atlas.naturalHeight!==Math.ceil(action.frames/columns)*cellHeight)
        throw new Error('丹恒动作图集尺寸不匹配');
      clips[action.tier]={
        duration:(action.frames+(action.holdFrames||0))*1000/fps,
        impact:(action.contact??action.contacts.at(-1)[0])*1000/fps,
        camera:action.tier==='终'?camera:undefined,
        drawGround:(arena,motion)=>drawGround(arena,motion,action),
        react:action.tier==='终'?(arena,motion)=>{
          if(motion.stage)Station.danHengUltimate.recoil(arena.g,motion.stage);
        }:undefined,
        draw:(arena,motion)=>draw(arena,motion,action,atlas,wake)
      };
    });
    await Promise.all([wakeReady,...atlasReady]);
    return {'丹恒':clips};
  };
})(globalThis.Station);
