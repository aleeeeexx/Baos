const bouts = [
  {title:'捕捉成功',name:'升龙拳收场',frames:216,poster:146,
   cues:{'对峙':9,'老头先手':33,'拳手回击':57,'连打':83,'压低蓄力':127,'下颌命中':136,'腾空':149,'落地':175,'晕倒':197}},
  {title:'捕捉失败',name:'全车都是我的',frames:336,poster:236,
   cues:{'第一拳':27,'坐下':48,'再抢':76,'折返':114,'占满全排':237,'空转':266,'飞奔':289,'下车':311}}
]

function burst(x,y,time) {
  g.fillStyle='#fff3bb'
  g.fillRect(-300,-300,1500,1100)
  for(let i=0;i<48;i++) {
    const angle=i*tau/48
    const start=110+50*sin(5.4*i)+time*7
    at(x,y,angle,1,()=>{
      line('M'+start+' 0 L998 -58 L990 39Z',0,ink,i%3?'#ffb32e':'#fa6348')
      line('M'+(start+38)+' 3 L610 6',2.4,i%2?paper:ink)
    })
  }
}
function uppercutTrail(power) {
  if(power<=0) return
  g.save()
  g.globalAlpha=power
  line('M256 400 Q486 368 402 65 Q567 366 256 400Z',3,teal,'#97f2ed')
  line('M281 409 Q479 334 418 134 M340 409 Q493 323 453 181',5,'#1c9eb4')
  line('M293 395 Q456 349 432 185',6,paper)
  for(let i=0;i<12;i++) {
    const x=292+188*abs(cos(i))
    const y=383-((f*13+i*91)%280)
    line('M'+x+' '+y+' l-5 28',3,i%2?teal:gold)
  }
  g.restore()
}
function fight() {
  const punchTimes=[33,79,91]
  const replyTimes=[57,85,97]
  const jab=times=>max(...times.map(t=>beat(t-5,t)*(1-beat(t+2,t+8))))
  const recoil=times=>max(...times.map(t=>beat(t-1,t+3)*(1-beat(t+4,t+11))))
  const flash=times=>max(...times.map(t=>arc(t-1,t+4)))
  const tigerPunch=jab(punchTimes)
  const heroPunch=jab(replyTimes)
  const tigerHit=recoil(replyTimes)
  const heroHit=recoil(punchTimes)
  const hitStop=f>=134 && f<=140
  const air=arc(140,169)
  const jump=arc(140,176)
  const bounce=arc(176,187)
  const finish=beat(164,177)
  const load=beat(107,125)*(1-beat(130,134))
  const upper=.36*beat(129,134)+.64*beat(140,146)-beat(155,170)
  const zoom=key([[0,1],[18,1.08],[37,1.02],[74,1.1],[101,1.17],[128,1.28],[134,1.45],[140,1.45],[151,.99],[172,1],[205,1.14]])
  const panY=key([[0,241],[125,275],[140,260],[147,146],[152,140],[165,164],[176,251],[208,261]])
  const panX=key([[0,395],[32,336],[57,413],[86,386],[125,373],[140,390],[158,444],[192,467]])
  const tremor=flash(punchTimes.concat(replyTimes))*7+arc(134,138)*9+arc(175,181)*11
  camera(panX,panY,zoom,tremor,()=>{
    if(hitStop) burst(399,273,f-134)
    else car([28,140,252,364,476,588],736)
    const heroX=key([[0,211],[20,230],[32,224],[39,164],[48,205],[57,316],[68,264],[78,271],[94,291],[107,230],[129,281],[134,337],[140,337],[155,355],[169,319],[216,318]])
    const tigerX=key([[0,573],[23,552],[33,457],[42,493],[56,515],[63,583],[77,475],[96,467],[106,532],[121,512],[132,444],[140,444],[151,540],[176,616],[188,635]])
    const tigerY=410-267*jump-52*bounce+46*finish
    const heroY=408-178*air
    const heroRun=arc(41,55)+arc(115,128)
    const rush=arc(22,33)+arc(66,77)+arc(119,131)
    const lean=key([[0,.01],[107,.04],[127,.45],[134,.05],[145,.1],[161,-.12],[170,.36],[182,0]])
    const spin=key([[0,0],[134,0],[140,.17],[153,2.67],[166,5.69],[176,7.8],[187,7.63],[194,7.85]])
    shadow(heroX,412,62-34*air)
    shadow(tigerX,417,65-30*jump+36*finish)
    if(rush>.2) speed(tigerX+83,299,97*rush,125,6)
    if(heroRun>.25) speed(heroX-62,302,-100*heroRun,84,5)
    if(f>=109 && f<134) {
      for(let i=0;i<9;i++) {
        const r=46+((i*31-5*f+2000)%89)
        at(heroX-23,363,PI*(1.07+.83*i/9),1,()=>line('M'+r+' 0 l20 -1',3,i%2?teal:'#efb415'))
      }
    }
    uppercutTrail(beat(140,145)*(1-beat(149,160)))
    if(f>=142 && f<157) {
      speed(tigerX-65,tigerY-20,-62,100,5,'#df8420')
    }
    const pose={
      guard:beat(18,23)*(1-beat(132,135)),
      attack:tigerPunch,
      run:rush,
      spin,
      reach:f<50?144:118,
      lean:-tigerPunch*.17+tigerHit*.22-.14*arc(8,18),
      head:-.3*tigerPunch+.35*tigerHit+.11*sin(f*.32)*(1-finish),
      angry:f>19&&f<134,ko:f>=134,
      focus:f<134?-1:0
    }
    const boxerPose={
      lean:lean+.21*heroPunch-.29*heroHit, crouch:load+.6*arc(165,175),
      reach:f<73?157:140,punch:heroPunch,hurt:heroHit,
      walk:heroRun,upper,air,sway:.055*sin(f*.32)
    }
    function drawBoxer(){boxer(heroX,heroY,boxerPose)}
    if(tigerPunch>heroPunch) drawBoxer()
    tiger(tigerX,tigerY,1,pose)
    if(tigerPunch<=heroPunch) drawBoxer()
    for(const t of punchTimes)hit(t===33?266:316,278,(f-t)/7,56)
    for(const t of replyTimes)hit(t===57?458:414,280,(f-t)/7,59,teal)
    if(f>=134) hit(402,268,(f-134)/15,108)
    if(f>=140 && f<164) {
      for(let i=0;i<6;i++){
        const age=(f-140+i*4)%24/24
        star(408+95*sin(i+f*.06),336-age*286,10*(1-age),i+age*5,i%2?gold:teal)
      }
    }
    smoke(345,406,(f-141)/19,39)
    smoke(316,415,(f-169)/15,30)
    smoke(610,422,(f-176)/18,56)
    if(f>=177) dizzy(tigerX+35,tigerY-202,55,f)
  })
}

// 六名通勤客各有自己的发型、姿势和随身物，用小道具跟随抛物线飞出。
const coats=['#ee817e','#549be1','#9b82d4','#7cc092','#ffbb48','#de708d']
function commuter(i,x,y,tilt,knocked,worried) {
  const color=coats[i]
  const lift=knocked?1:0
  at(x,y,tilt,1,()=>{
    for(const s of [-1,1]) {
      const knee=s*16
      const shoe=knee+s*(12+lift*19)
      const leg='M'+s*9+' -3 L'+(knee+s*10)+' 13 L'+shoe+' '+(48-lift*17)
      line(leg,18)
      line(leg,13,'#596d91')
      at(shoe,49-lift*17,-s*.38*lift,s,()=>line('M-8 -6 H5 Q22 -5 17 6 H-8Z',2.1,ink,paper),1)
    }
    pencil('M-30 -1 Q-33 -67 -10 -68 Q30 -77 30 -9 L28 3 H-27Z',color)
    line('M-12 -55 L0 -32 14 -55',2.3)
    if(!knocked) {
      for(const s of [-1,1]) {
        at(s*19,6,0,s,()=>{
          line('M-15 0 Q-20 -7 -8 -9 L11 1 Q20 5 14 15 Q6 23 -3 14Z',2,ink,'#596d91')
          line('M3 7 q4 -4 9 0',1.6,'#abbed6')
        },1)
      }
    }
    if(i%2===1) {
      line('M0 -33 v11',2)
      line('M-7 -29 h15 v15 H-7Z',1.7,ink,paper)
      line('M-3 -24 h7',2,color)
    }
    for(const s of [-1,1]) {
      const up=knocked||worried
      const handX=s*(knocked?48:worried?31:10)
      const handY=knocked?-96:worried?-77:-18
      const arm='M'+s*24+' -46 Q'+s*(up?45:42)+' -12 '+handX+' '+handY
      line(arm,10)
      line(arm,6,paper)
      dot(handX,handY,6,ink)
      dot(handX,handY,4.3,paper)
    }
    at(0,-89,knocked?-.25:worried?.12*sin(i*5):.09*sin(i),1,()=>{
      if(i===0||i===3) oval(-24,-26,16,15,'#373543')
      oval(0,0,34,36,paper,2.5)
      const hair=[
        'M-33 4 Q-46 -41 -5 -39 Q23 -43 34 -12 Q4 -10 -2 -24 Q-5 -8 -33 4Z',
        'M-34 -3 Q-46 -30 -28 -32 L-37 -43 -16 -38 -9 -48 1 -37 26 -42 23 -33 Q39 -28 35 -3 L20 -10 12 -19 -6 -8 -15 -20Z',
        'M-34 -5 Q-51 -35 -26 -36 Q-18 -53 -1 -36 Q17 -48 24 -33 Q43 -33 32 -5 L19 -18 13 -7 5 -15 -5 -9 -14 -20Z',
        'M-31 28 Q-52 -43 0 -42 Q49 -37 33 24 L26 2 12 -24 Q5 -14 -15 -12Z',
        'M-35 -5 Q-40 -31 -23 -30 Q-28 -50 -7 -37 Q15 -48 28 -27 L39 -26 34 -3 15 -13 11 -22 -2 -12 -10 -20Z',
        'M-36 11 Q-47 -37 -4 -42 Q38 -44 37 16 L27 5 22 -14 -18 -9 -22 -19Z'
      ]
      pencil(hair[i],i===2||i===4?'#975841':'#393549',2.1,ink,3)
      if(i===1||i===4) {
        oval(-13,1,11,10,null,1.6)
        oval(13,1,11,10,null,1.6)
        line('M-2 -1 H2',1.5)
      }
      if(knocked) {
        for(const a of [-13,13])at(a,0,0,1,()=>line('M-5 -5 L5 5 M-5 5 L5 -5',2.6))
        oval(1,17,6,8,ink)
      } else {
        dot(-13,2,2.9)
        dot(13,1,2.9)
        if(worried) {
          line('M-22 -3 l12 -5 M10 -8 l10 4',2)
          oval(0,19,5,6,ink)
          line('M34 -26 q-6 14 1 15 q9 -2 -1 -15Z',1.4,blueInk,'#79cdff')
        } else line('M-5 18 q7 4 11 -2',1.7)
      }
    })
    if(!worried&&!knocked) phone(3,-25,-.1)
    if(knocked) dizzy(2,-143,28,f+i)
  })
}
function phone(x,y,a) {
  at(x,y,a,1,()=>{
    line('M-9 -13 h18 v28 H-9Z',2,ink,'#465677')
    dot(-4,-8,2.4,paper)
  })
}
function stamp(x,t) {
  const scale=beat(t,t+5)+.13*arc(t+3,t+9)
  if(!scale) return
  at(x,250,-.07,scale,()=>{
    pencil('M-47 -35 Q-13 -45 40 -39 Q46 -32 47 34 L-44 39Z',orange,2.3,'#915330')
    for(const dir of [-1,1]) at(dir*44,-20,0,dir,()=>{
      line('M0 -8 L-15 -2 1 2 M1 16 L-14 21 1 24',2,ink,ink)
    },1)
    line('M-18 13 Q-18 -2 0 -4 Q20 -3 19 15 Q18 24 1 20 Q-17 25 -18 13Z',2,ink,paper)
    for(const a of [-1,0,1])oval(a*14,-14+abs(a)*4,6,8,paper,2)
  })
  if(f<t+12) star(x+43,207,12,1)
}
