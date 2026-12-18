// Both renderers supply logical pixels. "area" already excludes the header,
// system controls and footer; a crop or letterbox must never become a target.
(function (root) {
  "use strict";
  function fit(area, width, height) {
    if (![area.w, area.h, width, height].every(n => Number.isFinite(n) && n > 0)) return null;
    const scale = Math.min(area.w / width, area.h / height);
    const w = width * scale, h = height * scale;
    return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  const edges = [[0,0],[0.5,0],[1,0],[1,0.5],[1,1],[0.5,1],[0,1],[0,0.5]];
  function choose(photo, random = Math.random, blocked = [], preferred = null) {
    if (!photo || Math.min(photo.w, photo.h) < 48) return null;
    const size = Math.max(48, Math.min(photo.w, photo.h) * 0.26);
    const at = ([u, v]) => {
      const box = {
        x: photo.x + u * (photo.w - size),
        y: photo.y + v * (photo.h - size),
        w: size, h: size
      };
      if (blocked.some(rect => overlaps(rect, box))) return null;
      return { box, u, v };
    };
    // On resize keep the selected point or move towards the centre.
    if (preferred) {
      for (const weight of [1, 0.75, 0.5, 0.25, 0]) {
        const place = at([preferred.u * weight + (1 - weight) / 2, preferred.v * weight + (1 - weight) / 2]);
        if (place) return place;
      }
    }
    const options = edges.map(at).filter(Boolean);
    if (!options.length) return at([0.5, 0.5]);
    return options[Math.floor(random() * options.length)];
  }

  // Contact points in the padded sticker, not in its square touch target.
  // surfaceY is measured inside the detected object, from its top edge.
  const profiles = {
    "niu-ma": { kind: "keyboard", x: .52, y: .95, surfaceY: .50, scale: .46 },
    "diaohuan-hou": { kind: "strap", x: .75, y: .28, surfaceY: .84, scale: 2.8 },
    "shafa-tudou-mao": { kind: "sofa", x: .52, y: .95, surfaceY: .68, scale: .38 },
  };

  // Pick once, in displayed photo pixels. Reject a bad contact instead of
  // clamping it away from the object. A valid runner-up can still be used.
  function locate(photo, sticker, id, anchors, enabled, blocked = []) {
    const profile = profiles[id];
    if (!photo || !profile || !Array.isArray(enabled) || !enabled.includes(profile.kind) ||
        !Array.isArray(anchors)) return null;
    const short = Math.min(photo.w, photo.h);
    let best = null, score = -1;
    for (const a of anchors) {
      if (!a || a.kind !== profile.kind || !Number.isFinite(a.confidence) ||
          a.confidence < .7 || a.confidence > 1 || a.confidence <= score ||
          !Array.isArray(a.box) || a.box.length !== 4) continue;
      const [left, top, right, bottom] = a.box;
      if (![left, top, right, bottom].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) continue;
      const width = (right-left)*photo.w, height = (bottom-top)*photo.h;
      if (width < 16 || height < Math.max(10, short*.04)) continue;
      const size = Math.min(short*.30, width*profile.scale);
      if (size < 48) continue;
      const art = fit({ x:0, y:0, w:size, h:size }, sticker.width, sticker.height);
      if (!art) continue;
      const x = photo.x + left*photo.w + width/2 - art.x - profile.x*art.w;
      const y = photo.y + top*photo.h + height*profile.surfaceY - art.y - profile.y*art.h;
      const box = { x, y, w:size, h:size };
      if (x < photo.x || y < photo.y || x+size > photo.x+photo.w || y+size > photo.y+photo.h ||
          blocked.some(rect => overlaps(rect,box))) continue;
      best = { kind: profile.kind, box, fraction: size/short,
        u: (x-photo.x)/(photo.w-size), v: (y-photo.y)/(photo.h-size) };
      score = a.confidence;
    }
    return best;
  }

  // u/v are normalized over available travel, after subtracting the sticker.
  function project(photo, place, fraction) {
    const size = Math.min(photo.w, photo.h)*fraction;
    return { x:photo.x+(photo.w-size)*place.u, y:photo.y+(photo.h-size)*place.v, w:size, h:size };
  }

  // Existing album masks share the original framing. Use their alpha only.
  // Build one transparent surface per encounter, not one bitmap per animation frame.
  function sticker(canvas, art, mask) {
    if (!canvas || !art || !mask || !art.width || !mask.width || !art.height || !mask.height) return null;
    try {
      const w = mask.width, h = mask.height, pad = 6;
      canvas.width = w + 2 * pad;
      canvas.height = h + 2 * pad;
      const ctx = canvas.getContext("2d");
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < 12; i++) {
        const a = Math.PI * i / 6;
        ctx.drawImage(mask, pad + Math.cos(a) * pad, pad + Math.sin(a) * pad, w, h);
      }
      ctx.globalCompositeOperation = "source-in";
      if (ctx.globalCompositeOperation !== "source-in") return null;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "source-atop";
      if (ctx.globalCompositeOperation !== "source-atop") return null;
      ctx.drawImage(art, pad, pad, w, h);
      ctx.globalCompositeOperation = "source-over";
      return canvas;
    } catch (_) {
      return null;
    }
  }

  const api = { fit, choose, locate, project, overlaps, sticker };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.BaosPhoto = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
