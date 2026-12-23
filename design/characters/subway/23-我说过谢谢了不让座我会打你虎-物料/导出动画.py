"""从原画和分镜导出 MP4。需 Python 3、Playwright、NumPy 及 FFmpeg。"""
from pathlib import Path
from base64 import b64encode,b64decode
from tempfile import TemporaryDirectory
import subprocess
import sys
import os
from playwright.sync_api import sync_playwright

folder=Path(__file__).resolve().parent
fps=24
def load_scene(page):
    for script in ('车厢.js','角色.js','对打.js','追逐.js'):
        page.add_script_tag(path=folder/script)
    source=(folder.parent/'23-tiger.png').read_bytes()
    return page.evaluate("""async url=>{
       const image=new Image()
       image.src=url
       await image.decode()
       tigerParts=cutTiger(image)
       window.screenBuffer=document.createElement('canvas')
       screenBuffer.width=1200
       screenBuffer.height=750
       const context=screenBuffer.getContext('2d')
       window.render=(id,frame)=>{
          drawFrame(context,id,frame)
          return screenBuffer
       }
       return bouts
    }""",'data:image/png;base64,'+b64encode(source).decode())

def picture(data):
    return b64decode(data.split(',')[1])

def samples(page,index,frames):
    data=page.evaluate("""([id,frames])=>{
      const grid=document.createElement('canvas')
      grid.width=1200
      grid.height=250*Math.ceil(frames.length/3)
      const ctx=grid.getContext('2d')
      ctx.imageSmoothingQuality='high'
      frames.forEach((frame,j)=>{
        ctx.drawImage(render(id,frame),j%3*400,Math.floor(j/3)*250,400,250)
      })
      return grid.toDataURL('image/jpeg',.92)
    }""",[index,frames])
    (folder/('检查'+str(index)+'.jpg')).write_bytes(picture(data))

def export(page,index,clip,tmp):
    from 音效 import soundtrack
    import shutil
    exe=shutil.which('ffmpeg')
    if not exe:
        import imageio_ffmpeg
        exe=imageio_ffmpeg.get_ffmpeg_exe()
    title=clip['title']
    audio=tmp/'sound.wav'
    soundtrack(index,clip['frames'],audio)
    output=tmp/(title+'动画.mp4')
    args=[exe,'-v','error','-y','-f','image2pipe','-framerate',str(fps),
          '-vcodec','mjpeg','-i','-','-i',str(audio),'-pix_fmt','yuv420p',
          '-c:v','libx264','-preset','fast','-crf','16','-g',str(fps//2),'-threads','4',
          '-c:a','aac','-b:a','160k','-movflags','+faststart',str(output)]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as ff:
        for frame in range(clip['frames']):
            data=page.evaluate('([id,f])=>render(id,f).toDataURL("image/jpeg",.967)',[index,frame])
            ff.stdin.write(picture(data))
        ff.stdin.close()
        if ff.wait():
            raise RuntimeError('视频编码失败')
    preview=page.evaluate('([id,f])=>render(id,f).toDataURL()',[index,clip['poster']])
    (folder/(title+'动画-静帧.png')).write_bytes(picture(preview))
    output.replace(folder/output.name)
    print(title,(folder/output.name).stat().st_size,flush=True)

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('BAOS_BROWSER'))
        page=browser.new_page()
        clips=load_scene(page)
        if '--check' in sys.argv:
            samples(page,0,[0,27,33,42,57,80,100,125,136,145,151,166,176,184,206])
            samples(page,1,[0,27,31,49,76,91,119,144,162,185,216,239,266,295,308])
        else:
            with TemporaryDirectory(dir=folder) as path:
                for i,clip in enumerate(clips):
                    export(page,i,clip,Path(path))
        browser.close()
