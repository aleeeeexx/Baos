// 先清楚演两遍起身、击倒、落座，再折返加速。每个座位都有独立的乘客和占座时刻。
const row=[124,236,348,460,572,684]
const steals=[
  {seat:1,start:0,hit:27,land:44,leave:57},
  {seat:2,start:57,hit:76,land:92,leave:103},
  {seat:0,start:103,hit:118,land:130,leave:137},
  {seat:4,start:137,hit:154,land:165,leave:171},
  {seat:3,start:171,hit:183,land:193,leave:198},
  {seat:5,start:198,hit:209,land:219,leave:244}
]
function passenger(i) {
  const event=steals.find(item=>item.seat===i)
  const age=f-event.hit
  if(age>=21) return
  if(age<0) {
    commuter(i,row[i],294,0,false,f>=event.hit-6||f>27)
    return
  }
  const dir=[-1,1,1,-1,1,1][i]
  const p=age/20
  const x=row[i]+dir*(164*p+67*p*p)
  const y=294-640*p+172*p*p
  commuter(i,x,y,dir*(p*4.1+.24),true,false)
  phone(x-dir*59,y-48-p*64,age*.41)
  if(p<.6) star(x-34*dir,y-120,14,.37*age)
}
function stealSeat(event,index) {
  const {seat,start,hit:contact,land,leave}=event
  const origin=index===0?54:row[steals[index-1].seat]
  const dest=row[seat]
  const dir=dest>origin?1:-1
  const takeoff=beat(start,start+5)
  const dash=beat(start+(index===0?11:2),contact-1)
  const arrive=beat(contact+3,land)
  const rise=arc(start,start+6)
  const sitDown=arc(contact+3,land)
  const strike=beat(contact-4,contact)*(1-beat(contact+2,contact+6))
  const running=arc(start+2,contact)
  const bodyX=lerp(origin,dest-118*dir,dash)
  const x=lerp(bodyX,dest,arrive)
  const floor=index===0?404:lerp(321,404,takeoff)-40*rise
  const y=floor-70*beat(contact-5,contact)+arrive*(-13)-65*sitDown+6*arc(land,land+4)
  const size=lerp(.58,.76,index===0?1:takeoff)-.18*arrive
  if(running>.32) speed(x-54*dir,337,-dir*98*running,73,7)
  if(f<contact+4) shadow(x,408,49*min(1,takeoff+.2))
  tiger(x,y,size,{
    run:running,attack:strike,reach:102,guard:beat(contact-7,contact-3)*(1-beat(contact+3,contact+7)),
    lean:-.2*strike-.12*running+.16*arc(land-2,land+6),
    head:.27*arc(land,leave)-.16*strike,
    side:-dir,sit:arrive,angry:f>=contact-6 && f<contact+4,
    focus:f>land?0:-1
  })
  hit(dest-dir*12,221,(f-contact)/8,52)
  smoke(dest,315,(f-land)/10,19)
  if(f>=land+2 && f<leave-1) {
    star(dest-52,173,8+2*sin(f*.4),f*.09)
    star(dest+46,196,7,-f*.18)
  }
}
function sprint() {
  const jump=arc(244,257)
  const rev=beat(254,262)*(1-beat(276,284))
  const charge=phase(275,302)
  const past=phase(301,313)
  const x=684-140*beat(244,257)-98*beat(257,275)+434*charge**2+29*arc(301,311)
  const y=321+91*beat(244,257)-113*jump-101*arc(295,309)-91*past
  const size=.58+.14*beat(244,257)-.57*past
  if(f<313) {
    if(f<302) shadow(x,415-68*past,55-40*past)
    if((rev>.1 || charge>0) && f<301) {
      speed(x-61,332,-rev*84-charge*162,88,8)
      for(let i=0;i<4;i++) {
        g.beginPath()
        g.ellipse(x-1,399,48+i*6,10+i*3,-.09,i*1.4+f*.66,i*1.4+f*.66+3.8)
        g.lineWidth=2.6
        g.strokeStyle=i%2?ink:orange
        g.stroke()
      }
      for(let i=0;i<3;i++) smoke(x-55-40*i,410,((f+i*4)%13)/13,19)
    }
    g.save()
    if(f>301) {
      // 跨过门槛后从门框后方消失。
      g.clip(new Path2D('M792 10 H970 V366 H792Z'))
    }
    tiger(x,y,size,{run:f<256?.45:1,side:-1,lean:-.25*rev-.22*charge,head:.21*rev,focus:-1})
    g.restore()
  }
  smoke(524,412,(f-277)/22,37)
  smoke(670,409,(f-293)/20,42)
  smoke(873,360,(f-305)/22,48)
  if(f>=303&&f<317) {
    speed(870,305,-89*(1-phase(303,317)),96,5,orange)
  }
}
function chase() {
  let index=steals.findIndex(item=>f<item.leave)
  if(index<0) index=5
  const event=steals[index]
  const {hit:contact,land,leave}=event
  const dest=row[event.seat]
  const pan=key([[0,192],[22,194],[45,239],[57,240],[80,316],[100,340],[123,206],[134,204],[155,475],[168,481],[189,445],[211,601],[220,601],[235,404],[247,404],[264,562],[275,563],[296,720],[308,841],[336,851]])
  const zoom=key([[0,1.38],[27,1.63],[51,1.53],[75,1.59],[94,1.53],[115,1.34],[130,1.35],[145,1.01],[166,1.29],[200,1.13],[218,1.34],[234,.99],[246,.99],[265,1.35],[280,1.3],[295,1.06],[318,1.31]])
  const shake=arc(contact,contact+5)*7+arc(land,land+4)*4
  camera(pan,248+42*arc(249,290),zoom,shake,()=>{
    car(row,882,beat(245,264)*(1-beat(315,331)))
    // 车厢另一端的扶杆和玻璃挡板
    for(const x of [58,748]) {
      line('M'+x+' 28 v326',8,blueInk)
      line('M'+x+' 28 v326',4,paper)
    }
    for(const item of steals) stamp(row[item.seat],item.land)
    row.forEach((x,i)=>{ if(i!==event.seat) passenger(i) })
    passenger(event.seat)
    if(f<244) stealSeat(event,index)
    else sprint()
    if(f>=223 && f<254) {
      // 车门将开，视野拉到整排已占座位，爪印逐个亮一下。
      for(let i=0;i<6;i++) {
        const age=f-224-i*3
        if(age>=0&&age<13) star(row[i]-27,178-age*.6,13*arc(224+i*3,237+i*3),age*.22)
      }
    }
    if(f>=246 && f<258) {
      for(let i=-1;i<=1;i++) at(880,32,i*.7,1,()=>line('M0 16 l0 19',4,orange))
    }
  })
}

function drawFrame(context,clip,frame) {
  g=context
  f=frame
  g.save()
  g.scale(g.canvas.width/800,g.canvas.height/500)
  g.lineCap='round'
  g.lineJoin='round'
  g.imageSmoothingQuality='high'
  if(clip===0) fight()
  else chase()
  g.restore()
}
