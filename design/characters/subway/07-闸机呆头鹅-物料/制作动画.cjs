// Run with Node after installing game dependencies. All coordinates in drawing units.
const fs=require('node:fs'),path=require('node:path')
const game=require('node:module').createRequire(path.resolve(__dirname,'../../../../game/package.json'))
const specs={}
for(const [name,frames,hold] of [['出场动画',50,600],['捕捉成功动画',90,750],['捕捉失败动画',70,450]])
  specs[name]={frames,hold,columns:10,width:400,height:360,fps:20}

function render(specs){
  const PI=Math.PI,S=Math.sin,C=Math.cos
  const clamp=x=>Math.max(0,Math.min(1,x))
  const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
  const ink='#161618',paper='#fff',blue='#3977f6',orange='#ff9b0b',yellow='#ffdb1d'
  const canvas=document.createElement('canvas')
  canvas.width=800;canvas.height=720
  const g=canvas.getContext('2d')
  g.scale(2,2);g.lineCap=g.lineJoin='round'
  function at(x,y,rot,sx,sy,draw){
    g.save();g.translate(x,y);g.rotate(rot);g.scale(sx,sy);draw();g.restore()
  }
  function pen(d,fill=null,w=2,color=ink){
    const p=typeof d==='string'?new Path2D(d):d
    if(fill){g.fillStyle=fill;g.fill(p)}
    if(w){g.lineWidth=w;g.strokeStyle=color;g.stroke(p)}
    return p
  }
  function oval(x,y,a,b,fill=paper,w=1.7,color=ink){
    const p=new Path2D();p.ellipse(x,y,a,b,0,0,PI*2)
    return pen(p,fill,w,color)
  }
  function pencil(d,col,w=2,space=4){
    const p=pen(d,paper,0)
    g.save();g.clip(p);g.globalAlpha*=.78
    for(let i=-190;i<230;i+=space){
      const j=2*S(i*34)
      pen('M'+(i-100)+' 98 l'+(200+j)+' -190',null,space*.57,col)
    }
    g.restore();pen(p,null,w)
  }
  function queue(f,clear){
    // Rear row closes the gap once the gate is clear.
    for(let i=-1;i<=1;i++)at(200+i*32,73+clear*62+S(f*.4+i)*2,0,1,1,()=>{
      pen('M-5 12 L-9 47 9 47 5 12Z',paper,1.5)
      pen('M-5 47 l-2 32 -5 1 M6 47 l1 32 5 1',null,1.5)
      oval(0,0,16,16)
      for(const s of [-1,1])oval(5*s,-3,1.5,1.5,ink,0)
      pen(clear>.55?'M-6 3 Q0 11 6 2':'M-6 8 Q0 1 6 7',null,1.6)
    })
    for(const side of [-1,1])for(let i=0;i<7;i++){
      const row=Math.floor(i/3),x=200+side*(46+i%3*39+row*7),y=90+row*36+i%3*9-clear*4
      const wave=S(f*.49+i*3+side)
      at(x,y+wave*2,0,side,1,()=>{
        pen('M-6 14 Q-13 40 -9 49 L10 48 Q12 37 4 12Z',paper,1.4)
        pen('M-6 49 l-4 33 -6 1 M5 48 l3 32 5 1',null,1.5)
        if(i%3===2)at(9,25,.35+wave*.18,1,1,()=>{
          pen('M0 0 Q20 -6 20 -44 M20 -43 l-6 -7 5 3 1 -9 3 9 5 -6 -3 9 -5 2',null,1.6)
        })
        oval(0,0,18,17)
        if(i%3===0&&!clear)pen('M-11 -6 l7 3 -7 3 M10 -6 l-6 4 6 1',null,1.8)
        else for(const s of [-1,1])oval(6*s,-3,1.5,1.8,ink,0)
        if(clear>.55)pen('M-6 4 Q0 12 6 3',null,1.6)
        else if(i%2)oval(0,6,3.6,4.5,paper,1.6)
        else pen('M-6 8 Q-2 0 6 7',null,1.6)
      })
    }
  }
  function gate(s,open){
    at(0,0,0,1,1,()=>{
      if(s<0){g.translate(400,0);g.scale(-1,1)}
      // The barrier retracts toward the reader.
      at(64,210,0,1-open*.94,1,()=>pen('M-1 0 L86 -3 Q94 -3 94 7 L93 66 Q93 73 83 73 L0 70Z',paper,2.3))
      pen('M8 194 L28 154 70 155 67 302 44 321 7 320Z',paper,2.3)
      pen('M8 193 L47 194 70 155 M47 194 L44 321 M7 203 L46 204 69 169')
      pen('M20 185 l23 -22 -15 21 24 -20 -14 21 15 -13',null,2.6,'#75bcff')
      at(26,237,0,1,1,()=>pencil('M-11 0 L1 -14 12 1 4 0 4 14 -4 14 -4 -1Z',open?'#54d930':'#ffae19',1.7,3))
      if(open>0&&open<1)pen('M27 143 l-7 -13 M43 141 l3 -19 M55 144 l10 -10',null,3,'#62c432')
    })
  }
  function foot(x,y,a,s){
    at(x,y,a,s,1,()=>pencil('M-3 -17 L3 -18 4 -6 Q13 -6 20 2 L9 4 7 10 -3 5 -16 8 -13 0 -3 -6Z',orange,2,3))
  }
  function goose(f,lift,run,dash,scan){
    const tap=(1-C(f*1.55))/2
    for(const s of [-1,1]){
      const cycle=f*1.45+(s<0?PI:0)
      const x=s*25+run*42*C(cycle)+lift*7*S(f*.5)
      const y=111+lift*3*S(f*.45+s)-run*(9+11*S(cycle))
      pen('M'+(s*22)+' 82 L'+x+' '+(y-5),null,4)
      foot(x,y,lift*.23*S(f*.48)+run*.65*C(cycle),s)
    }
    at(0,0,dash*.23,1,1,()=>{
      pen('M-36 -2 C-73 24 -77 92 -3 93 C80 93 66 26 37 1Z',paper,2.6)
      at(0,-56+tap*1.5,.025*S(f*.75)-.05,1,1,()=>{
        pen('M-7 -80 C-103 -76 -110 48 -31 70 Q9 89 55 55 C117 4 72 -85 -9 -80',paper,2.7)
        pen('M-32 -96 Q-24 -104 -6 -77 M-3 -78 Q-4 -111 6 -110 M2 -77 Q14 -100 27 -99',null,2.7)
        pen('M-25 -43 C-75 -42 -76 23 -30 31 C11 38 20 -36 -25 -43Z',paper,2.3)
        pen('M7 4 C13 -15 48 -23 45 2 Q40 36 15 29 Q3 24 7 4',paper,2.3)
        oval(-9+dash*8,22-scan*10,3.3,3.3,ink,0)
        oval(18+dash*9,23-scan*10,3.2,3.2,ink,0)
        pencil('M-23 47 Q0 19 15 31 Q25 39 -16 51 Q-27 54 -23 47Z',yellow,2.1,3)
        oval(0,61,4,5+tap)
        pen('M-53 36 l10 -6 -6 8 13 -9 M43 33 l15 -10 -10 12 13 -8',null,2.8,'#ff93c0')
        at(54,-46+tap*2,0,1,1,()=>pencil('M0 -6 Q13 13 3 15 Q-8 15 0 -6Z','#78bfff',1.6,3))
      })
      if(scan>.05){
        const wing='M-46 52 Q-27 '+(72-40*scan)+' '+(-15+70*scan)+' '+(52-59*scan)
        pen(wing,null,26);pen(wing,null,21,paper)
      }
      at(-4+78*scan,43-scan*68,-.05-scan*1.03,1,1,()=>{
        pencil('M-17 -25 Q-17 -30 -9 -30 L15 -30 Q19 -30 18 -23 L17 19 Q17 24 12 24 L-17 24Z','#72b6ff',2,4)
        oval(-10,-22,3,3,ink,0)
        pen('M-56 7 Q-50 31 -23 31 Q-3 29 -15 15 Q1 6 -5 0 Q-11 -9 -38 4',paper,2.4)
      })
      at(54+scan*21,33-7*scan,-.27*(1-tap)+scan*.72,1,1,()=>{
        pen('M0 6 C18 -20 -10 -53 -38 -25 Q-50 -13 -35 -17 Q-35 -9 -25 -11 Q-27 1 -15 -3 L-6 10',paper,2.5)
        if(tap>.45&&!scan)pen('M-33 -37 l6 -8 M-24 -35 l9 -6',null,2)
      })
    })
  }
  function cop(s,x,feet,phase,walk,carry,handY,bob){
    at(x,feet,0,-s,1,()=>{
      const hips=-48+bob
      for(const leg of [-1,1]){
        const u=leg*12+leg*walk*11*S(phase)
        const v=-5-12*walk*Math.max(0,leg*C(phase))
        const path='M'+leg*8+' '+hips+' Q'+(u+5)+' -29 '+u+' '+v
        pen(path,null,14);pen(path,null,10,paper)
        pen(path,null,7,'#699cff')
        at(u,v,leg*walk*.3,1,1,()=>oval(2,0,11,4.7))
      }
      at(0,hips,0,1,1,()=>{
        pencil('M-19 0 L-12 -42 11 -42 19 1Z',blue,2,3.5)
        pen('M-19 -3 L18 -2 18 4 -18 4Z M-4 -3 v7 h8 v-7Z',paper,1.6)
        pen('M-10 -39 l6 9 5 -6 6 6 4 -10',null,1.4)
        oval(-5,-66,31,29,paper,2)
        oval(0,-66,1.9,2,ink,0);oval(17,-66,1.8,2,ink,0)
        pen('M-7 -74 l11 3 M12 -71 l9 -5 M3 -53 l14 -2',null,2)
        at(-7,-91,-.19,1,1,()=>{
          pencil('M-34 7 L-38 -7 Q-12 -30 31 -16 L30 5Z',blue,2,3)
          pencil('M-31 3 Q23 -6 41 3 L34 9 -32 10Z',blue,2,3)
          pencil('M1 -19 L4 -13 13 -13 6 -7 8 0 1 -4 -6 0 -5 -8 -11 -12 -3 -13Z',yellow,1.5,2)
        })
      })
      const endX=17+(Math.abs(200-x)-48)*carry
      const endY=hips-6+(handY-feet-hips+6)*carry
      const arm='M-6 '+(hips-28)+' Q10 '+(hips-6)+' '+endX+' '+endY
      pen(arm,null,13);pen(arm,null,9,'#79aaff')
      at(endX,endY,0,1,1,()=>pen('M-6 4 Q-8 -4 -3 -7 Q0 -10 1 -5 Q10 -12 7 -4 Q17 -5 9 3 Q2 9 -6 4Z',paper,1.7))
    })
  }
  function smoke(f){
    for(let i=0;i<10;i++){
      const t=(f-39-i*.95)/18
      if(t<0||t>=1)continue
      const r=4+15*S(PI*t)
      at(180+i*19-42*t,296-58*t+13*S(i*19),t,r,r,()=>{
        g.globalAlpha=1-t*t
        pen('M-.8 .5 Q-1.8 -.4 -.9 -.6 Q-.5 -1.6 .3 -.9 Q1.5 -1 1 .1 Q1 1 .1 .8',paper,.095,'#6d7379')
      })
    }
  }
  function paint(f,success){
    g.fillStyle=paper;g.fillRect(0,0,400,360)
    const step=(a,b)=>ease((f-a)/(b-a))
    const lift=step(27,38),march=step(38,46),arrival=step(8,26)
    const phase=f*.40,walk=arrival*(1-step(23,29))+march
    const bob=Math.abs(S(phase))*5*walk
    const scan=step(12,19)*(1-step(22,27)),run=step(24,29)*(1-step(43,49))
    const flight=clamp((f-36)/11),dash=flight*flight
    const x=success?200:200+87*scan-21*run+340*dash
    const y=success?200-47*lift+march*35-bob:200+run*7+dash*14
    queue(f,success?step(59,81):step(47,64))
    for(const s of [-1,1])gate(s,success?step(25,39):step(19,26))
    if(!success&&run){
      for(let i=0;i<4;i++){
        const u=x-60-12*i,v=y+19+i*24
        pen('M'+u+' '+v+' l'+(-run*(26+dash*120+i*7))+' '+(i%2?3:-3),null,1.8,'#6a7585')
      }
      for(let i=0;i<3;i++){
        g.beginPath();g.ellipse(x,y+86,55+i*4,15+i*3,-.05,f*.8+i*2,f*.8+i*2+3)
        g.strokeStyle=i===1?orange:ink;g.lineWidth=1.7;g.stroke()
      }
    }
    if(!success&&scan>.65){
      pen('M345 153 l-11 -13 M360 147 l-1 -21 M373 151 l12 -16',null,3,'#62cb31')
    }
    // Both officers carry the passenger toward the viewer and off the platform.
    g.save()
    if(success){
      const exit=step(66,88)
      g.translate(200,300+exit*405);g.scale(1+exit*.26,1+exit*.26);g.translate(-200,-300)
    }else{
      const zoom=step(33,43)*.14
      g.translate(x,y+step(31,43)*20);g.scale(1+zoom,1+zoom);g.translate(-x,-y)
    }
    at(x,y,0,.85,.85,()=>goose(f,success?lift:0,success?0:run,success?0:run,success?0:scan))
    if(success){
      for(const s of [-1,1])cop(s,200+s*(249-175*arrival),305+march*39,phase+s*PI/2,walk,step(21,28),y+68,-bob)
    }
    g.restore()
    if(!success)smoke(f)
  }
  function entrance(f){
    g.clearRect(0,0,400,360)
    const step=(a,b)=>ease((f-a)/(b-a))
    const approach=step(0,24)
    const walk=1-step(20,25)
    const overshoot=24*S(PI*clamp((f-19)/13))
    const x=59+141*approach+overshoot
    const scale=.55+.30*approach
    const hop=30*S(PI*clamp((f-18)/10))
    const recoil=S(PI*clamp((f-27)/8))
    const y=245+55*approach-120*scale-hop-5*Math.abs(S(f*.72))*walk
    const tilt=.13*walk+.22*S(PI*clamp((f-22)/7))-.12*recoil
    at(x,y,tilt,scale,scale,()=>goose(f,hop/30,walk*.48,0,0))
    if(f>=23 && f<=32){
      const len=step(22,27)*(1-step(29,33))
      for(const s of [-1,1]){
        const u=x+s*27
        pen('M'+u+' 303 l'+(-47*len)+' 1 M'+(u+4)+' 309 l'+(-28*len)+' 2',null,1.8,'#9199a0')
      }
    }
    if(f>27&&f<39){
      const k=S(PI*(f-27)/12)
      at(279,97,.12,k,k,()=>pen('M0 0 l9 -17 M8 7 l18 -8 M10 15 l11 1',null,3,orange))
    }
    if(f>34){
      const tap=(1-C(f*1.55))/2
      if(tap>.52)pen('M257 195 l8 -7 M263 202 l10 -2',null,2)
    }
    g.globalAlpha=1
  }
  const files={}
  for(const [name,cfg] of Object.entries(specs)){
    const sheet=document.createElement('canvas')
    sheet.width=cfg.width*cfg.columns;sheet.height=cfg.height*Math.ceil(cfg.frames/cfg.columns)
    const ctx=sheet.getContext('2d')
    for(let i=0;i<cfg.frames;i++){
      if(name==='出场动画')entrance(i)
      else paint(i,name==='捕捉成功动画')
      ctx.drawImage(canvas,i%cfg.columns*cfg.width,Math.floor(i/cfg.columns)*cfg.height,cfg.width,cfg.height)
    }
    files[name]=sheet.toDataURL().split(',')[1]
  }
  return files
}
async function main(){
  const browser=await game('puppeteer-core').launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  try{
    const page=await browser.newPage()
    const files=await page.evaluate(render,process.argv.includes('--results') ? specs : {'出场动画':specs['出场动画']})
    for(const [name,data] of Object.entries(files))fs.writeFileSync(path.join(__dirname,name+'-序列帧.png'),Buffer.from(data,'base64'))
    fs.writeFileSync(path.join(__dirname,'动画规格.json'),JSON.stringify(specs,null,2)+'\n')
  }finally{await browser.close()}
}
module.exports={render,specs}
if(require.main===module)main().catch(err=>{console.error(err);process.exitCode=1})
