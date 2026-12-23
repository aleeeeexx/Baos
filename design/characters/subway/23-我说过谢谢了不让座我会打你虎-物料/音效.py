"""为 23 号动作逐帧配音，合成钟声、脚步、转场和拳击声。"""
import wave
import numpy as np

rate = 48000
fps = 24
tau = np.pi*2

def soundtrack(clip,frames,path):
    rng=np.random.default_rng(23)
    track=np.zeros((frames*rate//fps,2))

    def sound(frame,duration,start,end,volume,pan=0,grain=0,fade=3,attack=.003):
        first=round(frame*rate/fps)
        n=min(round(duration*rate),len(track)-first)
        if n<=0:
            return
        t=np.arange(n)/rate
        frac=t/duration
        phase=tau*np.cumsum(start*(end/start)**frac)/rate
        wavelet=np.sin(phase)+.18*np.sin(phase*2)+.09*np.sin(phase*3)
        if grain:
            noise=rng.standard_normal(n)
            noise=np.convolve(noise,np.ones(7)/np.sqrt(7),mode='same')
            wavelet=(1-grain)*wavelet+grain*noise
        envelope=np.minimum(1,t/attack)*(1-frac)**fade
        signal=wavelet*volume*envelope
        track[first:first+n,0]+=signal*np.sqrt(1-pan)
        track[first:first+n,1]+=signal*np.sqrt(1+pan)

    def thump(frame,pan=0,power=1):
        sound(frame,.26,184,32,.52*power,pan,fade=3)
        sound(frame,.105,690,85,.4*power,pan,.74)
        sound(frame+.45,.17,450,80,.15*power,pan,.45)
        sound(frame+2,.18,119,46,.21*power,pan)

    def swish(frame,pan,duration=.21):
        sound(frame,duration,370,78,.15,pan,.84,fade=1.5,attack=duration*.42)

    def ring(frame,key,pan=0):
        sound(frame,.48,key,key*.998,.14,pan)
        sound(frame,.28,key*2.78,key*2.76,.035,pan)
        sound(frame+2,.27,key*1.5,key*1.5,.065,pan)

    # 两段都从车厢的轮轨声起，重拳命中时留出短暂的安静。
    for i in range(0,frames-6,18):
        if not clip and 125<=i<=168:
            continue
        for offset in [0,3]:
            sound(i+offset,.13,97,63,.036,grain=.4)
    if clip==0:
        for t,hz in [(0,588),(5,784),(11,1176)]:
            ring(t,hz)
        for i,t in enumerate([33,57,79,85,91,97]):
            pan=.24 if i%2 else -.25
            swish(t-4,pan)
            thump(t,pan,1 if i<2 else .77)
            sound(t+1,.24,340 if i%2 else 219,88,.17,pan,.08)
        for t in [44,47,69,72,106,108]:
            sound(t,.075,290,116,.095,grain=.48)
        sound(108,1.1,72,372,.13,fade=.3,attack=.58)
        sound(114,.81,155,890,.082,fade=.5,attack=.43)
        swish(129,.08,.28)
        thump(134,power=1.55)
        sound(134,.37,62,31,.39)
        sound(140,.62,119,1010,.23,.18,.17,1.4,.06)
        swish(140,.3,.54)
        for i in range(6):
            sound(144+i*4,.135,830-i*86,400-i*43,.105,.36)
        swish(166,.37,.4)
        thump(176,.43,1.12)
        sound(181,.24,200,82,.2,.43)
        thump(187,.42,.48)
        for i,key in enumerate([988,1320,1175,1568]):
            ring(190+5*i,key,.34)
    else:
        for k,(start,hit,land,pan) in enumerate([
            (0,27,44,-.13),(57,76,92,.05),(103,118,130,-.56),
            (137,154,165,.35),(171,183,193,.13),(198,209,219,.53)
        ]):
            for step in range(start+1,hit-3,3):
                sound(step,.075,318,103,.12,pan,.34)
            swish(hit-4,pan)
            thump(hit,pan,.97)
            sound(hit+1,.38,396+32*k,1690,.11,pan)
            swish(land-5,pan)
            sound(land,.19,161,51,.34,pan)
            sound(land+1,.19,360,726,.11,pan)
            ring(land+3,492+65*k,pan)
        for i,key in enumerate([523,659,784,988,1046,1318]):
            ring(224+3*i,key,-.5+i*.2)
        ring(246,880,.42)
        ring(250,660,.42)
        swish(248,.52,.58)
        for i in range(24):
            t=254+i*1.62-.016*i*i
            sound(t,.068,160+8*i,92,.107,.16,.34)
        sound(257,1.24,136,765,.108,grain=.22,fade=.7,attack=.43)
        swish(276,.3,.84)
        sound(281,.72,1490,450,.093,.36,fade=1.8)
        sound(299,.46,393,1407,.15,.67)
        swish(304,.58,.46)
        swish(316,.22,.54)
        thump(330,.12,.49)
    track=np.tanh(track*1.35)
    track[-960:]*=np.linspace(1,0,960)[:,None]
    with wave.open(str(path),'wb') as out:
        out.setnchannels(2)
        out.setframerate(rate)
        out.setsampwidth(2)
        out.writeframes((track*30000).astype('<i2').tobytes())
