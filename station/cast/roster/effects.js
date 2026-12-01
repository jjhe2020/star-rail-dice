(function (S) {
  'use strict';
  const tau=2*Math.PI;
  const clamp=n=>Math.max(0,Math.min(1,n));
  const blend=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  const windowAt=(n,a,b)=>clamp((n-a)/(b-a));

  function stroke(g,points,color,w=1) {
    if(points.length<2)return;
    g.strokeStyle=color;g.lineWidth=w;g.beginPath();g.moveTo(...points[0]);
    for(const p of points.slice(1))g.lineTo(...p);
    g.stroke();
  }
  function polygon(g,points,color) {
    g.fillStyle=color;g.beginPath();g.moveTo(...points[0]);
    for(const p of points.slice(1))g.lineTo(...p);
    g.closePath();g.fill();
  }
  function gleam(g,p,r,color) {
    if(r<=0)return;
    const grad=g.createRadialGradient(...p,0,...p,r);
    grad.addColorStop(0,color);grad.addColorStop(1,color.slice(0,7)+'00');
    g.fillStyle=grad;g.fillRect(p[0]-r,p[1]-r,r*2,r*2);
  }
  function star(g,[x,y],r,color) {
    const shape=[];
    for(let i=0;i<8;i++){const angle=i*Math.PI/4,rr=i%2?r*.19:r;
      shape.push([x+Math.cos(angle)*rr,y+Math.sin(angle)*rr*1.3]);}
    polygon(g,shape,color);
  }
  function crystal(g,[x,y],r,angle,light,shade) {
    if(r<=0)return;
    g.save();g.translate(x,y);g.rotate(angle);
    const top=[0,-r],left=[-r*.34,0],bottom=[0,r*.72],right=[r*.34,-r*.12];
    polygon(g,[top,left,bottom,right],shade);
    polygon(g,[top,left,[0,r*.12]],light);
    stroke(g,[top,right,bottom],light,Math.max(.6,r*.055));g.restore();
  }
  function orbit(g,[x,y],rx,ry,angle,start,end,color,w) {
    if(rx<=0||ry<=0)return;
    g.beginPath();g.ellipse(x,y,rx,ry,angle,start,end);g.strokeStyle=color;g.lineWidth=w;g.stroke();
  }
  function trail(g,s,length,thickness,color) {
    const start=Math.max(0,s.pose-length);
    for(let f=start+1;f<=s.pose;f++){
      const u=(f-start)/Math.max(1,s.pose-start);
      g.save();g.globalAlpha*=u*.70;
      stroke(g,[s.tipAt(f-1),s.tipAt(f)],color,Math.max(1,s.width*thickness*u));g.restore();
    }
  }
  function bolt(g,a,b,u,color,w,arc=0) {
    if(u<=0||u>1)return;
    const path=t=>{const p=blend(a,b,t);p[1]-=Math.sin(t*Math.PI)*arc;return p};
    const start=Math.max(0,u-.46);
    for(let i=0;i<5;i++){
      const f=i/5,t=start+(u-start)*f,next=start+(u-start)*(i+1)/5;
      g.save();g.globalAlpha*=.22+.78*f;
      stroke(g,[path(t),path(next)],color,w*(.30+.70*f));g.restore();
    }
    const p=path(u);gleam(g,p,w*2.7,color+'80');star(g,p,w*1.1,'#fffcf1');
  }
  function burst(g,s,rec,age,hue,count=8){
    if(age<0||age>=1)return;
    g.save();g.globalAlpha*=1-age;
    for(let i=0;i<count;i++){
      const a=i*2.4+.28,r=s.width*(.016+.17*(1-(1-age)**2))*(.62+(i%3)*.18);
      const x=rec[0]+Math.cos(a)*r,y=rec[1]+Math.sin(a)*r*.72;
      stroke(g,[[x,y],[x+Math.cos(a)*s.width*.026*(1-age),y+Math.sin(a)*s.width*.021*(1-age)]],
        i%3?hue:'#fff4cd',Math.max(.8,s.width*.005*(1-age)));
    }
    g.restore();
  }

  function march(g,s,front){
    const w=s.width,age=s.time-s.hit,primary=s.primary;
    if(!primary)return;
    if(s.key==='basic'){
      if(front&&age>=-6&&age<=0)bolt(g,s.tipAt(s.hit-5),primary.point,windowAt(s.frame,s.hit-6,s.hit),'#a0ebff',w*.011);
      return;
    }
    if(s.key==='skill'){
      if(!front)return;
      const form=windowAt(s.frame,s.hit-8,s.hit+1);
      if(!form)return;
      const p=primary.point,r=w*.115*form,t=s.frame*.04;
      g.save();g.globalAlpha*=.88*(1-.68*windowAt(age,6,16));
      for(let i=0;i<6;i++){
        const a=-Math.PI/2+i*tau/6;
        const corner=k=>[p[0]+Math.cos(k)*r,p[1]+Math.sin(k)*r*1.16];
        const A=corner(a),B=corner(a+tau/6);
        polygon(g,[p,A,B],i%2?'#97dffa42':'#7394d73d');stroke(g,[A,B],'#c6f6ff',1.5);
      }
      for(let i=0;i<4;i++){const a=i*tau/4+t;star(g,[p[0]+Math.cos(a)*r,p[1]+Math.sin(a)*r],w*.018,'#ffd3ec')}
      g.restore();return;
    }
    for(const target of s.targets){
      if(!front){
        for(let i=0;i<6;i++){
          const t=(age+10-i*1.45)/8;if(t<0||t>1)continue;
          const impact=[target.point[0]+(i%3-1)*w*.044,target.point[1]+(i%2)*w*.014];
          const a=[impact[0]-s.face*w*(.19+i*.013),impact[1]-w*(.33+i*.026)];
          bolt(g,a,impact,t,i%2?'#b4edff':'#ffd0e7',w*.008);
        }
      }else if(age>=0&&age<14){
        g.save();g.globalAlpha*=1-age/14;
        for(let i=0;i<7;i++){const a=i*tau/7+.3,rr=w*(.025+age*.007);
          crystal(g,[target.point[0]+Math.cos(a)*rr,target.point[1]+Math.sin(a)*rr*.82],
            w*(.04-.0018*age),a+.6,'#dcfaff',i%2?'#79aeda':'#cba8d3');}
        g.restore();
      }
    }
  }

  function herta(g,s,front){
    if(s.key==='ultimate'){hammerSlam(g,s,front);return}
    const w=s.width,age=s.time-s.hit,charge=windowAt(s.frame,1,s.hit-2);
    if(!front&&age<6){g.save();g.globalAlpha*=charge*(1-windowAt(age,0,6));
      trail(g,s,s.key==='basic'?4:7,s.key==='basic'?.012:.033,'#b696f0');g.restore();}
    if(s.key==='basic'||!front)return;
    const swing=windowAt(s.frame,s.hit-9,s.hit+8);if(!swing||swing===1)return;
    g.save();g.globalAlpha*=Math.sin(Math.PI*swing);
    const r=w*(.18+.09*swing),angle=swing*tau*1.1;
    orbit(g,s.foot,r,r*.30,-.1,angle,angle+4.3,'#c9b4ff',w*.008);
    for(let i=0;i<5;i++){const a=angle-i*.40;
      crystal(g,[s.foot[0]+Math.cos(a)*r,s.foot[1]+Math.sin(a)*r*.30],w*.025,a,'#e4dfff','#936acb');}
    g.restore();
  }

  function hammerSlam(g,s,front){
    const age=s.time-s.hit,w=s.width;
    if(!front){
      // Keep the silhouette clear while the doll turns upside down. The
      // bright trail follows only the final swing of the actual hammer.
      if(age>=-9&&age<3){
        const shine=Math.sin(Math.PI*windowAt(age,-9,0))**2;
        if(shine)gleam(g,s.tip,w*.053*shine,'#d1aeff9c');
        if(age>=-4){
          g.save();g.globalAlpha*=(1-windowAt(age,0,3))*.85;
          trail(g,s,3,.022,'#ae89da');trail(g,s,2,.006,'#e9dcff');g.restore();
        }
      }
      return;
    }
    if(!s.primary||age<0||age>=18)return;
    const t=age/18, p=s.primary.floor;
    if(age<3){
      const flash=1-age/3;
      gleam(g,p,w*.13*flash,'#e7caffdc');
      polygon(g,[[p[0]-w*.12*flash,p[1]],[p[0],p[1]-w*.025*flash],
        [p[0]+w*.14*flash,p[1]],[p[0],p[1]+w*.012*flash]],'#fff5fc');
    }
    g.save();g.globalAlpha*=1-t;
    for(let i=0;i<16;i++){
      const a=i*2.39996,r=(.018+t*(.12+.026*(i%4)))*w;
      const lift=(.10+.032*(i%4))*w*4*t*(1-t);
      const chip=[p[0]+Math.cos(a)*r,p[1]+Math.sin(a)*r*.34-lift];
      crystal(g,chip,w*(.009+.004*(i%4))*(1-.54*t),a+t*(i%2?3:-3),
        '#eee8ff',i%3?'#9c80c9':'#8bbbd4');
    }
    g.restore();
  }

  function hammerFloor(g,s,age){
    if(!s.primary||age<0||age>=18)return;
    const t=age/18, p=s.primary.floor, w=s.width;
    g.save();g.globalAlpha*=1-t;
    const radius=w*(.032+.24*(1-(1-t)**3));
    orbit(g,p,radius,radius*.28,0,0,tau,'#c3a1ec',Math.max(.8,w*.009*(1-t)));
    for(const [i,target] of s.targets.entries()){
      const q=target.floor;
      if(i){
        const a=blend(p,q,.38),b=blend(p,q,.70);
        a[1]-=w*.009;b[1]+=w*.014;
        const reach=windowAt(age,0,5);
        stroke(g,[p,blend(p,a,reach),blend(p,b,reach),blend(p,q,reach)],'#bcb2ee',Math.max(.85,w*.0028));
      }
      for(let k=0;k<(i?4:7);k++){
        const angle=k*2.4+i*.8,r=radius*(i?.29:.71)*(.72+(k%3)*.19);
        const pt=(f,twist)=>[q[0]+r*f*Math.cos(angle+twist),q[1]+r*f*.42*Math.sin(angle+twist)];
        const joint=pt(.50,.09);
        stroke(g,[pt(.09,0),joint,pt(.73,-.12),pt(1,.1)],'#d9c8f2',Math.max(.8,w*.003*(1-.4*t)));
        if(k%2===0)stroke(g,[joint,pt(.81,.49)],'#a48ac1',Math.max(.6,w*.0019));
      }
    }
    g.restore();
  }

  function asta(g,s,front){
    const w=s.width,age=s.time-s.hit;
    if(s.key==='ultimate'){
      const progress=windowAt(s.frame,4,s.hit),fade=1-windowAt(age,4,17);
      if(!progress||!fade)return;
      const tip=s.tip,t=s.frame*.032;
      if(!front){
        g.save();g.globalAlpha*=progress*fade*.85;
        orbit(g,tip,w*.12*progress,w*.045*progress,-.32,t,t+tau*.88,'#e7b97f',w*.0038);
        orbit(g,tip,w*.085*progress,w*.085*progress,.16,t+1,t+5,'#bea4df',w*.003);
        const sky=s.targets.map(r=>[r.point[0],r.point[1]-w*.087]);
        for(let i=0;i<sky.length;i++){
          const p=sky[i],from=i?sky[i-1]:tip,end=blend(from,p,progress);
          stroke(g,[from,end],'#f8cf9aac',Math.max(.8,w*.003));star(g,end,w*.022,'#fff1c8');
        }
        g.restore();
      }else if(age>=0)for(const r of s.targets)burst(g,s,r.point,age/14,'#e5c6e9',6);
      return;
    }
    if(!front)return;
    const hits=s.recipients.filter(r=>r.type==='hit');
    hits.forEach((r,i)=>{
      const f=s.clip.hitTimes?.[i]*.03||s.hit;
      const a=i?hits[i-1].point:s.tipAt(Math.max(0,f-4)),b=r.point;
      const t=(s.time-f+5)/5;
      if(t>0&&t<=1)bolt(g,a,b,t,i%2?'#f4b5d0':'#ffcc8a',w*(i?.010:.014),i?w*.07:0);
      const after=(s.time-f)/9;if(after>=0&&after<1){g.save();g.globalAlpha*=1-after;
        star(g,b,w*.045*(1-after*.6),'#fff2c9');g.restore();}
    });
  }

  function natasha(g,s,front){
    const w=s.width,age=s.time-s.hit;
    if(!front&&s.primary&&s.key==='basic'){
      const t=(age+7)/7;if(t>0&&t<=1)bolt(g,s.tipAt(s.hit-6),s.primary.point,t,'#d9b47c',w*.018,w*.13);
      return;
    }
    if(s.key==='basic')return;
    const targets=s.targets.filter(r=>r.type==='heal');
    if(!front && s.key==='ultimate' && targets.length){
      const t=windowAt(s.frame,s.hit-13,s.hit);
      if(t>0&&age<1){
        const center=targets.reduce((p,r)=>[p[0]+r.point[0]/targets.length,p[1]+r.point[1]/targets.length],[0,0]);
        const p=blend(s.tipAt(s.hit-12),center,t);p[1]-=Math.sin(t*Math.PI)*w*.29;
        g.save();g.translate(...p);g.rotate(.40-t*.7);
        g.fillStyle='#b47b59';for(const x of [-.017,.017]){g.beginPath();g.arc(x*w,-w*.017,w*.011,0,tau);g.fill()}
        g.fillStyle='#dbaf86';g.beginPath();g.ellipse(0,0,w*.022,w*.021,0,0,tau);g.fill();
        g.fillStyle='#493e45';for(const x of [-.008,.008])g.fillRect(x*w,-w*.003,Math.max(1,w*.003),Math.max(1,w*.004));
        g.restore();
      }
    }
    for(const r of targets){
      if(!front&&s.key==='skill'&&age>=-7&&age<=0)bolt(g,s.tipAt(s.hit-6),r.point,(age+7)/7,'#b8e5ac',w*.009,w*.095);
      if(!front||age<0||age>=17)continue;
      const t=age/17;g.save();g.globalAlpha*=1-t;
      gleam(g,r.point,w*.12,'#8bdfb95b');
      for(let i=0;i<(s.key==='ultimate'?7:4);i++){
        const a=i*2.4+t*2.6,p=[r.point[0]+Math.cos(a)*w*(.045+t*.035),r.point[1]+w*(.039-t*.16)+Math.sin(a)*w*.028];
        const size=w*(.009+.003*(i%3));g.fillStyle=i%3?'#c5f1cf':'#fff0bb';
        g.fillRect(p[0]-size,p[1]-size*.32,2*size,size*.64);g.fillRect(p[0]-size*.32,p[1]-size,size*.64,2*size);
      }
      g.restore();
    }
  }

  function stelle(g,s,front){
    const w=s.width,age=s.time-s.hit,ult=s.key==='ultimate';
    const band=windowAt(s.frame,s.hit-(ult?9:5),s.hit)* (1-windowAt(age,1,9));
    if(!front&&band){
      g.save();g.globalAlpha*=band;
      trail(g,s,ult?9:5,ult?.048:.020,'#d79e61');
      trail(g,s,ult?7:4,ult?.016:.007,'#fff0c3');
      const p=s.tip;gleam(g,p,w*(ult?.12:.054),'#ffba7666');g.restore();
    }
    if(!front||age<0)return;
    for(const rec of s.targets){
      if(ult&&age<11){
        const a=age/11;g.save();g.globalAlpha*=(1-a)*.82;
        const x=rec.point[0],y=rec.point[1],f=s.face,reach=w*(.09+.25*a);
        polygon(g,[[x-f*w*.09,y+w*.05],[x,y-w*.012],[x+f*reach,y-reach*.43],[x+f*w*.026,y+w*.015]],'#f5cd8e');
        g.restore();
      }
      burst(g,s,rec.point,age/(ult?16:10),ult?'#ffda9c':'#dfb780',ult?12:s.key==='skill'?7:4);
    }
  }

  const artists={march,herta,asta,natasha,stelle};
  function ground(g,s){
    const age=s.time-s.hit;
    if(s.slug==='herta'&&s.key==='ultimate'){hammerFloor(g,s,age);return}
    if(s.key!=='ultimate'||age<0||age>16)return;
    const t=age/16,radius=(1-(1-t)**2)*1.30+.25;
    g.save();g.globalAlpha*=(1-t)*.81;
    for(const r of s.targets){
      const project=(rad,a)=>s.arena.proj(r.x+Math.cos(a)*rad,.045,r.z+Math.sin(a)*rad);
      if(s.slug==='stelle'){
        for(let i=0;i<6;i++){const a=i*1.05+.35,b=radius*(.74+.13*(i%3));
          stroke(g,[project(.22,a),project(b*.50,a+.17),project(b*.66,a-.06),project(b,a+.12)],s.hue,Math.max(1,s.arena.scale*.032));}
      }else{
        const points=Array.from({length:36},(_,i)=>project(radius,i*tau/35));
        if(s.slug==='natasha')g.setLineDash([s.arena.scale*.18,s.arena.scale*.10]);
        stroke(g,points,s.hue,Math.max(1,s.arena.scale*.034));g.setLineDash([]);
      }
    }
    g.restore();
  }
  S.heroCastEffects={ground,paint(g,s,pass){artists[s.slug](g,s,pass==='front')}};
})(globalThis.Station);
