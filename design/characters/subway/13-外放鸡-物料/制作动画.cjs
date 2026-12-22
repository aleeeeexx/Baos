const fs=require('node:fs'),path=require('node:path')
const game=require('node:module').createRequire(path.resolve(__dirname,'../../../../game/package.json'))
async function main(){
 const browser=await game('puppeteer-core').launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const page=await browser.newPage()
  await page.addScriptTag({path:path.join(__dirname,'动作.js')})
  await page.addScriptTag({path:path.join(__dirname,'本体分层.js')})
  const original=fs.readFileSync(path.join(__dirname,'../13-外放鸡-改稿七.png'))
  if (require('node:crypto').createHash('sha256').update(original).digest('hex')!=='7c49cb25490a6cbe5d915bc6ba84ce4c2e21613c7a2dbd62841d37bc06f4d6c4')
   throw Error('第七稿原图已更换，请核对定稿文件及活动部件坐标')
  const specs=await page.evaluate(async src=>{
   const image=new Image()
   image.src=src
   await image.decode()
   const rig=makeChickenRig(image)
   // 在缩放、道具遮挡与视频压缩前，比对原图的关键区域。
   const ref=document.createElement('canvas')
   ref.width=image.width;ref.height=image.height
   const raw=ref.getContext('2d',{willReadFrequently:true})
   raw.drawImage(image,0,0)
   const body=rig.core.sprite.getContext('2d')
   for(const box of [[398,352,445,176],[478,540,333,197],[497,820,246,99],[389,68,405,212]]){
    const a=raw.getImageData(...box).data,b=body.getImageData(...box).data
    for(let j=0;j<b.length;j+=4){
     if(b[j+3]===255&&a[j]===b[j]&&a[j+1]===b[j+1]&&a[j+2]===b[j+2])continue
     if(Math.min(a[j],a[j+1],a[j+2])<190)
      throw Error('分层与原稿不一致，区域 '+box+'，像素 '+j/4)
    }
   }
   window.big=document.createElement('canvas');big.width=1120;big.height=800
   const g=big.getContext('2d');g.scale(2,2);window.draw=stage(g,rig)
   return clips
  },'data:image/png;base64,'+original.toString('base64'))
  const out=(name,data)=>fs.writeFileSync(path.resolve(__dirname,name),Buffer.from(data.split(',')[1],'base64'))
  if(process.argv.includes('--check')){
   for(const f of [0,42,99])out('/tmp/bao13-body-'+f+'.png',await page.evaluate(i=>{draw(0,i);return big.toDataURL()},f))
  }
  for(const [id,c] of specs.entries()){
   const sample=process.argv.includes('--check')
   const data=await page.evaluate(({id,c,sample})=>{
    const keys=id?[0,16,24,30,38,48,61,73,78,81,85,97]:[0,34,38,42,46,50,61,77,84,87,99,114,120,129,135]
    const frames=sample?keys:Array.from({length:c.frames},(_,i)=>i)
    const cols=sample?3:c.columns,w=sample?448:c.width,h=sample?320:c.height
    const sheet=document.createElement('canvas')
    sheet.width=w*cols;sheet.height=h*Math.ceil(frames.length/cols)
    const ctx=sheet.getContext('2d')
    ctx.imageSmoothingQuality='high'
    frames.forEach((f,i)=>{
     draw(id,f)
     ctx.drawImage(big,i%cols*w,Math.floor(i/cols)*h,w,h)
    })
    return sheet.toDataURL()
   },{id,c,sample})
   out(sample?'/tmp/bao13-'+id+'.png':c.name+'-序列帧.png',data)
  }
  if(!process.argv.includes('--check'))fs.writeFileSync(path.join(__dirname,'动画规格.json'),JSON.stringify(Object.fromEntries(specs.map(({name,...data})=>[name,data])),null,2)+'\n')
 }finally{await browser.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
