// Only write derived files. The approved scene, master and result clips remain unchanged.
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'../../../..')
const game=require('node:module').createRequire(path.join(root,'game/package.json'))
const {render,specs}=require('./制作动画.cjs')
const {IMAGES}=require('../../../../minigame/src/data/images.js')

async function build({url,title}){
  const output={}
  const load=async src=>{const img=new Image();img.src=src;await img.decode();return img}
  const master=await load(url),logo=await load(title)
  const N=master.width
  if(N!==1254||master.height!==N)throw Error('Unexpected approved master')
  function surface(w,h=w){
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.imageSmoothingQuality='high'
    return ctx
  }
  const save=(key,ctx)=>output[key]=ctx.canvas.toDataURL().split(',')[1]
  const art=surface(N)
  art.drawImage(master,0,0)
  // Flood only the paper connected to the canvas edge. Preserve white feathers and eyes.
  const pixels=art.getImageData(0,0,N,N),p=pixels.data
  const queue=new Uint32Array(N*N),seen=new Uint8Array(N*N)
  // Close gaps in the pencil line on a separate mask. Grow the exterior back
  // to the ink afterwards so no white rim is added to the actual drawing.
  const margin=6
  const wall=new Uint8Array(N*N)
  for(let i=0;i<N*N;i++){
    const j=4*i
    if(Math.min(p[j],p[j+1],p[j+2])>165)continue
    for(let d=-margin;d<=margin;d++){
      const k=i+d*N
      wall.fill(1,k-margin,k+margin+1)
    }
  }
  let n=0
  function push(i){
    if(!seen[i]&&!wall[i]){seen[i]=1;queue[n++]=i}
  }
  push(0)
  for(let j=0;j<n;j++){
    const i=queue[j]
    if(i%N)push(i-1)
    if(i%N<N-1)push(i+1)
    if(i>=N)push(i-N)
    if(i<N*(N-1))push(i+N)
  }
  let start=0
  wall.fill(0)
  for(let round=0;round<=margin;round++){
    const end=n
    for(let j=start;j<end;j++){
      const i=queue[j]
      if(i<N+1||i>=N*N-N-1)continue
      for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)push(i+y*N+x)
    }
    start=end
  }
  for(let k=0;k<n;k++){
    const j=queue[k]*4,bright=Math.min(p[j],p[j+1],p[j+2])
    const alpha=Math.min(1,Math.max(0,(244-bright)/190))
    p[j+3]=255*alpha
    if(alpha)for(let ch=j;ch<j+3;ch++)p[ch]=255-(255-p[ch])/alpha
  }
  for(const [x,y] of [[635,330],[600,982],[430,500],[752,514]]){
    if(!p[(x+y*N)*4+3])throw Error('Open contour at '+x+','+y)
  }
  art.putImageData(pixels,0,0)
  save('透明底',art)
  const icon=surface(256)
  icon.drawImage(art.canvas,0,0,256,256)
  save('图鉴缩略图',icon)
  icon.globalCompositeOperation='source-in'
  icon.fillStyle='#303944';icon.fillRect(0,0,256,256)
  icon.globalCompositeOperation='source-atop'
  icon.strokeStyle='#485360';icon.lineWidth=1.2
  for(let i=-256;i<256;i+=10){icon.beginPath();icon.moveTo(i,256);icon.lineTo(i+256,0);icon.stroke()}
  save('未收录剪影',icon)
  const ghost=surface(N)
  ghost.globalAlpha=.55;ghost.drawImage(art.canvas,0,0)
  save('逃脱静态图',ghost)
  const c=surface(800,620)
  function box(x,y,w,h,r,color){
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
  }
  function shape(d,color){c.fillStyle=color;c.fill(new Path2D(d))}
  const floor=c.createLinearGradient(0,120,0,620)
  floor.addColorStop(0,'#e8eeec');floor.addColorStop(1,'#a0b8bc')
  box(0,0,800,620,0,floor)
  box(0,0,800,105,0,'#92b2b5')
  for(let i=0;i<8;i++)box(8+i*100,10,87,85,4,'#d9e7e8')
  for(let i=-5;i<=5;i++){
    c.strokeStyle='#ffffff88';c.beginPath();c.moveTo(400+i*60,105);c.lineTo(400+i*215,620);c.stroke()
  }
  for(const y of [149,211,296,416,577])box(0,y,800,2,0,'#ffffff80')
  function gate(){
    shape('M94 253 L149 140 245 140 201 253Z','#edf4f6')
    shape('M201 253 L245 140 245 355 201 483Z','#567580')
    box(94,253,107,230,6,'#829ba3')
    box(100,260,95,210,6,'#bed0d6')
    shape('M116 234 L151 166 223 166 194 234Z','#253e48')
    shape('M134 223 L155 177 206 177 186 223Z','#8edade')
    box(117,294,61,62,10,'#1a4149')
    shape('M128 327 L148 305 168 327 154 327 154 344 142 344 142 327Z','#a3f5aa')
  }
  gate();c.save();c.translate(800,0);c.scale(-1,1);gate();c.restore()
  box(48,505,704,9,3,'#ffe097')
  c.drawImage(art.canvas,127,-2,546,546)
  box(117,547,566,52,26,'#fcfbf4')
  c.fillStyle='#213e42';c.textAlign='center';c.font='bold 22px "PingFang SC",sans-serif'
  c.fillText('地铁 07　闸机呆头鹅　·　“你们先过呀。”',400,581)
  save('实拍合影构图样例',c)
  const poster=surface(shareCard.CARD_WIDTH,shareCard.CARD_HEIGHT)
  const content=shareCard.drawShareCard(poster,{image:master,logo,sceneLabel:'地铁',
    creature:{name:'闸机呆头鹅',rarity:'N',flavorText:'你们先过呀。'}})
  if(content.artSource!=='image')throw Error('Missing art')
  save('分享海报样例',poster)
  return output
}
async function main(){
  const bundle=await game('esbuild').build({entryPoints:[path.join(root,'minigame/src/platform/shareCard.js')],
    bundle:true,format:'iife',globalName:'shareCard',write:false})
  const browser=await game('puppeteer-core').launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  try{
    const page=await browser.newPage()
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const url='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../07-闸机呆头鹅-扫码版第一稿.png')).toString('base64')
    const files=await page.evaluate(build,{url,title:IMAGES['doodle/logo.jpg']})
    const entry=await page.evaluate(render,{'出场动画':specs['出场动画']})
    files['出场动画-序列帧']=entry['出场动画']
    for(const [name,data] of Object.entries(files)){
      const bytes=Buffer.from(data,'base64')
      fs.writeFileSync(path.join(__dirname,name+'.png'),bytes)
      console.log(name,bytes.readUInt32BE(16),bytes.readUInt32BE(20))
    }
    fs.writeFileSync(path.join(__dirname,'动画规格.json'),JSON.stringify(specs,null,2)+'\n')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
