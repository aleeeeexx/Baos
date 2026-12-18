import { sound, unlock, toggleSound } from "./sound";
import "../../../minigame/src/niuMaLasso.js";
import "../../../minigame/src/photoLayout.js";
import "../../../minigame/src/photoScene.js";
import { catchZoneRatio, isCatchHit } from "../logic/spawn";
import { appear, blurAmount, stir } from "./motion";

type State = "loading"|"ready"|"hunt"|"pop"|"catch"|"result";
type Box = {x:number;y:number;w:number;h:number};
const by = (id:string)=>document.getElementById(id)!;
const canvas=by("scene") as HTMLCanvasElement, c=canvas.getContext("2d")!;
const file=by("file") as HTMLInputElement;
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const W=400;
let H=600;
let state:State="loading", old=false, photo:HTMLImageElement, desk:HTMLImageElement;
let decal:HTMLCanvasElement|null=null, original:ReturnType<typeof BaosScene.create>=null;
let targets:Box[]=[];
let clock=0,start=0,burst=0,last=0,anchor=[.46,.58],aim=[184,348],cue=0;
let result=0, position=0, custom="", revision=0;
const sharp=document.createElement("canvas"), soft=document.createElement("canvas");
const ratio=catchZoneRatio("N");
by("zone").style.width=100*ratio+"%";
by("zone").style.left=50*(1-ratio)+"%";

document.addEventListener("pointerdown",unlock);
document.addEventListener("keydown",unlock);
by("sound").onclick=()=>{
  by("sound").setAttribute("aria-pressed",String(toggleSound()));
};

function layout(){
  if(!photo)return;
  const width=canvas.clientWidth, height=canvas.clientHeight;
  if(!width||!height)return;
  H=W*height/width;
  const dpr=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
  c.lineCap=c.lineJoin="round";
  const k=Math.max(W/photo.naturalWidth,H/photo.naturalHeight);
  const w=photo.naturalWidth*k,h=photo.naturalHeight*k;
  sharp.width=canvas.width;sharp.height=canvas.height;
  sharp.getContext("2d")!.drawImage(photo,(W-w)*sharp.width/(W*2),(H-h)*sharp.height/(H*2),w*sharp.width/W,h*sharp.height/H);
  soft.width=sharp.width;soft.height=sharp.height;
  const b=soft.getContext("2d")!;
  b.filter="blur("+Math.ceil(8*dpr)+"px)";
  b.drawImage(sharp,-25,-25,sharp.width+50,sharp.height+50);
  aim=custom ? [anchor[0]*W,anchor[1]*H] : [W/2+(anchor[0]-.5)*w,H/2+(anchor[1]-.5)*h];
  aim[0]=Math.max(78,Math.min(W-78,aim[0]));
  aim[1]=Math.max(H*.42,Math.min(H*.73,aim[1]));
}
new ResizeObserver(()=>{
  if(!photo)return;
  layout();
  // Setting the canvas backing dimensions clears the frame. Paint immediately.
  draw();
}).observe(canvas);
function change(next:State) {
  state=next;start=clock;
  by("stage").dataset.state=next;
  const ready=next==="ready", hunting=next==="hunt", caught=next==="catch";
  const done=next==="result";
  by("message").textContent=ready?(custom?"点照片选一个出场位置":"试试拍下这张办公桌"):
    hunting?(old?"找到它，点一下！":"咦？什么东西在动？"):caught?"对准绿色区域，点一下！":
    done?(result===1?"抓到了！":"让它溜了！"):"";
  by("speech").textContent=caught?"都下班了，怎么还能碰到我？":
    done?(result===1?"明天，能不能请个假？":"打卡！下班！"):"";
  by("action").textContent=hunting?(old?"点中牛马":"惊动它！"):caught?"停下！":done?"再来一次":next==="pop"?"跳过动画":"";
  by("note").textContent=ready?"出场试玩 · 照片只在本机使用，不扣次数":
    hunting?(old?"在照片里找找牛马":"点一下动静，或等它自己钻出来"):
    done?"试玩不会写入百宝册，可切换版本对比":caught?"点画面或按空格停下指针":"牛马正在赶来…";
}
function reset(){
  if(!photo)return;
  targets=[];original=null;result=0;position=0;cue=0;
  layout();change("ready");
}
function version(value:boolean) {
  if(!photo)return;
  revision++;
  old=value;by("old").setAttribute("aria-pressed",String(old));
  by("paper").setAttribute("aria-pressed",String(!old));
  reset();
}
by("old").onclick=()=>version(true);
by("paper").onclick=()=>version(false);
function shoot(){
  if(state!=="ready")return;
  revision++;
  if(old){
    // Use the existing Phase 8 layout, motion and hit boxes as the control.
    const u=aim[0]/W,v=aim[1]/H;
    original=BaosScene.create(sharp,decal,()=>.5,"niu-ma",reduced.matches,[
      {kind:"keyboard",box:[Math.max(0,u-.32),v-.09,Math.min(1,u+.32),v+.09],confidence:.95}
    ],["keyboard"]);
  }
  sound("snap");change("hunt");draw();
}
function trigger(){
  if(state!=="hunt")return;
  if(old&&original)BaosScene.select(original,clock);
  else sound("rip");
  burst=clock;cue=0;
  change(reduced.matches?"catch":"pop");
}
function act(){
  if(state==="ready")shoot();
  else if(state==="hunt")trigger();
  else if(state==="pop"){
    burst=clock-2050;
    if(original)original.jumpAt=null;
    change("catch");
  } else if(state==="catch"&&clock-start>210){
    result=isCatchHit(position,"N")?1:-1;
    sound(result===1?"hit":"miss");
    change("result");
  }else if(state==="result")reset();
}
by("shutter").onclick=shoot;
by("action").onclick=act;
canvas.addEventListener("click",e=>{
  const r=canvas.getBoundingClientRect();
  const x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*H/r.height;
  if(state==="ready" && custom){anchor=[x/W,y/H];layout();return;}
  if(state==="hunt"){
    if(targets.some(b=>x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h))trigger();
    return;
  }
  if(state!=="pop")act();
});
window.addEventListener("keydown",e=>{
  if(e.code==="Space" && !e.repeat && e.target===document.body){e.preventDefault();act();}
});

async function load(src:string) {
  const image=new Image();image.src=src;await image.decode();return image;
}
by("pick").onclick=()=>file.click();
by("reset").onclick=()=>{
  revision++;
  if(custom)URL.revokeObjectURL(custom);
  custom="";photo=desk;anchor=[.46,.58];reset();
};
file.onchange=async()=>{
  const picked=file.files?.[0];file.value="";
  if(!picked)return;
  const token=++revision,url=URL.createObjectURL(picked);
  try{
    const img=await load(url);
    if(token!==revision || state!=="ready"){URL.revokeObjectURL(url);return;}
    if(custom)URL.revokeObjectURL(custom);
    custom=url;photo=img;anchor=[.5,.58];reset();
  }catch{
    URL.revokeObjectURL(url);
    if(token===revision)by("message").textContent="这张图片打不开，请换一张";
  }
};

function draw(){
  const age=clock-start;
  if(state==="hunt"&&!old&&age>=3000)trigger();
  else if(state==="pop"){
    if(!old && cue===0 && age>=900){sound("spring");cue++;}
    if(!old && cue===1 && age>=1530){
      sound("land");cue++;
      if(!reduced.matches && by("sound").getAttribute("aria-pressed")==="true")navigator.vibrate?.(18);
    }
    if(age>=(old?430:2000))change("catch");
  }
  const t=clock-burst;
  c.drawImage(sharp,0,0,W,H);
  const [x,y]=aim;
  if(state==="ready"){
    c.save();c.translate(x,y);c.strokeStyle="#fff";c.lineWidth=2.6;
    c.shadowBlur=4;c.shadowColor="#26131b";c.setLineDash([8,7]);
    c.beginPath();c.arc(0,0,32,0,Math.PI*2);c.stroke();
    c.setLineDash([]);c.fillStyle="#fff";c.beginPath();c.arc(0,0,3,0,Math.PI*2);c.fill();c.restore();
  }else if(state==="hunt"){
    if(original){
      targets=BaosScene.draw(c,original,{x:0,y:0,w:W,h:H},clock,true)||[];
    }else{
      c.fillStyle="#30213128";c.fillRect(0,0,W,H);
      stir(c,x,y,age,reduced.matches);
      targets=[{x:x-82,y:y-56,w:164,h:100}];
    }
    if(!reduced.matches && age<160){
      c.save();c.globalAlpha=1-age/160;c.fillStyle="#fff";c.fillRect(0,0,W,H);c.restore();
    }
  }else if(original){
    BaosScene.reveal(c,original,{x:0,y:0,w:W,h:H},clock);
  }else{
    const a=reduced.matches?1:blurAmount(t);
    c.save();c.globalAlpha=a;c.drawImage(soft,0,0,W,H);c.restore();
    c.fillStyle="rgba(21,15,34,"+(.13+.32*a)+")";c.fillRect(0,0,W,H);
    appear(c,W,H,x,y,t,reduced.matches,result);
  }
  if(state==="catch"){
    const elapsed=clock-start;
    position=1-Math.abs(1-((Math.max(0,elapsed-210)*(.55+(1-ratio)*.35)/1000)%2));
    by("pin").style.left=position*100+"%";
  }
}

let frame=0;
function tick(now:number){
  if(last)clock+=Math.min(80,now-last);
  last=now;draw();frame=requestAnimationFrame(tick);
}
document.addEventListener("visibilitychange",()=>{
  last=0;cancelAnimationFrame(frame);
  if(!document.hidden&&photo)frame=requestAnimationFrame(tick);
});
Promise.all([load("/niuma-desk.png"),load("/doodle/niu-ma.jpg"),load("/doodle/locked/niu-ma.png")]).then(([bg,art,mask])=>{
  desk=photo=bg;
  decal=BaosPhoto.sticker(document.createElement("canvas"),art,mask);
  reset();if(!document.hidden)frame=requestAnimationFrame(tick);
}).catch(()=>{by("message").textContent="素材加载失败，请刷新重试";});
