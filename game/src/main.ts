import {
  SERIES_ORDER,
  getCreature,
  creaturesBySeries,
  type Creature,
  type Series,
} from "./data/creatures";
import { sceneDisplayLabel } from "./data/attributes";
import { unlock } from "./pop/sound";
import { recognizePhoto } from "./logic/scan";
import { spawnCreature, catchZoneRatio, isNoMatch, type Encounter } from "./logic/spawn";
import {
  remainingScans,
  consumeScan,
  grantAdScan,
  canRetry,
  consumeRetry,
  loadDaily,
  DAILY_LIMITS,
} from "./logic/daily";
import { addCatch, loadAlbum, progressText, type OwnedEntry } from "./logic/album";
import { creatureSrc } from "./ui/creatureView";
import "../../minigame/src/niuMaLasso.js";
import { loadScene, playScene, previewPhoto, type PhotoScene } from "./photoScene";

type Screen =
  | { id: "home" }
  | { id: "scan" }
  | { id: "recognizing"; controller: AbortController }
  | { id: "unknown"; clearPhoto?: boolean }
  | { id: "error"; message: string }
  | { id: "encounter"; encounter: Encounter }
  | { id: "catch"; encounter: Encounter }
  | { id: "success"; encounter: Encounter; entry: OwnedEntry; isNew: boolean }
  | { id: "flee"; encounter: Encounter }
  | { id: "album"; series: Series }
  | { id: "detail"; creatureId: string };

const PRIVACY_KEY = "baos_privacy_ok_v2";
const root = document.getElementById("screen")!;

let screen: Screen = { id: "home" };
let albumSeries: Series = "地铁";

// The photo is ephemeral, never part of an Encounter or an album record.
let photoUrl = "";
let scene: PhotoScene | null = null;
let stopSearch: (() => void) | undefined;
function go(next: Screen) {
  if (screen.id === "recognizing") screen.controller.abort();
  stopSearch?.();
  stopSearch = undefined;
  if (photoUrl && !["recognizing", "encounter", "catch", "success", "flee"].includes(next.id)) {
    scene = null;
    URL.revokeObjectURL(photoUrl);
    photoUrl = "";
  }
  screen = next;
  render();
}

function el(html: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

function raritySpan(r: string) {
  return '<span class="rarity ' + r + '">' + r + "</span>";
}

function artBlock(c: Creature) {
  return `<img class="creature-art" src="${creatureSrc(c)}" alt="${c.name}" />`;
}

function showNote(title: string, message: string, creature?: Creature) {
  const dialog = el(`<dialog class="modal">
    <h2></h2>
    ${creature ? artBlock(creature) : ""}
    <p class="muted"></p>
    <form method="dialog"><button class="btn">知道了</button></form>
  </dialog>`) as HTMLDialogElement;
  dialog.querySelector("h2")!.textContent = title;
  dialog.querySelector("p")!.textContent = message;
  root.appendChild(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}

function renderPrivacyIfNeeded(): boolean {
  if (localStorage.getItem(PRIVACY_KEY) === "1") return false;
  const backdrop = el(`<div class="modal-backdrop"><div class="modal">
    <h2>隐私说明</h2>
    <p class="muted" style="margin:10px 0 16px;line-height:1.6">
      照片和本次游戏最近遇见的最多 5 个宝贝编号会上传给 AI 选角，不分析人脸。本地识别后端只在内存中处理照片，本机临时展示本轮照片。
      只有主动选择保存或分享合影时，合影才会保存或分享。
    </p>
    <button class="btn" id="privacy-ok">同意并继续</button>
  </div></div>`);
  root.appendChild(backdrop);
  backdrop.querySelector("#privacy-ok")!.addEventListener("click", () => {
    localStorage.setItem(PRIVACY_KEY, "1");
    backdrop.remove();
  });
  return true;
}

function renderHome() {
  const left = remainingScans();
  const scanLabel = left > 0 ? "扫 描" : "看视频 +1 次（模拟）";
  root.innerHTML = "";
  const node = el(`<div class="home">
    <h1><img class="logo" src="/doodle/logo.jpg" alt="宝的梦" /></h1>
    <p class="subtitle">扫描身边环境，捕捉原创梗怪</p>
    <div class="hero">
      ${artBlock(getCreature("dianche-zhi-lang")!)}
    </div>
    <div class="stat">今日剩余扫描 <strong>${left}</strong> / ${DAILY_LIMITS.FREE_SCANS} 次</div>
    <button class="btn" id="btn-scan">${scanLabel}</button>
    <div class="row">
      <button class="btn secondary" id="btn-album">百宝册 <small>${progressText()}</small></button>
      <button class="btn pink" id="btn-limited">本周限定</button>
    </div>
  </div>`);
  root.appendChild(node);
  node.querySelector("#btn-scan")!.addEventListener("click", () => {
    if (remainingScans() <= 0) {
      const r = grantAdScan();
      render();
      showNote("今日扫描", r.ok ? "已模拟观看激励视频，+1 次扫描" : r.reason ?? "暂时无法增加扫描次数");
      return;
    }
    go({ id: "scan" });
  });
  node.querySelector("#btn-album")!.addEventListener("click", () => {
    go({ id: "album", series: albumSeries });
  });
  node.querySelector("#btn-limited")!.addEventListener("click", () => {
    const c = getCreature("shengdan-niuma")!;
    showNote("本周限定", `${c.name} · ${c.rarity}\n仅供预览，暂时无法通过扫描获得。`, c);
  });
  renderPrivacyIfNeeded();
}

function renderScan() {
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar">
      <button class="back" id="back">← 返回</button>
      <span class="chip">拍照识别</span>
    </div>
    <h2>扫描</h2>
    <p class="muted">拍下身边的环境，看看附近藏着哪只宝贝。</p>
    <div class="scan-actions" style="margin-top:12px">
      <div class="scan-frame" aria-hidden="true"><img src="/doodle/camera.jpg" alt="" /></div>
      <button class="btn" id="btn-camera">拍照</button>
      <button class="btn secondary" id="btn-album">从相册选一张</button>
      <input type="file" accept="image/*" capture="environment" id="file-camera" hidden />
      <input type="file" accept="image/*" id="file-album" hidden />
      <p class="muted" style="text-align:center">今日剩余扫描 ${remainingScans()} 次 · 照片用于识别和本轮展示</p>
    </div>
  </div>`);
  root.appendChild(node);
  node.querySelector("#back")!.addEventListener("click", () => go({ id: "home" }));
  const cam = node.querySelector("#file-camera") as HTMLInputElement;
  const alb = node.querySelector("#file-album") as HTMLInputElement;
  node.querySelector("#btn-camera")!.addEventListener("click", () => cam.click());
  node.querySelector("#btn-album")!.addEventListener("click", () => alb.click());
  const onPick = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file || !node.isConnected || screen.id !== "scan") return;
    startRecognize(file);
  };
  node.addEventListener("click", unlock, {once:true});
  cam.addEventListener("change", () => onPick(cam));
  alb.addEventListener("change", () => onPick(alb));
}

function startRecognize(photo: Blob) {
  if (remainingScans() <= 0) {
    go({ id: "home" });
    showNote("今日扫描", "今日扫描次数不足");
    return;
  }
  // 只在遇见宝贝或画面无法判断时扣次。
  photoUrl = URL.createObjectURL(photo);
  const request = { id: "recognizing", controller: new AbortController() } as const;
  go(request);
  void runRecognize(photo, request);
}

let recentIds: string[] = [];

async function runRecognize(photo: Blob, request: Extract<Screen, { id: "recognizing" }>) {
  const outcome = await recognizePhoto(photo, request.controller.signal, recentIds);
  if (screen !== request) return;
  if (!outcome.ok) {
    go({ id: "error", message: outcome.message });
    return;
  }
  const result = outcome.result;
  if (isNoMatch(result)) {
    const clearPhoto = result.environment !== "无法判断";
    if (!clearPhoto) consumeScan();
    go({ id: "unknown", clearPhoto });
    return;
  }
  const encounter = spawnCreature(result);
  if (!encounter) {
    go({ id: "error", message: "选角结果异常，请重试" });
    return;
  }
  consumeScan();
  recentIds = [encounter.creature.id, ...recentIds].slice(0, 5);
  go({ id: "encounter", encounter });
  const current = screen;
  const ready = await loadScene(photoUrl, encounter.creature.id, encounter.anchors);
  if (screen !== current) return;
  scene = ready;
  if (scene) renderSearch(encounter, scene);
  else renderEncounter(encounter, true);
}

function renderRecognizing() {
  if (screen.id !== "recognizing") return;
  const panel = el(`<div class="hero">
    <button class="back" id="cancel-scan">← 返回</button>
    <div class="photo-scan"><img alt="本次照片" /></div>
    <h2>识别中…</h2>
    <p class="muted">附近好像有什么东西……</p>
  </div>`);
  panel.querySelector("img")!.src = photoUrl;
  panel.querySelector("button")!.onclick = () => go({ id: "scan" });
  root.replaceChildren(panel);
}

function renderError(message: string) {
  root.innerHTML = "";
  const node = el(`<div class="hero">
    <img class="spot" src="/doodle/fangdai-long.jpg" alt="" />
    <h2>识别失败</h2>
    <p class="muted" style="text-align:center;line-height:1.6"><span></span>，请重试。<br/>本次不扣扫描次数。</p>
    <button class="btn" id="retry">重新拍一张</button>
    <button class="btn secondary" id="home">回首页</button>
  </div>`);
  node.querySelector("p span")!.textContent = message;
  root.appendChild(node);
  node.querySelector("#retry")!.addEventListener("click", () => go({ id: "scan" }));
  node.querySelector("#home")!.addEventListener("click", () => go({ id: "home" }));
}

function renderUnknown(clearPhoto = false) {
  root.innerHTML = "";
  const node = el(`<div class="hero">
    <img class="spot" src="/doodle/lukou-ge.jpg" alt="" />
    <h2>这次没找到宝贝</h2>
    <p class="muted" style="text-align:center;line-height:1.6">${clearPhoto
      ? "认出了环境，但没有匹配的宝贝。本次不扣扫描次数。"
      : "画面看不清，本次已用 1 次扫描。换个角度，试试拍下更多环境细节。"}</p>
    <button class="btn" id="retry">重新拍一张</button>
    <button class="btn secondary" id="home">回首页</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#retry")!.addEventListener("click", () => go({ id: "scan" }));
  node.querySelector("#home")!.addEventListener("click", () => go({ id: "home" }));
}

function renderSearch(encounter: Encounter, active: PhotoScene) {
  const panel = el(`<div class="hero">
    <button class="back">← 返回</button>
    <canvas class="search-photo" id="catch" tabindex="0" role="button" aria-label="找到宝贝，点一下"></canvas>
    <h2>找到它，点一下！</h2>
    <p class="muted">仔细看看照片里藏着谁</p>
  </div>`);
  if (active.paper) {
    panel.classList.add("paper-search");
    panel.querySelector("canvas")!.setAttribute("aria-label","点一下照片里的裂口");
    panel.querySelector("h2")!.textContent = "咦？什么东西在动？";
    panel.querySelector("p")!.textContent = "点一下裂口，或者等它自己钻出来";
  }
  panel.querySelector("button")!.onclick = () => go({ id: "scan" });
  root.replaceChildren(panel);
  stopSearch = playScene(panel, active, () => {
    BaosScene.select(active, performance.now());
    go({ id: "catch", encounter });
  }, () => {
    stopSearch?.();
    scene = null;
    renderEncounter(encounter, true);
  });
}

function renderEncounter(encounter: Encounter, fallback = false) {
  if (!fallback) {
    const heading = root.querySelector("h2");
    if (heading) heading.textContent = "发现宝贝了！";
    return;
  }
  const c = encounter.creature;
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar"><span class="chip">出没：${sceneDisplayLabel(encounter.scene)}</span>${raritySpan(c.rarity)}</div>
    <div class="hero">
      ${artBlock(c)}
      <h2>${c.name}</h2>
      <p class="flavor">「${c.flavorText}」</p>
    </div>
    <button class="btn" id="catch">开始捕捉</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#catch")!.addEventListener("click", () => go({ id: "catch", encounter }));
}

type CatchResult = Extract<Screen, { id: "success" | "flee" }>;

function showCatchResult(result: CatchResult) {
  const scene = (globalThis as typeof globalThis & {
    BaosLasso?: {
      width: number; height: number; duration: number;
      draw(ctx: CanvasRenderingContext2D, ms: number, hit: boolean): void;
    };
  }).BaosLasso;
  if (result.encounter.creature.id !== "niu-ma" || !scene || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    go(result);
    return;
  }
  const panel = el(`<div class="hero">
    <h2>牛马下班大作战</h2>
    <canvas style="width:100%;border:2px solid;border-radius:10px" aria-label="牛仔 +1 抛出套索"></canvas>
    <button class="btn ghost">跳过动画</button>
  </div>`);
  const canvas = panel.querySelector("canvas")!;
  canvas.width = scene.width * 2;
  canvas.height = scene.height * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return go(result);
  ctx.scale(2, 2);
  root.replaceChildren(panel);
  root.scrollTop = 0;
  const start = performance.now();
  const finish = () => { if (panel.isConnected) go(result); };
  panel.querySelector("button")!.onclick = finish;
  const animate = (now: number) => {
    if (!panel.isConnected) return;
    if (now - start >= scene.duration) return finish();
    try {
      scene.draw(ctx, now - start, result.id === "success");
      requestAnimationFrame(animate);
    } catch {
      finish();
    }
  };
  animate(start);
}

function renderCatch(encounter: Encounter) {
  const c = encounter.creature;
  const ratio = catchZoneRatio(c.rarity);
  const zoneStart = (1 - ratio) / 2;
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar">
      <span>${c.name} ${raritySpan(c.rarity)}</span>
    </div>
    <div class="hero" style="min-height:180px">
      <img class="creature-art" src="${creatureSrc(c)}" alt="${c.name}" />
      <p class="muted">点屏幕停下指针</p>
    </div>
    <div class="timing-wrap">
      <div class="timing-bar" id="bar">
        <div class="timing-zone" id="zone"></div>
        <div class="timing-pointer" id="ptr"></div>
      </div>
      <p class="catch-hint">成功区域 ${Math.round(ratio * 100)}% · 点任意处停止</p>
    </div>
    <button class="btn" id="stop">停下！</button>
  </div>`);
  root.appendChild(node);
  let entering = false;
  if (scene) {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 520;
    canvas.className = "creature-art";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      node.querySelector("img")!.replaceWith(canvas);
      const active = scene;
      const paper = !!active.paper;
      if (paper) {
        entering = active.jumpAt !== null;
        node.classList.add("paper-catch");
        node.classList.toggle("entering",entering);
        canvas.className = "search-photo";
        const skip = el('<button class="back skip-pop">跳过动画</button>');
        skip.onclick = () => BaosScene.finishPaper(active);
        node.querySelector(".topbar")!.appendChild(skip);
        node.querySelector(".hero p")!.textContent = "「都下班了，怎么还能碰到我？」";
        const pause = () => { if(document.hidden) BaosScene.pause(active,performance.now()); };
        document.addEventListener("visibilitychange",pause);
        stopSearch = () => document.removeEventListener("visibilitychange",pause);
      }
      const draw = (now: number) => {
        if (!canvas.isConnected || scene !== active) return;
        if (document.hidden) { requestAnimationFrame(draw); return; }
        if (paper) {
          const w = Math.round(canvas.clientWidth * (devicePixelRatio||1));
          const h = Math.round(canvas.clientHeight * (devicePixelRatio||1));
          if (w && h && (canvas.width!==w || canvas.height!==h)) {canvas.width=w;canvas.height=h;}
        }
        ctx.clearRect(0,0,canvas.width,canvas.height);
        BaosScene.reveal(ctx,active,{x:0,y:0,w:canvas.width,h:canvas.height},now);
        if (entering && active.jumpAt === null) {
          entering = false;
          node.classList.remove("entering");
        }
        if (active.jumpAt !== null || (paper && !active.paper?.reduced)) requestAnimationFrame(draw);
      };
      draw(performance.now());
    }
  }
  const zone = node.querySelector("#zone") as HTMLElement;
  const ptr = node.querySelector("#ptr") as HTMLElement;
  zone.style.left = zoneStart * 100 + "%";
  zone.style.width = ratio * 100 + "%";

  let pos = 0;
  let dir = 1;
  const speed = 0.55 + (1 - ratio) * 0.35; // 越稀有略快
  let stopped = false;
  let last = performance.now();
  let startAt = last + (scene ? (scene.jumpAt !== null ? 420 : 260) : 0);
  let armed = false;

  const tick = (now: number) => {
    if (stopped || !node.isConnected) return;
    if (entering) startAt = now+210;
    if (now < startAt) { last = now; requestAnimationFrame(tick); return; }
    if (pos > 0) armed = true;
    const dt = Math.min(32, now - last) / 1000;
    last = now;
    pos += dir * speed * dt;
    if (pos >= 1) {
      pos = 1;
      dir = -1;
    } else if (pos <= 0) {
      pos = 0;
      dir = 1;
    }
    ptr.style.left = pos * 100 + "%";
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const stop = () => {
    if (stopped || !armed || entering) return;
    stopped = true;
    const hit = pos >= zoneStart && pos <= zoneStart + ratio;
    if (hit) {
      const before = loadAlbum()[c.id];
      const isNew = !before;
      const entry = addCatch(c.id, encounter.scene);
      showCatchResult({ id: "success", encounter, entry, isNew });
    } else {
      showCatchResult({ id: "flee", encounter });
    }
  };
  node.querySelector("#stop")!.addEventListener("click", e => {
    if ((e as MouseEvent).detail === 0) stop();
  });
  node.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    stop();
  });
}

function renderSuccess(encounter: Encounter, entry: OwnedEntry, isNew: boolean) {
  const c = encounter.creature;
  root.innerHTML = "";
  const node = el(`<div>
    <div class="title" style="font-size:22px">收录成功</div>
    <div class="hero">
      ${artBlock(c)}
      <h2>${c.name} ${raritySpan(c.rarity)}</h2>
      <p class="chip">${isNew ? "NEW" : "重复 ×" + entry.count}</p>
      <p class="flavor">「${c.flavorText}」</p>
      <p class="muted">${c.no} · ${c.series} · ${sceneDisplayLabel(encounter.scene)}</p>
    </div>
    <div class="row">
      <button class="btn secondary" id="share">晒一下</button>
      ${scene ? '<button class="btn pink" id="memo">查看合影</button>' : ""}
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn secondary" id="again">再扫一次</button>
      <button class="btn" id="album">去百宝册</button>
    </div>
    <button class="btn ghost" id="home" style="margin-top:8px">回首页</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#share")!.addEventListener("click", () => {
    showNote("晒一下", `我在${sceneDisplayLabel(encounter.scene)}抓到了 ${c.rarity} ${c.name}！\n浏览器版仅供预览。`, c);
  });
  node.querySelector("#memo")?.addEventListener("click", () => {
    if (scene) previewPhoto(scene, c.flavorText);
  });
  node.querySelector("#again")!.addEventListener("click", () => go({ id: "scan" }));
  node.querySelector("#album")!.addEventListener("click", () =>
    go({ id: "album", series: c.series }),
  );
  node.querySelector("#home")!.addEventListener("click", () => go({ id: "home" }));
}

function renderFlee(encounter: Encounter) {
  const c = encounter.creature;
  const retry = canRetry();
  root.innerHTML = "";
  const node = el(`<div class="hero">
    <h2>它跑掉了</h2>
    <img class="creature-art" style="opacity:.55" src="${creatureSrc(c)}" alt="" />
    <p class="muted">${c.name} 溜走了</p>
    <button class="btn" id="retry" ${retry.ok ? "" : "disabled"}>
      ${retry.kind === "free" ? "再试一次（今日免费）" : retry.kind === "ad" ? "看视频再试（模拟）" : "今日再试已用完"}
    </button>
    <button class="btn secondary" id="home">返回首页</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#retry")!.addEventListener("click", () => {
    const r = canRetry();
    if (!r.ok || r.kind === "none") return;
    consumeRetry(r.kind);
    go({ id: "catch", encounter });
  });
  node.querySelector("#home")!.addEventListener("click", () => go({ id: "home" }));
}

function renderAlbum(series: Series) {
  albumSeries = series;
  const album = loadAlbum();
  const list = creaturesBySeries(series);
  const ownedInSeries = list.filter((c) => album[c.id]).length;
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar">
      <button class="back" id="back">← 首页</button>
      <strong>百宝册 ${progressText()}</strong>
    </div>
    <p class="muted">点开已收录的宝贝，看看第一次相遇的地方。</p>
    <div class="album-tabs" id="tabs"></div>
    <p class="stat" style="margin:8px 0">${series} ${ownedInSeries} / ${list.length}</p>
    <div class="album-grid" id="grid"></div>
  </div>`);
  root.appendChild(node);
  node.querySelector("#back")!.addEventListener("click", () => go({ id: "home" }));
  const tabs = node.querySelector("#tabs")!;
  for (const s of SERIES_ORDER) {
    const b = document.createElement("button");
    b.textContent = s;
    if (s === series) b.classList.add("active");
    b.addEventListener("click", () => go({ id: "album", series: s }));
    tabs.appendChild(b);
  }
  const grid = node.querySelector("#grid")!;
  for (const c of list) {
    const owned = album[c.id];
    const cell = document.createElement("button");
    cell.disabled = !owned;
    cell.className = "album-cell" + (owned ? "" : " locked");
    if (owned) {
      cell.innerHTML =
        '<img src="' +
        creatureSrc(c) +
        '" alt="' +
        c.name +
        '" /><div class="name">' +
        c.name +
        (owned.count > 1 ? " ×" + owned.count : "") +
        "</div>";
      cell.addEventListener("click", () => go({ id: "detail", creatureId: c.id }));
    } else {
      cell.innerHTML =
        `<img src="/doodle/locked/${c.id}.png" alt="未收录的宝贝剪影" />` +
        '<div class="muted" style="font-size:10px">据说在' +
        c.scenes.map((sc) => sceneDisplayLabel(sc)).join("/") +
        "出没</div>";
    }
    grid.appendChild(cell);
  }
}

function renderDetail(creatureId: string) {
  const c = getCreature(creatureId);
  const entry = loadAlbum()[creatureId];
  if (!c || !entry) {
    go({ id: "album", series: albumSeries });
    return;
  }
  const date = new Date(entry.firstCaughtAt).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
  });
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar">
      <button class="back" id="back">← 百宝册</button>
      <span>${c.no}</span>
    </div>
    <div class="hero">
      ${artBlock(c)}
      <h2>${c.name} ${raritySpan(c.rarity)}</h2>
      <p class="muted">${c.series} · 拥有 ×${entry.count}</p>
      <p class="flavor">「${c.flavorText}」</p>
      <p class="muted">首次：${date}<br/>场景：${sceneDisplayLabel(entry.firstCaughtScene)}</p>
    </div>
    <button class="btn secondary" id="share">晒一下</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#back")!.addEventListener("click", () =>
    go({ id: "album", series: c.series }),
  );
  node.querySelector("#share")!.addEventListener("click", () => {
    showNote("晒一下", `${c.name} · ${c.rarity}\n浏览器版仅供预览。`, c);
  });
}

function render() {
  root.scrollTop = 0;
  root.dataset.page = screen.id;
  switch (screen.id) {
    case "home":
      renderHome();
      break;
    case "scan":
      renderScan();
      break;
    case "recognizing":
      renderRecognizing();
      break;
    case "unknown":
      renderUnknown(screen.clearPhoto);
      break;
    case "error":
      renderError(screen.message);
      break;
    case "encounter":
      renderEncounter(screen.encounter);
      break;
    case "catch":
      renderCatch(screen.encounter);
      break;
    case "success":
      renderSuccess(screen.encounter, screen.entry, screen.isNew);
      break;
    case "flee":
      renderFlee(screen.encounter);
      break;
    case "album":
      renderAlbum(screen.series);
      break;
    case "detail":
      renderDetail(screen.creatureId);
      break;
  }
}

// boot
void loadDaily();
render();

// 便于自动化截图：暴露简单钩子
(window as unknown as { __baos: { go: typeof go; remainingScans: typeof remainingScans } }).__baos = {
  go,
  remainingScans,
};
