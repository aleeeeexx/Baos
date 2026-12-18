let audio: AudioContext | undefined, audible = true;
export function toggleSound(){
  audible=!audible;
  if(audible){unlock();sound('snap');}else void audio?.suspend().catch(()=>{});
  return audible;
}
export function sound(type:"snap"|"rip"|"spring"|"land"|"hit"|"miss") {
  if(!audible||!audio || audio.state!=="running")return;
  const a=audio;
  const now=a.currentTime;
  function note(freq:number,end:number,delay:number,duration:number,volume:number) {
    const src=a.createOscillator(),v=a.createGain(), at=now+delay;
    src.type="sine";src.frequency.setValueAtTime(freq,at);
    src.frequency.exponentialRampToValueAtTime(end,at+duration);
    v.gain.setValueAtTime(.001,at);v.gain.linearRampToValueAtTime(volume,at+.009);
    v.gain.exponentialRampToValueAtTime(.001,at+duration);
    src.connect(v).connect(a.destination);src.start(at);src.stop(at+duration);
  }
  if(type==="snap"||type==="rip"){
    const len=type==="snap"?.061:.31;
    const src=a.createBufferSource(),filter=a.createBiquadFilter();
    const buf=a.createBuffer(1,Math.ceil(len*a.sampleRate),a.sampleRate);
    const data=buf.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=Math.sin(i*.04)*Math.sin(i*i)*.12*(1-i/data.length);
    filter.type="bandpass";filter.frequency.value=type==="rip"?2300:3800;
    src.buffer=buf;src.connect(filter).connect(a.destination);src.start(now);
    if(type==="snap")note(875,180,0,.085,.08);
  } else if(type==="spring")note(220,1050,0,.26,.086);
  else if(type==="land") {note(190,54,0,.22,.17);note(510,680,.11,.16,.05);}
  else if(type==="miss")note(480,163,0,.32,.09);
  else [523,659,784,1046].forEach((v,i)=>note(v,v,i*.081,.24,.09));
}
export function unlock(){
  if(!audible||!window.AudioContext)return;
  try{audio??=new AudioContext();void audio.resume().catch(()=>{});}catch{}
}
