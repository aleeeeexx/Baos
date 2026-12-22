// 分层只在播放渲染时计算。色彩、脸型、五官和轮廓全部取自定稿原图。
function makeChickenRig(image){
 const w=image.naturalWidth,h=image.naturalHeight
 if(w!==1254||h!==1254)throw Error('需要 1254 × 1254 的第七稿原图')
 function surface(width,height){
  const c=document.createElement('canvas')
  c.width=width;c.height=height
  return c
 }
 const source=surface(w,h),ctx=source.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(image,0,0)
 const frame=ctx.getImageData(0,0,w,h),pixels=frame.data
 // 从纸张边缘开始，仅将连通的外部白纸遮去。角色内的纸白仍然挡住背景。
 const area=w*h,mask=new Uint8Array(area),stack=new Uint32Array(area)
 let n=0
 function push(i){
  if(mask[i])return
  const p=i*4
  if(Math.min(pixels[p],pixels[p+1],pixels[p+2])>196){
   mask[i]=1;stack[n++]=i
  }
 }
 push(0)
 while(n){
  const i=stack[--n]
  if(i%w)push(i-1)
  if((i+1)%w)push(i+1)
  if(i>=w)push(i-w)
  if(i<area-w)push(i+w)
 }
 // 保护脸、身体及道具内部，防止圆珠笔断线造成背景漏进角色。
 const guard=surface(w,h).getContext('2d')
 for(const d of [
  'M339 551 C344 370 543 270 673 270 Q873 291 906 488 L902 550 838 661 C588 933 337 719 339 551',
  'M430 937 Q431 860 521 780 L700 763 Q780 789 774 894 C754 1100 413 1101 430 937',
  'M878 567 L963 559 931 730 840 721Z',
  'M865 395 Q929 334 947 411 Q950 454 901 465Z M342 590 C235 591 276 738 367 667Z'
 ])guard.fill(new Path2D(d))
 const inside=guard.getImageData(0,0,w,h).data
 for(let i=0;i<area;i++){
  if(!mask[i]||inside[4*i+3]) continue
  const k=i*4
  pixels[k+3]=Math.max(0,(245-Math.min(pixels[k],pixels[k+1],pixels[k+2]))*4)
 }
 ctx.putImageData(frame,0,0)
 // 从原图逐件分离，遮罩坐标始终按原稿的像素排布。未选区构成固定的脸与躯干。
 function part(x,y,width,height,path){
  const sprite=surface(width,height),p=sprite.getContext('2d')
  const outline=new Path2D(path)
  p.translate(-x,-y);p.clip(outline);p.drawImage(source,0,0)
  ctx.save();ctx.clip(outline);ctx.clearRect(x,y,width,height);ctx.restore()
  return {sprite,x,y}
 }
 const sound=part(990,440,190,275,'M990 440 h190 v275 H990Z')
 const phone=part(810,530,180,230,'M910 540 L910 551 879 557 869 566 840 661 821 726 831 733 Q860 714 886 706 Q913 702 904 738 L933 750 989 570 967 538Z')
 const leftFoot=part(404,1024,164,144,'M403 1058 L520 1052 530 1047 554 1059 553 1164 404 1164Z')
 const rightFoot=part(725,940,150,132,'M743 986 L785 943 870 943 872 1071 781 1070 737 993Z')
 const leftWing=part(296,753,197,145,'M300 754 L430 754 481 783 481 817 Q453 845 438 885 L408 896 298 891Z')
 const rightWing=part(744,690,179,193,'M753 811 Q768 835 773 858 L842 879 922 759 919 700 873 693 824 720 755 792Z')
 return {core:{sprite:source,x:0,y:0},phone,sound,leftFoot,rightFoot,leftWing,rightWing}
}
