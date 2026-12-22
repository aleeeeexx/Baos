// 从零合成提示音和动作拟音。时间按画面帧记。
const fs=require('node:fs'),path=require('node:path')
const rate=44100,tau=Math.PI*2
for(const [name,{frames,fps}] of Object.entries(require('./动画规格.json'))){
 const ok=name.includes('成功'),track=new Float32Array(frames/fps*rate)
 let seed=123
 const noise=()=>((seed=(1664525*seed+1013904223)>>>0)/2147483648)-1
 function sound(frame,duration,fn){
  const start=Math.round(frame/fps*rate)
  for(let j=0;j<rate*duration && start+j<track.length;j++){
   const t=j/rate,x=t/duration
   track[start+j]+=Math.min(1,t/.006,(duration-t)/.012)*fn(t,x)
  }
 }
 function tone(f,a,b,d,v,h=0){
  sound(f,d,(t,x)=>{
   const p=tau*t*(a+(b-a)*x*.5)
   return v*(1-x)**1.6*(Math.sin(p)+h*Math.sin(2*p))
  })
 }
 function swish(f,d,v,m=.18){
  let l=0
  sound(f,d,(t,x)=>v*Math.sin(Math.PI*x)*(l+=m*(noise()-l)))
 }
 function step(f){tone(f,158,46,.127,.29);swish(f,.08,.15)}
 // 外放旋律。缠住手机就停，逃跑时向远处消失。
 const tune=[523,659,784,659,880,784,0,392]
 for(let f=0;f<(ok?40:94);f+=3){
  const a=tune[(f/3)%tune.length]
  if(a)tone(f,a,a*1.01,.16,.105*Math.min(1,(94-f)/21),.35)
 }
 if(ok){
  swish(13,.76,.33,.07);tone(13,263,620,.48,.11)
  step(30);tone(30,133,38,.32,.32)
  swish(34,.29,.22);step(40)
  for(const f of [43,55,67]){
   sound(f,.395,(t,x)=>.14*noise()*(.4+.6*Math.sin(197*t+21*x*x))*Math.sin(Math.PI*x))
   tone(f,810,236,.36,.092);swish(f+7,.21,.22)
  }
  swish(81,.29,.34);swish(87,.105,.58,.65);step(87)
  // 不使用对白，合成四个有口型变化的低声吟唱音节。
  for(const [i,hz] of [127,161,142,199].entries()){
   sound(94+i*4,.2,(t,x)=>{
    const p=tau*t*(hz+7*Math.sin(12*t)-19*x)
    let v=0
    for(let k=1;k<13;k++){
     const a=(k*hz-[400,570,370,610][i])/180
     v+=Math.sin(p*k)*(.5/k+.31*Math.exp(-a*a))
    }
    return .235*v*Math.sin(Math.PI*x)**.6
   })
  }
  tone(111,368,49,.21,.62,.28);tone(112,135,40,.38,.45)
  swish(111,.29,.42,.6)
  for(let j=0;j<3;j++)tone(114+j*2,850+j*300,860+j*300,.48,.077,.17)
  step(118);tone(124,397,1102,.38,.19);tone(132,830,180,.355,.14)
  step(139);swish(138,.37,.3);tone(144,326,641,.12,.18)
  for(let i=150;i<177;i+=5)step(i)
 }else{
  for(let i=10;i<22;i+=1.5)step(i)
  for(let i=22;i<=54;i+=16){
   step(i);tone(i,232,815,.47,.19,.22);tone(i+9,597,201,.34,.11)
   swish(i,.75,.21,.05)
  }
  for(let i=70;i<80;i+=1.15)step(i)
  tone(76,419,1256,.35,.15);swish(77,.59,.57,.17)
  tone(84,840,208,.52,.09)
 }
 const b=Buffer.alloc(44+track.length*2)
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28)
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(track.length*2,40)
 track.forEach((v,i)=>b.writeInt16LE(Math.round(29000*Math.tanh(v*1.5)),44+i*2))
 fs.writeFileSync(path.join(__dirname,name+'.wav'),b)
}
