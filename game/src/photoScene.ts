import type { PhotoAnchor } from "./logic/spawn";
import "../../minigame/src/photoLayout.js";
import "./pop/motion";
import "../../minigame/src/photoScene.js";
import { sound } from "./pop/sound";

type Box = { x: number; y: number; w: number; h: number };
type Scene = {
  photo: HTMLImageElement | HTMLCanvasElement; sticker: HTMLCanvasElement;
  paper?: { ready: boolean; reduced: boolean } | null;
  selected: boolean; jumpAt: number | null; place: { box: Box; u: number; v: number };
};
declare global {
  var BaosPhoto: { sticker(canvas: HTMLCanvasElement, art: HTMLImageElement, mask: HTMLImageElement): HTMLCanvasElement | null };
  var BaosScene: {
    create(photo: HTMLImageElement | HTMLCanvasElement, sticker: HTMLCanvasElement | null, random: () => number, id: string, reduced: boolean, anchors?: PhotoAnchor[], enabled?: string[]): Scene | null;
    compose(canvas: HTMLCanvasElement, scene: Scene, caption: string): HTMLCanvasElement | null;
    enablePaper(scene: Scene | null, reduced: boolean, cue: (name: "rip"|"spring"|"land") => void): Scene | null;
    finishPaper(scene: Scene): void;
    select(scene: Scene, now: number): void;
    pause(scene: Scene, now: number): void;
    draw(ctx: CanvasRenderingContext2D, scene: Scene, area: Box, now: number, active: boolean): Box[] | null;
    reveal(ctx: CanvasRenderingContext2D, scene: Scene, area: Box, now: number): void;
  };
}

async function image(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

export async function loadScene(url: string, id: string, anchors?: PhotoAnchor[]) {
  try {
    const [photo, art, mask] = await Promise.all([
      image(url), image("/doodle/"+id+".jpg"), image("/doodle/locked/"+id+".png"),
    ]);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const round = BaosScene.create(photo, BaosPhoto.sticker(document.createElement("canvas"), art, mask),
      Math.random, id, reduced, anchors);
    return BaosScene.enablePaper(round, reduced, name => {
      sound(name);
      if (name === "land") navigator.vibrate?.(18);
    });
  } catch { return null; }
}

export type PhotoScene = Scene;
export function playScene(panel: HTMLElement, scene: Scene, select: () => void, fallback: () => void) {
  const canvas = panel.querySelector("canvas")!;
  const ctx = canvas.getContext("2d");
  if (!ctx) { fallback(); return () => {}; }
  let frame = 0;
  let targets: Box[] = [];
  let pointer: number | null = null;
  function draw() {
    if (!panel.isConnected || scene.selected || document.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
      ctx!.setTransform(dpr,0,0,dpr,0,0);
    }
    ctx!.clearRect(0,0,w,h);
    targets = BaosScene.draw(ctx!,scene,{x:0,y:0,w,h},performance.now(),true) || [];
    if (!targets.length) { fallback(); return; }
    if (!scene.paper && panel.classList.contains("paper-search")) {
      panel.classList.remove("paper-search");
      canvas.setAttribute("aria-label","找到宝贝，点一下");
      panel.querySelector("h2")!.textContent="找到它，点一下！";
      panel.querySelector("p")!.textContent="仔细看看照片里藏着谁";
    }
    if (scene.paper?.ready) { select(); return; }
    frame = requestAnimationFrame(draw);
  }
  function visibility() {
    cancelAnimationFrame(frame);
    pointer = null;
    BaosScene.pause(scene,performance.now());
    if (!document.hidden) draw();
  }
  function hit(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX-rect.left, y = e.clientY-rect.top;
    return targets.some(b=>x>=b.x && x<=b.x+b.w && y>=b.y && y<=b.y+b.h);
  }
  canvas.onpointerdown = e => { pointer = e.isPrimary && hit(e) ? e.pointerId : null; };
  canvas.onpointercancel = () => { pointer = null; };
  canvas.onpointerup = e => {
    if (!scene.selected && e.pointerId === pointer && hit(e)) select();
    pointer = null;
  };
  canvas.onkeydown = e => {
    if (!scene.selected && !e.repeat && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(); }
  };
  document.addEventListener("visibilitychange",visibility);
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange",visibility);
  };
}

export function previewPhoto(scene: PhotoScene, caption: string) {
  const modal = document.createElement("dialog");
  modal.className = "modal souvenir";
  modal.innerHTML = `<h2>这次的合影</h2>
    <img alt="合影预览" hidden />
    <p class="muted">合影会包含你拍到的周围环境</p>
    <label><input type="checkbox" /> 加一句梗文案</label>
    <p role="status"></p>
    <a class="btn" download="宝的梦-合影.png" hidden>保存图片</a>
    <button class="btn secondary" hidden>分享合影</button>
    <form method="dialog"><button class="btn ghost">返回结算</button></form>`;
  const img = modal.querySelector("img")!;
  const status = modal.querySelector('[role="status"]')!;
  const save = modal.querySelector("a")!;
  const share = modal.querySelector("button")!;
  const toggle = modal.querySelector("input")!;
  let version = 0;
  let url = "";
  function reset() {
    version++;
    if (url) URL.revokeObjectURL(url);
    url = "";
    img.removeAttribute("src");
    save.removeAttribute("href");
    share.onclick = null;
    img.hidden = save.hidden = share.hidden = true;
  }
  function update() {
    reset();
    const id = version;
    status.textContent = "正在生成合影…";
    const error = "合影生成失败，请返回重试";
    try {
      const canvas = BaosScene.compose(document.createElement("canvas"),scene,toggle.checked ? caption : "");
      if (!canvas) { status.textContent = error; return; }
      canvas.toBlob(blob => {
        if (!modal.open || id !== version) return;
        if (!blob) { status.textContent = error; return; }
        url = URL.createObjectURL(blob);
        img.src = save.href = url;
        img.hidden = save.hidden = false;
        status.textContent = "";
        if (!navigator.share || !navigator.canShare) return;
        const files = [new File([blob],save.download,{type:blob.type})];
        if (!navigator.canShare({files})) return;
        share.hidden = false;
        share.onclick = async () => {
          try { await navigator.share({files}); }
          catch (err) {
            if (id === version && (err as Error).name !== "AbortError") status.textContent = "分享失败，可以保存图片";
          }
        };
      });
    } catch { status.textContent = error; }
  }
  toggle.onchange = update;
  modal.onclose = () => { reset(); modal.remove(); };
  document.body.appendChild(modal);
  modal.showModal();
  update();
}
