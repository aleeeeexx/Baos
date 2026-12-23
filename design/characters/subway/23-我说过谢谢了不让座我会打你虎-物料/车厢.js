// 共用场景和纸笔笔触。每一帧由帧号确定，拖进度时也能复现。
const ink = '#252331', blueInk = '#526b7d', paper = '#fffef9', peach = '#ffccaf'
const orange = '#ffa21c', red = '#f74d3d', gold = '#ffd12f', teal = '#19b7b3'
const {PI, sin, cos, abs, min, max, sqrt} = Math
const tau = 2*PI
const clamp = x => min(1,max(0,x))
const smooth = x => clamp(x)**2*(3-2*clamp(x))
const lerp = (a,b,t) => a+(b-a)*t
const beat = (start,end) => smooth((f-start)/(end-start))
const phase = (start,end) => clamp((f-start)/(end-start))
const arc = (start,end) => 4*phase(start,end)*(1-phase(start,end))
function key(keys) {
  for(let i=1;i<keys.length;i++) {
    const [t0,a] = keys[i-1], [t1,b] = keys[i]
    if(f<=t1) return lerp(a,b,beat(t0,t1))
  }
  return keys.at(-1)[1]
}
let g, f, tigerParts
function at(x,y,r,size,draw,sy=size) {
  g.save()
  g.translate(x,y)
  g.rotate(r)
  g.scale(size,sy)
  draw()
  g.restore()
}
function line(path,w=2.4,stroke=ink,fill) {
  const shape = typeof path==='string' ? new Path2D(path) : path
  if(fill) {
    g.fillStyle=fill
    g.fill(shape)
  }
  if(w) {
    g.lineWidth=w
    g.strokeStyle=stroke
    g.stroke(shape)
  }
  return shape
}
function oval(x,y,rx,ry,fill=paper,w=2.4,stroke=ink) {
  const p=new Path2D()
  p.ellipse(x,y,rx,ry,0,0,tau)
  return line(p,w,stroke,fill)
}
function dot(x,y,r,c=ink) {oval(x,y,r,r,c,0)}
function pencil(path,c,w=2.5,outline=ink,gap=4) {
  const shape=line(path,0,outline,paper)
  g.save()
  g.clip(shape)
  g.globalAlpha*=.88
  g.beginPath()
  for(let i=-360;i<360;i+=gap) {
    g.moveTo(i-141+1.2*sin(i),157)
    g.lineTo(i+146+2*sin(i*3),-148)
  }
  g.strokeStyle=c
  g.lineWidth=gap*.58
  g.stroke()
  g.restore()
  line(shape,w,outline)
  g.save()
  g.translate(.6,-.55)
  line(shape,.8,outline)
  g.restore()
}
function star(x,y,r,angle,fill=gold) {
  at(x,y,angle,r/15,()=>line('M0 -16 L5 -5 16 -4 8 4 10 15 0 9 -12 14 -8 3 -16 -6 -5 -6 Z',1.9,ink,fill))
}
function speed(x,y,width,height,count,color=blueInk) {
  for(let i=0;i<count;i++) {
    const yy=y+height*(i/(count-1)-.5)
    const dx=width*(.69+.26*cos(i*7.8+f))
    line('M'+x+' '+yy+' l'+dx+' '+sin(i*4)*3,1.3+i%3,color)
  }
}
function shadow(x,y,rx) {
  oval(x,y,rx,7,'#c5d7db',0)
  line('M'+(x-rx*.82)+' '+y+' q'+rx+' 6 '+(1.72*rx)+' -1',1.6,'#92acb5')
}
function smoke(x,y,t,r,dir=1) {
  if(t<0||t>=1) return
  g.save()
  g.globalAlpha*=1-t*t
  for(let i=0;i<6;i++) {
    const dx=dir*t*r*(i-2.5)*.85
    const dy=-r*(.1+t*(.5+abs(sin(i*4))))
    const size=r*(1-t*.62)*(.5+.4*abs(sin(i*2)))
    at(x+dx,y+dy,t*(i%2?1:-1),size/24,()=>{
      line('M-19 9 Q-32 -3 -15 -9 Q-15 -26 0 -20 Q13 -28 16 -10 Q32 -2 18 10 Q11 20 -4 14 Q-16 23 -19 9',1.7,'#8496a3',paper)
      line('M-10 5 Q-8 12 2 9',1.7,'#bccbd0')
    })
  }
  g.restore()
}
function hit(x,y,t,r=65,accent=red) {
  if(t<0||t>=1) return
  g.save()
  g.globalAlpha*=min(1,2-2*t)
  for(let i=0;i<12;i++) {
    const theta=tau*i/12+.25
    const distance=(.28+.92*t)*r
    at(x,y,theta,1,()=>{
      line('M'+distance+' 0 l'+r*(.26+.19*sin(i*7.7))+' -1',i%3+1.5,i%2?accent:ink)
    })
  }
  for(const [scale,c] of [[1,accent],[.72,gold],[.39,paper]]) {
    const path=new Path2D()
    for(let i=0;i<18;i++) {
      const theta=tau*i/18-.4
      const radius=scale*(1-t)*r*(i%2 ? .37 : .9+.22*cos(i*3.5))
      path.lineTo(x+radius*cos(theta),y+radius*sin(theta))
    }
    path.closePath()
    line(path,scale===1?2:0,ink,c)
  }
  g.restore()
}
function dizzy(x,y,r,t) {
  oval(x,y,r,10,null,1.6,blueInk)
  for(let i=0;i<3;i++) {
    const a=t*.18+tau*i/3
    star(x+r*cos(a),y+10*sin(a),10+3*sin(a),a)
  }
}
// 窗外、扶手、座位和两扇滑门共用一套透视。门和站台分层。
function seats(xs) {
  const left=xs[0]-56, right=xs.at(-1)+56
  at(left,0,0,1,()=>{
    const w=right-left
    line('M4 288 L'+(w-3)+' 288 v72 H4Z',2,blueInk,'#e6eff4')
    line('M6 30 H'+(w-11)+' Q'+w+' 30 '+w+' 48 V224 H0 V46 Q0 30 6 30',3,blueInk,'#cee4ed')
    for(let i=0;i<xs.length;i+=2) {
      const x=i*112+8
      at(x,40,0,1,()=>{
        line('M0 12 Q0 0 12 0 H196 Q207 0 207 12 L208 169 H1Z',2,blueInk,'#e1f6fe')
        for(let k=0;k<4;k++){
          const offset=(k*62+f*2.8)%250-27
          if(offset>0&&offset<184) line('M'+offset+' 114 l22 -37',6,'#fff')
        }
        line('M3 136 h201 M2 143 h202',2,'#95ced5')
      })
    }
    line('M0 324 h'+w,2,'#acc4cd')
  })
  xs.forEach((x,i)=>at(x,0,0,1,()=>{
    line('M-52 299 L-53 222 Q-53 199 -31 199 L31 200 Q51 199 52 222 L52 299Z',2.2,blueInk,'#ace3e6')
    line('M-52 294 Q-59 307 -53 317 Q-43 322 44 319 Q60 318 52 294Z',2.2,blueInk,'#74c8d6')
    line('M-43 211 Q-17 205 37 211 M-45 300 L38 300',3.5,paper)
    line('M-40 275 l12 -11 m-2 10 l13 -12 M23 311 l8 -7 m1 8 l10 -9',2,'#54b5bf')
  }))
}
function door(x,open) {
  at(x,0,0,1,()=>{
    line('M-96 366 V25 Q-96 7 -75 7 L76 7 Q96 7 96 26 L96 366Z',4,blueInk,'#fef6d6')
    g.save()
    g.clip(new Path2D('M-92 363V14H92V363Z'))
    line('M-95 235 H96 V364 H-95Z',1.6,'#a88d71','#fff6dc')
    line('M-93 98 H94 M-90 105 H92',4,'#eeaf47')
    line('M-90 276 H94 M-91 307 H92 M-28 235 L-69 370 M36 235 L87 373',1.6,'#dbbf95')
    for(const dir of [-1,1]) at(dir*open*90,0,0,dir,()=>{
      line('M0 8 H97 V364 H0Z',3,blueInk,'#f3f8fa')
      line('M13 55 Q13 43 27 43 H66 Q80 43 79 57 L78 185 Q78 197 67 198 H26 Q12 198 12 184Z',2.3,blueInk,'#d9f0f9')
      line('M23 136 L53 87 M27 151 L59 100',5,paper)
      line('M6 222 H93 M6 230 H93',4,'#71c5c4')
      line('M5 240 V354',3,'#b7ccd0')
    },1)
    g.restore()
    line('M-94 365 H95 M-95 371 H98',3,blueInk)
    for(let i=-78;i<93;i+=19)line('M'+i+' 368 l10 0',4,gold)
    dot(0,1,6,open>0?'#00bd80':'#fb6743')
  })
}
function car(xs,doorX,open=0) {
  g.fillStyle=paper
  g.fillRect(-800,-600,3200,1500)
  line('M-800 363 H2300 V860 H-800Z',2,'#9cb8c2','#f0f6f7')
  for(let i=-5;i<12;i++) line('M'+(120*i)+' 365 l'+(i-4)*30+' 210',1,'#dbe9ea')
  line('M-600 453 H2000',1.4,'#dce8ed')
  line('M-400 21 L2100 22 M-400 26 H2000',2,blueInk)
  // 车门两侧连接下一组车窗，镜头追到站台时也能读出车厢。
  for(const edge of [xs[0]-56,doorX+100]) {
    at(edge,0,0,edge===doorX+100?1:-1,()=>{
      line('M12 365 V10 M30 9 V364 M36 214 H500 M42 322 H500',2,blueInk)
      line('M56 178 V61 Q57 38 81 38 H530 V181Z',2,blueInk,'#def3fb')
      line('M81 136 l38 -64 M101 150 l46 -74 M220 147 l45 -74',6,paper)
      line('M41 226 H550 M41 233 H550',3,'#8dcaca')
    },1)
  }
  seats(xs)
  door(doorX,open)
  for(let i=0;i<xs.length;i++){
    at(xs[i],24,sin(f*.13+i*.17)*.09,1,()=>{
      line('M-4 0 L-5 31 M4 0 L5 31',2,blueInk)
      const d='M0 30 Q-6 28 -19 56 Q-20 62 -11 62 L15 62 Q21 62 19 55 Q7 29 0 30Z'
      line(d,7,blueInk)
      line(d,4,gold)
    })
  }
}
function camera(x,y,zoom,shake,draw) {
  at(400+shake*sin(3*f),250+shake*cos(2*f),0,zoom,()=>{
    g.translate(-x,-y)
    draw()
  })
}
