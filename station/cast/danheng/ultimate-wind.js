(function (Station) {
  'use strict';
  const clamp=x=>Math.max(0,Math.min(1,x));
  const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
  const leafInk=['#ee814f','#d66549','#dd9c65','#ab4e40','#eeb776'];
  const leaf=new Path2D('M0 1 L-5 2 -4 0 -9 -3 -6 -3 -7 -7 -3 -5 -2 -11 0 -8 3 -17 5 -8 7 -9 5 -4 11 -7 9 -3 13 -4 9 0 10 1 4 1 2 3 Z');

  function maple(g,x,y,size,angle,turn,color) {
    g.save();g.translate(x,y);g.rotate(angle);g.scale(size/16,size/16*(.25+.75*Math.abs(turn)));
    g.fillStyle=color;g.fill(leaf);
    g.strokeStyle='#ffe0a9';g.lineWidth=.7;g.beginPath();
    g.moveTo(-2.8,5);g.quadraticCurveTo(1,1,3.2,-10);g.stroke();g.restore();
  }

  // A pointed brush mark with independently sampled edges. Tapering the pigment
  // makes both the silhouette and the strips of paper visible inside the stroke.
  function brush(g,path,thickness,paint,start=0,end=1) {
    if(end<=start||thickness<.08)return;
    const l=[],r=[],steps=20;
    for(let i=0;i<=steps;i++){
      const q=i/steps,t=start+(end-start)*q,[x,y]=path(t);
      const a=path(Math.max(0,t-.005)),b=path(Math.min(1,t+.005));
      const dx=b[0]-a[0],dy=b[1]-a[1],inv=1/(Math.hypot(dx,dy)||1);
      const w=thickness*Math.pow(Math.sin(Math.PI*q),.68)*(.55+.45*q);
      l.push([x-dy*inv*w,y+dx*inv*w]);r.push([x+dy*inv*w,y-dx*inv*w]);
    }
    g.fillStyle=paint;g.beginPath();g.moveTo(...l[0]);
    for(let i=1;i<l.length;i++)g.lineTo(...l[i]);
    for(let i=r.length-1;i>=0;i--)g.lineTo(...r[i]);
    g.closePath();g.fill();
  }

  function glow(g,x,y,r,inner,edge) {
    const light=g.createRadialGradient(x,y,0,x,y,r);
    light.addColorStop(0,inner);light.addColorStop(1,edge);
    g.fillStyle=light;g.fillRect(x-r,y-r,r*2,r*2);
  }
  function streamPaint(g,path,middle,tip) {
    const a=path(0),b=path(1),ink=g.createLinearGradient(...a,...b);
    ink.addColorStop(0,'rgba(32,93,89,0)');ink.addColorStop(.54,middle);
    ink.addColorStop(.87,tip);ink.addColorStop(1,'rgba(184,235,211,.08)');
    return ink;
  }

  function floor(g,s) {
    const arena=s.arena,event=s.motion.event;
    const charge=ease(s.frame/13)*(1-ease((s.frame-19)/12));
    const target=s.target;
    g.save();
    if(charge>0){
      g.globalAlpha*=charge;
      // Wind skims the actual dice square underneath Dan Heng as he takes off.
      for(let k=0;k<3;k++){
        const swirl=t=>{
          const angle=k*1.90+t*1.5+s.frame*.049,r=(1.5-.16*k)*(1-t*.72);
          return arena.proj(event.x+Math.cos(angle)*r,.045,event.z+Math.sin(angle)*r);
        };
        brush(g,swirl,arena.scale*(.029-k*.005),
          streamPaint(g,swirl,'rgba(107,176,156,.35)','rgba(166,218,178,.67)'));
      }
    }
    g.restore();
    const age=(s.realFrame-s.hit)/14;
    if(!target||age<0||age>=1)return;
    g.save();g.globalAlpha*=Math.pow(1-age,.8);
    const [x,y]=arena.proj(target.x,.035,target.z);
    for(let i=0;i<3;i++){
      const lane=t=>[x+s.face*s.width*(age*.33+t*(.33-.05*i)-.19),
        y+s.height*((i-1)*.035+.008*Math.sin(t*Math.PI))];
      brush(g,lane,arena.scale*(.026-.005*i),
        streamPaint(g,lane,'rgba(125,209,184,.48)',i===1?'#efc197':'#b9f5d3'));
    }
    g.restore();
  }

  function gathering(g,s) {
    const strength=ease(s.frame/11)*(1-ease((s.frame-21)/6));
    if(!strength)return;
    const {width:w,height:h,face,foot}=s;
    const point=s.tipAt(s.pose),rise=ease((s.frame-13)/15);
    g.save();g.globalAlpha*=strength;
    glow(g,point[0],point[1],w*.105,'rgba(148,255,218,.44)','rgba(45,194,170,0)');
    // Long asymmetrical gusts pass behind the body and collect at the blade.
    for(let i=0;i<3;i++){
      const stream=t=>{
        const bend=Math.sin(t*Math.PI),phase=s.frame*.077+i*.88;
        const startX=foot[0]-face*w*(.52+.10*i),startY=foot[1]-h*(.04+.13*i);
        return [startX+(point[0]-startX)*t,
          startY+(point[1]-startY)*t+bend*h*(.14*Math.sin(phase+t*4.8)-.065*i-rise*.09)];
      };
      brush(g,stream,w*(.009-i*.002),streamPaint(g,stream,'rgba(67,140,130,.45)','rgba(143,210,173,.73)'));
      brush(g,stream,w*.0015,streamPaint(g,stream,'rgba(163,213,181,.23)','rgba(234,245,198,.87)'),.24,1);
    }
    for(let i=0;i<10;i++){
      const drift=(i*.133+s.frame*.011)%1, angle=i*2.399+s.frame*.051;
      const radius=w*(.14+.26*(1-drift));
      const x=foot[0]+face*(Math.cos(angle)*radius+w*.20*drift);
      const y=foot[1]-h*(.08+drift*.88)+Math.sin(angle)*h*.065;
      maple(g,x,y,w*(.012+(i%3)*.005),angle+.7,Math.cos(angle*.88),leafInk[i%5]);
    }
    g.restore();
  }

  function tipTrail(g,s) {
    const strength=ease((s.frame-26)/3)*(1-ease((s.frame-38)/4));
    if(!strength)return;
    const now=Math.min(39,s.pose), path=t=>s.tipAt(Math.max(26,now-6*(1-t)));
    g.save();g.globalAlpha*=strength;
    brush(g,path,s.width*.007,streamPaint(g,path,'rgba(45,138,124,.36)','rgba(119,229,188,.65)'));
    brush(g,path,s.width*.002,streamPaint(g,path,'rgba(142,223,194,.27)','#d3ffe0'),.19,1);
    g.restore();
  }

  function thrust(g,s,front,wake) {
    const dt=s.realFrame-s.hit;
    if(dt< -5||dt>12||(!s.hitsTarget && dt>=0))return;
    const approach=ease((dt+5)/5), fading=1-ease((dt-4)/8),w=s.width;
    g.save();g.globalAlpha*=approach*fading;
    if(!front){
      const tip=s.tipAt(s.pose),butt=s.buttAt(s.pose);
      g.translate(...tip);g.rotate(Math.atan2(tip[1]-butt[1],tip[0]-butt[0]));
      const length=w*(.40+.25*approach),height=length*.085;
      // Keep the dry brush behind the steel point, narrow enough to read the shaft.
      g.globalAlpha*=.50;
      g.drawImage(wake,-length*.912-w*.035,-height*.50,length,height);
    }else if(dt>=0){
      g.translate(...s.aim);g.scale(s.face,1);
      const flash=1-ease(dt/7.2);
      g.save();g.globalAlpha*=flash;
      glow(g,0,0,w*.09,'rgba(218,255,214,.88)','rgba(73,205,177,0)');
      const pin=q=>[w*(q-.20)*.19,0];
      brush(g,pin,w*.006,'#fff4d6');
      g.restore();
      const travel=1-Math.pow(1-clamp(dt/13),2);
      for(let i=0;i<9;i++){
        const a=(i-4)*.15+.11*Math.sin(i*4.1),len=w*(.055+(i%4)*.045);
        const r=w*.016+travel*len;
        const ray=q=>[Math.cos(a)*(r+len*.38*q), Math.sin(a)*(r+len*.38*q)+q*q*w*.008];
        brush(g,ray,w*(i%3===0?.006:.0028),i%4===0?'#ffce91':i%2?'#bbe6bd':'#75d9c4');
      }
    }
    g.restore();
  }

  function scatteredLeaves(g,s) {
    const dt=s.realFrame-s.hit;
    if(dt<0||dt>18||!s.hitsTarget)return;
    const age=dt/18,dist=1-Math.pow(1-age,2);
    g.save();g.globalAlpha*=1-ease((age-.52)/.48);
    for(let i=0;i<9;i++){
      const angle=(i-4)*.31+.28*Math.sin(i*3.2), reach=s.width*(.13+(i%4)*.054);
      const x=s.aim[0]+s.face*Math.cos(angle)*reach*dist;
      const y=s.aim[1]+Math.sin(angle)*reach*dist+s.height*.09*age*age;
      maple(g,x,y,s.width*(.011+(i%3)*.004),angle+.4*i+age*(2+i%3),Math.cos(i+age*3),leafInk[i%5]);
    }
    g.restore();
  }

  function paint(g,state,pass,wake) {
    if(pass==='back'){gathering(g,state);tipTrail(g,state);thrust(g,state,false,wake);}
    else{thrust(g,state,true,wake);scatteredLeaves(g,state);}
  }

  function recoil(g,s) {
    const age=s.realFrame-s.hit;
    if(age<0||age>=9||!s.hitsTarget)return;
    const kick=age<1.6?.7+.3*age/1.6:1-ease((age-1.6)/7.4);
    g.translate(s.face*Math.min(8,s.width*.020)*kick,-Math.min(3,s.width*.006)*kick);
    if(age<4)g.filter='brightness('+(1+1.4*(1-age/4))+')';
  }
  Station.danHengUltimate={floor,paint,recoil};
})(globalThis.Station);
