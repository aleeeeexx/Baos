const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = process.cwd();
const puppeteer = require(path.join(root, 'game/node_modules/puppeteer-core'));
const out = path.join(root, 'design/characters/subway/01-颠车之狼-物料');
const source = fs.readFileSync(path.join(root, 'design/characters/subway/versions/V1/01-颠车之狼.png'));
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const clips = {
  '出场动画': { frames: 28, fps: 20, columns: 7, width: 320, height: 264, hold: 450 },
  '捕捉成功动画': { frames: 23, fps: 20, columns: 6, width: 320, height: 264, hold: 750 },
  '捕捉失败动画': { frames: 24, fps: 20, columns: 6, width: 320, height: 264, hold: 550 }
};
function renderInBrowser(sourceUrl, clips) {
  return (async () => {
    const art = new Image();
    art.src = sourceUrl;
    await art.decode();
    if (art.width !== 514 || art.height !== 431) throw Error('Unexpected master dimensions');
    const files = {};
    function canvas(w, h) {
      const el = document.createElement('canvas');
      el.width = w;
      el.height = h;
      return el;
    }
    function exportPng(name, c) { files[name + '.png'] = c.toDataURL('image/png').split(',')[1]; }
    const raw = canvas(514, 431), r = raw.getContext('2d');
    r.drawImage(art, 0, 0);
    const alphaGuide = canvas(514, 431), guide = alphaGuide.getContext('2d');
    // Inner regions of the approved drawing. Surrounding ink and pencil strokes come from the master.
    function opaque(d) { guide.fill(new Path2D(d)); }
    opaque('M111 182 Q120 135 170 110 Q247 76 306 110 Q342 154 351 207 Q367 278 304 305 Q238 338 168 307 Q111 284 111 182 Z');
    opaque('M96 139 L108 60 L148 105 L141 130 Z M245 79 L290 25 L297 101 Z');
    opaque('M227 331 Q274 309 328 275 Q359 288 361 320 Q357 379 300 391 Q251 404 218 370 Z');
    opaque('M74 385 L94 370 L78 355 L90 355 L69 329 L101 345 L98 306 L132 334 L132 319 L168 357 L168 337 L198 357 L210 343 L222 367 L190 395 L158 405 L167 389 L128 408 L131 399 L98 406 L106 393 Z');
    opaque('M344 128 L385 53 L403 55 L453 130 L450 137 L406 143 L404 134 L441 128 L395 68 L356 129 L375 129 L374 139 Z');
    opaque('M379 126 Q377 113 387 116 Q392 108 397 116 Q408 110 412 124 Q418 126 413 136 L408 148 Q392 161 379 143 Z');
    const px = r.getImageData(0, 0, 514, 431);
    const mask = guide.getImageData(0, 0, 514, 431).data;
    const alpha = r.createImageData(514, 431);
    for (let i = 0; i < px.data.length; i += 4) {
      const [rr, gg, bb, aa] = px.data.subarray(i, i + 4);
      const d = 255 - Math.min(rr, gg, bb);
      const a = Math.max(mask[i + 3] / 255, d < 19 ? 0 : Math.min(1, (d - 12) / 230));
      alpha.data[i + 3] = Math.round(a * aa);
      for (let j = 0; j < 3; j++) {
        alpha.data[i + j] = a ? Math.max(0, Math.round(255 - (255 - px.data[i + j]) / a)) : 0;
      }
    }
    r.putImageData(alpha, 0, 0);
    if (alpha.data[3] !== 0 || alpha.data[(200 * 514 + 230) * 4 + 3] !== 255) throw Error('Unexpected paper removal');
    exportPng('透明底', raw);
    const locked = canvas(514, 431), l = locked.getContext('2d');
    l.drawImage(raw, 0, 0);
    l.globalCompositeOperation = 'source-in';
    l.fillStyle = '#2d343d';
    l.fillRect(0, 0, 514, 431);
    l.globalCompositeOperation = 'source-atop';
    l.strokeStyle = '#495362'; l.lineWidth = 1.3;
    for (let x = -440; x < 610; x += 12) {
      l.beginPath(); l.moveTo(x, 431); l.lineTo(x + 431, 0); l.stroke();
    }
    const smallLocked = canvas(256, 215);
    smallLocked.getContext('2d').drawImage(locked, 0, 0, 256, 215);
    exportPng('未收录剪影', smallLocked);
    const thumb = canvas(256, 256);
    thumb.getContext('2d').drawImage(raw, 10, 29, 236, 198);
    exportPng('图鉴缩略图', thumb);
    const faint = canvas(514, 431), f = faint.getContext('2d');
    f.globalAlpha = .55;
    f.drawImage(raw, 0, 0);
    exportPng('逃脱静态图', faint);
    function stroke(ctx, path, tint, width = 2) {
      ctx.strokeStyle = tint;
      ctx.lineWidth = width;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(path));
    }
    function train(ctx, color = false) {
      ctx.fillStyle = color ? '#e5ece8' : '#fffefa';
      ctx.fillRect(0, 0, 800, 620);
      if (color) {
        ctx.fillStyle = '#c7dbd5'; ctx.fillRect(185, 151, 432, 219);
        ctx.fillStyle = '#b7c9be'; ctx.fillRect(64, 460, 685, 75);
        ctx.fillStyle = '#d3dacf'; ctx.fillRect(0, 535, 800, 85);
      }
      const ink = color ? '#708882' : '#8b8983';
      stroke(ctx, 'M58 113 Q386 106 741 113 M59 118 Q386 112 742 118 M174 174 Q173 148 197 149 L602 147 Q627 147 628 168 L625 354 Q623 369 603 370 L194 368 Q173 367 173 348 Z', ink);
      stroke(ctx, 'M60 446 Q383 446 748 454 M64 454 Q61 478 73 498 L730 501 Q751 487 747 460 M199 450 L198 498 M599 452 L598 500 M65 538 Q390 532 747 539 M93 166 Q88 361 91 445 M710 166 L713 448', ink);
      stroke(ctx, 'M130 118 L140 176 Q141 183 150 187 L171 212 Q174 219 164 219 L130 217 Q123 215 127 206 L143 186 M658 118 L669 174 Q670 184 678 188 L703 214 Q707 219 698 221 L663 218 Q655 217 659 207 L673 186', '#aaa18b');
      for (let i = 0; i < 5; i++) {
        stroke(ctx, 'M201 '+(205+i*22)+' L'+(248+i*8)+' '+(204+i*22), color ? '#8fa9a4' : '#d8dbd6', 1.2);
      }
    }
    const scene = canvas(800, 620), sc = scene.getContext('2d');
    train(sc);
    sc.drawImage(raw, 163, 112, 474, 398);
    exportPng('捕捉成功场景', scene);
    const memo = canvas(800, 620), mc = memo.getContext('2d');
    train(mc, true);
    mc.drawImage(raw, 205, 127, 436, 366);
    mc.fillStyle = '#fbfaf1'; mc.fillRect(31, 560, 738, 39);
    mc.fillStyle = '#263d37'; mc.font = '20px "Microsoft YaHei",sans-serif';
    mc.fillText('颠车之狼 · 合影构图示例', 50, 587);
    exportPng('实拍合影构图样例', memo);
    const poster = canvas(750, 1200), p = poster.getContext('2d');
    p.fillStyle = '#f8f6ed'; p.fillRect(0, 0, 750, 1200);
    p.fillStyle = '#214640'; p.fillRect(30, 30, 690, 1140);
    p.fillStyle = '#fffefa'; p.fillRect(42, 42, 666, 1116);
    p.fillStyle = '#214640'; p.textAlign = 'center';
    p.font = 'bold 35px "Microsoft YaHei",sans-serif'; p.fillText('宝的梦', 375, 114);
    p.fillStyle = '#dbece5'; p.fillRect(90, 166, 570, 585);
    p.drawImage(raw, 112, 247, 526, 441);
    p.fillStyle = '#214640'; p.font = 'bold 60px "Microsoft YaHei",sans-serif';
    p.fillText('颠车之狼', 375, 855);
    p.font = 'bold 27px "Microsoft YaHei",sans-serif'; p.fillText('SSR · 地铁 · No.001', 375, 913);
    p.font = '26px "Microsoft YaHei",sans-serif'; p.fillText('早高峰的王，晃到怀疑狼生。', 375, 984);
    p.font = '20px "Microsoft YaHei",sans-serif'; p.fillText('分享海报样例', 375, 1101);
    exportPng('分享海报样例', poster);
    function paintFrame(c, name, t) {
      const ease = x => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
      const wave = (speed, damp) => Math.sin(t * speed) * Math.exp(-t * damp);
      let x = 206, y = 54, angle = 0, size = .4;
      if (name === '出场动画') {
        x = 211 + wave(21, 2) * 32;
        y = 132 - 79 * ease((t - .19) / .70) - Math.sin(Math.PI * ease((t - .19) / .66)) * 19;
        size = .19 + .21 * ease((t - .19) / .65);
        angle = wave(23, 3) * .58;
        if (t < .72) {
          c.globalAlpha = Math.min(1, t * 12) * (1 - ease((t - .48) / .38));
          stroke(c, 'M99 162 L119 150 L138 156 L159 143 L178 153 L200 144 L222 153 L237 148', '#64756c', 2.3);
          c.globalAlpha = 1;
        }
        if (t < .13) return;
      } else if (name === '捕捉成功动画') {
        x += wave(25, 5) * 18;
        y += Math.sin(t * 16) * Math.exp(-t * 4) * 8;
        angle = wave(25, 4) * .34;
        const a = Math.max(0, 1 - Math.abs(t - .37) / .24);
        c.globalAlpha = a;
        stroke(c, 'M102 90 L95 81 M104 83 L94 89 M238 119 L248 113 M242 110 L246 122 M225 173 L233 183 M225 181 L234 175', '#dfac38', 2.1);
        c.globalAlpha = 1;
      } else {
        const off = ease((t - .3) / .69);
        x += off * 198;
        y -= off * 120;
        angle = wave(22, 1) * .3 + off * .65;
        size *= 1 - off * .21;
        c.globalAlpha = 1 - ease((t - .83) / .16);
      }
      c.save();
      c.translate(x, y); c.rotate(angle); c.scale(size, size);
      c.drawImage(raw, -395, -52);
      c.restore();
      c.globalAlpha = 1;
    }
    for (const [name, cfg] of Object.entries(clips)) {
      const sheet = canvas(cfg.width * cfg.columns, cfg.height * Math.ceil(cfg.frames / cfg.columns)), target = sheet.getContext('2d');
      const frame = canvas(cfg.width, cfg.height), brush = frame.getContext('2d');
      for (let i = 0; i < cfg.frames; i++) {
        brush.clearRect(0, 0, cfg.width, cfg.height);
        paintFrame(brush, name, i / (cfg.frames - 1));
        target.drawImage(frame, i % cfg.columns * cfg.width, Math.floor(i / cfg.columns) * cfg.height);
      }
      exportPng(name + '-序列帧', sheet);
    }
    return files;
  })();
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  try {
    const page = await browser.newPage();
    const files = await page.evaluate(renderInBrowser, 'data:image/png;base64,' + source.toString('base64'), clips);
    assert.equal(Object.keys(files).length, 10);
    for (const [name, data] of Object.entries(files)) {
      const buffer = Buffer.from(data, 'base64');
      assert.equal(buffer.subarray(1, 4).toString(), 'PNG');
      fs.writeFileSync(path.join(out, name), buffer);
      console.log(name, buffer.readUInt32BE(16), buffer.readUInt32BE(20));
    }
    fs.writeFileSync(path.join(out, '动画规格.json'), JSON.stringify(clips, null, 2) + '\n');
    assert(source.equals(fs.readFileSync(path.join(root, 'design/characters/subway/versions/V1/01-颠车之狼.png'))));
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
