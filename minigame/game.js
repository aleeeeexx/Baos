/**
 * 宝的梦 — 微信小游戏原生 Canvas 入口
 *
 * Phase 1：工程骨架 + 首页。Phase 2：首页剩余次数读取每日次数逻辑。
 * Phase 3：主流程界面。在 Canvas 上实现浏览器版 game/src/main.ts 已有的页面：
 *   首页、隐私提示、扫描、识别中、识别失败、看不清请重拍、相遇、时机捕捉、收录成功、逃走、百宝册、宝贝详情。
 *   流程、按钮和扣次数规则对照 main.ts；规则使用 src/ 下 Phase 2 移植的逻辑。
 *   本阶段识别使用可注入的模拟识别器（默认模拟返回 subway），真实拍照和识别属于 Phase 4。
 * Phase 4：拍照与识别。默认识别器和取图改为真实实现：
 *   取图用 wx.chooseMedia（不支持时退回 wx.chooseImage）；照片压缩到长边 ≤ 1024；
 *   识别交给后端（开发默认本地识别后端 /api/scan，正式为云函数 scan），客户端不保存模型 Key。
 *   仍可用 __BAOS_OPTIONS__.recognizer / picker 注入模拟实现（Phase 3 验证脚本这样用）。
 * Phase 5：存储、次数与占位能力收口。
 *   存储写入失败时，本次运行继续使用刚写入的值，并在界面顶部显示提示条（不再静默退回内存）。
 *   回到前台（wx.onShow）时重新读取每日次数，跨北京时间日期后自动重置。
 * Phase 7：分享与激励视频。
 *   「晒一下」走 wx.shareAppMessage；右上角菜单启用转发 / 朋友圈（朋友圈不能主动拉起）。
 *   「看视频 +1 次」「看视频再试」走 wx.createRewardedVideoAd；只有完整看完才发奖励。
 *   广告位 ID 未配置时提示不可用。
 * 晒一下分享图：
 *   结算页 / 已获得宝贝详情页点「晒一下」进入「晒一下」页，用离屏 Canvas 生成分享图
 *   （宝贝形象、捕捉环境、文案「我在……抓到了 SSR 颠车之狼！」、小游戏码位置）。
 *   「发给好友/群」走 wx.shareAppMessage，并把分享图作为 imageUrl；「保存图片到相册」走 wx.saveImageToPhotosAlbum。
 *   正式小游戏码还没有，分享图上是明确标注的占位框。
 * 本周限定（F10）：
 *   首页入口显示本周限定宝贝和到下周一 0 点（北京时间）的倒计时，点击进入「本周限定」页。
 *   每周一 0 点（北京时间）切换。没有云端配置，使用本地已有的限定宝贝和本地排期（src/logic/weekly.js）。
 *   只做展示：每周限定仍不进入普通扫描的候选。
 *
 * 运行环境：微信小游戏。全局对象 wx；上屏画布由第一次 wx.createCanvas() 返回。
 * 不依赖 DOM / document / localStorage。
 *
 * 注入方式（供本地验证脚本 / Phase 4 接入真实识别）：
 *   - 启动前设置 globalThis.__BAOS_OPTIONS__ = { recognizer, picker, storage, now, rng, scan, ads }
 *   scan: { backend: "local" | "cloud", endpoint, timeoutMs, cloudEnv }，见 src/platform/recognize.js
 *   ads: { adUnitId }，见 src/platform/ads.js；未配置时激励视频提示不可用
 *   - 或启动后调用 globalThis.__BAOS_GAME__.setRecognizer(fn) / setPicker(fn)
 *   recognizer(photo, source) -> Promise<outcome> | outcome
 *     outcome 形状与浏览器版一致：{ ok: true, result: { scene, confidence, objects } } 或 { ok: false, reason, message }
 *   picker(source, done)：source 为 "camera" | "album"；done(photo) 取得照片，done(null) 表示取消。
 */
(function (global) {
  "use strict";

  var DESIGN_WIDTH = 375; // 设计稿宽度（逻辑像素），高度随屏幕比例变化

  var doodle = require("./src/doodle");
  var lasso = require("./src/niuMaLasso");
  var layout = require("./src/photoLayout");
  var scenes = require("./src/photoScene");
  var COLORS = doodle.colors;
  var RARITY_COLORS = doodle.rarity;
  var FONT_FAMILY = doodle.font;

  var PRIVACY_KEY = "baos_privacy_ok_v2";
  var STORAGE_RECOVERY_INTERVAL_MS = 500; // 读取失败后重试读取存储的间隔
  var WEEKLY_REFRESH_INTERVAL_MS = 30 * 1000; // 首页 / 本周限定页倒计时的刷新间隔

  var servicesFactory = require("./src/platform/services");
  var data = require("./src/data/creatures");
  var attr = require("./src/data/attributes");
  var dailyLimits = require("./src/logic/daily").DAILY_LIMITS;
  var AD_SCANS_CAP = dailyLimits.AD_SCANS_CAP;
  var photoMod = require("./src/platform/photo");
  var recognizeMod = require("./src/platform/recognize");
  var shareMod = require("./src/platform/share");
  var friendHunt = require("./src/platform/friendHunt");
  var shareCardMod = require("./src/platform/shareCard");
  var adsMod = require("./src/platform/ads");
  var weeklyMod = require("./src/logic/weekly");

  function sceneLabel(sceneOrEnv) {
    return attr.sceneDisplayLabel(sceneOrEnv) || sceneOrEnv || "";
  }

  var OPTIONS = global.__BAOS_OPTIONS__ || {};

  function getWx() {
    return typeof global.wx !== "undefined" ? global.wx : null;
  }

  function getScreenInfo() {
    var wx = getWx();
    var info = null;
    if (wx && typeof wx.getWindowInfo === "function") {
      try {
        info = wx.getWindowInfo();
      } catch (e) {
        info = null;
      }
    }
    if (!info && wx && typeof wx.getSystemInfoSync === "function") {
      try {
        info = wx.getSystemInfoSync();
      } catch (e) {
        info = null;
      }
    }
    info = info || {};
    var width = Number(info.windowWidth || info.screenWidth) || 375;
    var height = Number(info.windowHeight || info.screenHeight) || 667;
    var dpr = Number(info.pixelRatio) || 1;
    var safeTop = 0;
    var safeBottom = 0;
    if (info.safeArea) {
      safeTop = Math.max(0, Number(info.safeArea.top) || 0);
      var bottom = Number(info.safeArea.bottom);
      if (bottom > 0) safeBottom = Math.max(0, height - bottom);
    }
    if (info.statusBarHeight && !safeTop) safeTop = Number(info.statusBarHeight) || 0;
    return { width: width, height: height, dpr: dpr, safeTop: safeTop, safeBottom: safeBottom };
  }

  function getMainCanvas() {
    var wx = getWx();
    if (wx && typeof wx.createCanvas === "function") {
      return wx.createCanvas();
    }
    if (typeof global.canvas !== "undefined" && global.canvas) {
      return global.canvas;
    }
    throw new Error("找不到画布：需要 wx.createCanvas() 或全局 canvas");
  }

  function createImageObj() {
    var wx = getWx();
    if (wx && typeof wx.createImage === "function") return wx.createImage();
    if (typeof global.Image === "function") return new global.Image();
    return null;
  }

  function raf(cb) {
    if (typeof global.requestAnimationFrame === "function") return global.requestAnimationFrame(cb);
    return setTimeout(function () {
      cb(Date.now());
    }, 16);
  }

  function nowMs() {
    if (typeof performance !== "undefined" && performance && typeof performance.now === "function") return performance.now();
    return Date.now();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function setFont(ctx, size, bold) {
    ctx.font = (bold ? "bold " : "") + size + "px " + FONT_FAMILY;
  }

  /** 按字符换行（中文为主） */
  function wrapText(ctx, text, maxWidth) {
    var lines = [];
    var paragraphs = String(text).split("\n");
    for (var p = 0; p < paragraphs.length; p++) {
      var para = paragraphs[p];
      var line = "";
      for (var i = 0; i < para.length; i++) {
        var ch = para.charAt(i);
        if (line && ctx.measureText(line + ch).width > maxWidth) {
          lines.push(line);
          line = ch;
        } else {
          line += ch;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function ellipsize(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    var s = text;
    while (s.length > 0 && ctx.measureText(s + "…").width > maxWidth) s = s.slice(0, -1);
    return s + "…";
  }

  function formatShanghai(ms) {
    try {
      var s = new Date(ms).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });
      if (s) return s;
    } catch (e) {
      /* fallthrough */
    }
    var d = new Date(ms + 8 * 3600 * 1000);
    function p(n) {
      return (n < 10 ? "0" : "") + n;
    }
    return (
      d.getUTCFullYear() + "/" + (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + " " +
      p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds())
    );
  }

  var defaultRecognizer = null;
  /** Phase 4 默认识别器：压缩照片后交给后端识别（Key 只在后端）。 */
  function getDefaultRecognizer() {
    if (!defaultRecognizer) {
      defaultRecognizer = recognizeMod.createRecognizer(getWx(), Object.assign({}, OPTIONS.scan, {
        alignPhoto: Array.isArray(OPTIONS.photoPlacement) && OPTIONS.photoPlacement.length > 0
      }));
    }
    return defaultRecognizer;
  }
  function runDefaultRecognizer(photo, source, control) {
    return getDefaultRecognizer()(photo, source, control);
  }

  /** Phase 4 默认取图：wx.chooseMedia 拍照 / 从相册选择。 */
  function defaultPicker(source, done, isCurrent) {
    photoMod.pickPhoto(getWx(), source, done, isCurrent);
  }

  function Game() {
    this.canvas = getMainCanvas();
    this.ctx = this.canvas.getContext("2d");
    this.buttons = [];
    this.overlayButtons = [];
    this.texts = [];
    this.services = servicesFactory.createServices(getWx(), { storage: OPTIONS.storage, now: OPTIONS.now });
    this.hunt = friendHunt.createFriendHunt(getWx(), OPTIONS.scan, this.services.daily, this.services.storage);
    // Phase 6：隐私同意不需要合并，读取失败期间只记在内存，读取恢复后由存储层直接补写
    if (this.services.storage && typeof this.services.storage.registerPlainKey === "function") {
      this.services.storage.registerPlainKey(PRIVACY_KEY);
    }
    this.remainingScans = this.services.freeScans;
    this.lastTap = null;
    this.screen = { id: "home" };
    this.albumSeries = "地铁";
    this.wxConsent = null;
    this.dialog = null;
    this.afterDialog = null; // 关闭提示框后才执行的动作（逃走页「看视频再试」，与浏览器版 alert 关闭后再继续一致）
    this.catch = null;
    this.scrollY = 0;
    this.maxScroll = 0;
    this.touch = null;
    this.recognizer = OPTIONS.recognizer || runDefaultRecognizer;
    this.picker = OPTIONS.picker || defaultPicker;
    this.rng = OPTIONS.rng || undefined;
    this.adsOptions = (OPTIONS.ads && typeof OPTIONS.ads === "object") ? OPTIONS.ads : {};
    this.images = {};
    this.recognizeToken = 0;
    this.recentIds = [];
    this.scanControl = null;
    this.sceneWait = null;
    this.roundPhoto = null;
    this.pendingPicker = null;
    this.scene = null;
    this.hidden = false;
    this.animRunning = false;
    this.adWatching = false;
    this.shareCard = null; // 当前「晒一下」页的分享图：{ key, status: "pending"|"ready"|"failed", canvas, path, dataUrl, content, reason }
    this.shareToken = 0;
    this.shareSaving = false;
    this.nowFn = typeof OPTIONS.now === "function" ? OPTIONS.now : function () {
      return Date.now();
    };
    this.weeklyTimer = null;
    this.resize();
    this.bindEvents();
    this.setupShare();
    this.loadImages();
    this.render();
    this.resumeHunt();
  }

  /** 可随转发发送的分享图文件：只有导出为临时文件的分享图才算；只有 data URL 时按没有分享图处理。 */
  Game.prototype.shareCardFilePath = function () {
    var card = this.shareCard;
    if (!this.screen || this.screen.id !== "share" || !card || card.status !== "ready") return "";
    if (!card.path || card.dataUrl || String(card.path).indexOf("data:") === 0) return "";
    return card.path;
  };

  /** 启用右上角转发 / 朋友圈菜单；「晒一下」按钮另走主动 shareAppMessage。 */
  Game.prototype.setupShare = function () {
    var self = this;
    shareMod.enableShareMenu(getWx(), {
      getShareInfo: function () {
        var info = { title: self.currentShareTitle() };
        // 在「晒一下」页且分享图已导出为文件时，右上角转发 / 朋友圈也带上分享图
        var cardPath = self.shareCardFilePath();
        if (cardPath) info.imageUrl = cardPath;
        // Never let a default menu share use a screenshot of the player's photo.
        else if (self.scene || self.roundPhoto || self.screen.id === "recognizing") info.imageUrl = "share-logo.jpg";
        return info;
      },
    });
  };

  Game.prototype.currentShareTitle = function () {
    var s = this.screen;
    if (s && s.id === "success" && s.encounter && s.encounter.creature) {
      var c = s.encounter.creature;
      return shareMod.buildShareTitle({
        sceneLabel: sceneLabel(s.encounter.scene),
        rarity: c.rarity,
        name: c.name,
      });
    }
    if (s && s.id === "share" && s.creature) {
      return shareMod.buildShareTitle({
        sceneLabel: sceneLabel(s.scene),
        rarity: s.creature.rarity,
        name: s.creature.name,
      });
    }
    if (s && s.id === "detail" && s.creatureId) {
      var dc = data.getCreature(s.creatureId);
      var entry = this.services.album.loadAlbum()[s.creatureId];
      if (dc && entry) {
        return shareMod.buildShareTitle({
          sceneLabel: sceneLabel(entry.firstCaughtScene),
          rarity: dc.rarity,
          name: dc.name,
        });
      }
    }
    return "宝的梦：拍下现实，抓到丑萌宝贝";
  };

  /**
   * 观看激励视频。完整看完才 callback({ok:true})。
   * 观看过程中忽略重复点击。
   */
  Game.prototype.watchAd = function (callback) {
    var self = this;
    if (this.adWatching) return;
    this.adWatching = true;
    var origin = this.screen;
    adsMod.watchRewardedVideo(getWx(), this.adsOptions, function (result) {
      self.adWatching = false;
      if (self.screen === origin) callback(result);
    });
  };

  Game.prototype.setRecognizer = function (fn) {
    this.recognizer = typeof fn === "function" ? fn : runDefaultRecognizer;
  };

  Game.prototype.setPicker = function (fn) {
    this.picker = typeof fn === "function" ? fn : defaultPicker;
  };

  Game.prototype.loadImages = function () {
    var self = this;
    var embedded = require("./src/data/images").IMAGES;
    var redrawQueued = false;
    Object.keys(embedded).forEach(function (path) {
      var key = path.replace(/^doodle\//, "").replace(/\.(jpg|png)$/, "");
      var img = createImageObj();
      if (!img) return;
      img.onload = function () {
        img.__loaded = true;
        if (self.screen.id === "share" && self.screen.creature.id === key) {
          self.prepareShareCard(true);
        } else if (self.screen.id !== "share" && !redrawQueued) {
          // 合并同一帧加载完的素材，避免启动时整屏重画几十次。
          redrawQueued = true;
          raf(function () {
            redrawQueued = false;
            self.render();
          });
        }
      };
      img.onerror = function () {
        img.__failed = true;
        if (self.sceneWait) self.render();
        if (self.screen.id === "share" && self.screen.creature.id === key) self.prepareShareCard(true);
      };
      self.images[key] = img;
      img.src = embedded[path];
    });
  };

  /** 按屏幕尺寸计算缩放：以设计宽度 375 为基准，物理像素 = 逻辑像素 × dpr */
  Game.prototype.resize = function () {
    var s = getScreenInfo();
    this.screenInfo = s;
    this.scale = s.width / DESIGN_WIDTH;
    this.designHeight = s.height / this.scale;
    this.canvas.width = Math.round(s.width * s.dpr);
    this.canvas.height = Math.round(s.height * s.dpr);
  };

  // Local onboarding is not a WeChat privacy decision. Resolve only a real
  // WeChat request, from a tap on its own consent overlay.
  Game.prototype.requestWxConsent = function (resolve) {
    if (typeof resolve !== "function") return;
    if (this.wxConsent) {
      if (this.wxConsent.resolve !== resolve) resolve({ event: "disagree" });
      return;
    }
    var request = this.wxConsent = { resolve: resolve, readFailed: false };
    this.touch = null;
    this.render();
    try {
      resolve({ event: "exposureAuthorization" });
    } catch (e) {
      if (this.wxConsent === request) this.finishWxConsent(false);
    }
  };

  Game.prototype.openWxContract = function () {
    var self = this;
    var request = this.wxConsent;
    var wx = getWx();
    function fail() {
      if (!request || request !== self.wxConsent) return;
      request.readFailed = true;
      self.render();
    }
    if (!wx || typeof wx.openPrivacyContract !== "function") return fail();
    try {
      wx.openPrivacyContract({
        fail: fail,
        success: function () {
          if (!request || request !== self.wxConsent) return;
          request.readFailed = false;
          self.render();
        },
      });
    } catch (e) { fail(); }
  };

  Game.prototype.finishWxConsent = function (agree) {
    var request = this.wxConsent;
    if (!request || (agree && request.readFailed)) return;
    this.wxConsent = null;
    var picker = this.pendingPicker;
    if (!agree && picker) {
      clearTimeout(picker.timer);
      this.pendingPicker = null;
    }
    try {
      request.resolve({ event: agree ? "agree" : "disagree" });
    } catch (e) {
      if (picker && this.pendingPicker === picker) {
        clearTimeout(picker.timer);
        this.pendingPicker = null;
      }
      this.showDialog("微信未能完成授权，请稍后再试。");
      return;
    }
    this.render();
  };

  Game.prototype.bindEvents = function () {
    var self = this;
    var wx = getWx();
    if (!wx) return;
    if (typeof wx.onNeedPrivacyAuthorization === "function") {
      try {
        wx.onNeedPrivacyAuthorization(function (resolve) { self.requestWxConsent(resolve); });
      } catch (e) {
        // Older clients may expose a stub. Keep the native authorization check.
      }
    }
    function guard(fn) {
      return function (e) {
        try {
          fn(e);
        } catch (err) {
          if (typeof console !== "undefined") console.warn("touch error", err);
        }
      };
    }
    if (typeof wx.onTouchStart === "function") {
      wx.onTouchStart(guard(function (e) {
        self.onTouchStart(e);
      }));
    }
    if (typeof wx.onTouchMove === "function") {
      wx.onTouchMove(guard(function (e) {
        self.onTouchMove(e);
      }));
    }
    if (typeof wx.onTouchEnd === "function") {
      wx.onTouchEnd(guard(function (e) {
        self.onTouchEnd(e);
      }));
    }
    if (typeof wx.onTouchCancel === "function") {
      wx.onTouchCancel(guard(function () {
        self.touch = null;
      }));
    }
    if (typeof wx.onWindowResize === "function") {
      wx.onWindowResize(function () {
        self.resize();
        self.render();
      });
    }
    // Phase 5：回到前台时重绘，首页 / 扫描页重新读取每日次数（跨北京时间日期后会重置）
    if (typeof wx.onHide === "function") wx.onHide(function () {
      if (!self.hidden && self.screen.id === "lasso") self.screen.pausedAt = nowMs();
      self.hidden = true;
      self.touch = null;
      scenes.pause(self.scene, nowMs());
    });
    if (typeof wx.onShow === "function") {
      wx.onShow(function (options) {
        if (self.screen.id === "lasso" && self.screen.pausedAt != null) {
          self.screen.start += nowMs() - self.screen.pausedAt;
          delete self.screen.pausedAt;
        }
        self.hidden = false;
        try {
          if (self.hunt) self.hunt.receive(options, self.screen);
          self.resumeHunt();
          self.render();
          self.ensureAnimation();
        } catch (e) {
          if (typeof console !== "undefined") console.warn("onShow render error", e);
        }
      });
    }
  };

  Game.prototype.pointOf = function (e, end) {
    var list = end ? (e && (e.changedTouches || e.touches)) : e && e.touches;
    var t = list && list[0];
    if (!t) return null;
    var cx = t.clientX != null ? t.clientX : t.x;
    var cy = t.clientY != null ? t.clientY : t.y;
    if (cx == null || cy == null) return null;
    return { x: cx / this.scale, y: cy / this.scale };
  };

  function hit(b, x, y) {
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  /**
   * 触摸开始：记录位置，不立即触发（便于百宝册滚动）。
   * 捕捉页例外：与浏览器版 pointerdown 一样，按下即停。
   */
  Game.prototype.onTouchStart = function (e) {
    if (this.hidden || (e.touches && e.touches.length > 1)) { this.touch = null; return; }
    var p = this.pointOf(e, false);
    if (!p) return;
    this.touch = { x0: p.x, y0: p.y, x: p.x, y: p.y, moved: false, scroll0: this.scrollY };
    if (this.screen.id === "catch" && !this.overlayOpen()) {
      this.touch.consumed = true;
      this.handleTap(p.x, p.y);
    }
  };

  Game.prototype.onTouchMove = function (e) {
    if (!this.touch || this.touch.consumed) return;
    var p = this.pointOf(e, false);
    if (!p) return;
    this.touch.x = p.x;
    this.touch.y = p.y;
    var dy = p.y - this.touch.y0;
    if (Math.abs(dy) > 6 || Math.abs(p.x - this.touch.x0) > 6) this.touch.moved = true;
    if (this.screen.id === "album" && this.maxScroll > 0 && this.touch.moved) {
      this.scrollY = Math.max(0, Math.min(this.maxScroll, this.touch.scroll0 - dy));
      this.render();
    }
  };

  Game.prototype.onTouchEnd = function (e) {
    var t = this.touch;
    this.touch = null;
    if (!t || t.consumed) return;
    var p = this.pointOf(e, true) || { x: t.x, y: t.y };
    if (t.moved) return; // 滑动不算点击
    this.handleTap(p.x, p.y);
  };

  Game.prototype.overlayOpen = function () {
    return !!this.wxConsent || !!this.dialog || this.privacyVisible();
  };

  Game.prototype.privacyVisible = function () {
    if (this.screen.id !== "home") return false;
    try {
      return this.services.storage.getItem(PRIVACY_KEY) !== "1";
    } catch (e) {
      return false;
    }
  };

  Game.prototype.handleTap = function (x, y) {
    var list = this.overlayOpen() ? this.overlayButtons : this.buttons;
    for (var i = list.length - 1; i >= 0; i--) {
      var b = list[i];
      if (hit(b, x, y)) {
        this.lastTap = b.id;
        if (b.disabled) return;
        this.onAction(b.id, b);
        return;
      }
    }
    this.lastTap = null;
    // 捕捉页：点任意处停止指针（浏览器版 pointerdown 在非按钮处触发 stop）
    if (this.screen.id === "catch" && !this.overlayOpen()) this.stopCatch();
  };

  /** 兼容旧验证脚本：模拟一次完整点击 */
  Game.prototype.onTouch = function (e) {
    this.onTouchStart(e);
    this.onTouchEnd(e);
  };

  // ---------------- 晒一下：分享图 ----------------

  /** 当前页面可晒的宝贝：结算页是刚收录的；详情页是已获得的宝贝（用首次获得的环境）。任意稀有度都可以晒。 */
  Game.prototype.shareTarget = function () {
    var s = this.screen;
    if (s && s.id === "success" && s.encounter && s.encounter.creature) {
      return { creature: s.encounter.creature, scene: s.encounter.scene || s.encounter.environment || "" };
    }
    if (s && s.id === "detail" && s.creatureId) {
      var c = data.getCreature(s.creatureId);
      var entry = this.services.album.loadAlbum()[s.creatureId];
      if (c && entry) return { creature: c, scene: entry.firstCaughtScene || "" };
    }
    return null;
  };

  Game.prototype.openSharePage = function () {
    var t = this.shareTarget();
    if (!t) {
      this.showDialog("还没有可以晒的宝贝");
      return;
    }
    var from = this.screen;
    this.go({ id: "share", creature: t.creature, scene: t.scene, from: from });
    this.prepareShareCard(false);
  };

  Game.prototype.createOffscreenCanvas = function () {
    var wx = getWx();
    // 游戏启动时第一次 wx.createCanvas() 是上屏画布，之后得到的是离屏画布
    if (wx && typeof wx.createCanvas === "function") return wx.createCanvas();
    return null;
  };

  Game.prototype.prepareShareCard = function (force) {
    var self = this;
    var s = this.screen;
    if (!s || s.id !== "share" || !s.creature) return;
    var key = s.creature.id + "|" + String(s.scene || "");
    // 等原画时离开页面，加载回调不会生成分享图。再次进入时只能复用已完成的结果。
    if (!force && this.shareCard && this.shareCard.key === key && this.shareCard.status === "ready") return;
    this.shareToken += 1;
    var token = this.shareToken;
    var card = { key: key, status: "pending" };
    this.shareCard = card;
    var img = this.images[s.creature.id];
    var loaded = img && img.__loaded && img.width > 0 ? img : null;
    this.render();
    if (img && !loaded && !img.__failed) return;
    shareCardMod.generateShareCard(
      {
        wx: getWx(),
        createCanvas: function () {
          return self.createOffscreenCanvas();
        },
        creature: s.creature,
        sceneLabel: sceneLabel(s.scene),
        image: loaded,
        logo: self.images.logo,
      },
      function (r) {
        if (token !== self.shareToken) return;
        if (r.ok) {
          card.status = "ready";
          card.canvas = r.canvas;
          card.path = r.path;
          card.dataUrl = !!r.dataUrl;
          card.content = r.content;
        } else {
          card.status = "failed";
          card.canvas = r.canvas || null;
          card.content = r.content || null;
          card.reason = r.reason || "分享图生成失败";
        }
        self.render();
      }
    );
  };

  /** 「发给好友/群」：wx.shareAppMessage，分享图已导出为文件时作为 imageUrl 带上。 */
  Game.prototype.sendShareCard = function () {
    var s = this.screen;
    if (!s || s.id !== "share") return;
    var card = this.shareCard;
    if (!card || card.status === "pending") {
      this.showDialog("分享图正在生成，请稍后再试");
      return;
    }
    var payload = { title: this.currentShareTitle() };
    var cardPath = this.shareCardFilePath();
    if (cardPath) payload.imageUrl = cardPath;
    var result = shareMod.shareAppMessage(getWx(), payload);
    if (!result.ok) {
      this.showDialog(result.reason || "分享失败，请稍后再试");
      return;
    }
    if (!payload.imageUrl) {
      // 已调起转发，但没能带上分享图：明确告知，不假装带了图
      this.showDialog("已调起转发，但分享图未能生成或导出，本次转发只带了文字" + (cardPath === "" && card.status === "ready" && card.dataUrl ? "（当前环境无法导出可发送的图片文件）" : "") + "。");
    }
    // 调起成功时由微信弹出转发面板，这里不提示「已分享」
  };

  /** 「保存图片到相册」：只有系统回调成功才提示已保存。 */
  Game.prototype.saveShareCard = function () {
    var self = this;
    var s = this.screen;
    if (!s || s.id !== "share" || this.shareSaving) return;
    var card = this.shareCard;
    if (!card || card.status === "pending") {
      this.showDialog("分享图正在生成，请稍后再试");
      return;
    }
    if (card.status !== "ready" || !card.path) {
      this.showDialog((card.reason || "分享图生成失败") + "，图片未保存");
      return;
    }
    this.shareSaving = true;
    shareMod.saveImageToAlbum(getWx(), card.dataUrl ? null : card.path, function (r) {
      self.shareSaving = false;
      if (r.ok) self.showDialog("已保存到相册。朋友圈不能在游戏里直接分享，可以打开微信朋友圈，从相册选择这张图发布");
      else if (card.dataUrl) self.showDialog("当前环境无法导出可保存的图片文件，图片未保存");
      else self.showDialog(r.reason || "保存到相册失败，图片未保存");
    });
  };

  Game.prototype.renderShare = function (s) {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var m = 18;
    var y0 = safeTop + 30;
    var fromDetail = s.from && s.from.id === "detail";
    this.drawBack(fromDetail ? "← 宝贝详情" : "← 返回", m, y0);
    this.text("晒一下", W / 2, y0, 20, COLORS.text, "center", true);

    var btnH = 50;
    var hintH = 40;
    var bottom = H - safeBottom - 14;
    var saveY = bottom - btnH;
    var sendY = saveY - 10 - btnH;
    var hintY = sendY - 8 - hintH;

    var card = this.shareCard;
    var top = y0 + 26;
    var availH = hintY - 8 - top;
    var previewH = Math.max(160, availH);
    var previewW = previewH * (shareCardMod.CARD_WIDTH / shareCardMod.CARD_HEIGHT);
    if (previewW > W - m * 2) {
      previewW = W - m * 2;
      previewH = previewW * (shareCardMod.CARD_HEIGHT / shareCardMod.CARD_WIDTH);
    }
    var px = (W - previewW) / 2;
    var py = top + Math.max(0, (availH - previewH) / 2);
    var status = card ? card.status : "pending";
    if (card && card.canvas && (status === "ready" || (status === "failed" && card.content))) {
      try {
        ctx.drawImage(card.canvas, px, py, previewW, previewH);
      } catch (e) {
        status = "failed";
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = COLORS.border;
      ctx.strokeRect(px, py, previewW, previewH);
    } else {
      roundRectPath(ctx, px, py, previewW, previewH, 14);
      ctx.fillStyle = COLORS.panel;
      ctx.fill();
      this.text(status === "failed" ? "分享图生成失败" : "分享图生成中…", W / 2, py + previewH / 2, 15, COLORS.muted);
    }
    this.sharePreviewRect = { x: px, y: py, w: previewW, h: previewH, status: status };

    var hint;
    if (status === "failed") hint = (card && card.reason ? card.reason : "分享图生成失败") + "。可以点「重新生成」";
    else if (status === "pending") hint = "分享图生成中…";
    else hint = "朋友圈不能在游戏里直接分享\n保存图片到相册后，可自己发朋友圈";
    this.paragraph(hint, W / 2, hintY, W - m * 2, 12, status === "failed" ? COLORS.warn : COLORS.muted, 18);

    var ready = status === "ready";
    if (status === "failed") {
      var half = (W - m * 2 - 10) / 2;
      this.drawButton("share-retry", "重新生成", m, sendY, half, btnH, "secondary");
      this.drawButton("share-send", "发给好友/群", m + half + 10, sendY, half, btnH, "primary", { size: 16 });
    } else {
      this.drawButton("share-send", "发给好友/群", m, sendY, W - m * 2, btnH, "primary", { disabled: !ready });
    }
    var saveW = this.hunt ? (W - m * 2 - 10) / 2 : W - m * 2;
    this.drawButton("share-save", "保存图片到相册", m, saveY, saveW, btnH, "secondary", { disabled: !ready });
    if (this.hunt) this.drawButton("hunt", "好友寻宝", m + saveW + 10, saveY, saveW, btnH, "secondary");
  };

  // 等玩家回到首页再展示邀请，不打断选图、捕捉或隐私确认。
  Game.prototype.resumeHunt = function () {
    if (!this.hunt || this.overlayOpen()) return;
    var s = this.screen;
    // 新邀请替换旧邀请页。已经开始选图或识别的回合仍归原邀请。
    if (s.id !== "home" && s.id !== "hunt" &&
        !(s.id === "scan" && s.friendCode && !this.pendingPicker)) return;
    var code = this.hunt.takeInvite();
    if (code) return this.openHunt(code);
    if (s.id === "hunt") return this.refreshHunt(s);
    if (s.id === "home") this.refreshHunt(null);
  };

  Game.prototype.openHunt = function (code) {
    var from = this.screen.id === "hunt" ? this.screen.from : this.screen;
    if (from.id === "scan") from = { id: "home" };
    var s = { id: "hunt", invite: code, from: from, image: this.shareCardFilePath() };
    this.go(s);
    this.refreshHunt(s);
  };

  Game.prototype.refreshHunt = function (s) {
    if (s && s.loading) return;
    var self = this;
    if (s) {
      s.loading = true;
      this.render();
    }
    this.hunt.status(s && s.invite, !s).then(function (result) {
      if (s) {
        s.loading = false;
        s.result = result;
      }
      if (self.screen === s || self.screen.id === "home" || self.screen.id === "scan") self.render();
    });
  };

  Game.prototype.renderHunt = function (s) {
    var W = DESIGN_WIDTH, x = W / 2, m = 18, w = W - 2 * m;
    var top = this.screenInfo.safeTop / this.scale + 30;
    var bottom = this.designHeight - this.screenInfo.safeBottom / this.scale - 16;
    var state = s.loading || !s.result ? "loading" : s.result.state;
    var guest = !!s.invite;
    var left = this.refreshRemainingScans();
    this.drawBack("← 返回", m, top);
    this.text("好友寻宝", x, top, 20, COLORS.text, "center", true);
    var headline = {
      loading: "正在查看寻宝进度…", failed: "暂时连不上好友寻宝",
      open: "你身边藏着哪只宝贝？", join: "朋友邀你一起寻宝",
      done: "你今天已完成这份邀请", expired: "这张邀请无效", self: "这是你自己的邀请"
    };
    var y = bottom - 246;
    var creature = s.from.creature || data.getCreature(guest ? "dianche-zhi-lang" : "niu-ma");
    this.drawCreature(creature, 44, top + 30, W - 88, Math.max(50, y - top - 52), "normal");
    this.text(headline[state], x, y, 20, COLORS.text, "center", true);
    var rules = guest
      ? "用自己的次数拍照或选图，扫出任意宝贝，\n朋友就能多扫 1 次。照片不会发给朋友。"
      : "每有一位朋友从邀请进入并扫出宝贝，\n你今天就能多扫 1 次，人数不限。";
    this.paragraph(rules, x, y + 20, w, 14, COLORS.text, 22);
    this.text("同一好友每天计 1 次 · 奖励北京时间零点清零", x, y + 83, 14, COLORS.muted);
    this.text("今日可扫描 " + left + " 次 · 含好友奖励 " + this.services.daily.friendBalance() + " 次", x, y + 108, 14, COLORS.text, "center", true);
    var action = "home", label = "回首页";
    if (state === "open") { action = "hunt-send"; label = "发给朋友"; }
    if (state === "join" && left) { action = "hunt-join"; label = "一起寻宝"; }
    if (state === "join" && !left) label = "次数已用完，回首页";
    if (state === "loading") { action = "hunt-refresh"; label = "正在连接…"; }
    if (state === "failed") { action = "hunt-refresh"; label = "重试"; }
    this.drawButton(action, label, m, bottom - 108, w, 52, "primary", { disabled: state === "loading" });
    if (state === "open") this.drawButton("hunt-refresh", "刷新进度", m, bottom - 46, w, 46, "secondary");
    else if (action === "hunt-join" || action === "hunt-refresh") this.drawButton("back", guest ? "自己玩" : "返回", m, bottom - 46, w, 46, "ghost");
  };

  // ---------------- 导航与流程（对照 main.ts） ----------------

  Game.prototype.go = function (next) {
    if (this.wxConsent) this.finishWxConsent(false);
    if (this.pendingPicker) clearTimeout(this.pendingPicker.timer);
    this.pendingPicker = null;
    if (this.scanControl) {
      this.scanControl.cancel();
      this.scanControl = null;
    }
    if (this.sceneWait) {
      clearTimeout(this.sceneWait.timer);
      this.sceneWait = null;
    }
    if (["recognizing", "encounter", "catch", "lasso", "success", "flee", "share", "souvenir", "hunt"].indexOf(next.id) < 0) {
      this.scene = null;
      if (this.roundPhoto) this.roundPhoto.onload = this.roundPhoto.onerror = null;
      this.roundPhoto = null;
    }
    if (this.screen.id === "catch" && next.id !== "catch") this.catch = null;
    if (this.screen.id === "lasso") this.touch = null;
    this.screen = next;
    this.scrollY = 0;
    this.render();
    if (next.id === "home") this.resumeHunt();
    this.ensureAnimation();
  };

  Game.prototype.showDialog = function (message) {
    this.dialog = { message: String(message) };
    this.render();
  };

  Game.prototype.onAction = function (id, b) {
    if (this.wxConsent) {
      if (id === "wx-contract") this.openWxContract();
      else if (id === "wx-agree") this.finishWxConsent(true);
      else if (id === "wx-decline") this.finishWxConsent(false);
      return;
    }
    var self = this;
    var s = this.screen;
    if (id === "skip-lasso" && s.id === "lasso") return this.go(s.result);
    var daily = this.services.daily;

    if (id === "dialog-ok") {
      this.dialog = null;
      var next = this.afterDialog;
      this.afterDialog = null;
      if (next) next();
      else {
        this.render();
        this.resumeHunt();
      }
      return;
    }
    if (id === "privacy-ok") {
      try {
        this.services.storage.setItem(PRIVACY_KEY, "1");
      } catch (e) {
        /* ignore */
      }
      this.render();
      this.resumeHunt();
      return;
    }

    switch (id) {
      case "hunt":
        if (this.hunt) this.openHunt("");
        return;
      case "hunt-refresh":
        if (s.id === "hunt") this.refreshHunt(s);
        return;
      case "hunt-send":
      case "hunt-join": {
        if (s.id !== "hunt" || s.loading || !s.result) return;
        if (id === "hunt-join" && s.result.state === "join") {
          if (!this.services.remainingScans()) return this.go({ id: "home" });
          this.go({ id: "scan", friendCode: s.invite });
        } else if (id === "hunt-send" && s.result.state === "open") {
          var name = s.from.creature && s.from.creature.name;
          var sentHunt = shareMod.shareAppMessage(getWx(), {
            title: (name ? "我抓到了" + name + "！" : "一起寻宝吧！") + "你身边藏着哪只宝贝？",
            imageUrl: s.image || "share-logo.jpg",
            query: "hunt=" + s.result.code
          });
          if (!sentHunt.ok) this.showDialog(sentHunt.reason);
        }
        return;
      }
      case "scan": // 首页扫描
        if (this.services.remainingScans() <= 0) {
          var dailyNow = daily.loadDaily();
          if (dailyNow.adGranted >= AD_SCANS_CAP) {
            this.showDialog("今日广告加次已达上限");
            return;
          }
          this.watchAd(function (ar) {
            if (!ar.ok) {
              self.showDialog(ar.reason || "广告暂时不可用，请稍后再试");
              return;
            }
            var gr = daily.grantAdScan();
            self.showDialog(gr.ok ? "已获得 +1 次扫描" : gr.reason);
          });
          return;
        }
        this.go({ id: "scan" });
        return;
      case "album": // 首页百宝册 / 收录成功「去百宝册」
        if (s.id === "success") this.go({ id: "album", series: s.encounter.creature.series });
        else this.go({ id: "album", series: this.albumSeries });
        return;
      case "limited": // 首页本周限定
        this.go({ id: "limited" });
        return;
      case "limited-album": // 本周限定页：去百宝册「每周限定」分区
        this.go({ id: "album", series: "每周限定" });
        return;
      case "back":
        if (s.settling) return;
        if (s.id === "recognizing" || s.id === "encounter") this.go({ id: "scan", friendCode: s.friendCode });
        else if (s.id === "scan") this.go({ id: "home" });
        else if (s.id === "album") this.go({ id: "home" });
        else if (s.id === "limited") this.go({ id: "home" });
        else if (s.id === "detail") {
          var dc = data.getCreature(s.creatureId);
          this.go({ id: "album", series: dc ? dc.series : this.albumSeries });
        } else if (s.id === "share" || s.id === "souvenir" || s.id === "hunt") {
          this.go(s.from || { id: "home" });
        }
        return;
      case "skip-pop":
        if (s.id === "catch" && this.scene && this.scene.paper && this.scene.jumpAt !== null) {
          scenes.finishPaper(this.scene);
          this.catch.readyAt = nowMs() + 210;
          this.render();
        }
        return;
      case "found":
        if (s.id === "encounter" && this.scene && !this.scene.selected) {
          // A held touch from the hunt must not become a skip or a catch on release.
          this.touch = null;
          scenes.select(this.scene, nowMs());
          this.go({ id: "catch", encounter: s.encounter });
        }
        return;
      case "camera":
        this.pickPhoto("camera");
        return;
      case "pick-album":
        this.pickPhoto("album");
        return;
      case "retry": // 识别失败 / 看不清：重新拍一张；逃走：再试一次
        if (s.id === "flee") {
          var rr = daily.canRetry();
          if (!rr.ok || rr.kind === "none") return;
          var enc = s.encounter;
          if (rr.kind === "ad") {
            this.watchAd(function (ar) {
              if (!ar.ok) {
                self.showDialog(ar.reason || "广告暂时不可用，请稍后再试");
                return;
              }
              // 看完后再扣再试次数并回到捕捉（广告关闭后直接继续，无需再点「知道了」）
              daily.consumeRetry("ad");
              self.go({ id: "catch", encounter: enc });
            });
            return;
          }
          daily.consumeRetry(rr.kind);
          this.go({ id: "catch", encounter: enc });
          return;
        }
        this.go({ id: "scan", friendCode: s.friendCode });
        return;
      case "home":
        this.go({ id: "home" });
        return;
      case "catch":
        this.go({ id: "catch", encounter: s.encounter });
        return;
      case "stop":
        this.stopCatch();
        return;
      case "souvenir":
        if (!this.scene || s.id !== "success") return;
        this.go({ id: "souvenir", from: s, version: 0, caption: false, saving: false });
        this.prepareSouvenir(this.screen);
        return;
      case "caption":
        if (s.id !== "souvenir" || s.saving) return;
        s.caption = !s.caption;
        this.prepareSouvenir(s);
        return;
      case "save-memo":
        if (s.id !== "souvenir" || !s.path || s.saving) return;
        s.saving = true;
        this.render();
        shareMod.saveImageToAlbum(getWx(), s.path, function (r) {
          if (self.screen !== s) return;
          s.saving = false;
          self.showDialog(r.ok ? "合影已保存" : "未保存合影，可以重新尝试");
        });
        return;
      case "send-memo":
        if (s.id !== "souvenir" || !s.path || s.saving) return;
        var sent = shareMod.shareAppMessage(getWx(), {
          title: "我抓到了" + s.from.encounter.creature.name + "！", imageUrl: s.path
        });
        if (!sent.ok) this.showDialog("暂时无法分享，可以保存图片");
        return;
      case "share": {
        // 结算页 / 详情页「晒一下」：进入「晒一下」页并生成分享图
        this.openSharePage();
        return;
      }
      case "share-send": {
        this.sendShareCard();
        return;
      }
      case "share-save": {
        this.saveShareCard();
        return;
      }
      case "share-retry": {
        if (s.id === "share") this.prepareShareCard(true);
        return;
      }
      case "again":
        this.go({ id: "scan" });
        return;
      default:
        break;
    }
    if (id.indexOf("tab:") === 0) {
      this.go({ id: "album", series: id.slice(4) });
      return;
    }
    if (id.indexOf("cell:") === 0) {
      this.go({ id: "detail", creatureId: id.slice(5) });
      return;
    }
    void self;
  };

  /** 扫描页：拍照 / 从相册选择 */
  Game.prototype.pickPhoto = function (source) {
    var self = this;
    if (this.screen.id !== "scan" || (this.pendingPicker && !this.pendingPicker.retry)) return;
    var ticket = this.pendingPicker = { source: source, retry: false };
    function current() { return self.pendingPicker === ticket; }
    // A real camera session may be long. Keep its callback valid until the
    // player explicitly retries or leaves, even after buttons are unlocked.
    ticket.timer = setTimeout(function () {
      if (!current()) return;
      ticket.retry = true;
      if (!self.hidden) self.render();
    }, 8000);
    this.render();
    function done(photo, err) {
      if (!current()) return;
      clearTimeout(ticket.timer);
      self.pendingPicker = null;
      if (photo) return self.startRecognize(photo, source);
      if (err && (err.code === "privacy" || !photoMod.isCancel(err))) {
        return self.showDialog(photoMod.pickerMessage(source, err));
      }
      self.render();
    }
    try {
      this.picker(source, done, current);
    } catch (e) {
      done(null, e);
    }
  };

  // Hold only the local display image for this round. Never store it on the creature.
  Game.prototype.loadRoundPhoto = function (photo) {
    var path = typeof photo === "string" ? photo : photo && (photo.tempFilePath || photo.path);
    if (!path) return;
    try {
      var image = createImageObj();
      if (!image) return;
      this.roundPhoto = image;
      var self = this;
      image.onload = function () {
        if (self.roundPhoto === image) self.render();
      };
      image.onerror = function () {
        if (self.roundPhoto !== image) return;
        self.roundPhoto = null;
        if (self.sceneWait) self.render();
      };
      image.src = path;
    } catch (e) {
      this.roundPhoto = null;
    }
  };

  /** 对应 main.ts startRecognize：剩余次数 <= 0 时提示并回首页 */
  Game.prototype.startRecognize = function (photo, source) {
    var scan = this.screen;
    var check = this.services.canStartRecognize();
    if (!check.ok) {
      this.showDialog(check.message);
      this.go({ id: "home" });
      return;
    }
    // 验证选角后再结算本轮扫描。
    this.recognizeToken += 1;
    var token = this.recognizeToken;
    this.go({ id: "recognizing", source: source, friendCode: scan.friendCode });
    this.loadRoundPhoto(photo);
    this.runRecognize(photo, source, token);
  };

  Game.prototype.runRecognize = function (photo, source, token) {
    var self = this;
    var p;
    try {
      this.scanControl = recognizeMod.createScanControl();
      this.scanControl.recentIds = this.recentIds.slice();
      if (this.screen.friendCode) this.scanControl.friendCode = this.screen.friendCode;
      if (this.hunt && !this.services.daily.regularScans()) this.scanControl.useFriendScan = true;
      p = this.recognizer(photo, source, this.scanControl);
    } catch (e) {
      p = { ok: false, reason: "server", message: "识别服务暂时不可用" };
    }
    Promise.resolve(p).then(
      function (outcome) {
        self.finishRecognize(outcome, token);
      },
      function () {
        self.finishRecognize({ ok: false, reason: "server", message: "识别流程异常（C02）" }, token);
      }
    );
  };

  /** 已取消的扫描、无效选角和清晰无匹配的照片都不提交结算。 */
  Game.prototype.finishRecognize = function (outcome, token) {
    if (token !== this.recognizeToken) return;
    this.scanControl = null;
    var still = this.screen.id === "recognizing";
    var handled;
    try {
      handled = this.services.handleRecognizeOutcome(outcome, { stillRecognizing: still, rng: this.rng });
    } catch (e) {
      handled = { next: "error", message: "识别结果异常" };
    }
    if (handled.next === "ignored") return;
    var receipt = outcome && outcome.receipt;
    if (receipt && this.hunt && (handled.next === "encounter" ||
        (handled.next === "unknown" && !handled.clearPhoto))) {
      // 到这里已确认页面仍有效、选角可用。只在提交结算的短暂窗口内锁住返回。
      var self = this;
      var screen = this.screen;
      screen.settling = true;
      this.touch = null;
      this.render();
      this.hunt.confirm(receipt, outcome.scanDate).then(function (res) {
        if (self.screen !== screen || token !== self.recognizeToken) return;
        self.touch = null;
        var useCredit = receipt.friendAction === "spend";
        if (res && res.expired) {
          outcome.huntResult = "expired";
        } else if (useCredit && res && res.state !== "spent") {
          outcome.reason = "balance";
          handled = { next: "error", message: "好友奖励余额已变化" };
        } else {
          self.services.daily.consumeScan(useCredit, outcome.scanDate, res && res.balance);
          if (res && res.huntResult) outcome.huntResult = res.huntResult;
        }
        self.showRecognizeResult(handled, outcome);
      });
      return;
    }
    this.showRecognizeResult(handled, outcome);
  };

  Game.prototype.showRecognizeResult = function (handled, outcome) {
    var code = this.screen.friendCode;
    if (handled.next === "error") {
      if (this.hunt && outcome && outcome.reason === "balance") {
        this.services.daily.setFriendBalance(0);
        this.refreshHunt(null);
      }
      this.go({ id: "error", message: handled.message || "识别服务暂时不可用", friendCode: code });
      return;
    }
    if (handled.next === "unknown") {
      this.go({ id: "unknown", clearPhoto: handled.clearPhoto, friendCode: code });
      return;
    }
    this.scene = null;
    this.recentIds = [handled.encounter.creature.id].concat(this.recentIds).slice(0, 5);
    this.go({ id: "encounter", encounter: handled.encounter, prepare: true });
    if (code && typeof getWx().showToast === "function") {
      var msg = outcome.huntResult === "expired" ? "已过零点，本次不计入今天" :
        outcome.huntResult === "completed" ? "寻宝成功，朋友获得 1 次扫描" :
        outcome.huntResult === "closed" ? "这份邀请今天已结算" : "好友寻宝进度未确认";
      try { getWx().showToast({ title: msg, icon: "none" }); } catch (e) {}
    }
  };

  // Wait for both the local image and the two embedded layers. Never re-roll
  // the encounter or consume another scan while waiting for decoding.
  Game.prototype.prepareScene = function (enc) {
    var self = this;
    var id = enc.creature.id;
    var layers = [this.roundPhoto, this.images[id], this.images["locked/" + id]];
    var failed = layers.some(function (img) { return !img || img.__failed; });
    var ready = !failed && layers.every(function (img) { return img.width > 0 && img.height > 0; });
    if (!failed && !ready && !this.sceneWait) {
      var wait = this.sceneWait = { expired: false };
      wait.timer = setTimeout(function () {
        if (self.sceneWait !== wait) return;
        wait.expired = true;
        self.render();
      }, 2000);
    }
    if (!failed && !ready && !this.sceneWait.expired) return false;
    if (this.sceneWait) clearTimeout(this.sceneWait.timer);
    this.sceneWait = null;
    delete this.screen.prepare;
    if (ready) {
      try {
        var wx = getWx();
        var surface = wx.createOffscreenCanvas
          ? wx.createOffscreenCanvas({type: "2d", width: 268, height: 268})
          : wx.createCanvas();
        this.scene = scenes.create(this.roundPhoto, layout.sticker(surface, this.images[id], this.images["locked/" + id]),
          Math.random, id, !!OPTIONS.reducedMotion, enc.anchors, OPTIONS.photoPlacement);
        scenes.enablePaper(this.scene, !!OPTIONS.reducedMotion, function (cue) {
          if (cue === "land" && wx.vibrateShort) wx.vibrateShort({ type: "light" });
        });
      } catch (e) { this.scene = null; }
    }
    return true;
  };

  // ---------------- 捕捉 ----------------

  Game.prototype.startCatch = function (encounter) {
    var ratio = this.services.catchZoneRatio(encounter.creature.rarity);
    this.catch = {
      encounter: encounter,
      ratio: ratio,
      zoneStart: (1 - ratio) / 2,
      pos: 0,
      dir: 1,
      speed: 0.55 + (1 - ratio) * 0.35, // 越稀有略快（与浏览器版一致）
      stopped: false,
      last: nowMs(),
      readyAt: nowMs() + (this.scene ? (this.scene.jumpAt !== null ? 420 : 260) : 0),
      armed: !this.scene,
      resolved: false,
    };
  };

  Game.prototype.stopCatch = function () {
    var c = this.catch;
    if (!c || !c.armed || c.stopped || this.screen.id !== "catch") return;
    c.stopped = true;
    var enc = c.encounter;
    var cr = enc.creature;
    var hitZone = this.services.isCatchHit(c.pos, cr.rarity);
    c.hit = hitZone;
    if (hitZone) {
      var before = this.services.album.loadAlbum()[cr.id];
      var isNew = !before;
      var entry = this.services.album.addCatch(cr.id, enc.scene);
      this.showCatchResult({ id: "success", encounter: enc, entry: entry, isNew: isNew });
    } else {
      this.showCatchResult({ id: "flee", encounter: enc });
    }
  };

  Game.prototype.showCatchResult = function (result) {
    if (result.encounter.creature.id !== "niu-ma") return this.go(result);
    this.go({ id: "lasso", start: nowMs(), result: result });
  };

  Game.prototype.needsAnimation = function () {
    if (this.hidden) return false;
    return (this.screen.id === "encounter" && !!this.scene) ||
      this.screen.id === "lasso" || this.screen.id === "recognizing" ||
      (this.screen.id === "catch" && this.catch && !this.catch.stopped);
  };

  Game.prototype.ensureAnimation = function () {
    var self = this;
    if (this.animRunning || !this.needsAnimation()) return;
    this.animRunning = true;
    var loop = function (t) {
      if (!self.needsAnimation()) {
        self.animRunning = false;
        return;
      }
      try {
        if (self.screen.id === "encounter" && self.scene && self.scene.paper && self.scene.paper.ready) {
          self.onAction("found");
        }
        if (self.screen.id === "catch" && self.catch && !self.catch.stopped) {
          var c = self.catch;
          var now = nowMs();
          if (self.scene && self.scene.paper && self.scene.jumpAt !== null) c.readyAt = now + 210;
          if (now < c.readyAt) { c.last = now; self.render(); raf(loop); return; }
          if (c.pos > 0) c.armed = true;
          var dt = Math.min(32, Math.max(0, now - c.last)) / 1000;
          c.last = now;
          c.pos += c.dir * c.speed * dt;
          if (c.pos >= 1) {
            c.pos = 1;
            c.dir = -1;
          } else if (c.pos <= 0) {
            c.pos = 0;
            c.dir = 1;
          }
        }
        if (self.screen.id === "recognizing") self.spin = ((self.spin || 0) + 0.15) % (Math.PI * 2);
        self.render();
      } catch (e) {
        if (typeof console !== "undefined") console.warn("anim error", e);
      }
      raf(loop);
    };
    raf(loop);
  };

  // ---------------- 绘制基础 ----------------

  Game.prototype.addButton = function (b) {
    this.buttons.push(b);
  };

  Game.prototype.note = function (text) {
    this.texts.push(String(text));
  };

  /**
   * 按钮。style: "primary" | "secondary" | "ghost"
   */
  Game.prototype.buttonPaper = function (color, x, y, w, h) {
    var img = this.images[color];
    var ctx = this.ctx;
    if (img && img.__loaded) {
      ctx.drawImage(img, x, y, w, h);
      return;
    }
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fillStyle = color === "yellow" ? COLORS.accent : color === "pink" ? COLORS.pink : COLORS.panel2;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();
  };

  Game.prototype.drawButton = function (id, label, x, y, w, h, style, opts) {
    opts = opts || {};
    var ctx = this.ctx;
    style = style || "secondary";
    ctx.save();
    if (opts.disabled) ctx.globalAlpha = 0.45;
    if (style === "ghost") {
      doodle.underline(ctx, x + w / 2 - 30, y + h / 2 + 12, 60, COLORS.panel2);
    } else {
      this.buttonPaper(style === "primary" ? "yellow" : "blue", x, y, w, h);
    }
    ctx.fillStyle = style === "ghost" ? COLORS.muted : COLORS.text;
    var size = opts.size || (style === "primary" ? 18 : 16);
    setFont(ctx, size, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ellipsize(ctx, label, w - 12), x + w / 2, y + h / 2 + 1);
    ctx.restore();
    this.note(label);
    var b = { id: id, x: x, y: y, w: w, h: h, label: label, disabled: !!opts.disabled };
    if (opts.overlay) this.overlayButtons.push(b);
    else this.buttons.push(b);
    return b;
  };

  Game.prototype.drawBack = function (label, x, y) {
    var ctx = this.ctx;
    setFont(ctx, 15, false);
    ctx.fillStyle = COLORS.link;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y);
    var w = ctx.measureText(label).width;
    this.note(label);
    this.buttons.push({ id: "back", x: x - 6, y: y - 18, w: w + 16, h: 36, label: label });
  };

  Game.prototype.text = function (str, x, y, size, color, align, bold) {
    var ctx = this.ctx;
    setFont(ctx, size, !!bold);
    if (bold && size >= 20) {
      var width = ctx.measureText(str).width;
      doodle.underline(ctx, align === "left" ? x : x - width / 2, y + size * 0.4, width, COLORS.accent, 7);
    }
    ctx.fillStyle = color || COLORS.text;
    ctx.textAlign = align || "center";
    ctx.textBaseline = "middle";
    ctx.fillText(str, x, y);
    this.note(str);
  };

  /** 多行居中文字，返回占用高度 */
  Game.prototype.paragraph = function (str, cx, y, maxWidth, size, color, lineH, align) {
    var ctx = this.ctx;
    setFont(ctx, size, false);
    var lines = wrapText(ctx, str, maxWidth);
    lineH = lineH || size * 1.5;
    for (var i = 0; i < lines.length; i++) {
      this.text(lines[i], cx, y + lineH / 2 + i * lineH, size, color, align || "center", false);
    }
    return lines.length * lineH;
  };

  Game.prototype.chip = function (label, right, cy) {
    var ctx = this.ctx;
    setFont(ctx, 12, false);
    var w = ctx.measureText(label).width + 20;
    var h = 24;
    roundRectPath(ctx, right - w, cy - h / 2, w, h, 12);
    ctx.fillStyle = COLORS.panel2;
    ctx.fill();
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    this.text(label, right - w / 2, cy, 12, COLORS.text, "center", false);
    return w;
  };

  Game.prototype.rarityBadge = function (rarity, x, cy, alignRight) {
    var ctx = this.ctx;
    var col = RARITY_COLORS[rarity] || RARITY_COLORS.N;
    setFont(ctx, 13, true);
    var w = ctx.measureText(rarity).width + 20;
    var h = 22;
    var left = alignRight ? x - w : x;
    roundRectPath(ctx, left, cy - h / 2, w, h, 8);
    ctx.fillStyle = col.bg;
    ctx.fill();
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    this.text(rarity, left + w / 2, cy, 13, col.fg, "center", true);
    return w;
  };

  /** 存储状态：写入失败 / 读取失败 / 只能用内存存储时 degraded = true，并带提示文案 */
  /**
   * 存储读取失败相关的异常是否还在、并且可能在用户不操作时自行恢复：
   * 读取失败、读取失败期间只存在内存里的新值（deferred）、写入没抛错但回读失败的待确认 key。
   * 写入本身失败、无本地存储不在此列（前者要等下一次写入，后者不会恢复）。
   */
  Game.prototype.storageAwaitingRecovery = function (st) {
    st = st || this.storageStatus();
    if (!st || !st.degraded) return false;
    if (st.readFailed) return true;
    if (st.deferredKeys && st.deferredKeys.length > 0) return true;
    return !!(st.pendingKeys && st.pendingKeys.length > 0 && !st.writeFailed && /读取失败/.test(st.message || ""));
  };

  /**
   * 读取失败后，用定时器重试读取存储；恢复后自动重绘，
   * 让提示条和过期的隐私说明尽快消失，不依赖用户再点按钮或切回前台。
   * 只在上述状态存在时运行，恢复后停止；同一时间最多一个定时器。
   */
  Game.prototype.scheduleStorageRecoveryCheck = function () {
    var self = this;
    if (this.storageRecoveryTimer || typeof setTimeout !== "function") return;
    if (!this.storageAwaitingRecovery()) return;
    var id = setTimeout(function () {
      self.storageRecoveryTimer = null;
      try {
        self.checkStorageRecovery();
      } catch (e) {
        if (typeof console !== "undefined") console.warn("storage recovery check error", e);
      }
    }, STORAGE_RECOVERY_INTERVAL_MS);
    // Node 测试环境里不让这个定时器阻止进程退出；浏览器 / 微信里定时器是数字，没有 unref
    if (id && typeof id === "object" && typeof id.unref === "function") id.unref();
    this.storageRecoveryTimer = id;
  };

  Game.prototype.checkStorageRecovery = function () {
    var storage = this.services && this.services.storage;
    if (storage && typeof storage.getStatus === "function") {
      try {
        var sst = storage.getStatus(); // 重新探测读取；恢复后补写隐私同意、重新确认回读失败的 key
        if (sst && sst.deferredKeys && sst.deferredKeys.length > 0) {
          // 与每次重绘时相同：把读取失败期间的新进度与原来保存的数据合并写回
          this.services.daily.loadDaily();
          this.services.album.loadAlbum();
          sst = storage.getStatus();
        }
      } catch (e) {
        /* ignore */
      }
    }
    var st = this.storageStatus();
    var noticeNow = st && st.degraded && st.message ? String(st.message) : "";
    var privacyNow = false;
    try {
      privacyNow = !!this.privacyVisible();
    } catch (e) {
      privacyNow = !!this.drawnPrivacy;
    }
    if (noticeNow !== (this.drawnStorageNotice || "") || privacyNow !== !!this.drawnPrivacy) {
      this.render(); // 重绘结束时会按新状态决定是否继续定时检查
      return;
    }
    this.scheduleStorageRecoveryCheck();
  };

  Game.prototype.storageStatus = function () {
    var st = this.services && this.services.storage;
    if (!st || typeof st.getStatus !== "function") return { degraded: false, message: "" };
    try {
      return st.getStatus();
    } catch (e) {
      return { degraded: false, message: "" };
    }
  };

  /**
   * Phase 5：存储异常时在顶部显示提示条，不静默。
   * 提示条从安全区（刘海 / 状态栏）下方开始，文字按宽度换行，窄屏也不会被截断。
   * 绘制后记录矩形 storageNoticeRect（设计坐标），便于验证。
   */
  Game.prototype.renderStorageNotice = function () {
    this.storageNoticeRect = null;
    var st = this.storageStatus();
    if (!st || !st.degraded || !st.message) return;
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var safeTop = Math.max(0, Number(this.screenInfo.safeTop) || 0) / this.scale;
    var size = 12;
    var padX = 12;
    setFont(ctx, size, false);
    var lines = wrapText(ctx, st.message, Math.min(W - padX * 2, 300));
    var lineH = 17;
    var padY = 6;
    var top = safeTop + 4;
    var h = padY + lines.length * lineH + padY;
    ctx.save();
    ctx.fillStyle = "#ffd0e7";
    roundRectPath(ctx, 6, top, W - 12, h, 8);
    ctx.fill();
    for (var i = 0; i < lines.length; i++) {
      this.text(lines[i], W / 2, Math.round(top + padY + lineH / 2 + i * lineH), size, COLORS.text);
    }
    ctx.restore();
    this.storageNoticeRect = { x: 6, y: top, w: W - 12, h: h, lines: lines.slice(), safeTop: safeTop };
  };

  Game.prototype.drawCreature = function (c, x, y, w, h, mode) {
    var ctx = this.ctx;
    var img = this.images[mode === "silhouette" ? "locked/" + c.id : c.id];
    ctx.save();
    if (mode === "faded") ctx.globalAlpha = 0.55;
    if (!img || !img.__loaded) {
      doodle.mystery(ctx, x + w / 2, y + h / 2, Math.min(w, h));
    } else {
      doodle.fit(ctx, img, x, y, w, h);
    }
    ctx.restore();
  };

  Game.prototype.renderHome = function () {
    var ctx = this.ctx;
    var s = this.screenInfo;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = s.safeTop / this.scale;
    var safeBottom = s.safeBottom / this.scale;
    var left = this.refreshRemainingScans();

    var top = safeTop + 16;
    var logoH = Math.min(94, H * 0.12);
    if (doodle.fit(ctx, this.images.logo, 52, top, W - 104, logoH)) {
      this.note("宝 的 梦");
    } else {
      this.text("宝 的 梦", W / 2, top + logoH / 2, 34, COLORS.text, "center", true);
    }
    this.text("扫描身边环境，捕捉原创梗怪", W / 2, top + logoH + 16, 16, COLORS.muted);

    var btnH = 62;
    var smallH = 54;
    var noteY = H - safeBottom - 18;
    var rowY = noteY - (this.hunt ? 48 : 22) - smallH;
    var scanY = rowY - 12 - btnH;
    var statY = scanY - 29;
    var heroTop = top + logoH + 38;
    var heroH = Math.max(80, statY - 20 - heroTop);
    this.drawCreature(data.getCreature("dianche-zhi-lang"), 38, heroTop, W - 76, heroH, "normal");
    doodle.fit(ctx, this.images.star, 10, heroTop + heroH * 0.1, 40, 40);
    doodle.fit(ctx, this.images.heart, W - 50, heroTop + heroH * 0.73, 36, 36);

    var balance = this.services.daily.friendBalance();
    var stat = this.hunt ? "今日可扫描 " + left + " 次" + (balance ? " · 含好友奖励 " + balance + " 次" : "")
      : "今日剩余扫描 " + left + " / " + this.services.freeScans + "+广告";
    this.text(stat, W / 2, statY, 16, COLORS.text, "center", true);

    var margin = 18;
    var scanLabel = left > 0 ? "扫 描" : "看视频 +1 次";
    this.drawButton("scan", scanLabel, margin, scanY, W - margin * 2, btnH, "primary", { size: left > 0 ? 22 : 18 });

    var gap = 10;
    var half = (W - margin * 2 - gap) / 2;
    var progress = "";
    try {
      progress = this.services.album.progressText();
    } catch (e) {
      progress = "";
    }
    this.drawButton("album", "百宝册" + (progress ? "（" + progress + "）" : ""), margin, rowY, half, smallH, "secondary");
    this.drawLimitedEntry(margin + half + gap, rowY, half, smallH);

    if (this.hunt) this.drawButton("hunt", "好友寻宝", margin, rowY + smallH + 10, W - margin * 2, 46, "secondary");
    else this.text("云开发仍为占位 · 广告需流量主广告位", W / 2, noteY, 12, COLORS.muted);
  };

  /** 当前时间：与每日次数、百宝册使用同一个可注入的 now */
  Game.prototype.nowMs = function () {
    try {
      var t = Number(this.nowFn());
      if (isFinite(t)) return t;
    } catch (e) {
      /* fallthrough */
    }
    return Date.now();
  };

  Game.prototype.weeklyLimited = function () {
    return weeklyMod.getWeeklyLimited(this.nowMs());
  };

  /**
   * 首页「本周限定」入口：两行显示本周限定宝贝和倒计时（到下周一 0 点，北京时间）。
   * 记录按钮 label 为两行文字，便于本地验证读取。
   */
  Game.prototype.drawLimitedEntry = function (x, y, w, h) {
    var ctx = this.ctx;
    var info = this.weeklyLimited();
    var line1 = "本周限定" + (info.namesText ? " · " + info.namesText : "");
    var line2 = "还剩 " + info.countdownText;
    this.buttonPaper("pink", x, y, w, h);
    var size1 = 14;
    setFont(ctx, size1, true);
    while (size1 > 10 && ctx.measureText(line1).width > w - 12) {
      size1 -= 1;
      setFont(ctx, size1, true);
    }
    setFont(ctx, size1, true);
    this.text(ellipsize(ctx, line1, w - 12), x + w / 2, y + h / 2 - 9, size1, COLORS.text, "center", true);
    setFont(ctx, 11, false);
    this.text(ellipsize(ctx, line2, w - 12), x + w / 2, y + h / 2 + 10, 11, COLORS.warn, "center", false);
    this.buttons.push({ id: "limited", x: x, y: y, w: w, h: h, label: line1 + " / " + line2, disabled: false });
    this.weeklyEntry = { line1: line1, line2: line2, weekKey: info.weekKey, names: info.names.slice() };
  };

  /** 「本周限定」页：本周限定宝贝、本周日期范围、倒计时、更新规则。只做展示。 */
  Game.prototype.renderLimited = function () {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var m = 18;
    var info = this.weeklyLimited();
    var y0 = safeTop + 30;
    this.drawBack("← 首页", m, y0);
    this.text("本周限定", W / 2, y0, 20, COLORS.text, "center", true);
    doodle.fit(ctx, this.images.gift, W / 2 + 48, y0 - 14, 29, 28);

    var btnH = 50;
    var btnY = H - safeBottom - 24 - btnH;
    var noteText = "每周限定不进入普通扫描，暂时无法通过扫描获得";
    var noteY = btnY - 16;
    var album = this.services.album.loadAlbum();

    var y = y0 + 34;
    this.text("本周 " + info.weekRangeText, W / 2, y, 14, COLORS.muted);
    y += 26;
    this.text("距下次更新还剩 " + info.countdownText, W / 2, y, 18, COLORS.warn, "center", true);
    y += 24;
    this.text("下次更新：" + info.nextUpdateText + "（北京时间）", W / 2, y, 12, COLORS.muted);
    y += 18;

    var list = info.creatures;
    var bottom = noteY - 14;
    if (list.length === 0) {
      this.text("本周暂无限定宝贝", W / 2, (y + bottom) / 2, 16, COLORS.muted);
    } else {
      var n = list.length;
      var gap = 12;
      var cardW = n === 1 ? 220 : (W - m * 2 - gap * (n - 1)) / n;
      var textH = n === 1 ? 120 : 96;
      var artH = Math.max(80, Math.min(n === 1 ? 290 : 200, bottom - y - textH));
      var artW = Math.min(300, artH);
      if (artW > cardW) {
        artW = cardW;
        artH = artW;
      }
      var totalW = n * cardW + (n - 1) * gap;
      var x0 = (W - totalW) / 2;
      var artY = y + Math.max(0, (bottom - y - artH - textH) / 2);
      for (var i = 0; i < n; i++) {
        var c = list[i];
        var cx = x0 + i * (cardW + gap) + cardW / 2;
        this.drawCreature(c, cx - artW / 2, artY, artW, artH, "normal");
        var ty = artY + artH + 12;
        if (n === 1) {
          setFont(ctx, 22, true);
          var nw = ctx.measureText(c.name).width;
          setFont(ctx, 13, true);
          var rw = ctx.measureText(c.rarity).width + 20;
          var tw = nw + 8 + rw;
          this.text(c.name, cx - tw / 2, ty + 12, 22, COLORS.text, "left", true);
          this.rarityBadge(c.rarity, cx - tw / 2 + nw + 8, ty + 12, false);
          ty += 34;
          this.text(c.no + " · " + c.series + "系列 · 出没：" + c.scenes.map(sceneLabel).join("/"), cx, ty + 6, 13, COLORS.muted);
          ty += 22;
          ty += this.paragraph("「" + c.flavorText + "」", cx, ty, cardW + 60, 15, COLORS.flavor, 22);
          var owned = album[c.id];
          this.text(owned ? "已收录 ×" + owned.count : "尚未收录", cx, ty + 8, 13, owned ? COLORS.ok : COLORS.muted);
          ty += 22;
        } else {
          setFont(ctx, 15, true);
          this.text(ellipsize(ctx, c.name, cardW), cx, ty + 8, 15, COLORS.text, "center", true);
          ty += 24;
          this.rarityBadge(c.rarity, cx - (ctx.measureText(c.rarity).width + 20) / 2, ty + 6, false);
          ty += 22;
          this.text(album[c.id] ? "已收录" : "尚未收录", cx, ty + 6, 12, album[c.id] ? COLORS.ok : COLORS.muted);
        }
      }
    }

    this.text(noteText, W / 2, noteY, 11, COLORS.muted);
    this.drawButton("limited-album", "去百宝册 · 每周限定", m, btnY, W - m * 2, btnH, "secondary");
    this.weeklyPage = { weekKey: info.weekKey, names: info.names.slice(), countdownText: info.countdownText };
  };

  // 复用倒计时刷新，停留在次数相关页面时也会在北京时间零点重绘。
  Game.prototype.scheduleWeeklyRefresh = function () {
    var self = this;
    function needsRefresh(id) {
      return id === "home" || id === "limited" || (self.hunt && (id === "hunt" || id === "scan"));
    }
    if (this.weeklyTimer || typeof setTimeout !== "function" || !needsRefresh(this.screen.id)) return;
    var untilMidnight = 86400000 - (this.nowMs() + 8 * 3600000) % 86400000;
    var t = setTimeout(function () {
      self.weeklyTimer = null;
      var cur = self.screen.id;
      if (self.hidden || !needsRefresh(cur)) return;
      try {
        var result = self.screen.result;
        if (cur === "hunt" && result && result.date && result.date !== self.services.daily.today()) {
          self.refreshHunt(self.screen);
        } else {
          self.render();
        }
      } catch (e) {
        if (typeof console !== "undefined") console.warn("weekly refresh error", e);
      }
    }, Math.min(WEEKLY_REFRESH_INTERVAL_MS, untilMidnight));
    if (t && typeof t === "object" && typeof t.unref === "function") t.unref();
    this.weeklyTimer = t;
  };

  Game.prototype.renderWxConsent = function () {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH, H = this.designHeight;
    var mw = W - 40, x = 20, pad = 18, inner = mw - pad * 2;
    this.overlayButtons = [];
    ctx.fillStyle = "rgba(29,37,70,0.48)";
    ctx.fillRect(0, 0, W, H);
    var message = this.wxConsent.readFailed
      ? "微信暂时无法打开隐私保护指引。请重试查看，或点「不同意」返回。"
      : "压缩照片和本轮最近遇见的最多 5 个宝贝编号会发给云端 AI 选角。我们不分析人脸。仅当你选择保存合影时，才会写入相册。";
    setFont(ctx, 14, false);
    var lines = wrapText(ctx, message, inner);
    var height = 176 + lines.length * 21;
    var y = (H - height) / 2;
    roundRectPath(ctx, x, y, mw, height, 18);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();
    this.text("隐私保护提示", x + pad, y + 30, 20, COLORS.text, "left", true);
    for (var i = 0; i < lines.length; i++) {
      this.text(lines[i], x + pad, y + 64 + 21 * i, 14, COLORS.text, "left");
    }
    var bottom = y + height;
    this.drawButton("wx-contract", "查看《宝的梦隐私保护指引》", x + pad, bottom - 117, inner, 42, "ghost", { overlay: true, size: 14 });
    var half = (inner - 12) / 2;
    this.drawButton("wx-decline", "不同意", x + pad, bottom - 64, half, 46, "secondary", { overlay: true, size: 16 });
    this.drawButton("wx-agree", "同意", x + pad + half + 12, bottom - 64, half, 46, "primary", { overlay: true, size: 16, disabled: this.wxConsent.readFailed });
  };

  Game.prototype.renderPrivacy = function () {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    ctx.fillStyle = "rgba(29,37,70,0.37)";
    ctx.fillRect(0, 0, W, H);

    var pad = 16;
    var mx = 16;
    var mw = W - mx * 2;
    var body =
      "上传照片及最近遇见的最多 5 个宝贝编号供 AI 选角，不分析人脸。" +
      "使用云存储时，识别后会尝试删除临时照片，删除失败可能短暂留存。" +
      "只有主动选择保存或分享合影时，合影才会保存或分享。";
    if (this.hunt) body += "好友寻宝按微信身份记录参与进度和奖励余额，不向朋友发送照片。";
    setFont(ctx, 13, false);
    var lines = wrapText(ctx, body, mw - pad * 2);
    var lineH = 21;
    var mh = pad + 30 + 10 + lines.length * lineH + 16 + 50 + pad;
    var my = H - safeBottom - 16 - mh;
    roundRectPath(ctx, mx, my, mw, mh, 18);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();
    this.text("隐私说明", mx + pad, my + pad + 15, 20, COLORS.text, "left", true);
    for (var i = 0; i < lines.length; i++) {
      this.text(lines[i], mx + pad, my + pad + 30 + 10 + lineH / 2 + i * lineH, 13, COLORS.muted, "left");
    }
    this.drawButton("privacy-ok", "同意并继续", mx + pad, my + mh - pad - 50, mw - pad * 2, 50, "primary", { overlay: true });
  };

  Game.prototype.renderScan = function () {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var ctx = this.ctx;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var m = 18;
    var y = safeTop + 30;
    this.drawBack("← 返回", m, y);
    this.chip(this.screen.friendCode ? "好友寻宝" : "拍照识别", W - m, y);
    y += 40;
    this.text("扫描", m, y, 22, COLORS.text, "left", true);
    y += 24;
    y += this.paragraph(
      this.screen.friendCode ? "扫出宝贝就完成好友寻宝。照片不会发给朋友。" : "拍下身边的环境，看看附近藏着哪只宝贝。",
      m, y, W - m * 2, 13, COLORS.muted, 20, "left"
    );
    y += 12;

    // 拍照区（只有拍照和从相册选择，没有场景按钮）
    var panelH = H - y - 24 - this.screenInfo.safeBottom / this.scale;
    var inner = m;
    var innerW = W - inner * 2;
    var frameH = Math.max(80, Math.min(310, panelH - 198));
    var frameTop = y + Math.max(0, (panelH - 170 - frameH) / 2);
    roundRectPath(ctx, inner, frameTop, innerW, frameH, 18);
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();
    ctx.restore();
    doodle.fit(ctx, this.images.camera, W / 2 - 94, frameTop + 10, 188, frameH - 20);
    var by = frameTop + frameH + 14;
    var pending = this.pendingPicker;
    var busy = pending && !pending.retry;
    var camera = busy && pending.source === "camera" ? "正在打开相机…" : "拍照";
    var album = busy && pending.source === "album" ? "正在打开相册…" : "从相册选一张";
    this.drawButton("camera", camera, inner, by, innerW, 54, "primary", { disabled: !!busy });
    this.drawButton("pick-album", album, inner, by + 64, innerW, 50, "secondary", { disabled: !!busy });
    var hint = pending && pending.retry ? "微信还没有返回照片，可以再次点击重试" :
      "今日剩余扫描 " + this.refreshRemainingScans() + " 次 · 照片用于识别和本轮展示";
    this.text(hint, W / 2, by + 64 + 50 + 20, 12, COLORS.muted);
  };

  Game.prototype.renderRecognizing = function () {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var top = Math.max(92, H * 0.16);
    var height = H * 0.55;
    var settling = !!this.screen.settling;
    this.drawButton("back", "返回", 16, top - 52, 76, 40, "secondary", { disabled: settling });
    ctx.save();
    ctx.lineWidth = 3;
    var displayed = false;
    try {
      displayed = doodle.fit(ctx, this.roundPhoto, 16, top, W - 32, height);
    } catch (e) {
      this.roundPhoto = null;
    }
    if (displayed) {
      var bounds = layout.fit({ x:16, y:top, w:W-32, h:height }, this.roundPhoto.width, this.roundPhoto.height);
      var line = Math.min(3, bounds.h);
      var y = bounds.y + (bounds.h - line) * (1 - Math.cos(this.spin || 0)) / 2;
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(bounds.x, y, bounds.w, line);
    } else {
      doodle.fit(ctx, this.images.camera, W / 2 - 68, H / 2 - 110, 136, 150);
    }
    ctx.restore();
    this.text(settling ? "正在确认次数…" : "识别中…", W / 2, top + height + 36, 22, COLORS.text, "center", true);
    this.text("附近好像有什么东西……", W / 2, top + height + 68, 14, COLORS.muted);
  };

  Game.prototype.renderError = function (message) {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var cy = H / 2 - 60;
    doodle.fit(this.ctx, this.images["fangdai-long"], W / 2 - 83, cy - 188, 166, 160);
    this.text("识别失败", W / 2, cy, 22, COLORS.text, "center", true);
    var hint = "，请重试。\n本次不扣扫描次数。";
    this.paragraph(message + hint, W / 2, cy + 22, W - 48, 13, COLORS.muted, 21);
    this.drawButton("retry", "重新拍一张", 18, cy + 90, W - 36, 52, "primary");
    this.drawButton("home", "回首页", 18, cy + 152, W - 36, 50, "secondary");
  };

  Game.prototype.renderUnknown = function () {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var cy = H / 2 - 60;
    doodle.fit(this.ctx, this.images["lukou-ge"], W / 2 - 83, cy - 188, 166, 160);
    this.text("这次没找到宝贝", W / 2, cy, 22, COLORS.text, "center", true);
    var message = this.screen.clearPhoto
      ? "认出了环境，但没有匹配的宝贝。\n本次不扣扫描次数。"
      : "画面看不清，本次已用 1 次扫描。\n换个角度，试试拍下更多环境细节。";
    this.paragraph(message, W / 2, cy + 22, W - 48, 13, COLORS.muted, 21);
    this.drawButton("retry", "重新拍一张", 18, cy + 90, W - 36, 52, "primary");
    this.drawButton("home", "回首页", 18, cy + 152, W - 36, 50, "secondary");
  };

  Game.prototype.renderEncounter = function (enc) {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var c = enc.creature;
    var m = 18;
    var y = safeTop + 30;
    if (this.screen.prepare && !this.prepareScene(enc)) {
      this.drawButton("back", "返回", 16, Math.max(40, H * 0.16 - 52), 76, 40, "secondary");
      this.text("发现宝贝了！", W/2, H/2, 22, COLORS.text, "center", true);
      return;
    }
    if (this.scene) {
      var top = Math.max(92, H * 0.16);
      var area = { x: 16, y: top, w: W - 32, h: H * 0.55 };
      var targets;
      try {
        targets = scenes.draw(this.ctx, this.scene, area, nowMs(), !this.hidden);
      } catch (e) { targets = null; }
      if (targets) {
        this.drawButton("back", "返回", 16, top - 52, 76, 40, "secondary");
        for (var j = 0; j < targets.length; j++) {
          var b = targets[j];
          this.addButton({ id: "found", label: "点中宝贝", x: b.x, y: b.y, w: b.w, h: b.h });
        }
        this.text(this.scene.paper ? "咦？什么东西在动？" : "找到它，点一下！", W/2, top + area.h + 36, 22, COLORS.text, "center", true);
        this.text(this.scene.paper ? "点一下裂口，或者等它自己钻出来" : "仔细看看照片里藏着谁", W/2, top + area.h + 68, 14, COLORS.muted);
        return;
      }
      this.scene = null;
    }
    this.chip("出没：" + sceneLabel(enc.scene), m + this.chipWidth("出没：" + sceneLabel(enc.scene)), y);
    this.rarityBadge(c.rarity, W - m, y, true);
    var btnY = H - safeBottom - 24 - 56;
    var areaTop = y + 24;
    var artH = Math.min(340, btnY - areaTop - 110);
    var artW = Math.min(300, artH);
    var artY = areaTop + Math.max(0, (btnY - 100 - areaTop - artH) / 2);
    this.drawCreature(c, (W - artW) / 2, artY, artW, artH, "normal");
    var ty = artY + artH + 10;
    this.text(c.name, W / 2, ty + 18, 22, COLORS.text, "center", true);
    this.paragraph("「" + c.flavorText + "」", W / 2, ty + 34, W - 48, 15, COLORS.flavor, 22);
    this.drawButton("catch", "开始捕捉", m, btnY, W - m * 2, 56, "primary");
  };

  Game.prototype.chipWidth = function (label) {
    setFont(this.ctx, 12, false);
    return this.ctx.measureText(label).width + 20;
  };

  Game.prototype.renderCatch = function (enc) {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var c = enc.creature;
    var m = 18;
    if (!this.catch || this.catch.encounter !== enc) this.startCatch(enc);
    var cs = this.catch;
    var paper = this.scene && this.scene.paper;
    if (paper && this.scene.jumpAt !== null) {
      var top = Math.max(92, H * 0.16);
      if (!this.hidden) scenes.reveal(ctx, this.scene, {x:16,y:top,w:W-32,h:H*.55}, nowMs());
      if (this.scene.jumpAt !== null) {
        this.drawButton("skip-pop", "跳过动画", 16, top-52, 112, 40, "secondary");
        return;
      }
      cs.readyAt = nowMs() + 210;
    }
    var y = safeTop + 30;
    setFont(ctx, 16, true);
    this.text(c.name, m, y, 16, COLORS.text, "left", true);
    var nw = ctx.measureText(c.name).width;
    this.rarityBadge(c.rarity, m + nw + 8, y, false);

    var btnY = H - safeBottom - 24 - 56;
    var wrapH = 78;
    var wrapY = btnY - 16 - wrapH;
    var areaTop = y + 20;
    var artH = Math.min(280, wrapY - areaTop - 50);
    var artW = Math.min(260, artH);
    artH = artW;
    var artY = areaTop + Math.max(0, (wrapY - 40 - areaTop - artH) / 2);
    if (paper) {
      artY = areaTop + 8;
      artH = Math.max(110, wrapY-artY-42);
    }
    if (this.scene) {
      scenes.reveal(ctx, this.scene, { x: m, y: artY, w: W - 2*m, h: artH }, nowMs());
    } else {
      this.drawCreature(c, (W - artW) / 2, artY, artW, artH, "normal");
    }
    this.text(paper ? "「都下班了，怎么还能碰到我？」" : "点屏幕停下指针", W / 2, artY + artH + 22, 13, COLORS.muted);

    roundRectPath(ctx, m, wrapY, W - m * 2, wrapH, 14);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    var bx = m + 16;
    var bw = W - m * 2 - 32;
    var by = wrapY + 16;
    var bh = 28;
    roundRectPath(ctx, bx, by, bw, bh, 14);
    ctx.fillStyle = "#f4f5ff";
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, bx, by, bw, bh, 14);
    ctx.clip();
    var start = bx + cs.zoneStart * bw;
    var zoneW = cs.ratio * bw;
    ctx.fillStyle = COLORS.green;
    ctx.fillRect(start, by, zoneW, bh);
    ctx.beginPath();
    ctx.rect(start, by, zoneW, bh);
    ctx.clip();
    ctx.strokeStyle = "#4dd881";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (var dx = 0; dx < zoneW + bh; dx += 5) {
      ctx.moveTo(start + dx, by);
      ctx.lineTo(start + dx - 18, by + bh);
    }
    ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.border;
    roundRectPath(ctx, bx, by, bw, bh, 14);
    ctx.stroke();
    var px = bx + cs.pos * bw;
    ctx.fillStyle = "#dc1046";
    ctx.fillRect(px - 2, by - 4, 4, bh + 8);
    this.text("成功区域 " + Math.round(cs.ratio * 100) + "% · 点任意处停止", W / 2, wrapY + 60, 13, COLORS.muted);
    this.catchBar = { x: bx, w: bw, zoneStart: cs.zoneStart, ratio: cs.ratio };

    this.drawButton("stop", "停下！", m, btnY, W - m * 2, 56, "primary");
  };

  Game.prototype.renderLasso = function (s) {
    var elapsed = (s.pausedAt != null ? s.pausedAt : nowMs()) - s.start;
    if (elapsed >= lasso.duration) return this.go(s.result);
    var ctx = this.ctx;
    var top = this.screenInfo.safeTop / this.scale;
    var avail = this.designHeight - top - this.screenInfo.safeBottom / this.scale;
    var scale = Math.min((DESIGN_WIDTH - 28) / lasso.width, (avail - 136) / lasso.height);
    if (scale <= 0) return this.go(s.result);
    var y = top + (avail - lasso.height * scale) / 2;
    this.text("牛马下班大作战", DESIGN_WIDTH / 2, y - 34, 21, COLORS.text, "center", true);
    ctx.save();
    try {
      ctx.translate((DESIGN_WIDTH - lasso.width * scale) / 2, y);
      ctx.scale(scale, scale);
      lasso.draw(ctx, elapsed, s.result.id === "success");
    } catch (err) {
      ctx.restore();
      return this.go(s.result);
    }
    ctx.restore();
    this.drawButton("skip-lasso", "跳过动画", (DESIGN_WIDTH - 132) / 2,
      y + lasso.height * scale + 16, 132, 44, "ghost");
  };

  Game.prototype.prepareSouvenir = function (s) {
    if (this.screen !== s || s.id !== "souvenir") return;
    var self = this;
    var token = ++s.version;
    s.path = "";
    s.message = "正在生成合影…";
    try {
      s.preview = scenes.compose(this.createOffscreenCanvas(), this.scene,
        s.caption ? s.from.encounter.creature.flavorText : "");
      if (!s.preview) throw new Error("canvas");
      shareCardMod.exportCanvasImage(getWx(), s.preview, function (r) {
        if (self.screen !== s || token !== s.version) return;
        if (r.ok && r.path && !r.dataUrl) s.path = r.path;
        s.message = s.path ? "" : "合影导出失败，请返回重试";
        self.render();
      });
    } catch (e) {
      s.message = "无法生成合影，请返回重试";
    }
    this.render();
  };

  Game.prototype.renderSouvenir = function (s) {
    var top = this.screenInfo.safeTop / this.scale + 32;
    var bottom = this.designHeight - this.screenInfo.safeBottom / this.scale - 18;
    var w = DESIGN_WIDTH, half = (w-46)/2;
    this.text("这次的合影",w/2,top,22,COLORS.text,"center",true);
    this.text("合影会包含你拍到的周围环境",w/2,top+34,14,COLORS.muted);
    if (s.preview) doodle.fit(this.ctx,s.preview,18,top+56,w-36,bottom-top-254);
    if (s.message) this.text(s.message,w/2,bottom-179,13,COLORS.muted);
    this.drawButton("caption",s.caption ? "去掉梗文案" : "加一句梗文案",18,bottom-155,w-36,44,"ghost",{disabled:s.saving});
    this.drawButton("save-memo","保存图片",18,bottom-100,half,48,"primary",{disabled:!s.path || s.saving});
    this.drawButton("send-memo","分享合影",28+half,bottom-100,half,48,"secondary",{disabled:!s.path || s.saving});
    this.drawButton("back","返回结算",18,bottom-44,w-36,44,"ghost");
  };

  Game.prototype.renderSuccess = function (s) {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var enc = s.encounter;
    var c = enc.creature;
    var m = 18;
    this.text("收录成功", W / 2, safeTop + 40, 22, COLORS.text, "center", true);
    var bottomBlock = safeBottom + 18 + 44 + 8 + 50 + 10 + 50;
    var top = safeTop + 64;
    var avail = H - bottomBlock - top;
    var artH = Math.max(120, Math.min(320, avail - 150));
    var artW = Math.min(300, artH);
    var artY = top + Math.max(0, (avail - artH - 150) / 2);
    this.drawCreature(c, (W - artW) / 2, artY, artW, artH, "normal");
    var ty = artY + artH + 8;
    setFont(this.ctx, 22, true);
    var nw = this.ctx.measureText(c.name).width;
    setFont(this.ctx, 13, true);
    var rw = this.ctx.measureText(c.rarity).width + 20;
    var total = nw + 8 + rw;
    this.text(c.name, W / 2 - total / 2, ty + 18, 22, COLORS.text, "left", true);
    this.rarityBadge(c.rarity, W / 2 - total / 2 + nw + 8, ty + 18, false);
    ty += 40;
    var chipLabel = s.isNew ? "NEW" : "重复 ×" + s.entry.count;
    this.chip(chipLabel, W / 2 + this.chipWidth(chipLabel) / 2, ty + 4);
    ty += 20;
    ty += this.paragraph("「" + c.flavorText + "」", W / 2, ty, W - 48, 15, COLORS.flavor, 22);
    this.text(c.no + " · " + c.series + " · " + sceneLabel(enc.scene), W / 2, ty + 10, 13, COLORS.muted);

    var y1 = H - bottomBlock + 0;
    var gap = 10;
    var half = (W - m * 2 - gap) / 2;
    this.drawButton("share", "晒一下", m, y1, this.scene ? half : W - m * 2, 50, "secondary");
    if (this.scene) this.drawButton("souvenir", "查看合影", m + half + gap, y1, half, 50, "primary");
    this.drawButton("again", "再扫一次", m, y1 + 60, half, 50, "secondary");
    this.drawButton("album", "去百宝册", m + half + gap, y1 + 60, half, 50, "primary", { size: 16 });
    this.drawButton("home", "回首页", m, y1 + 118, W - m * 2, 44, "ghost");
  };

  Game.prototype.renderFlee = function (enc) {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var c = enc.creature;
    var retry = this.services.daily.canRetry();
    var artH = 220;
    var artW = Math.min(215, artH);
    artH = artW;
    var blockH = 30 + 16 + artH + 12 + 20 + 20 + 52 + 10 + 50;
    var top = Math.max(30, (H - blockH) / 2);
    this.text("它跑掉了", W / 2, top + 15, 22, COLORS.text, "center", true);
    var ay = top + 46;
    this.drawCreature(c, (W - artW) / 2, ay, artW, artH, "faded");
    this.text(c.name + " 溜走了", W / 2, ay + artH + 22, 13, COLORS.muted);
    var by = ay + artH + 44;
    var label = retry.kind === "free" ? "再试一次（今日免费）" : retry.kind === "ad" ? "看视频再试" : "今日再试已用完";
    this.drawButton("retry", label, 18, by, W - 36, 52, "primary", { disabled: !retry.ok });
    this.drawButton("home", "返回首页", 18, by + 62, W - 36, 50, "secondary");
  };

  Game.prototype.renderAlbum = function (series) {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var m = 18;
    this.albumSeries = series;
    var album = this.services.album.loadAlbum();
    var list = data.creaturesBySeries(series);
    var ownedInSeries = list.filter(function (c) {
      return !!album[c.id];
    }).length;

    // 头部依次为：返回栏、说明、系列分页、系列进度
    var y0 = safeTop + 30;
    var tabsY = y0 + 58;
    var progressY = tabsY + 34;
    var headerBottom = progressY + 16;
    var cols = 3;
    var gap = 10;
    var cellW = (W - m * 2 - gap * (cols - 1)) / cols;
    var cellH = cellW * 0.92 + 44;
    var rows = Math.ceil(list.length / cols);
    var contentH = rows * cellH + Math.max(0, rows - 1) * gap + 16;
    var viewH = H - safeBottom - headerBottom;
    this.maxScroll = Math.max(0, contentH - viewH);
    if (this.scrollY > this.maxScroll) this.scrollY = this.maxScroll;

    // 网格（可滚动）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, headerBottom, W, viewH + safeBottom);
    ctx.clip();
    var self = this;
    list.forEach(function (c, i) {
      var col = i % cols;
      var row = Math.floor(i / cols);
      var x = m + col * (cellW + gap);
      var y = headerBottom + 4 + row * (cellH + gap) - self.scrollY;
      if (y > H || y + cellH < headerBottom) return;
      var owned = album[c.id];
      var artH = cellW * 0.92;
      var artW = Math.min(300, artH);
      var artX = x + (cellW - artW) / 2;
      var artY = y + 4;
      ctx.save();
      if (owned) {
        self.drawCreature(c, artX, artY, artW, artH, "normal");
        var nm = c.name + (owned.count > 1 ? " ×" + owned.count : "");
        setFont(ctx, 12, false);
        self.text(ellipsize(ctx, nm, cellW - 6), x + cellW / 2, artY + artH + 16, 12, COLORS.text);
        self.buttons.push({ id: "cell:" + c.id, x: x, y: y, w: cellW, h: cellH, label: c.name, clipTop: headerBottom });
      } else {
        // 未获得：显示剪影，并提示出没场景
        self.drawCreature(c, artX, artY, artW, artH, "silhouette");
        self.text("？？？", x + cellW / 2, artY + artH + 14, 12, COLORS.muted);
        var hint = "据说在" + c.scenes.map(function (sc) {
          return sceneLabel(sc);
        }).join("/") + "出没";
        setFont(ctx, 10, false);
        self.text(ellipsize(ctx, hint, cellW - 2), x + cellW / 2, artY + artH + 30, 10, COLORS.muted);
      }
      ctx.restore();
    });
    ctx.restore();

    // 固定头部
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, headerBottom);
    this.drawBack("← 首页", m, y0);
    var heading = "百宝册 " + this.services.album.progressText();
    this.text(heading, W - m, y0, 18, COLORS.text, "right", true);
    doodle.fit(ctx, this.images.book, W - m - ctx.measureText(heading).width - 36, y0 - 14, 30, 28);
    this.text("点开已收录的宝贝，看看第一次相遇的地方。", m, y0 + 30, 13, COLORS.muted, "left");
    // 系列分页
    var tx = m;
    var ty = tabsY;
    data.SERIES_ORDER.forEach(function (sr) {
      setFont(ctx, 13, sr === series);
      var tw = ctx.measureText(sr).width + 21;
      roundRectPath(ctx, tx, ty - 16, tw, 32, 8);
      if (sr === series) {
        ctx.fillStyle = COLORS.accent;
        ctx.fill();
      } else {
        ctx.fillStyle = COLORS.panel;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = COLORS.border;
        ctx.stroke();
      }
      self.text(sr, tx + tw / 2, ty, 13, COLORS.text, "center", sr === series);
      self.buttons.push({ id: "tab:" + sr, x: tx, y: ty - 16, w: tw, h: 32, label: sr });
      tx += tw + 6;
    });
    this.text(series + " " + ownedInSeries + " / " + list.length, W / 2, progressY, 14, COLORS.text);

    // 被头部遮住的格子不响应点击
    this.buttons = this.buttons.filter(function (b) {
      if (b.clipTop == null) return true;
      return b.y + b.h > b.clipTop + 4;
    });
  };

  Game.prototype.renderDetail = function (creatureId) {
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    var safeTop = this.screenInfo.safeTop / this.scale;
    var safeBottom = this.screenInfo.safeBottom / this.scale;
    var m = 18;
    var c = data.getCreature(creatureId);
    var entry = this.services.album.loadAlbum()[creatureId];
    if (!c || !entry) {
      this.screen = { id: "album", series: this.albumSeries };
      this.renderAlbum(this.albumSeries);
      return;
    }
    var y0 = safeTop + 30;
    this.drawBack("← 百宝册", m, y0);
    this.text(c.no, W - m, y0, 14, COLORS.text, "right");
    var btnY = H - safeBottom - 24 - 50;
    var top = y0 + 24;
    var avail = btnY - 16 - top;
    var artH = Math.max(140, Math.min(340, avail - 170));
    var artW = Math.min(300, artH);
    var artY = top + Math.max(0, (avail - artH - 170) / 2);
    this.drawCreature(c, (W - artW) / 2, artY, artW, artH, "normal");
    var ty = artY + artH + 10;
    setFont(this.ctx, 22, true);
    var nw = this.ctx.measureText(c.name).width;
    setFont(this.ctx, 13, true);
    var rw = this.ctx.measureText(c.rarity).width + 20;
    var total = nw + 8 + rw;
    this.text(c.name, W / 2 - total / 2, ty + 14, 22, COLORS.text, "left", true);
    this.rarityBadge(c.rarity, W / 2 - total / 2 + nw + 8, ty + 14, false);
    ty += 36;
    this.text(c.series + " · 拥有 ×" + entry.count, W / 2, ty + 6, 13, COLORS.muted);
    ty += 18;
    ty += this.paragraph("「" + c.flavorText + "」", W / 2, ty, W - 48, 15, COLORS.flavor, 22);
    var date = formatShanghai(entry.firstCaughtAt);
    this.text("首次：" + date, W / 2, ty + 10, 13, COLORS.muted);
    this.text("场景：" + sceneLabel(entry.firstCaughtScene), W / 2, ty + 30, 13, COLORS.muted);
    this.drawButton("share", "晒一下", m, btnY, W - m * 2, 50, "secondary");
  };

  Game.prototype.renderDialog = function () {
    var ctx = this.ctx;
    var W = DESIGN_WIDTH;
    var H = this.designHeight;
    ctx.fillStyle = "rgba(29,37,70,0.37)";
    ctx.fillRect(0, 0, W, H);
    var mw = W - 64;
    setFont(ctx, 15, false);
    var lines = wrapText(ctx, this.dialog.message, mw - 40);
    var lineH = 23;
    var mh = 28 + lines.length * lineH + 20 + 46 + 20;
    var mx = 32;
    var my = (H - mh) / 2;
    roundRectPath(ctx, mx, my, mw, mh, 16);
    ctx.fillStyle = COLORS.panel;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.border;
    ctx.stroke();
    for (var i = 0; i < lines.length; i++) {
      this.text(lines[i], W / 2, my + 28 + lineH / 2 + i * lineH, 15, COLORS.text);
    }
    this.drawButton("dialog-ok", "知道了", mx + 20, my + mh - 66, mw - 40, 46, "primary", { overlay: true, size: 16 });
  };

  /** 首页显示的剩余次数：每次绘制时从每日次数逻辑读取（跨北京时间日期会自动重置） */
  Game.prototype.refreshRemainingScans = function () {
    try {
      this.remainingScans = this.services.remainingScans();
    } catch (e) {
      if (typeof console !== "undefined") console.warn("读取每日次数失败", e);
    }
    return this.remainingScans;
  };

  Game.prototype.render = function () {
    var ctx = this.ctx;
    var s = this.screenInfo;
    var k = this.scale * s.dpr;
    this.buttons = [];
    this.overlayButtons = [];
    this.texts = [];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);

    ctx.save();
    ctx.fillStyle = "#ffcfda";
    ctx.fillRect(7, 0, 1, this.designHeight);
    ctx.fillStyle = "#bed5f1";
    for (var lineY = 8; lineY < this.designHeight; lineY += 22) {
      ctx.fillRect(DESIGN_WIDTH - 7, lineY, 2, 2);
    }
    ctx.restore();

    // 读取失败后若存储已恢复，借每次重绘重新读取，把读取失败期间的新进度与原来保存的数据合并写回
    var storageKeys = this.services.storage;
    if (storageKeys && typeof storageKeys.getStatus === "function") {
      try {
        var sst = storageKeys.getStatus();
        if (sst && sst.deferredKeys && sst.deferredKeys.length > 0) {
          this.services.daily.loadDaily();
          this.services.album.loadAlbum();
        }
      } catch (e) {
        /* ignore */
      }
    }

    var sc = this.screen;
    switch (sc.id) {
      case "home":
        this.renderHome();
        break;
      case "scan":
        this.renderScan();
        break;
      case "recognizing":
        this.renderRecognizing();
        break;
      case "unknown":
        this.renderUnknown();
        break;
      case "error":
        this.renderError(sc.message);
        break;
      case "encounter":
        this.renderEncounter(sc.encounter);
        break;
      case "catch":
        this.renderCatch(sc.encounter);
        break;
      case "lasso":
        this.renderLasso(sc);
        return;
      case "souvenir":
        this.renderSouvenir(sc);
        break;
      case "success":
        this.renderSuccess(sc);
        break;
      case "flee":
        this.renderFlee(sc.encounter);
        break;
      case "album":
        this.renderAlbum(sc.series);
        break;
      case "detail":
        this.renderDetail(sc.creatureId);
        break;
      case "share":
        this.renderShare(sc);
        break;
      case "hunt":
        this.renderHunt(sc);
        break;
      case "limited":
        this.renderLimited();
        break;
      default:
        this.screen = { id: "home" };
        this.renderHome();
    }

    this.drawnPrivacy = false;
    if (this.privacyVisible()) {
      this.renderPrivacy();
      this.drawnPrivacy = true;
    }
    if (this.dialog) this.renderDialog();
    this.renderStorageNotice();
    if (this.wxConsent) this.renderWxConsent();
    var noticeSt = this.storageStatus();
    this.drawnStorageNotice = this.storageNoticeRect && noticeSt ? String(noticeSt.message || "") : "";
    this.ensureAnimation();
    this.scheduleStorageRecoveryCheck();
    this.scheduleWeeklyRefresh();
  };

  var game = new Game();
  global.__BAOS_GAME__ = game; // 便于本地验证脚本读取状态
})(typeof GameGlobal !== "undefined" ? GameGlobal : typeof globalThis !== "undefined" ? globalThis : this);
