// 直接从已确认的圆脚掌版取头、虎身、尾巴和脚掌。运动关节后面的缺口用铅笔补面。
function cutTiger(image) {
  if(image.naturalWidth!==1254||image.naturalHeight!==1254) throw Error('请核对 23 号原稿')
  function part(x,y,w,h,outline) {
    const sprite=document.createElement('canvas')
    sprite.width=w
    sprite.height=h
    const ctx=sprite.getContext('2d')
    ctx.translate(-x,-y)
    ctx.clip(new Path2D(outline))
    ctx.drawImage(image,0,0)
    return {x,y,sprite}
  }
  return {
    head:part(260,195,643,563,'M344 390 C219 339 289 181 413 230 Q448 243 464 279 Q582 216 697 267 C767 134 917 242 862 344 L850 354 Q866 362 858 372 C886 352 906 401 881 413 C909 434 878 465 865 453 C892 634 765 737 614 750 Q382 779 325 562 L320 491 Q284 504 274 481 L280 456 Q253 416 304 408 Q297 385 344 390Z'),
    body:part(397,686,513,400,'M512 707 L746 693 Q870 762 902 906 Q907 989 838 1033 Q858 914 751 982 Q707 1023 731 1066 Q646 1086 608 1067 Q627 1011 563 969 Q464 947 505 1055 Q388 1029 405 912 Q420 803 512 707Z'),
    tail:part(192,695,218,287,'M410 892 C334 889 394 700 285 701 C181 701 172 835 246 814 Q291 768 291 835 Q287 966 409 978Z'),
    left:part(487,960,128,132,'M502 1039 C472 967 556 935 604 1021 C632 1100 538 1113 502 1039Z'),
    right:part(720,956,129,134,'M739 1016 C792 918 891 974 815 1056 C751 1123 707 1075 739 1016Z')
  }
}
function sprite(part,px,py,angle=0,dx=0,dy=0) {
  at(px+dx,py+dy,angle,1,()=>g.drawImage(part.sprite,part.x-px,part.y-py))
}
function paw(x,y,r,turn) {
  at(x,y,turn,r/17,()=>{
    pencil('M-17 1 Q-20 -17 0 -17 Q19 -17 17 4 Q15 18 0 17 Q-16 16 -17 1Z',orange,2.4)
    line('M-9 -13 l5 6 M-2 -16 l4 7 M5 -15 l3 6',2.1)
  })
}
function tigerHead(focus,ko,angry) {
  sprite(tigerParts.head,0,0)
  // 移动瞳孔，保留歪头角度与原图的眼眶。
  for(const [x,y] of [[522,479],[680,387]]) {
    dot(x,y,11,'#fff')
    if(ko) {
      at(x,y,-.4,1,()=>line('M-34 -32 L36 32 M-34 31 L32 -31',12))
    } else {
      dot(x+focus*33,y+(angry?9:0),8,ink)
    }
  }
  if(angry) {
    line('M409 411 Q475 363 531 377 M624 305 Q653 261 698 249',10)
    line('M399 432 L468 410 M671 321 L715 300',5)
  }
}
// 支点为脚下。attack 为左拳伸展量，reach 为手掌到肩的距离。
function tiger(x,y,size,opts={}) {
  const {lean=0,head=0,run=0,spin=0,attack=0,reach=148,ko=false,
    guard=0,focus=-1,side=1,sit=0,angry=false,wind=0}=opts
  const foot=sin(f*1.04)*run
  const bob=abs(foot)*6
  at(x,y,0,size,()=>{
    g.translate(0,-112-bob)
    g.rotate(spin)
    g.scale(side,1)
    g.translate(0,112)
    at(0,-60,lean,1,()=>{
      g.translate(0,60)
      // 身体和尾巴随腰扭，脚掌分开摆动。
      at(-156,-270,0,.25,()=>{
        sprite(tigerParts.tail,404,930,.15*sin(.25*f)+.34*foot+.3*wind)
        line('M447 944 Q606 819 871 938 L831 1027 Q680 1102 492 1045Z',0,ink,paper)
        line('M458 1029 Q508 1076 647 1074 Q804 1073 857 1016',6)
        sprite(tigerParts.body,0,0)
      })
      const bend=sin(f*.25)*2
      line('M34 -94 L65 '+(-82+bend+foot*9)+' 48 -64',3.3)
      at(-6,-147,head-.055*foot,1,()=>{
        at(-148,-124,0,.25,()=>tigerHead(focus,ko,angry))
      })
      const punchX=-48-reach*attack+wind*38
      const punchY=-66-guard*42-attack*37+foot*18
      const elbowX=lerp(-65+foot*17,punchX*.49,attack)
      const elbowY=lerp(-79+guard*15,-99-guard*18,attack)
      line('M-32 -89 L'+elbowX+' '+elbowY+' '+punchX+' '+punchY,3.3)
      if(guard||attack||wind) paw(punchX,punchY,13+7*attack,-.6*attack)
      if(guard) {
        line('M44 -85 Q66 -57 33 -60 L7 -99',3.3)
        paw(7,-99,14,.3)
      }
    })
    at(-156,-270,0,.25,()=>{
      sprite(tigerParts.left,548,1022,foot*.93-.35*sit,-foot*108-32*sit,-max(0,foot)*105-44*sit)
      sprite(tigerParts.right,781,1021,-foot*.93+.35*sit,foot*108+31*sit,-max(0,-foot)*105-47*sit)
    })
  },size)
}
function glove(x,y,angle,scale=1) {
  at(x,y,angle,scale,()=>{
    line('M-29 -12 L-12 -13 -12 13 -29 12Z',2.5,ink,'#fcf2cb')
    line('M-23 -11 l1 22',2)
    pencil('M-17 10 C-27 -15 -8 -28 12 -24 Q33 -22 28 4 Q26 20 7 22 Q-15 22 -17 10Z',red,2.8)
    line('M-16 9 Q5 -5 6 8 Q7 17 -4 17',2.4)
    line('M8 -17 l8 3',3,paper)
  })
}
function sneaker(x,y,angle) {
  at(x,y,angle,1,()=>{
    pencil('M-17 -19 L6 -19 Q12 -12 26 -12 Q36 -10 32 0 L-19 0Z',gold)
    line('M-17 -5 H31 M3 -15 l6 -3 M10 -12 l5 -3',2)
  })
}
// 原创拳手，卷发、鼻贴、青绿运动服、红拳套。脚落地时沿膝盖折叠。
function boxer(x,y,opts={}) {
  const {crouch=0,lean=0,punch=0,reach=140,upper=0,hurt=0,air=0,walk=0,sway=0}=opts
  const hip=55-31*crouch+3*sin(f*.45)
  const stride=sin(f*.78)*walk
  at(x,y,0,1,()=>{
    for(const dir of [-1,1]) {
      const ankle=dir*(38+10*crouch+stride*23)-air*24
      const height=-max(0,stride*dir)*21-(dir>0?air*54:air*5)
      const knee=ankle*.65+dir*24*crouch+air*23
      const leg='M'+dir*12+' '+(-hip-3)+' L'+knee+' '+(-hip*.6+height*.65-10)+' '+ankle+' '+(height-15)
      line(leg,29,ink)
      line(leg,23,'#384263')
      line(leg,3,'#77e1d7')
      sneaker(ankle,height,dir*.09+air*.4)
    }
    at(0,-hip,lean,1,()=>{
      line('M23 -52 Q54 -65 55 -78',17,ink)
      line('M23 -52 Q54 -65 55 -78',12,teal)
      pencil('M-29 -58 Q-23 -82 21 -68 Q42 -49 32 1 Q-7 10 -38 -4Z',teal,2.9)
      line('M-1 -61 L1 0 M4 -24 l22 -6 M-35 -5 L31 2',2.4)
      at(-5,-113,-lean*.49+sway+.27*hurt,1,()=>{
        // 上扬卷发和眉毛
        line('M-50 -5 Q-49 -56 -3 -60 Q56 -63 61 -15 Q72 28 39 48 Q16 69 -28 46 Q-48 34 -50 -5Z',3,ink,'#fff7e8')
        pencil('M-49 13 Q-78 -8 -63 -30 Q-81 -52 -52 -57 Q-46 -82 -25 -68 Q-9 -96 13 -74 Q49 -87 49 -68 Q82 -65 64 -43 Q52 -29 34 -40 Q9 -26 -1 -39 Q-3 -16 -24 -22 L-35 13Z','#343451',3.2,ink,3)
        line('M-58 -29 q12 -19 17 1 M-33 -48 q6 -13 14 -3 M-9 -60 q15 -14 28 -3 M35 -53 q5 -9 15 -5',2.3,'#969bb2')
        oval(-43,10,13,16,'#fff1dd')
        if(hurt>.25) {
          line('M-12 -8 L8 -1 -9 6 M53 -10 L35 -3 53 3 M9 34 Q18 23 43 31',3.5)
        } else {
          oval(1,-5,18,20)
          oval(44,-9,14,16)
          dot(9,-4,4.5)
          dot(50,-9,4)
          line('M-21 -31 L16 -17 M32 -21 L56 -34',5)
          line('M9 29 Q29 32 44 22 L39 35 17 39Z',2.4,ink,paper)
        }
        line('M14 9 l25 -3 1 11 -26 3Z',1.6,ink,'#ffcf94')
        dot(21,14,1.3)
        dot(34,12,1.3)
        line('M-23 18 l4 -6 m3 7 l4 -7',3,'#ff918c')
      })
      // 飘动的金黄围巾
      pencil('M-29 -64 Q-58 '+(-97+9*sin(f*.29))+' -102 -73 L-85 -67 -98 -51 Q-65 -76 -30 -51Z',gold)
      pencil('M-36 -76 Q-8 -55 27 -69 L26 -56 Q-13 -41 -38 -62Z',gold)
      glove(56,-69-9*sin(.42*f),-.81,.85)
      const gx=5+reach*punch+72*upper-47*crouch
      const gy=-44-punch*56-upper*141+crouch*29
      const elbowX=lerp(-40,gx*.5,.97*max(punch,upper))
      const elbowY=lerp(-5,gy*.53,max(punch,upper))
      const arm='M-23 -48 Q'+elbowX+' '+elbowY+' '+gx+' '+gy
      line(arm,26)
      line(arm,20,teal)
      line(arm,3,'#f6fdcd')
      glove(gx,gy,-.58-.91*upper+.42*punch,1+upper*.24)
    })
  })
}
