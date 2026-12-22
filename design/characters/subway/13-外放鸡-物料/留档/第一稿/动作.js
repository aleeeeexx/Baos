// 画面坐标以 560 × 400 为准。第七稿的脸、头发、翅膀和爪子分开勾线。
const clips=[
 {name:'捕捉成功动画',frames:180,hold:700,poster:100},
 {name:'捕捉失败动画',frames:100,hold:500,poster:53}
].map(c=>({...c,width:560,height:400,columns:10,fps:20}))
function stage(g){
 const {sin:S,cos:C,PI,abs:A,max:M,min:N}=Math
 const ink='#262128',white='#fff',red='#f9484a',blue='#3991ed',gold='#ffbe12',pink='#ff8ea3',aqua='#65caca'
 const clamp=x=>N(1,M(0,x)),smooth=x=>clamp(x)**2*(3-2*clamp(x)),mix=(a,b,t)=>a+(b-a)*t
 let f,ok
 const e=(a,b)=>smooth((f-a)/(b-a)),arc=(a,b)=>4*clamp((f-a)/(b-a))*(1-clamp((f-a)/(b-a)))
 function at(x,y,r,s,fn,sy=s){
  g.save();g.translate(x,y);g.rotate(r);g.scale(s,sy);fn();g.restore()
 }
 function line(d,w=1.9,c=ink,fill){
  const p=typeof d==='string'?new Path2D(d):d
  if(fill){g.fillStyle=fill;g.fill(p)}
  if(w){g.lineWidth=w;g.strokeStyle=c;g.stroke(p)}
  return p
 }
 function oval(x,y,a,b,fill=white,w=1.7,c=ink){
  const d=new Path2D();d.ellipse(x,y,a,b,0,0,2*PI);return line(d,w,c,fill)
 }
 function dot(x,y,r=2,c=ink){oval(x,y,r,r,c,0)}
 function color(d,col,gap=4,w=1.9){
  const p=line(d,0,ink,white)
  g.save();g.clip(p)
  g.globalAlpha*=.84
  for(let i=-300;i<310;i+=gap){
   const b=i+1.2*S(i*5)
   line('M'+(b-132)+' 116 l'+(270+6*C(i))+' -228',gap*(.53+.12*S(i)),col)
  }
  g.restore();line(p,w)
 }
 function yang(x,y,r){
  at(x,y,.26,r/10,()=>{
   oval(0,0,10,10,white,1.2)
   line('M0 -10 A10 10 0 0 1 0 10 C-7 10 -7 0 0 0 C7 0 7 -10 0 -10',0,ink,ink)
   dot(0,-5,1.6);dot(0,5,1.6,white)
  })
 }
 function rays(x,y,n,r,col,phase=0){
  for(let i=0;i<n;i++)at(x,y,i*PI*2/n+phase,1,()=>line('M'+r+' 0 l'+(8+i%3*4)+' 1',2.4,col))
 }
 function rider(i,loud){
  const j=A(i)%4,t=loud*S(f*.93+i)*1.8
  line('M-13 15 L-22 62 20 63 12 16',1.6,ink,white)
  line('M-13 62 l-1 34 -9 2 M12 62 l4 31 9 3',1.7)
  at(0,t,t*.055,1,()=>{
   line('M3 -25 C-32 -29 -39 18 -6 24 C35 30 33 -24 0 -25',1.6,ink,white)
   if(j===0)line('M-18 -19 l-6 -10 13 6 -6 -11 13 11',1.4)
   if(j===1){oval(-22,-21,9,8);oval(20,-21,8,8)}
   if(j===2)line('M-15 -21 q-4 -11 4 -4 q1 -14 6 0 q9 -9 7 1',1.5)
   if(loud>.4){
    line('M-14 -6 l8 4 -7 3 M13 -6 l-7 4 8 3',1.9)
    if(j%2)oval(0,11,3,4);else line('M-6 11 q4 -8 11 -1',1.6)
   }else{dot(-8,-2);dot(8,-2);line('M-7 6 q5 9 13 0',1.7)}
  })
  for(const s of [-1,1])at(0,0,0,s,()=>{
   const y=53-loud*52,x=29-loud*5
   line('M16 31 Q43 43 '+x+' '+y,1.8)
   oval(x,y,4,6)
   if(loud>.6)line('M29 -13 l4 -7 M33 -10 l7 -4',1.4)
  },1)
 }
 function subway(scroll,loud){
  g.fillStyle=white;g.fillRect(0,0,560,400)
  const grey='#81929b'
  line('M-2 26 Q303 23 565 28 M0 30 L562 32 M0 277 Q211 274 562 279',1.5,grey)
  const unit=494
  for(let i=Math.floor(scroll/unit);i<=Math.ceil((scroll+560)/unit);i++){
   at(i*unit-scroll-28,0,0,1,()=>{
    line('M9 274 L10 61 Q10 44 25 44 L146 45 Q159 46 158 63 L159 274 M83 45 L85 273',1.6,grey)
    for(let j=0;j<2;j++)at(21+j*73,75,0,1,()=>{
     line('M0 8 Q0 0 9 0 L44 1 Q54 1 52 10 L53 85 Q53 92 43 92 L7 91 Q0 91 0 84Z',1.5,grey,'#f1f9ff')
     line('M12 40 l18 -23 M14 54 l23 -28',2,'#c5e3f4')
    })
    line('M183 152 L184 79 Q183 59 205 60 L453 62 Q473 60 472 80 L473 154 Q473 171 458 170 L200 169 Q183 168 183 152Z',1.6,grey,'#f5fcff')
    for(let k=0;k<4;k++)line('M'+(205+k*69)+' 114 l26 -32 m-25 49 l32 -40',2,'#d2ebf6')
    line('M177 177 Q340 173 483 178 L486 234 174 233Z M174 232 L168 242 490 244 486 234',1.5,grey,'#daeffa')
    line('M178 235 Q355 239 482 237',3,'#88c7de')
    for(let j=0;j<4;j++)at(212+76*j,166,0,1,()=>rider(i*4+j,loud))
    for(let j=0;j<5;j++)at(33+j*99,29,S(.13*f+j)*.08,1,()=>{
     line('M-3 1 l1 22 M3 0 l1 23',1.4,grey)
     const d='M0 22 Q-3 20 -14 41 Q-14 45 -11 45 L11 46 Q17 45 14 40 Q4 21 0 22'
     line(d,5,grey);line(d,2.7,'#ffda5d')
    })
   })
  }
 }
 function claw(x,y,a){
  at(x,y,a,1,()=>line('M0 0 l-2 9 M0 0 l11 -7 M0 0 l12 3 M0 0 l3 -11',2.2))
 }
 function phone(stop){
  line('M-11 -18 Q-12 -22 -6 -23 L10 -24 L11 22 -11 23Z',2,ink,white)
  line('M-8 20 L-8 -19 9 -20',1.1);dot(3,-12,2.5)
  if(!stop)for(let j=0;j<3;j++){
   const t=(f*.09+j/3)%1
   at(17+36*t,-3,-.12,.5+t,()=>{
    g.globalAlpha*=N(1,4*(1-t));line('M0 -17 Q22 -2 0 17',2.5)
   })
  }
 }
 function wing(x,y,r,s){
  at(x,y,r,s,()=>color('M0 1 Q21 -13 35 -6 Q44 -1 26 5 Q43 8 21 15 Q25 27 1 16',gold,3.7),1)
 }
 function note(x,y,r){
  at(x,y,r,1,()=>{
   color('M-11 -2 L11 0 10 55 -12 51Z','#ffde39',3.3,1.6)
   line('M-7 6 l7 6 6 -8 M-6 16 l11 -2 -8 10 9 3 -12 4 8 5 -4 10 M0 9 L1 27',2.3,'#e83d2e')
  })
 }
 function chicken(run,lift){
  const grab=ok?e(32,42):0,shock=ok&&f>=34
  const tx=mix(63,65,grab),ty=mix(23,-22,grab),tilt=.24-.48*grab
  const beat=S(.69*f)
  // 先画脚。起跳时脚前伸，跑动时两腿交替蹬地。
  for(const s of [-1,1]){
   const theta=f*1.22+(s<0?PI:0)
   const x=s*(27+lift*21)+run*(45*C(theta)+6)
   const y=131-18*lift+lift*s*6-run*(11+13*S(theta))
   line('M'+s*15+' 105 Q'+(s*19+run*25)+' 117 '+x+' '+y,2.3)
   claw(x,y,s<0?2.8:-.15+run*S(theta))
  }
  at(-25,92,beat*.11-run*.25,1,()=>color('M0 2 Q-39 -14 -25 1 Q-48 8 -25 9 Q-38 23 5 8',gold,3.2))
  wing(-23,70,3.72+beat*.22+lift*.4,1)
  color('M-6 49 C-42 48 -50 113 -5 115 C48 119 50 53 8 51Z','#ffcb0b',5)
  line('M-20 46 Q-30 77 0 78 Q25 78 21 46',6)
  line('M-20 46 Q-30 77 0 78 Q25 78 21 46',2.4,blue)
  for(const s of [-1,1])at(s*15,72,.1,1,()=>{
   color('M-11 1 Q-11 -11 0 -11 Q11 -10 10 1 Q9 12 0 12 Q-11 12 -11 1Z',blue,3)
   line('M-4 -9 Q-14 -2 -4 10',1.2)
  })
  oval(-60,21,10,11);oval(61,-22,10,11)
  line('M-12 -53 C-81 -42 -73 52 -7 56 C69 62 94 -42 19 -55 Q2 -59 -17 -52',2.1,ink,white)
  // 五格鸡冠及飞起来的乱发
  for(let j=0;j<5;j++)at(-37+15*j,-52-j*2,.27,1,()=>{
   const h=9+j*6+beat*2
   color('M-5 0 L-6 '+(-h+5)+' q4 -10 11 -3 L6 -1Z',red,3.3,1.5)
  })
  at(0,-51,beat*.024,1,()=>{
   line('M-77 5 L6 -13 -56 20 15 -10 -31 -4 48 -8 -45 6 -70 25 -14 -15 -26 -3 35 -1 21 -13 44 6 M-70 33 Q-51 2 -27 -6 M-83 20 L-23 -3 -60 4',1.6)
  })
  at(0,0,-.345,1,()=>{
   if(shock){
    if(f<88||f>=115){
     for(const s of [-1,1]){oval(s*20,-13,14,15);dot(5+s*20,-9,2.4)}
     oval(3,25,6,8)
    }else{line('M-38 -19 l18 8 -15 4 M34 -20 l-17 8 16 6 M-14 28 l6 -5 6 5 6 -5 6 4 6 -5',2.4)}
   }else{
    line('M-42 -12 Q-32 -41 -7 -16 Q-4 -11 -11 -11 L-40 -10Z M6 -12 Q15 -34 34 -16 Q39 -9 31 -10 L8 -10Z',1.9)
    dot(-13,-14,3.25);dot(29,-14,3.15)
    line('M-28 17 L31 13 Q24 45 -2 42 Q-21 42 -28 17 M-10 17 L-8 41 M12 15 L12 38',2)
   }
   line('M3 -2 l-10 8 14 1',1.7)
   line('M-44 8 l7 -4 -4 7 8 -5 M40 4 l8 -5 -5 7 8 -5',2.7,pink)
  })
  at(tx,ty,tilt,1,()=>phone(grab>.7))
  wing(23,71,-.88+grab*1.23+beat*.06,1)
  if(ok&&f>=43){
   for(let i=0;i<3;i++){
    const len=e(43+12*i,49+12*i)
    if(!len)continue
    at(0,-40+i*5,-.17+i*.05,1,()=>{
     g.save();g.beginPath();g.rect(-80,-24,165*len,55);g.clip()
     line('M-59 -6 Q-3 0 77 -7 L75 4 Q0 12 -62 4Z',1.3,'#776030','#f8db98')
     line('M-58 -4 Q0 2 75 -5',1.7,'#fff6d6');g.restore()
    })
   }
  }
  if(ok&&f>=87)note(-8,-65,-.18+.05*beat)
 }
 // 道长的袖口始终跟着手腕。胶带从正面经过时用前层，绕回时藏在鸡头后。
 function sleeve(x,y,u,v,wide=1){
  const a=Math.atan2(v-y,u-x),l=Math.hypot(v-y,u-x)
  at(x,y,a,1,()=>{
   color('M-6 -14 Q'+(l/2)+' -21 '+(l-10)+' -21 L'+(l-9)+' 24 Q'+(l/2)+' 35 -8 14','#76b4e4',5)
   color('M'+(l-17)+' -20 l8 -1 1 46 -9 3Z',gold,3,1.5)
  },wide)
 }
 function hand(x,y,kind){
  at(x,y,0,1,()=>{
   if(kind==='chant'){
    line('M-10 7 Q-15 -7 -8 -7 L-9 -29 Q-6 -35 -3 -30 L0 -10 2 -31 Q5 -36 8 -31 L7 -6 Q20 -8 12 5 Q7 16 -10 7Z',2,ink,white)
    line('M7 -5 L-2 -2 4 4 M-10 -4 l6 6',1.6)
   }else{
    oval(0,0,12,11)
    line('M-4 -6 q-4 -11 4 -8 l8 8',1.8,ink,white)
    if(kind==='tape'){
     oval(8,-5,16,17,'#e7bc6d')
     oval(12,-5,14,16,'#fee2a2')
     oval(12,-5,7,9)
     line('M13 -18 q9 0 10 12',2,white)
    }
   }
  })
 }
 function master(x,y,walk,cast,jump){
  at(x,y,0,1,()=>{
   for(const s of [-1,1]){
    const dx=26*s+35*walk*s*S(.62*f)+jump*24*s
    const dy=-8-22*walk*M(0,s*C(.62*f))-25*jump
    line('M'+(s*21)+' -66 L'+dx+' '+dy,18)
    line('M'+(s*21)+' -66 L'+dx+' '+dy,14,'#89b3de')
    oval(dx-3,dy,18,7,ink);line('M'+(dx-17)+' '+(dy+4)+' l28 1',1.8,white)
   }
   at(0,-95,0,1,()=>{
    color('M-45 -57 Q-66 -48 -58 4 L-77 52 Q-22 63 68 50 L55 -16 Q50 -65 32 -59Z','#6faee2',5.7,2.4)
    color('M-28 -61 L19 2 30 -5 -11 -64Z',gold,3.5)
    color('M31 -65 L-18 6 -23 52 -7 53 -3 9 46 -55Z',gold,3.6)
    line('M-59 -3 Q1 4 58 -5 L59 7 Q-3 17 -59 9Z',1.6,ink,ink)
    yang(-1,4,13)
    line('M-73 44 Q-10 57 65 42',3,gold)
    at(0,-103,cast*S(f*.65)*.04-walk*.09,1,()=>{
     oval(-8,-67,24,20,ink)
     line('M-46 -60 L24 -73',4,ink);line('M-46 -60 L24 -73',2,gold)
     color('M-28 -48 L-27 -66 9 -70 15 -48Z','#ffbe23',3)
     oval(-58,-2,11,14);oval(59,-4,10,13)
     line('M-29 -46 C-76 -36 -71 46 -2 48 C76 49 79 -40 29 -49 Q1 -58 -31 -46',2.5,ink,white)
     line('M-59 -11 Q-54 -63 -5 -53 Q54 -57 61 -12 Q30 -19 10 -39 Q-20 -15 -59 -11',1.9,ink,ink)
     line('M-42 -14 l8 -12 -1 9 14 -15 M30 -32 l8 11 -1 -7',1.3,white)
     line('M-30 -11 Q-18 -11 -5 -4 M19 -4 L42 -14',5.2)
     if(cast||f>141)line('M-27 5 q9 5 17 -1 M23 5 q7 5 15 -2',2.2)
     else {dot(-13,4,3.1);dot(35,3,3.1)}
     line('M9 3 l6 9 -12 1',2)
     line('M-48 11 l7 -5 -4 9 8 -8 M45 9 l6 -5 -4 8',2.7,pink)
     line('M4 18 Q-7 12 -33 26 Q-34 34 4 22 Q37 34 45 23 Q15 14 4 18',1.7,ink,ink)
     if(cast)oval(6,32,6,4+3*S(f*1.56),ink)
     else line('M-4 32 Q9 '+(f>141?'41':'31')+' 17 31',2)
     at(4,41,walk*.34+cast*.09*S(f),1,()=>{
      line('M-25 -3 Q-4 3 21 -4 L16 17 11 10 7 32 2 24 -1 41 -12 17 -15 22Z',1.6,ink,ink)
      line('M-14 4 l7 15 M7 5 L4 19',1.2,white)
     })
    })
   })
  })
 }
 function pouch(x,y,tie,back,angle){
  at(x,y,angle,1,()=>{
   const r=38-27*tie
   if(back)oval(0,0,r,10,'#713f2e')
   else{
    color('M-'+r+' 0 Q0 18 '+r+' 0 C28 28 52 67 2 69 C-50 72 -30 31 -'+r+' 0Z','#ff995b',4.6)
    line('M-'+r+' 4 Q0 22 '+r+' 4',2.1,'#952c26')
    yang(0,40,13)
    if(tie>.05)at(0,5,0,tie,()=>{
     line('M-11 0 Q-8 -4 -17 -15 L-6 -12 1 -19 8 -12 18 -16 11 1Z',1.8,ink,'#ffae63')
     line('M-13 1 L12 2 0 3 C-36 -16 -29 19 1 2 C26 -19 33 15 0 3 L16 20 M0 3 L-10 17',2.8,'#c6333c')
    })
   }
  })
 }
 function puff(x,y,r,alpha,seed=0){
  at(x,y,seed,r,()=>{
   g.globalAlpha*=alpha
   line('M-.8 .46 Q-1.42 .16 -.94 -.35 Q-1 -.95 -.41 -.82 Q.15 -1.42 .54 -.82 Q1.29 -.74 .95 -.08 Q1.38 .48 .54 .65 Q.42 1.2 -.23 .86 Q-.86 1 -.8 .46',1.6/r,'#7c8087',white)
  })
 }
 function dust(x,y,start,n=6){
  for(let j=0;j<n;j++){
   let t=(f-start-j)/16
   if(t>=0&&t<1)puff(x+12*j-72*t,y-8*C(j)-t*(22+10*S(j)),5+13*t,1-t*t,j)
  }
 }
 function success(){
  const enter=clamp((f-13)/17),jump=4*enter*(1-enter),walk=e(146,151),phase=f*.62
  const x=-94+249*(1-(1-enter)**1.6)-340*e(147,178)
  const y=349-52*jump+8*arc(30,34)-walk*10*A(S(phase))
  const cast=f>=94&&f<112
  const tie=e(138,146),open=e(110,123),swing=walk*(.28*S(phase)+.25)+.13*arc(145,152)
  const bx=x+86+18*open+walk*8*C(phase),by=y-77-13*open-14*tie+walk*6*C(phase)
  const small=e(111,116),hop=arc(124,139)
  const cx=333+9*arc(86,94)-74*e(124,139),cy=205+9*arc(86,94)+101*e(112,118)+9*e(124,139)-144*hop-9*arc(118,122)
  const scale=1-.72*small
  subway(0,1-e(39,47))
  if(f<139)oval(cx,345,41*scale,4*scale,'#dce1e6',0)
  if(jump)line('M5 212 l48 -31 M2 249 l56 -29 M9 263 l27 -11',2,'#8a979e')
  if(f>=30&&f<42){dust(105,344,30,4);dust(188,344,30,3)}
  master(x,y,walk,cast,jump)
  if(f>=113){
   sleeve(x+34,y-121,bx-27+tie*24,by,.82)
   pouch(bx,by,tie,true,swing)
   hand(bx-34+tie*28,by,'hold')
  }else{
   sleeve(x-45,y-126,x-65-jump*32,y-66-jump*95,.83)
   hand(x-65-jump*32,y-66-jump*95,'hold')
  }
  let u=x+76,v=y-111-jump*60,kind='hold',behind=false,slip=false
  if(f>=29&&f<43){
   u=mix(u,398,e(29,34))-148*e(39,43);v=mix(v,228,e(29,34))-47*e(34,42)
   behind=f>33
  }else if(f>=43&&f<79){
   const t=(f-43)%12/12,a=2*PI*t
   u=cx-81*C(a);v=cy-37+10*C(a)+10*S(a)
   kind='tape';behind=t>.5
  }else if(f>=79&&f<94){
   const slap=e(80,87),release=e(88,94)
   u=mix(234,326,slap-release);v=141-48*arc(79,87)+52*release
   slip=f<87
  }else if(f>=94&&f<113){
   u=231+S(f)*2;v=190+3*C(f*1.6);kind='chant'
  }else if(f>=113){
   u=x-58-walk*16*S(phase);v=y-65-walk*13*S(phase)
  }
  function arm(){
   const other=f>=113
   sleeve(x+(other?-44:39),y-123,u,v,.94)
   hand(u,v,kind)
   if(slip)note(u,v,-.2)
  }
  if(behind)arm()
  if(f<140){
   g.save()
   if(f>129){g.beginPath();g.rect(0,0,560,by+8);g.clip()}
   at(cx,cy+(f<34?3*S(f*.65):0),.07*arc(86,94)+.22*hop,scale,()=>chicken(0,hop))
   g.restore()
  }
  if(!behind)arm()
  if(f>=113)pouch(bx,by,tie,false,swing)
  if(f>=87&&f<=92)rays(321,139,7,26+2*(f-87),gold)
  if(cast){
   for(let j=0;j<3;j++){
    const t=(f-94+4*j)%12/12
    at(192+62*t,173-49*t-6*j,.4,1,()=>{
     g.globalAlpha*=1-t;line('M0 -6 q8 6 0 13',2.5,'#d48112')
    })
   }
   rays(328,172,8,78+6*S(f),gold,f*.06)
  }
  if(f>=111&&f<123){
   const t=(f-111)/12
   if(f<118)rays(331,218,15,38+89*t,gold,.15)
   for(let j=0;j<10;j++){
    const a=j*.628,r=18+97*t
    puff(333+r*C(a),215+r*S(a),12+24*S(PI*t),1-t,j)
   }
  }
  if(f>=139&&f<=145)rays(bx,by+35,8,44+1.4*(f-139),gold,.21)
 }
 function escape(){
  const laps=clamp((f-22)/50),scroll=965*laps*laps*(2-laps)
  const run=e(8,15)*(1-e(27,31))+e(66,73)*(1-e(82,89))
  const hop=arc(22,38)+arc(38,54)+arc(54,70)
  const launch=clamp((f-76)/10)**2
  const x=184-52*e(8,22)+208*laps-43*e(69,76)+428*launch
  const squash=arc(17,23)+arc(36,40)+arc(52,56)+arc(68,73)
  const y=210-hop*91+4*squash
  subway(scroll,1-e(85,96))
  oval(x,348,42-hop*16,4,'#dae3e7',0)
  if(run>.1||hop>0){
   for(let j=0;j<5;j++){
    const l=28+run*38+launch*114+12*C(f+j)
    line('M'+(x-70-11*S(f+j))+' '+(y-27+24*j)+' l-'+l+' '+(hop*7*C(laps*PI*6)),1.6,'#7a8a96')
   }
  }
  if(run>.3)for(let j=0;j<3;j++){
   g.beginPath();g.ellipse(x-8,319,54+j*5,17+j*4,-.1,f+j*2,f+j*2+3.8)
   g.strokeStyle=j===1?gold:ink;g.lineWidth=1.7;g.stroke()
  }
  at(x,y,.17*run-.17*hop*C(PI*laps*6),1+.08*squash,()=>chicken(run,hop),1-.05*squash)
  dust(80,338,18);dust(260,339,76,10)
  for(let j=0;j<3;j++){
   const k=22+16*j,t=16*j/50
   dust(123+208*t+965*t*t*(2-t)-scroll,337,k,4)
  }
  if(f>=83) dust(422,337,83,6)
 }
 return (id,frame)=>{
  f=frame;ok=id===0
  g.save();g.lineJoin=g.lineCap='round'
  if(ok)success();else escape()
  g.restore()
 }
}
