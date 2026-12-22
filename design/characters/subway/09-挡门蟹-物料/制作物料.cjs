const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const specs = {}
for (const [name, frames, columns, hold] of [
  ['出场动画',36,6,600],['捕捉成功动画',60,10,950],['捕捉失败动画',80,10,400]
]) specs[name] = {frames,columns,hold,width:320,height:264,fps:20}

async function render({url,sceneUrl,specs}) {
  const scene = new Image()
  scene.src = sceneUrl
  await scene.decode()
  const master = new Image()
  master.src = url
  await master.decode()
  if(master.width!==1254 || master.height!==1254) throw Error('请核对 09 透明本体')
  const files = {}
  function canvas(w,h=w){
    const el=document.createElement('canvas')
    el.width=w;el.height=h
    const ctx=el.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.lineCap=ctx.lineJoin='round'
    return ctx
  }
  function save(name,c){ files[name+'.png']=c.canvas.toDataURL().split(',')[1] }
  function line(c,points,color='#191a1b',width=3){
    c.beginPath()
    for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  const icon=canvas(256)
  icon.drawImage(master,-10,-10,276,276)
  save('图鉴缩略图',icon)
  icon.globalCompositeOperation='source-in'
  icon.fillStyle='#303944';icon.fillRect(0,0,256,256)
  icon.globalCompositeOperation='source-atop'
  for(let i=-256;i<256;i+=10)line(icon,[i,256,i+256,0],'#485360',1)
  save('未收录剪影',icon)
  const ghost=canvas(1254)
  ghost.globalAlpha=.55;ghost.drawImage(master,0,0)
  save('逃脱静态图',ghost)
  function rect(c,x,y,w,h,r,color){
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
  }
  function type(c,str,x,y,size,color='#213e42',weight=600){
    c.fillStyle=color;c.textAlign='center';c.font=weight+' '+size+'px "PingFang SC", sans-serif'
    c.fillText(str,x,y)
  }
  // Mock photo composition. The runtime supplies the actual camera image.
  const photo=canvas(800,620)
  rect(photo,0,0,800,620,0,'#e1ece8')
  rect(photo,0,0,800,54,0,'#71968e')
  rect(photo,0,505,800,115,0,'#b3c6c1')
  for(const x of [145,404]){
    rect(photo,x,54,252,448,9,'#b9ceca')
    rect(photo,x+4,58,244,440,8,'#f4f5ef')
    rect(photo,x+25,109,202,243,24,'#537477')
    rect(photo,x+32,116,188,229,18,'#92b8be')
    for(const dx of [0,25])line(photo,[x+55+dx,219,x+117+dx,154],'#d8eeee',6)
  }
  for(const x of [84,716]){
    line(photo,[x,54,x,122],'#567472',6)
    line(photo,[x,122,x-29,168,x+29,168,x,122],'#e7ad43',9)
  }
  line(photo,[0,397,800,397],'#71a39c',14)
  line(photo,[0,537,800,537],'#f8d880',7)
  photo.drawImage(master,90,0,620,620)
  type(photo,'地铁 09   /   挡门蟹     ·     合影构图示意',400,589,21)
  save('实拍合影构图样例',photo)
  const poster=canvas(750,1200)
  rect(poster,0,0,750,1200,0,'#fffbf2')
  type(poster,'宝 的 梦',133,95,33)
  type(poster,'地铁系列   /   09',566,94,25)
  rect(poster,49,144,652,639,51,'#f9dfce')
  for(const x of [100,650]){
    line(poster,[x,201,x,726],'#bd6758',7)
    line(poster,[x+12,201,x+12,726],'#bd6758',2)
  }
  poster.drawImage(master,51,150,648,648)
  rect(poster,319,831,112,55,27,'#a7382e')
  type(poster,'R',375,870,32,'white')
  type(poster,'挡门蟹',375,981,76)
  type(poster,'“我又不下，你挤我干嘛？”',375,1061,34,'#754740',400)
  for(let x=60;x<690;x+=35)line(poster,[x,1130,x+14,1130],'#be7560',4)
  save('分享海报样例',poster)

  // Coordinates use a 420-unit reference square. Keep the ink of the head and shell.
  const shell=canvas(840)
  shell.scale(2,2)
  shell.beginPath()
  shell.moveTo(0,0);shell.lineTo(420,0);shell.lineTo(420,220)
  shell.lineTo(299,220);shell.lineTo(273,259)
  shell.bezierCurveTo(320,284,291,341,207,342)
  shell.bezierCurveTo(119,342,89,284,144,261)
  shell.lineTo(110,220);shell.lineTo(0,220);shell.closePath()
  shell.clip();shell.drawImage(master,0,0,420,420)
  const claws=[canvas(210,170),canvas(210,170)]
  for(const [i,x] of [18,315].entries()){
    const c=claws[i]
    c.scale(2,2);c.beginPath();c.ellipse(i?41:36,42,34,37,0,0,7);c.clip()
    c.drawImage(master,-x,-213,420,420)
  }
  const clamp=t=>Math.max(0,Math.min(1,t))
  const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
  function actor(c,x,y,phase,step,reach,tilt,hips=0){
    c.save();c.translate(x,y);c.scale(.65,.65);c.translate(-210,-360)
    const bob=Math.sin(phase*2)*step*5
    for(const side of [-1,1]){
      for(let i=0;i<4;i++){
        const stride=phase+i*Math.PI+(side>0?Math.PI:0)
        const foot=210+side*(137-i*25)+Math.sin(stride)*step*16
        const lift=Math.max(0,Math.cos(stride))*step*21
        line(c,[210+side*(73-13*i)+hips*26,298+9*i+bob,210+side*(124-22*i),318+6*i+bob,foot+side*6,347-lift,foot,360-lift])
      }
    }
    c.translate(hips*26,bob)
    for(const side of [-1,1]){
      const x=210+side*(148-35*(1-reach))-hips*26,y=254-58*(1-reach)
      const arm=[210+side*64,276,x,y]
      line(c,arm,'#131313',19);line(c,arm,'white',13)
      c.save();c.translate(x,y);c.rotate(-side*(1-reach)*.85)
      c.drawImage(claws[side===1?1:0].canvas,side===1?-41:-36,-42,105,85);c.restore()
    }
    if(hips){c.translate(210-hips*26,170);c.rotate(-hips*.21);c.drawImage(shell.canvas,-210,-170,420,420)}
    else{c.translate(210,285);c.rotate(tilt);c.drawImage(shell.canvas,-210,-285,420,420)}
    c.restore()
  }
  const ink='#232425',red='#ee5441'
  function oval(c,x,y,w,h,fill,stroke=ink,width=1.7){
    c.beginPath();c.ellipse(x,y,w,h,0,0,Math.PI*2)
    if(fill){c.fillStyle=fill;c.fill()}
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}
  }
  function doodle(c,d,fill=null,w=1.6,color='#242328'){
    const path=new Path2D(d)
    if(fill){c.fillStyle=fill;c.fill(path,'evenodd')}
    c.lineWidth=w;c.strokeStyle=color;c.stroke(path)
  }
  // Expression sprites from the approved scene, in an 820-unit reference square.
  // Only sample inside each face so that the crab and its hair stay on their own layer.
  const faces=[
    [[150,295,20],[188,272,18],[172,334,19],[171,398,21],[223,444,23]],
    [[648,321,23],[666,271,21],[607,298,19],[635,399,21],[595,436,23]]
  ]
  function head(c,side,i,r,relieved){
    const [x,y,radius]=faces[side][i]
    oval(c,0,0,r*1.03,r,'white','#111',1.32)
    if(relieved){
      for(const s of [-1,1])oval(c,s*r*.31,-r*.16,1.05,1.05,'#111',null)
      doodle(c,'M-4 3 Q0 8 5 2',null,1.35)
    }else{
      c.save();c.beginPath();c.arc(0,0,r*.83,0,Math.PI*2);c.clip()
      const k=r*.83/radius
      c.drawImage(scene,-x*k,-y*k,820*k,820*k)
      c.restore()
    }
  }
  function shoe(c,x,y){
    oval(c,x,y,4.5,2.35,'white','#111',1.3)
  }
  function crowd(c,success,t,beat,anger,kick,wind,stride){
    const relieved=success&&t>.47
    for(const side of [0,1]){
      const sign=side?-1:1
      c.save()
      if(side){c.translate(320,0);c.scale(-1,1)}
      // Outer passenger waves; the inner one leans over the claw.
      const people=[[56,86,12],[78,71,11],[102,90,12],[70,111,13],[99,125,14]]
      for(const [i,[px,py,r]] of people.entries()){
        const front=i===4, waving=i===3, kicker=success&&!side&&front
        const walking=kicker?stride:0
        const x=px+walking*13+(i===2?stride*25:0)
        const y=py+walking*40+(i===2?stride*15:0)+(side&&i===1?-3:0)
        const tremble=Math.sin(beat+i*3+side)*anger
        const hip=y+(front?35:waving?51:54)
        const foot=hip+(front?33:30)
        const lean=front?-5:0
        c.save();c.translate(x,y)
        const h=hip-y,f=foot-y
        doodle(c,front?'M1 12 Q-10 23 -9 36 Q-2 39 9 35 Q9 18 1 12':
          'M0 9 Q-8 26 -7 '+h+' L7 '+h+' Q6 25 0 9','white',1.3)
        for(const s of [-1,1]){
          if(kicker&&s===1)continue
          const dx=s*(waving?6:5)
          line(c,[dx,h,dx+lean*.3,h+12,dx+lean*.3,f],ink,1.35)
          shoe(c,dx+lean*.3,f)
        }
        if(kicker){
          const ax=7-24*wind+34*kick,ay=f-14*wind-37*kick
          line(c,[5,h,14+kick*5,h+10-kick*15,ax,ay],ink,1.8)
          c.save();c.translate(ax,ay);c.rotate(-kick*.54);shoe(c,2,0);c.restore()
        }
        if(waving){
          c.save();c.translate(-3,16);c.rotate(.15*Math.sin(beat))
          doodle(c,'M0 0 Q-12 -6 -13 -18 M-13 -17 Q-17 -17 -17 -22 L-17 -25 Q-16 -27 -15 -23 L-14 -27 Q-13 -29 -12 -24 Q-9 -29 -10 -22 Q-6 -24 -9 -20 L-12 -17','white',1.2)
          doodle(c,'M-19 -29 q-3 1 -3 5 M-20 -33 q-6 1 -6 8',null,1)
          c.restore()
        }
        if(front||waving){
          const reach=relieved?0:23
          for(const s of front?[-1,1]:[1]){
            const handX=s*(front?13:10)
            const handY=reach+tremble+2
            line(c,[s*3,13,s*11,relieved?10:15,handX,handY],ink,1.4)
            oval(c,handX,handY,3.5,2.9,'white','#111',1.1)
          }
        }
        c.translate(tremble*1.2,0);c.rotate((front?-.13:.06)*sign+tremble*.07)
        c.scale(sign,1)
        head(c,side,i,r,relieved)
        c.restore()
      }
      c.restore()
    }
  }
  function grip(c){
    for(const side of [-1,1]){
      c.save();c.translate(160+side*51,151);c.scale(side,1);c.rotate(-.16)
      doodle(c,'M-5 0 Q-4 -8 3 -5 Q7 -3 5 2 Q4 4 2 2 Q1 5 -1 2 Q-4 4 -5 0','white',1.2)
      doodle(c,'M-1 2 l0 -2 M2 2 l0 -2',null,.9)
      c.restore()
    }
  }
  // The same pencil marks travel with each door instead of flickering every frame.
  function stripe(c,start,end,y){
    for(let x=start;x<end;x+=4.2){
      const h=Math.sin(x*.9)*2
      line(c,[x,y+4+h,x+6,y-4+h,x+3,y+5,x+10,y-3-h],'#328de5',1.45)
    }
  }
  function car(c,closed,travel){
    doodle(c,'M-422 17 L-238 12 -90 16 -20 13 Q85 18 166 12 L236 15 345 13 L340 211 Q192 216 109 210 L-72 214 -421 209 Z','white',2)
    doodle(c,'M-6 17 Q33 12 88 16 M171 11 l96 5 M19 207 Q105 211 193 208 L303 211',null,1)
    for(const x of [-370,-253,-136]){
      c.save();c.translate(x,0)
      doodle(c,'M3 56 L0 130 Q27 127 89 131 L93 53 48 55 1 53 3 63 M92 84 L90 134')
      doodle(c,'M13 92 l19 -24 M20 95 l10 -10',null,2,'#56a4fb')
      c.restore()
    }
    stripe(c,-420,25,162);stripe(c,286,335,161)
    doodle(c,'M31 207 Q36 166 33 118 L36 27 Q74 23 131 27 L220 24 285 28 283 78 Q290 154 283 208 M35 90 L31 202 M281 26 L289 29',null,1.9)
    for(const x of [68,244]){
      c.save();c.translate(x,0);c.rotate(x===68?-.08:.09)
      doodle(c,'M0 27 l2 15 M-5 53 l8 -14 9 15 -20 -1 5 -5')
      doodle(c,'M-4 51 l6 -7 -2 7 5 -6 -1 7 4 -3',null,1.8,'#ffc800')
      c.restore()
    }
    doodle(c,'M145 9 l7 -5 -2 5 8 -6 -3 6 9 -5 -3 6 7 -6',null,2,closed||travel?red:'#ffb214')
  }
  function doors(c,amount){
    if(!amount)return
    c.save();c.beginPath();c.rect(34,24,252,184);c.clip()
    for(const side of [-1,1]){
      c.save();c.translate(160+side*126*(1-amount),0);c.scale(side,1)
      const window=side<0?'M13 51 L64 54 111 49 109 141 Q62 137 14 142 L13 51 Z':'M15 48 Q89 52 112 55 L109 139 61 142 12 138 15 48 Z'
      doodle(c,'M-1 22 L131 23 131 211 0 210 Q3 136 -1 93 L-1 22 Z '+window,'white',1.9)
      doodle(c,'M4 24 L2 77 M108 53 l5 54 M14 139 l36 2',null,.95)
      stripe(c,4,122,162)
      doodle(c,'M88 76 l13 -15 M96 77 l5 -7',null,1.6,'#65b8ff')
      c.restore()
    }
    c.restore()
  }
  function net(c,x,y,front){
    c.save();c.translate(x,y)
    if(!front){
      line(c,[70,1,119,59],ink,11);line(c,[70,1,119,59],'#daa050',7)
      oval(c,0,0,74,17,'#d5eff6','#24526b',4)
    }else{
      c.save();c.beginPath();c.moveTo(-74,0)
      c.bezierCurveTo(-67,112,65,112,74,0)
      c.bezierCurveTo(55,22,-55,22,-74,0)
      c.fillStyle='#99dcf84d';c.fill();c.strokeStyle='#24526b';c.lineWidth=2;c.stroke()
      c.clip()
      for(let i=-170;i<170;i+=16)for(const s of [-1,1])line(c,[i,0,i+s*90,90],'#347697',1.4)
      c.restore()
      c.beginPath();c.ellipse(0,0,74,17,0,0,Math.PI)
      c.strokeStyle='#24526b';c.lineWidth=6;c.stroke()
    }
    c.restore()
  }
  function result(c,success,t){
    const beat=t*55, close=success?0:ease((t-.45)/.16)
    const travel=success?0:Math.pow(clamp((t-.71)/.29),2)
    const anger=success?1-ease((t-.31)/.18):.22+.78*ease(t/.39)
    const fly=success?clamp((t-.29)/.39):0
    const kick=success?ease((t-.205)/.095)*(1-ease((t-.37)/.15)):0
    const stride=success?ease((t-.51)/.37):0
    c.save();c.translate(travel*384,0)
    car(c,close,travel)
    const wind=ease((t-.08)/.13)*(1-kick)*(1-ease((t-.3)/.1))
    crowd(c,success,t,beat,anger,kick,wind,stride)
    const wiggle=success?0:Math.sin(beat)*clamp((.52-t)*8)
    if(!success){
      // Feet stay planted, only the hips swing. The two claws keep blocking the exit.
      c.save();c.translate(160,196);c.scale(.73,.73)
      actor(c,0,0,0,0,1,0,wiggle)
      c.restore()
      for(const s of [-1,1])for(let i=0;i<2;i++){
        const x=160+s*(57+i*6+wiggle*4)
        line(c,[x,158,x+3*s,164,x,172],ink,1.6)
      }
      grip(c)
      doors(c,close)
    }
    c.restore()
    if(!success){
      if(travel>.05)for(let i=0;i<3;i++)line(c,[8,165+i*14,24+travel*78+i*13,165+i*14],'#6e9eb0',2)
      return
    }
    const bounce=Math.sin(clamp((t-.68)/.27)*Math.PI)*Math.exp(-Math.max(0,t-.68)*4)
    const netY=290-139*ease((t-.4)/.25)+22*bounce
    net(c,222,netY,false)
    const x=160+62*fly, y=128+23*fly-54*4*fly*(1-fly)+22*bounce
    c.save();c.translate(x,y);c.rotate(fly*Math.PI*2+.12*bounce)
    const size=.71-.18*fly
    c.scale(size,size);actor(c,0,98,beat,Math.sin(fly*Math.PI),1-.65*fly,0)
    c.restore()
    if(!fly)grip(c)
    // The kicking foot passes in front of the claw at contact.
    if(kick>.55){
      const ax=106-24*wind+34*kick,ay=193-14*wind-37*kick
      line(c,[113+kick*5,170-kick*15,ax,ay],ink,1.8)
      c.save();c.translate(ax,ay);c.rotate(-kick*.54);shoe(c,2,0);c.restore()
    }
    net(c,222,netY,true)
    const flash=Math.sin(Math.PI*clamp((t-.26)/.15))
    if(flash>0){
      c.save();c.translate(133,153);c.scale(flash,flash)
      for(let i=0;i<8;i++){c.rotate(Math.PI/4);line(c,[10,0,24,0],i%2?red:'#ffb000',4)}
      c.restore()
    }
    if(t>.68)for(const [u,v] of [[153,112],[282,92],[295,131]]){
      const k=6+3*Math.sin(beat+u)
      line(c,[u-k,v,u+k,v],'#f4a214',3);line(c,[u,v-k,u,v+k],'#f4a214',3)
    }
  }
  function frame(c,name,t){
    let x=160,y=233,step=0,reach=1,tilt=0,phase=t*28
    if(name==='出场动画'){
      x=28+132*ease(t/.6)
      step=1-ease((t-.48)/.16)
      reach=ease((t-.48)/.18)+.18*Math.sin(clamp((t-.66)/.26)*Math.PI)
      tilt=.055*Math.sin(phase)*step
      c.globalAlpha=ease(t/.15)
    }else return result(c,name==='捕捉成功动画',t)
    actor(c,x,y,phase,step,reach,tilt)
    if(t===1){
      c.clearRect(0,0,320,264);c.drawImage(master,23.5,-1,273,273)
    }
  }
  for(const [name,s] of Object.entries(specs)){
    const sheet=canvas(s.width*s.columns,s.height*Math.ceil(s.frames/s.columns))
    for(let i=0;i<s.frames;i++){
      const f=canvas(s.width,s.height)
      frame(f,name,i/(s.frames-1))
      sheet.drawImage(f.canvas,i%s.columns*s.width,Math.floor(i/s.columns)*s.height)
    }
    save(name+'-序列帧',sheet)
  }
  return files
}
async function main(){
  const master=fs.readFileSync(path.join(__dirname,'../09-crab.png'))
  const sceneUrl='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../09-crab-scene.png')).toString('base64')
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const page=await browser.newPage()
    const files=await page.evaluate(render,{sceneUrl,url:'data:image/png;base64,'+master.toString('base64'),specs})
    assert.equal(Object.keys(files).length,8)
    for(const [file,data] of Object.entries(files)){
      if(process.argv.includes('--results') && !file.startsWith('捕捉'))continue
      const bytes=Buffer.from(data,'base64')
      assert.equal(bytes.toString('ascii',1,4),'PNG')
      fs.writeFileSync(path.join(__dirname,file),bytes)
    }
    fs.writeFileSync(path.join(__dirname,'动画规格.json'),JSON.stringify(specs,null,2)+'\n')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
