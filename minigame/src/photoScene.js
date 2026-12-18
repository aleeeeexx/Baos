(function(root) {
  "use strict";
  const layout = typeof require === "function" ? require("./photoLayout") : root.BaosPhoto;
  const pop = typeof require === "function" ? require("./niuMaPop") : root.BaosNiuMaPop;
  const popDuration = 2000;
  // Check before any nested transforms. Some older canvas implementations
  // have drawing primitives but lack curves or gradients.
  const paperMethods = ["save","restore","translate","scale","rotate","beginPath","closePath",
    "moveTo","lineTo","quadraticCurveTo","bezierCurveTo","arc","ellipse","rect","clip",
    "fill","stroke","createLinearGradient","createRadialGradient"];

  // Opt in only from the live photo flow. The comparison page keeps the old entrance.
  function enablePaper(s, reduced, cue) {
    if (s && s.bull && pop) {
      s.paper = { reduced, cue, age: 0, last: null, ready: false, x: 0, y: 0 };
    }
    return s;
  }
  function cue(s, name) {
    try { if (s.paper.cue) s.paper.cue(name); } catch (_) { /* optional sound/haptics */ }
  }
  function finishPaper(s) {
    if (!s || !s.paper || !s.selected) return;
    s.paper.age = popDuration;
    s.jumpAt = null;
  }
  function withFrame(ctx, area, draw) {
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(area.x,area.y,area.w,area.h);
      ctx.clip();
      ctx.translate(area.x,area.y);
      const k = area.w/400;
      ctx.scale(k,k);
      ctx.lineCap = ctx.lineJoin = "round";
      draw(400, area.h/k);
    } finally { ctx.restore(); }
  }
  function paperHunt(ctx, s, area, r, b, time) {
    const p = s.paper;
    // Center a tear on the keyboard surface, or inside the selected photo corner.
    const x = b.x + b.w/2;
    const y = Math.min(r.y+r.h-20,b.y+b.h*(s.place.kind ? .90 : .55));
    p.x = (x-area.x)/area.w;
    p.y = (y-area.y)/area.h;
    ctx.fillStyle = "rgba(30,18,37,.15)";
    ctx.fillRect(r.x,r.y,r.w,r.h);
    const scale = Math.min(1,b.w/118);
    ctx.save();
    try {
      ctx.translate(x,y);
      ctx.scale(scale,scale);
      ctx.lineJoin = ctx.lineCap = "round";
      pop.stir(ctx,0,0,time,p.reduced);
    } finally { ctx.restore(); }
    p.ready = time >= 3000;
    // Keep the old target and include the bottom of the rip for keyboard taps.
    return [{...b,h:Math.min(r.y+r.h-b.y,Math.max(b.h,y-b.y+22))}];
  }
  function paperReveal(ctx, s, area, r, now) {
    const p = s.paper;
    const before = p.age;
    if (p.last !== null) p.age += Math.max(0,now-p.last);
    p.last = now;
    if (before < 900 && p.age >= 900) cue(s,"spring");
    if (before < 1530 && p.age >= 1530) cue(s,"land");
    if (p.age >= popDuration) s.jumpAt = null;
    const alpha = pop.blurAmount(p.age);
    ctx.save();
    try {
      ctx.beginPath();ctx.rect(area.x,area.y,area.w,area.h);ctx.clip();
      if (alpha > 0 && "filter" in ctx) ctx.filter = "blur("+Math.ceil(alpha*7)+"px)";
      ctx.drawImage(s.photo,r.x,r.y,r.w,r.h);
    } finally { ctx.restore(); }
    ctx.fillStyle = "rgba(21,15,34,"+(.14+.34*alpha)+")";
    ctx.fillRect(r.x,r.y,r.w,r.h);
    withFrame(ctx, area, (w,h)=>{
      // Move from the actual photo coordinate into the foreground, even on
      // landscape photos with substantial letterboxing.
      const x = p.x*w, y = p.y*h;
      pop.appear(ctx,w,h,x,y,p.age,p.reduced,0);
    });
  }

  function create(photo, sticker, random = Math.random, id = "", reduced = false, anchors, enabled = root && root.__BAOS_OPTIONS__ && root.__BAOS_OPTIONS__.photoPlacement) {
    if (!photo || !photo.width || !photo.height || !sticker) return null;
    const bull = id === "niu-ma";
    return { photo, sticker, random, id, anchors, enabled, place: null, elapsed: 0, since: null, selected: false,
      bull, motion: bull && !reduced, jumpAt: null };
  }

  function select(s, now) {
    if (s.selected) return;
    s.selected = true;
    pause(s, now);
    if (s.paper) {
      if (s.paper.reduced) finishPaper(s);
      else {
        s.jumpAt = s.paper.last = now;
        cue(s,"rip");
      }
    } else if (s.motion) s.jumpAt = now;
  }

  // Keep the feet planted as the head dips. Compress just the lower body.
  function enter(ctx, s, r, b, art, time) {
    const t = Math.min(1, time / 940);
    const rise = 1 - t*t*(3-2*t);
    const dip = Math.sin(Math.PI * Math.min(1, Math.max(0, (time-940)/540)));
    const offset = art.h * 0.34 * rise;
    const y = art.y + offset;
    const head = Math.floor(s.sticker.height * 0.63);
    const h = art.h * head / s.sticker.height;
    const dy = dip * art.h * 0.09;
    ctx.save();
    ctx.beginPath();
    // Peek out from the keyboard surface without sliding below the locked spot.
    if (s.place.kind) ctx.rect(b.x,b.y,b.w,b.h);
    else ctx.rect(r.x,r.y,r.w,r.h);
    ctx.clip();
    ctx.drawImage(s.sticker,0,0,s.sticker.width,head,art.x,y+dy,art.w,h);
    ctx.drawImage(s.sticker,0,head,s.sticker.width,s.sticker.height-head,
      art.x,y+h+dy,art.w,art.h-h-dy);
    ctx.restore();
    if (s.place.kind) return b;
    const top = Math.min(b.y + offset, r.y + r.h - b.h);
    return { ...b, y: top };
  }
  function pause(s, now) {
    if (s && s.paper) s.paper.last = null;
    if (s && s.since !== null) {
      s.elapsed += Math.max(0, now - s.since);
      s.since = null;
    }
  }
  function draw(ctx, s, area, now, active = true, blocked = []) {
    const r = layout.fit(area, s.photo.width, s.photo.height);
    if (!r) return null;
    const prev = s.place;
    let place = null;
    if (!prev) {
      place = layout.locate(r, s.sticker, s.id, s.anchors, s.enabled, blocked);
    } else if (prev.kind) {
      const box = layout.project(r, prev, prev.fraction);
      if (box.w >= 48 - 1e-6 && !blocked.some(rect => layout.overlaps(rect, box))) {
        place = { ...prev, box };
      }
    }
    if (!place) {
      // Once we fall back, stay on the same random spot for the rest of the round.
      const random = s.bull ? () => (4 + 3 * s.random()) / 8 : s.random;
      place = layout.choose(r, random, blocked, prev && !prev.kind ? prev : null);
    }
    if (!place) return null;
    if (place.kind && place.box.w < 60) s.motion = false;
    s.place = place;
    s.fraction = place.box.w / Math.min(r.w,r.h);
    if (active && s.since === null) s.since = now;
    const time = s.elapsed + (s.since === null ? 0 : Math.max(0, now - s.since));
    const b = place.box;
    ctx.drawImage(s.photo, r.x, r.y, r.w, r.h);
    if (s.paper && !s.paper.checked) {
      if (paperMethods.every(name => typeof ctx[name] === "function")) s.paper.checked = true;
      else s.paper = null;
    }
    if (s.paper) {
      try { return paperHunt(ctx,s,area,r,b,time); }
      catch (_) { s.paper = null; } // Limited canvas support: keep the playable original.
    }
    const art = layout.fit(b, s.sticker.width, s.sticker.height);
    if (s.motion && time < 1480) return [enter(ctx,s,r,b,art,time)];
    ctx.drawImage(s.sticker, art.x, art.y, art.w, art.h);
    const targets = [b];
    if (time >= 5000) {
      const dx = r.x + r.w/2 - (b.x+b.w/2);
      const dy = r.y + r.h/2 - (b.y+b.h/2);
      const angle = Math.atan2(dy,dx);
      const dist = Math.min(Math.hypot(dx,dy), b.w/2 + 28);
      const x = b.x + b.w/2 + dist*Math.cos(angle);
      const y = b.y + b.h/2 + dist*Math.sin(angle);
      if (dist >= 24) {
        targets.push({x:x-24,y:y-24,w:48,h:48});
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(16,-5); ctx.lineTo(-2,-5); ctx.lineTo(-3,-13);
        ctx.lineTo(-20,1); ctx.lineTo(-3,14); ctx.lineTo(-1,5); ctx.lineTo(16,5);
        ctx.closePath();
        ctx.fillStyle="#fff080"; ctx.fill();
        ctx.strokeStyle="#201f25"; ctx.lineWidth=3; ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle="#fff080"; ctx.lineWidth=3;
        ctx.strokeRect(b.x+2,b.y+2,b.w-4,b.h-4);
      }
    }
    return targets;
  }
  function reveal(ctx, s, area, now) {
    const r = layout.fit(area, s.photo.width, s.photo.height);
    if (!r) return;
    if (s.paper) {
      try { return paperReveal(ctx,s,area,r,now); }
      catch (_) { s.paper=null; s.jumpAt=null; }
    }
    ctx.drawImage(s.photo,r.x,r.y,r.w,r.h);
    ctx.fillStyle="rgba(24,21,36,0.36)";
    ctx.fillRect(r.x,r.y,r.w,r.h);
    let box = layout.fit(r,s.sticker.width,s.sticker.height);
    let x = box.x+box.w*.1, y = box.y+box.h*.1, w = box.w*.8, h = box.h*.8;
    if (s.jumpAt !== null && s.place) {
      const t = Math.max(0, Math.min(1,(now-s.jumpAt)/420));
      const start = layout.project(r, s.place, s.fraction);
      const from = layout.fit(start, s.sticker.width, s.sticker.height);
      const startW = Math.min(w,from.w);
      const startH = startW * h/w;
      const jump = Math.sin(t*Math.PI);
      w = startW + (w-startW)*t;
      h = startH + (h-startH)*t;
      x = from.x*(1-t) + x*t;
      y = Math.max(r.y, from.y*(1-t) + y*t - jump*(r.h-h)*.47);
      if (t === 1) s.jumpAt = null;
    }
    ctx.drawImage(s.sticker,x,y,w,h);
  }
  // Recreate the original find spot, with no UI or dimming. Keep the same
  // scale on tiny photos where the minimum touch target had enlarged the art.
  function compose(canvas, s, caption) {
    if (!canvas || !s || !s.place) return null;
    const { photo, sticker, place } = s;
    const scale = Math.min(1, 1440 / Math.max(photo.width, photo.height));
    const w = Math.round(photo.width * scale), h = Math.round(photo.height * scale);
    const font = Math.max(12,Math.round(w/30));
    canvas.width = w;
    canvas.height = h + (caption ? font * 3 : 0);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(photo,0,0,w,h);
    const box = layout.project({x:0,y:0,w,h}, place, s.fraction);
    const art = layout.fit(box,sticker.width,sticker.height);
    ctx.drawImage(sticker,art.x,art.y,art.w,art.h);
    if (caption) {
      ctx.fillStyle="#fffdf4";
      ctx.fillRect(0,h,w,font*3);
      ctx.font="bold "+font+"px sans-serif";
      ctx.textAlign="center";
      ctx.textBaseline="middle";
      ctx.fillStyle="#201f25";
      ctx.fillText(caption,w/2,h+font*1.5,w*0.94);
    }
    return canvas;
  }
  const api = {create,pause,draw,reveal,select,compose,enablePaper,finishPaper};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.BaosScene = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
