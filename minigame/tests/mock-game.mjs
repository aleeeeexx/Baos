import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { fileURLToPath } from "node:url";

import assert from "node:assert/strict";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIGAME = path.resolve(__dirname, "..");
function makeCtx(canvas) {
  const noop = () => {};
  const ctx = {
    canvas,
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "", globalAlpha: 1,
    save: noop, restore: noop, beginPath: noop, closePath: noop, clip: noop, rect: noop,
    moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, arcTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop, fill: noop, stroke: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop, drawImage: noop, setTransform: noop, translate: noop,
    scale: noop, rotate: noop, setLineDash: noop, fillText: noop, strokeText: noop,
    measureText: (t) => ({ width: String(t).length * 12 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  };
  return ctx;
}

export function bootGame(nowRef = { t: Date.now() }, options = {}, wxOverrides = {}) {
  const store = new Map([["baos_privacy_ok_v2", "1"]]);
  const handlers = { start: [], end: [] };
  const main = { width: 375, height: 667 };
  main.getContext = () => makeCtx(main);
  let created = 0;
  const wx = {
    createCanvas: () => {
      created++;
      if (created === 1) return main;
      const c = { width: 0, height: 0 };
      c.getContext = () => makeCtx(c);
      return c;
    },
    // No embedded art in this mock unless the test supplies it explicitly.
    createImage: () => ({ set src(v) { if (v.startsWith("data:")) this.onerror?.(); }, get src() { return ""; } }),
    onHide: cb => { wx.hide = cb; },
    onShow: cb => { wx.show = cb; },
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2 }),
    onTouchStart: (cb) => handlers.start.push(cb),
    onTouchMove: () => {},
    onTouchEnd: (cb) => handlers.end.push(cb),
    getStorageSync: (k) => (store.has(k) ? store.get(k) : ""),
    setStorageSync: (k, v) => store.set(k, String(v)),
    removeStorageSync: (k) => store.delete(k),
  };
  Object.assign(wx, wxOverrides);
  const sandbox = {
    wx,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Intl,
    __BAOS_OPTIONS__: { now: () => nowRef.t, ...options },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const files = new Map();
  const load = (file) => {
    file = path.resolve(file);
    if (!fs.existsSync(file) && fs.existsSync(file + ".js")) file += ".js";
    if (files.has(file)) return files.get(file).exports;
    const module = { exports: {} };
    files.set(file, module);
    const src = fs.readFileSync(file, "utf8");
    const fn = vm.runInContext("(function (require, module, exports) {\n" + src + "\n})", sandbox, { filename: file });
    fn((req) => load(path.resolve(path.dirname(file), req)), module, module.exports);
    return module.exports;
  };
  load(path.join(MINIGAME, "game.js"));
  const g = sandbox.__BAOS_GAME__;
  const tap = (id) => {
    const b = g.overlayButtons.find((x) => x.id === id) || g.buttons.find((x) => x.id === id);
    assert.ok(b, "找不到按钮 " + id + "，当前页面 " + g.screen.id);
    const x = (b.x + b.w / 2) * g.scale;
    const y = (b.y + b.h / 2) * g.scale;
    handlers.start.forEach((cb) => cb({ touches: [{ clientX: x, clientY: y }] }));
    handlers.end.forEach((cb) => cb({ changedTouches: [{ clientX: x, clientY: y }], touches: [] }));
  };
  return { g, tap, store, wx };
}
