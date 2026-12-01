(() => {
  'use strict';
  const S=globalThis.Station;
  S.preview=(canvas,board,wave=0,count=3)=>{
    if(!canvas)return;
    const data=S.levels, layout=data.layouts[board], mode=data.modes[board[0]];
    if(!layout)return;
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    const half=board[0]==='会'?11.5:7.5;
    const k=Math.min((w-25)/(half*2),(h-13)/(half*2));
    const pos=([x,z])=>[w/2+(x*.94-z*.27)*k,h/2+(x*.13+z*.82)*k];
    const shape=(points,fill,stroke)=>{ctx.beginPath();points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...pos(p)));ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.stroke()}};
    const line=(points,color,width)=>{ctx.beginPath();points.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...pos(p)));ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()};
    const circle=(p,r,fill,stroke)=>{ctx.beginPath();ctx.ellipse(...pos(p),r*k,r*k*.79,0,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.2;ctx.stroke()}};
    ctx.fillStyle='#132931';ctx.fillRect(0,0,w,h);ctx.lineWidth=1.5;
    shape([[-half,-half],[half,-half],[half,half],[-half,half]],'#263f46','#819490');
    ctx.save();for(let n=-Math.floor(half);n<=half;n+=2){line([[n,-half],[n,half]],'#35535a',.7);line([[-half,n],[half,n]],'#35535a',.7)}ctx.restore();
    if(layout.permanentFire)circle(layout.permanentFire,layout.permanentFire[2],'#7a5c4580','#bb9869');
    if(layout.points)for(const p of layout.points)circle(p,mode.radius,'#8db9a03b','#94c8af');
    if(layout.route){line(layout.route,'#ebc387',1.7);layout.route.forEach((p,i)=>circle(p,i?.2:mode.radius,i?'#efc38d':'#cfa35330','#d7b476'))}
    for(const p of layout.pillars)circle(p,p[2],'#7f9190','#b5bab0');
    if(layout.pod)circle(layout.pod,.88,'#61a991','#b9e2c5');
    if(wave===0)(board[0]==='会'?data.placements.largeHero:data.placements.hero).slice(0,count).forEach(([x,z])=>{shape([[x-.48,z-.48],[x+.48,z-.48],[x+.48,z+.48],[x-.48,z+.48]],'#8ac0bf','#cfefdd')});
    (layout.waves?layout.waves[wave]:layout.enemies).forEach((p,i)=>circle(p,['精','首'].includes(mode.roles[i])?.85:.55,'#bd7871','#f4b9a2'));
  };
})();
