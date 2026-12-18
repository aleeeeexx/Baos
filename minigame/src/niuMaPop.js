// Shared by the browser prototype, live encounters and WeChat.
// The cow's origin is 50 local units above its feet.
(function (root) {
"use strict";
const lasso = typeof require === "function" ? require("./niuMaLasso") : root.BaosLasso;
const {sin,cos,PI} = Math;
const ink="#24202c", gold="#ffe040", white="#fffdf5";
const palette=[white,gold,"#ff7666","#80e1fc",white];
const mix=(a,b,t)=>a+(b-a)*t;
const unit=(n)=>Math.min(1,Math.max(0,n));
const ramp=(n)=>{ const u=unit(n); return u*u*(3-2*u); };
const noise=(n)=>{const v=sin(34+n*317.11)*4275;return v-Math.floor(v);};

function path(c,points,fill,stroke="",width=2) {
  c.beginPath();
  for(const [x,y] of points)c.lineTo(x,y);
  c.closePath();c.fillStyle=fill;c.fill();
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
}
function star(c,x,y,r,col,theta=0) {
  const pts=[];
  for(let j=0;j<8;j++){
    const a=j*PI/4+theta,s=j%2?.3*r:r;
    pts.push([x+cos(a)*s,y+sin(a)*s*1.22]);
  }
  path(c,pts,col,ink,1.9);
}

// Irregular torn rim with independently hinged paper tongues. Draw the lower
// rim again in front of the peeking head to keep it inside the photograph.
function rip(c,x,y,rx,ry,fold,front=false) {
  c.save();c.translate(x,y);c.rotate(-.073);
  const sides=24;
  function vertex(i,add=0){
    const a=i*PI*2/sides;
    const n=.89+noise(i%sides)*.19;
    return [cos(a)*(rx*n+add),sin(a)*(ry*n+add)];
  }
  if(!front){
    const points=Array.from({length:sides},(_,i)=>vertex(i));
    const grad=c.createRadialGradient(0,0,0,0,0,rx);
    grad.addColorStop(0,"#49325b");grad.addColorStop(1,"#141120");
    c.shadowColor="#20152090";c.shadowBlur=10;c.shadowOffsetY=7;
    path(c,points,grad,white,6);
    c.shadowColor="transparent";
    c.save();c.clip();
    for(let i=0;i<15;i++)star(c,(noise(i)-.5)*rx*1.8,(noise(i+17)-.5)*ry*1.4,1+noise(i+19)*3,white);
    c.restore();
  }
  for(let i=front?0:12;i<(front?12:24);i++){
    const a=vertex(i), b=vertex(i+1);
    const mid=(i+.45)*2*PI/sides;
    const len=fold*(.3+.7*noise(i+3));
    const u=(a[0]+b[0])/2,v=(a[1]+b[1])/2;
    const tip=[u+cos(mid)*len+sin(mid)*len*.45,v+sin(mid)*len];
    const left=[mix(a[0],tip[0],.62)-2,mix(a[1],tip[1],.62)];
    const shade=c.createLinearGradient(u,v,...tip);
    shade.addColorStop(0,"#a39688");shade.addColorStop(.23,"#e8dfd2");shade.addColorStop(1,white);
    c.shadowColor="#23162585";c.shadowBlur=5;c.shadowOffsetY=4;
    path(c,[a,left,tip,b],shade,white,1.6);
    c.shadowColor="transparent";
    path(c,[a,[u,v],tip],"#ffffff82");
  }
  c.restore();
}

function flecks(c,x,y,age,span,count) {
  if(age<0 || age>1000)return;
  c.save(); c.globalAlpha*=1-ramp((age-570)/420);
  for(let i=0;i<count;i++){
    const t=age*.001, a=2*PI*noise(i);
    const v=span*(.65+noise(i+10)*.85);
    const dx=cos(a)*v*(1-Math.exp(-4*t)),dy=sin(a)*v*2.1*t-200*t+510*t*t;
    c.save();c.translate(x+dx,y+dy);c.rotate(t*(11+cos(i)*6)+i);
    const w=3+noise(i+8)*6;
    if(i%5===2)star(c,0,0,w*1.15,gold);
    else {
      c.scale(1,.18+.82*Math.abs(cos(i+t*12)));
      path(c,[[-w,-w],[w,-w*.6],[w*.4,w],[-w*.9,w*.4]],palette[i%5],"#37263965",1);
    }
    c.restore();
  }
  c.restore();
}

function rays(c,w,h,x,y,progress) {
  if(progress<=0 || progress>=1)return;
  c.save();c.translate(x,y);c.globalAlpha*=sin(PI*progress)*.84;
  for(let i=0;i<33;i++){
    const a=i*PI*2/33,s=cos(a),t=sin(a);
    const reach=Math.min((s<0?-x:w-x)/s,(t<0?-y:h-y)/t);
    const length=reach*(.28+noise(i)*.40+progress*.25);
    const width=2+noise(12+i)*9;
    c.save();c.rotate(a);
    path(c,[[length,0],[reach+20,-width],[reach+20,width]],i%5?white:gold);
    c.restore();
  }
  c.restore();
}

function shadow(c,x,y,r,alpha){
  c.save();c.translate(x,y);c.scale(1,.14);
  const g=c.createRadialGradient(0,0,0,0,0,r);
  g.addColorStop(0,"rgba(23,13,27,"+alpha+")");g.addColorStop(1,"#20122900");
  c.fillStyle=g;c.fillRect(-r,-r,r*2,r*2);c.restore();
}

function cow(c,t,x,feet,size,angle,squash,pose){
  c.save();c.translate(x,feet);c.rotate(angle);
  c.scale(size*(1+squash),size*(1-squash));
  c.translate(0,-50);
  lasso.drawCow(c,t,pose);
  c.restore();
}

function stir(c,x,y,t,reduced){
  const beat=reduced?0:Math.pow(Math.max(0,sin(t*.008)),3);
  const bump=reduced?0:sin(t*.052)*beat*4;
  c.save(); c.translate(x+bump,y-beat*4);
  shadow(c,0,7,65,.6);
  rip(c,0,0,36+beat*9,6+beat*7,9+beat*5);
  c.save();c.beginPath();c.rect(-54,-75,108,76);c.clip();
  cow(c,t,7,65-beat*8,.32,0,0,{kick:0,shock:0,look:0,tilt:0,blink:false,flick:beat*.15});
  c.restore();rip(c,0,0,36+beat*9,6+beat*7,9+beat*5,true);
  for(const d of [-1,1]){
    c.save();c.scale(d,1);
    path(c,[[45,-13],[55+beat*5,-37],[63+beat*6,-30],[56,-25],[62,-20]],gold,ink,2.4);
    path(c,[[52,-4],[73,-13],[74,-6]],white,ink,1.7);
    c.restore();
  }
  c.restore();
}

function appear(c,w,h,x,y,time,reduced,ending) {
  const t=reduced?2100:time;
  const p=(a,b)=>ramp((t-a)/(b-a));
  const open=p(0,270),launch=unit((t-870)/660),fly=ramp(launch);
  const air=4*launch*(1-launch),landing=t-1530;
  const impact=landing<0?0:Math.exp(-landing/125)*sin(landing*.032);
  const peek=p(90,360)-.8*p(700,865);
  const scale=Math.min(w/400,h/550);
  const center=w*.5,ground=h*.68;
  const rx=(44+49*open+23*p(865,1020))*scale,ry=(11+28*open+10*p(865,1020))*scale;
  const lip=(12+24*open)*scale;
  const tilt=sin(t/92)*.044;
  const hop=ending===1&&!reduced?Math.max(0,sin(t*.009))*14:0;
  const fade=1-p(1000,1350);
  if(fade>0){
    c.save();c.globalAlpha=fade;
    rip(c,x,y,rx,ry,lip);
    if(t<1120){
      c.save();c.globalAlpha=1;c.beginPath();c.rect(0,0,w,y+ry*.80);c.clip();
      cow(c,t,x+18*open,y+mix(65+27*open-26*peek,-65,p(870,1120))*scale,
        (.32+.22*open)*scale,tilt,0,{
          kick:0,shock:t>715?1:0,look:t<505?-5:8,tilt:t<510?-.1:.16,blink:t>480&&t<540,flick:tilt*2
        });
      c.restore();
    }
    rip(c,x,y,rx,ry,lip,true);
    if(t>660&&t<985){
      c.save();c.translate(x+75*scale,y-100*scale);c.rotate(.23);
      path(c,[[-7,-26],[7,-25],[3,-1],[-4,1]],"#ff6548",ink,3);
      path(c,[[-5,7],[3,6],[4,14],[-5,15]],gold,ink,2);c.restore();
    }
    c.restore();
  }
  if(t>=1120){
    const f=p(1120,1530);
    const feet=mix(y-65*scale,ground,f)-sin(PI*f)*32*scale-hop;
    const magnify=p(1120,1380);
    const size=Math.min((.54+.44*magnify+.16*sin(f*PI))*scale,feet/285);
    const cx=Math.max(160*size,Math.min(w-144*size,mix(x+19,center,f)+sin(f*PI)*16));
    rays(c,w,h,cx,feet-102*scale,(t-1080)/670);
    shadow(c,center,ground+4,scale*(78+55*f),.18+.42*f);
    const idle=t>1800;
    const breath=reduced?0:sin(t/355);
    const squash=.19*impact-.05*air+(idle?.014*breath:0);
    cow(c,t,cx,feet,size,-.15*sin(f*PI)+impact*.07,squash,{
      kick:air,shock:(!idle||ending===-1)?1:0,look:breath*3,tilt:idle?breath*.06:0,
      flick:idle?breath*.08:air*.28,blink:!reduced&&t%2700<110
    });
    if(idle){
      star(c,center-142*scale,ground-149*scale,10+breath*2,gold,.18);
      star(c,center+118*scale,ground-182*scale,14-breath*2,white,-.2);
      star(c,center+140*scale,ground-164*scale,6,gold);
    }
    if(landing>=0 && landing<380) {
      const q=landing/380;
      c.save();c.globalAlpha=1-q;
      for(const d of [-1,1]) for(let i=0;i<4;i++){
        c.beginPath();c.ellipse(center+d*scale*(65+70*q+i*8),ground-i*3-17*q*q,
          (15-i*2)*scale,scale*(7+i),.22*d,0,PI*2);
        c.fillStyle=white;c.fill();c.strokeStyle=ink;c.lineWidth=1.5;c.stroke();
      }
      c.restore();
    }
  }
  if(!reduced){
    flecks(c,x,y,t-35,105,17);
    flecks(c,x,y,t-905,225,32);
    if(ending===1)flecks(c,center,ground-100,t%1500,205,30);
  }
}

const blurAmount=(ms)=>ramp((ms-880)/565);

const api = { stir, appear, blurAmount };
if (typeof module !== "undefined" && module.exports) module.exports = api;
if (root) root.BaosNiuMaPop = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
