import {
  CREATURES,
  SCENE_LABEL,
  SERIES_ORDER,
  getCreature,
  creaturesBySeries,
  type Creature,
  type Scene,
  type Series,
} from "./data/creatures";
import { recognizePhoto } from "./logic/scan";
import { spawnCreature, catchZoneRatio, type Encounter } from "./logic/spawn";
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

type Screen =
  | { id: "home" }
  | { id: "scan" }
  | { id: "recognizing"; mockScene: Scene; mockRider: boolean }
  | { id: "unknown" }
  | { id: "encounter"; encounter: Encounter }
  | { id: "catch"; encounter: Encounter }
  | { id: "success"; encounter: Encounter; entry: OwnedEntry; isNew: boolean }
  | { id: "flee"; encounter: Encounter }
  | { id: "album"; series: Series }
  | { id: "detail"; creatureId: string };

const PRIVACY_KEY = "baos_privacy_ok_v1";
const root = document.getElementById("screen")!;

let screen: Screen = { id: "home" };
let pendingEncounter: Encounter | null = null;
let albumSeries: Series = "地铁";

function go(next: Screen) {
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

function artBlock(c: Creature, big = true) {
  const src = creatureSrc(c);
  const cls = big ? "creature-art" : "";
  const badge = c.placeholder
    ? '<div class="placeholder-badge">占位美术 · 后续替换</div>'
    : "";
  return (
    '<img class="' +
    cls +
    '" src="' +
    src +
    '" alt="' +
    c.name +
    '" />' +
    badge
  );
}

function renderPrivacyIfNeeded(): boolean {
  if (localStorage.getItem(PRIVACY_KEY) === "1") return false;
  const backdrop = el(`<div class="modal-backdrop"><div class="modal">
    <h2>隐私说明</h2>
    <p class="muted" style="margin:10px 0 16px;line-height:1.6">
      「宝的梦」需要使用摄像头拍照，仅用于识别当前环境（地铁 / 办公室 / 家 / 马路）。
      识别完成后不会保存照片。开发阶段可用下方模拟场景代替真实拍照。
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
  const scanLabel =
    left > 0 ? "扫描" : "看视频 +1 次（占位）";
  root.innerHTML = "";
  const node = el(`<div>
    <div class="title">宝的梦</div>
    <p class="subtitle">扫描身边环境，捕捉原创梗怪</p>
    <div class="hero">
      <img class="creature-art" src="/creatures/dianche-zhi-lang.jpg" alt="主视觉占位" />
      <div class="placeholder-badge">丑萌 3D 占位风格 · 可替换</div>
    </div>
    <div class="stat">今日剩余扫描 <strong>${left}</strong> / ${DAILY_LIMITS.FREE_SCANS}+广告</div>
    <button class="btn" id="btn-scan">${scanLabel}</button>
    <div class="nav-grid" style="margin-top:10px">
      <button class="btn secondary" id="btn-album">百宝册（${progressText()}）</button>
      <button class="btn secondary" id="btn-limited">本周限定（占位）</button>
    </div>
    <p class="muted" style="text-align:center;margin-top:8px">识别 / 广告 / 云开发均为开发占位，未接通真实密钥</p>
  </div>`);
  root.appendChild(node);
  node.querySelector("#btn-scan")!.addEventListener("click", () => {
    if (remainingScans() <= 0) {
      const r = grantAdScan();
      alert(r.ok ? "已模拟观看激励视频，+1 次扫描" : r.reason);
      render();
      return;
    }
    go({ id: "scan" });
  });
  node.querySelector("#btn-album")!.addEventListener("click", () => {
    go({ id: "album", series: albumSeries });
  });
  node.querySelector("#btn-limited")!.addEventListener("click", () => {
    alert("本周限定入口占位：圣诞牛马（办公室 / SR）。未接通倒计时与云配置。");
  });
  renderPrivacyIfNeeded();
}

function renderScan() {
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar">
      <button class="back" id="back">← 返回</button>
      <span class="chip">开发：模拟识别</span>
    </div>
    <h2>扫描</h2>
    <p class="muted">正式版会调摄像头拍一张。这里用模拟场景按钮验收主流程（不支持手动选场景进入正式玩法——下列仅为开发测试）。</p>
    <div class="cardish" style="margin-top:12px">
      <p style="margin-bottom:10px;font-weight:700">选择模拟场景</p>
      <div class="mock-grid" id="mock"></div>
      <button class="btn secondary" id="mock-rider" style="margin-top:8px">家 + 外卖员（触发铁胆机车虾）</button>
      <button class="btn ghost" id="mock-unknown" style="margin-top:8px">模拟无法判断</button>
    </div>
    <div class="cardish" style="margin-top:10px">
      <p class="muted">可选：用本机摄像头 / 相册（仍走模拟识别，不上传）</p>
      <input type="file" accept="image/*" capture="environment" id="file" style="width:100%;margin-top:8px;color:var(--muted)" />
    </div>
  </div>`);
  root.appendChild(node);
  node.querySelector("#back")!.addEventListener("click", () => go({ id: "home" }));
  const scenes: { scene: Scene; label: string }[] = [
    { scene: "subway", label: "地铁" },
    { scene: "office", label: "办公室" },
    { scene: "home", label: "家" },
    { scene: "street", label: "马路" },
  ];
  const mock = node.querySelector("#mock")!;
  for (const s of scenes) {
    const b = document.createElement("button");
    b.className = "btn secondary";
    b.textContent = s.label;
    b.addEventListener("click", () => startRecognize(s.scene, false));
    mock.appendChild(b);
  }
  node.querySelector("#mock-rider")!.addEventListener("click", () => startRecognize("home", true));
  node.querySelector("#mock-unknown")!.addEventListener("click", () => startRecognize("unknown", false));
  node.querySelector("#file")!.addEventListener("change", () => {
    // 有照片也不调用真实模型；默认模拟办公室
    startRecognize("office", false);
  });
}

function startRecognize(mockScene: Scene, mockRider: boolean) {
  if (!consumeScan()) {
    alert("今日扫描次数不足");
    go({ id: "home" });
    return;
  }
  go({ id: "recognizing", mockScene, mockRider });
}

async function runRecognize(mockScene: Scene, mockRider: boolean) {
  const result = await recognizePhoto(null, {
    mode: "mock",
    mockScene,
    mockRider,
  });
  if (result.scene === "unknown") {
    go({ id: "unknown" });
    return;
  }
  const encounter = spawnCreature(result);
  if (!encounter) {
    go({ id: "unknown" });
    return;
  }
  pendingEncounter = encounter;
  go({ id: "encounter", encounter });
}

function renderRecognizing(mockScene: Scene, mockRider: boolean) {
  root.innerHTML = "";
  root.appendChild(
    el(`<div class="hero">
      <div class="spinner"></div>
      <h2>识别中…</h2>
      <p class="muted">AI 正在看这是哪（模拟）</p>
    </div>`),
  );
  void runRecognize(mockScene, mockRider);
}

function renderUnknown() {
  root.innerHTML = "";
  const node = el(`<div class="hero">
    <h2>看不太清</h2>
    <p class="muted" style="text-align:center;line-height:1.6">无法判断场景，请重新拍一张。<br/>（不会手动选场景）</p>
    <button class="btn" id="retry">重新拍一张</button>
    <button class="btn secondary" id="home">回首页</button>
  </div>`);
  root.appendChild(node);
  // unknown 不扣次数：已在 startRecognize 扣过了。策划：无法判断应提示重拍；PRD 说超时不扣，unknown 是否退回次数未写死。这里退回 1 次更友好——但会破坏「已扣」语义。
  // 按策划「没有场景可以刷怪」重拍；次数已扣。保持已扣。
  node.querySelector("#retry")!.addEventListener("click", () => go({ id: "scan" }));
  node.querySelector("#home")!.addEventListener("click", () => go({ id: "home" }));
}

function renderEncounter(encounter: Encounter) {
  const c = encounter.creature;
  root.innerHTML = "";
  const node = el(`<div>
    <div class="topbar"><span class="chip">出没：${SCENE_LABEL[encounter.scene]}</span>${raritySpan(c.rarity)}</div>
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
      <img class="creature-art" style="width:min(200px,60%)" src="${creatureSrc(c)}" alt="${c.name}" />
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
  const zone = node.querySelector("#zone") as HTMLElement;
  const ptr = node.querySelector("#ptr") as HTMLElement;
  zone.style.left = zoneStart * 100 + "%";
  zone.style.width = ratio * 100 + "%";

  let pos = 0;
  let dir = 1;
  const speed = 0.55 + (1 - ratio) * 0.35; // 越稀有略快
  let stopped = false;
  let last = performance.now();

  const tick = (now: number) => {
    if (stopped) return;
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
    if (stopped) return;
    stopped = true;
    const hit = pos >= zoneStart && pos <= zoneStart + ratio;
    if (hit) {
      const before = loadAlbum()[c.id];
      const isNew = !before;
      const entry = addCatch(c.id, encounter.scene);
      go({ id: "success", encounter, entry, isNew });
    } else {
      go({ id: "flee", encounter });
    }
  };
  node.querySelector("#stop")!.addEventListener("click", stop);
  node.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("button")) return;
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
      <p class="muted">${c.no} · ${c.series} · ${SCENE_LABEL[encounter.scene]}</p>
    </div>
    <button class="btn secondary" id="share">晒一下（占位）</button>
    <div class="row" style="margin-top:10px">
      <button class="btn secondary" id="again">再扫一次</button>
      <button class="btn" id="album">去百宝册</button>
    </div>
    <button class="btn ghost" id="home" style="margin-top:8px">回首页</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#share")!.addEventListener("click", () => {
    alert(
      "晒图占位：我在" +
        SCENE_LABEL[encounter.scene] +
        "抓到了 " +
        c.rarity +
        " " +
        c.name +
        "！（未接通微信分享）",
    );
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
    <img class="creature-art" style="width:min(180px,55%);opacity:.55" src="${creatureSrc(c)}" alt="" />
    <p class="muted">${c.name} 溜走了</p>
    <button class="btn" id="retry" ${retry.ok ? "" : "disabled"}>
      ${retry.kind === "free" ? "再试一次（今日免费）" : retry.kind === "ad" ? "看视频再试（占位）" : "今日再试已用完"}
    </button>
    <button class="btn secondary" id="home">返回首页</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#retry")!.addEventListener("click", () => {
    const r = canRetry();
    if (!r.ok || r.kind === "none") return;
    if (r.kind === "ad") alert("已模拟观看激励视频（未接通微信广告）");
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
    <p class="muted">收藏的是角色形象本身（非卡牌框）。养成后续再做。</p>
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
    const cell = document.createElement("div");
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
        '<div class="ph" style="display:flex;align-items:center;justify-content:center;font-size:28px;opacity:.35">?</div>' +
        '<div class="name">？？？</div>' +
        '<div class="muted" style="font-size:10px">据说在' +
        c.scenes.map((sc) => SCENE_LABEL[sc]).join("/") +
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
      <p class="muted">首次：${date}<br/>场景：${SCENE_LABEL[entry.firstCaughtScene]}</p>
      ${c.placeholder ? '<div class="placeholder-badge">占位形象</div>' : ""}
    </div>
    <button class="btn secondary" id="share">晒一下（占位）</button>
  </div>`);
  root.appendChild(node);
  node.querySelector("#back")!.addEventListener("click", () =>
    go({ id: "album", series: c.series }),
  );
  node.querySelector("#share")!.addEventListener("click", () => {
    alert("晒图占位（未接通微信分享）");
  });
}

function render() {
  switch (screen.id) {
    case "home":
      renderHome();
      break;
    case "scan":
      renderScan();
      break;
    case "recognizing":
      renderRecognizing(screen.mockScene, screen.mockRider);
      break;
    case "unknown":
      renderUnknown();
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
