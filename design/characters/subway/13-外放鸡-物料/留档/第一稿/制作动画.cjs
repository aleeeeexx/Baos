const fs=require('node:fs'),path=require('node:path')
const game=require('node:module').createRequire(path.resolve(__dirname,'../../../../game/package.json'))
async function main(){
 const browser=await game('puppeteer-core').launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  const page=await browser.newPage()
  await page.addScriptTag({path:path.join(__dirname,'动作.js')})
  const specs=await page.evaluate(()=>{
   window.big=document.createElement('canvas');big.width=1120;big.height=800
   const g=big.getContext('2d');g.scale(2,2);window.draw=stage(g)
   return clips
  })
  const out=(name,data)=>fs.writeFileSync(path.resolve(__dirname,name),Buffer.from(data.split(',')[1],'base64'))
  for(const [id,c] of specs.entries()){
   const sample=process.argv.includes('--check')
   const data=await page.evaluate(({id,c,sample})=>{
    const keys=id?[0,16,24,30,38,48,61,73,78,81,85,97]:[0,21,33,40,46,50,61,77,84,87,99,114,120,129,135,138,145,159]
    const frames=sample?keys:Array.from({length:c.frames},(_,i)=>i)
    const cols=sample?3:c.columns,w=sample?364:c.width,h=sample?260:c.height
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
