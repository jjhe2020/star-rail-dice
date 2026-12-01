(function (Station) {
  'use strict';

  // The three spear lines rise, cut down, then thrust forward. Angles are in
  // atlas space so the little curls reverse naturally with the caster.
  const strokes = [
    {hit:7,  lead:3.4, tail:3.8, length:.14, angle:-.50, curve:-1},
    {hit:14, lead:3.5, tail:3.5, length:.16, angle: .39, curve: 1},
    {hit:23, lead:4.3, tail:4.8, length:.20, angle:-.27, curve:-1}
  ];
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));

  function drawWake(g, length, breadth, bend) {
    // A translucent crescent, tapered to a point at both ends.
    g.fillStyle='rgba(72,210,179,.45)';
    g.beginPath();
    g.moveTo(-length,breadth*bend*.42);
    g.quadraticCurveTo(-length*.38,-breadth*bend*.57,0,0);
    g.quadraticCurveTo(-length*.38,-breadth*bend*.08,-length,breadth*bend*.42);
    g.fill();
    g.strokeStyle='rgba(157,243,220,.72)';
    g.beginPath();
    g.moveTo(-length*.86,breadth*bend*.96);
    g.quadraticCurveTo(-length*.53,breadth*bend*.18,-length*.22,breadth*bend*.22);
    g.stroke();
  }

  function drawContact(g, age, width, bend) {
    if(age<0||age>=1)return;
    g.globalAlpha*=1-age;
    const travel=width*(.008+age*.060),size=width*(.011-.007*age);
    // These streaks carry the thrust forward, just past the point of contact.
    for(const [forward,side] of [[1,-.43],[.72,.66],[.47,-.80]]){
      const x=forward*travel,y=side*travel*bend;
      g.beginPath();
      g.moveTo(x,y);
      g.lineTo(x+size*forward,y+size*side*bend);
      g.stroke();
    }
  }

  Station.drawDanHengSkillWind=function (g,state,pass) {
    const {frame,width,height,xAt,tipAt}=state;
    const strike=strokes.find(s=>frame>s.hit-s.lead&&frame<s.hit+s.tail);
    if(!strike||width<=0||height<=0)return;
    const age=frame-strike.hit;
    const reach=clamp(1+age/strike.lead,0,1),fade=clamp(1-age/strike.tail,0,1);
    const sample=Math.min(frame,strike.hit);
    const [x,y]=tipAt(sample),[prevX,prevY]=tipAt(Math.max(strike.hit-strike.lead,sample-1.5));
    const facing=Math.sign(xAt(.75)-xAt(.25))||1;
    const axisX=facing*Math.cos(strike.angle),axisY=Math.sin(strike.angle);
    // Ease the trailing edge toward the measured path without letting a quick
    // change of pose swing the wind through the other side of the weapon.
    const signedTurn=((x-prevX)*-axisY+(y-prevY)*axisX)/width;
    const angle=Math.atan2(axisY,axisX)+clamp(signedTurn*2.3,-.31,.31);
    const length=width*strike.length*(.42+.58*reach)*(.33+.67*fade);
    const bend=strike.curve*facing;
    g.save();
    g.translate(x,y);
    g.rotate(angle);
    g.globalAlpha*=reach*fade;
    g.lineCap='round';
    g.lineWidth=clamp(width*.0027,.75,1.7);
    if(pass==='back'){
      drawWake(g,length,height*.068,bend);
    }else if(pass==='front'){
      g.strokeStyle='rgba(214,255,239,.93)';
      g.beginPath();
      g.moveTo(-length*.57,height*.004*bend);
      g.quadraticCurveTo(-length*.18,-height*.008*bend,0,0);
      g.stroke();
      g.strokeStyle='rgba(157,246,217,.90)';
      drawContact(g,age/strike.tail,width,bend);
    }
    g.restore();
  };
})(globalThis.Station);
