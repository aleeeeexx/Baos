// Shared by the WeChat canvas, web game and offline story preview.
// The scene has its own 540 × 480 coordinate space. Time is in milliseconds.
(function (root) {
  "use strict";
  const W = 540, H = 480, duration = 2450;
  const ink = "#221d27", paper = "#fffef8", red = "#f34949", gold = "#ffca39", blue = "#59cdf7";
  const { sin, cos, PI } = Math;
  const clamp = n => Math.max(0, Math.min(n, 1));
  const mix = (a, b, n) => a + (b - a) * n;
  const smooth = n => n * n * (3 - 2 * n);

  function draw(ctx, ms, hit, pose) {
    const t = pose ? ms : Math.min(duration, Math.max(0, ms));
    const part = (a, b) => clamp((t - a) / (b - a));
    const ease = (a, b) => smooth(part(a, b));
    const wobble = sin(Math.floor(t / 85) * 4.2);
    const frame = (x, y, angle, sx, sy, paint) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(sx, sy);
      paint();
      ctx.restore();
    };
    function finish(fill, weight = 3.3, color = ink) {
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (weight) { ctx.lineWidth = weight; ctx.strokeStyle = color; ctx.stroke(); }
    }
    // Two numbers are a line endpoint, four are a quadratic, six are a cubic.
    function path(points, fill, weight, color) {
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) {
        const p = points[i];
        if (p.length === 2) ctx.lineTo(...p);
        else if (p.length === 4) ctx.quadraticCurveTo(...p);
        else ctx.bezierCurveTo(...p);
      }
      if (fill) ctx.closePath();
      finish(fill, weight, color);
    }
    const line = (points, width, color) => path(points, null, width, color);
    function oval(x, y, rx, ry, fill, width, color, angle = 0) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, angle, 0, 2 * PI);
      finish(fill, width, color);
    }
    const dot = (x, y, r, color = ink) => oval(x, y, r, r, color, 0);
    function label(msg, x, y, size, color = ink) {
      ctx.fillStyle = color;
      ctx.font = 'bold ' + size + 'px "Kaiti SC","KaiTi","AR PL KaitiM GB","PingFang SC",sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(msg, x, y);
    }
    function star(x, y, r, color, angle = 0) {
      const points = [];
      for (let j = 0; j < 10; j++) {
        const a = angle + j * PI / 5 - PI / 2;
        const size = j % 2 ? r * .48 : r;
        points.push([x + cos(a) * size, y + sin(a) * size]);
      }
      path(points, color, 2.4);
    }
    function office() {
      ctx.fillStyle = "#fffcf2";
      ctx.fillRect(0, 0, W, H);
      for (let y = 10; y < H; y += 27) line([[0, y], [W, y]], 1, "#dce9ed");
      line([[24, 0], [24, H]], 1.5, "#ffcac4");
      // Light pencil office furniture stays behind the performers.
      const grey = "#afbdca";
      line([[0, 329], [540, 326]], 2, grey);
      for (const x of [12, 222, 444]) {
        frame(x, 252, -.02, 1, 1, () => {
          path([[0, 0], [85, -2], [83, 52], [2, 52]], "#edf5f7", 2.3, grey);
          line([[9, 9], [75, 7], [75, 40], [9, 41], [9, 9]], 1.8, grey);
          line([[43, 53], [42, 65], [26, 66], [60, 66]], 3, grey);
          line([[24, 74], [75, 72]], 3, grey);
          line([[14, 26], [28, 13]], 4, "#fff");
          line([[23, 30], [38, 14]], 2, "#fff");
        });
      }
      line([[0, 338], [540, 336]], 2, grey);
      for (const x of [126, 398]) {
        line([[x, 325], [x + 2, 289], [x + 27, 289], [x + 26, 325], [x, 325]], 2, grey);
        line([[x + 27, 296], [x + 45, 296, x + 39, 312, x + 27, 312]], 2, grey);
        line([[x + 12, 282], [x + 23, 270, x - 1, 267, x + 18, 258]], 2, grey);
      }
      frame(454, 48, .055, 1, 1, () => {
        path([[-56,-22],[54,-24],[57,21],[-53,24]], paper, 2.6);
        line([[-44,11],[45,9]], 10, "#fff08a");
        label("18:00", 0, 2, 28);
        line([[-62,-9],[-76,-16]], 3, red);
        line([[-60,-22],[-69,-36]], 3, red);
      });
    }
    function bubble(x, y, msg, tilt, color) {
      frame(x, y, tilt + .018 * wobble, 1, 1, () => {
        const r = 18 + msg.length * 12;
        path([[-r,1],[-r-5,-38,r+5,-39,r,2],[r,21,r-12,25,10,27],
          [-7,41],[-5,26],[-r,28,-r,1]], color, 3);
        label(msg, 0, 2, 23);
      });
    }
    function cow(kick, shock, run) {
      const stride = sin(t * .041) * kick;
      frame(80, -25, -.45 * kick + .24 * sin(t * .019), 1, 1, () => {
        line([[0,0],[23,-20,38,10,45,25]], 6);
        for (let j = 0; j < 6; j++) {
          line([[12, -5], [38, -14 + j * 4, 49, 3 + j * 3, 50 - j * 4, 36 + j]], 3, j % 2 ? ink : gold);
        }
      });
      for (let i = 0; i < 4; i++) {
        const swing = stride * (i % 2 ? 1 : -1);
        frame([-42, -12, 47, 71][i], 9, swing * .82 + .3 * shock, 1, 1, () => {
          path([[-8,0],[-5,39],[7,40],[9,0]], paper, 3);
          path([[-6,31],[7,32],[9,40],[-9,41]], ink, 2);
          line([[0,36],[0,40]], 1.5, paper);
        });
      }
      path([[-61,-24],[-47,-56,18,-40,54,-48],[94,-50,107,18,65,20],
        [30,22,-7,26,-44,20],[-63,13,-66,-10,-61,-24]], paper, 4);
      path([[26,-44],[37,-28,15,-22,32,-15],[40,-9,46,-31,51,-26],
        [69,-14,73,-39,60,-46],[49,-49,26,-44]], ink, 2);
      line([[34,-37],[42,-43],[34,-28],[52,-41],[48,-34],[59,-42]], 1.4, "#aaa5ae");
      frame(-29, -30, -.16 - .55 * stride + .48 * shock, 1, 1, () => {
        line([[-20,-6],[0,21],[20,-10]], 2.6);
        path([[-15,17],[15,15],[16,46],[-15,48]], "#b7edff", 3);
        for (let i = 0; i < 4; i++) line([[-12+i*6,42],[i*6-7,20]], 4, blue);
        dot(0, 26, 4);
        line([[-6,39],[-5,32,4,30,6,39]], 2.5);
      });
      frame(-41 + run * 15, -103 - shock * 6, -.09 + .11 * wobble * kick - shock * .14 + (pose ? pose.tilt : 0), 1, 1, () => {
        for (const side of [-1, 1]) {
          frame(side * 56, -46, pose ? pose.flick * side : 0, side, 1, () => {
            path([[-24,-7],[6,-35,0,-66],[36,-23,12,-3,0,5]], paper, 3.7);
            path([[1,-63],[10,-47,13,-33],[4,-38]], ink, 1);
            path([[3,9],[31,-3,45,12,54,23],[41,42,16,38,3,26]], "#ffabcf", 3.5);
            line([[15,24],[24,13],[23,28],[36,17],[34,29],[43,21]], 4, "#fa61a5");
          });
        }
        path([[-74,-22],[-62,-84,59,-93,76,-28],[99,43,46,79,-8,76],
          [-54,73,-94,49,-74,-22]], paper, 4);
        line([[-61,-46],[-17,-88],[-31,-67],[9,-91],[-4,-62],[47,-88],[27,-62],[62,-49],
          [17,-70],[30,-44],[-37,-84],[-17,-54],[-59,-62],[4,-71],[37,-43]], 3);
        line([[-57,-42],[12,-84],[38,-56],[-6,-73],[-44,-50],[18,-62]], 1.8);
        for (const side of [-1,1]) {
          frame(33 * side, -6, .08 * side, side, 1, () => {
            line([[-17,-24],[-10,-14,16,-14]], 4);
            if (shock) {
              oval(0, 4, 18, 19, paper, 3.5);
              dot(-4 * side, 1, 3.5);
            } else if (run || (pose && pose.blink)) {
              line([[-11,6],[0,-6,14,4]], 3.5);
            } else {
              line([[-17,1],[14,-2],[10,8,-16,7]], 3);
              dot(-6 * side + (pose ? pose.look * side : 0), 4, 3.5);
            }
            line([[11,20],[16,15],[18,21],[24,15]], 3, "#ff96a2");
          });
        }
        line([[-3,2],[-12,19,-3,18],[6,16]], 2.4);
        if (shock) {
          oval(0, 44, 19, 21, ink, 3);
          oval(-1, 54, 12, 7, "#fa7790", 0);
          line([[57,-55],[78,-81],[81,-61]], 5, red);
          path([[67,-16],[87,8,63,13,67,-16]], blue, 2);
        } else {
          path([[-40,29],[-20,37,20,33,38,23],[38,62,-18,66,-40,29]], paper, 3.2);
          for (let j = -2; j < 3; j++) line([[j*13,32-j],[j*13+3,54-j*j*2]], 2.2);
        }
      });
    }
    function hamster(tangled, pull) {
      for (const side of [-1, 1]) {
        frame(30 * side, 33, side * -.23 + pull * .42, side, 1, () => {
          line([[0,0],[-1,15],[10,17]], 4);
        });
      }
      path([[-57,-42],[-82,45,-39,39,5,40],[64,43,74,16,55,-45]], "#ffc055", 4);
      oval(0, 2, 48, 37, paper, 2.5);
      for (const side of [-1,1]) {
        oval(47 * side, -94, 19, 21, gold, 3.4);
        dot(47 * side, -92, 11, "#ff9a88");
      }
      path([[-56,-65],[-55,-120,52,-125,58,-68],[99,-55,78,-6,44,-11],
        [17,-1,-19,-3,-47,-9],[-92,-8,-93,-56,-56,-65]], paper, 3.8);
      for (const side of [-1,1]) {
        const x = side * 24;
        if (tangled) {
          line([[x-9,-69],[x+8,-54]], 3.5);
          line([[x+8,-70],[x-8,-53]], 3.5);
        } else {
          oval(x, -61, 17, 10, paper, 2.8);
          dot(x+6, -61, 3.8);
          line([[x-side*12,-72],[x+side*9,-80]], 3.2);
        }
        for (let i = 0; i < 3; i++) line([[side*(47+i*6),-41],[side*(43+i*6),-33]], 3, "#ff9c98");
        line([[side*67,-45],[side*89,-49]], 2);
        line([[side*68,-39],[side*91,-34]], 2);
      }
      oval(2,-46,6,4,ink,0);
      path([[-7,-39],[-4,-21],[10,-21],[12,-39]], paper, 2.7);
      line([[2,-37],[3,-22]], 2);
      line([[-22,-39],[-11,-35,2,-42],[12,-34,23,-41]], 2.7);
      frame(-4, 9, -.06, 1, 1, () => {
        path([[-43,-19],[43,-21],[44,21],[-44,20]], "#bcf967", 3.4);
        for (let i = -40; i < 34; i += 8) line([[i,14],[i+7,-15]], 4, "#88e941");
        line([[-26,0],[-1,0]], 4.5);
        line([[-14,-11],[-14,12]], 4.5);
        line([[9,-5],[18,-13],[18,12],[9,12],[27,12]], 4.5);
      });
      oval(-48, 4, 11, 14, paper, 3);
      line([[52,2],[69,6,81,-22]], 12);
      line([[52,2],[69,6,81,-22]], 6, "#fbb54b");
      oval(82,-22,12,13,paper,3.5);
      frame(-7, -92 - 9 * sin(PI * part(240,510)), -.13 + .04 * wobble + .38 * tangled, 1, 1, () => {
        path([[-44,0],[-42,-37,-34,-55,-17,-44],[13,-28,36,-70,43,-3]], "#ffbe47", 4);
        line([[-34,-25],[-29,-40],[-26,-22],[-19,-35],[-16,-24]], 3, "#e3862c");
        path([[-43,-18],[1,-11,41,-21],[44,1],[-44,3]], red, 3);
        path([[-78,-18],[-48,1,50,-3,76,-21],[71,14,36,10,-6,11],[-63,13,-77,5,-78,-18]], "#ffcd5c", 3.8);
        star(5,-10,13,"#fff683",.14);
      });
    }

    // A rope has a dark contour, ochre core and a moving twisted highlight.
    function rope(points) {
      line(points, 8.6, "#502915");
      line(points, 5, "#fa9c29");
      if (ctx.setLineDash) {
        ctx.setLineDash([3, 9]);
        ctx.lineDashOffset = -t * .035;
        line(points, 2.2, "#fff1a1");
        ctx.setLineDash([]);
      }
    }
    function dust(x, y, n, dir) {
      if (n <= 0 || n >= 1) return;
      ctx.save();
      ctx.globalAlpha = 1 - n * n;
      for (let i = 0; i < 6; i++) {
        const r = (7 + (i % 3) * 5) * sin(PI * n);
        oval(x + dir * n * i * 29, y - n * (20 + (i % 3) * 21), r * 1.26, r, paper, 2.4, "#897c72");
      }
      ctx.restore();
    }
    function stage() {
      office();
      const enter = part(240, 660), land = sin(PI * part(655, 805));
      const wind = part(590, 1050), cast = ease(1050, 1400), snap = ease(1400, 1540);
      const drag = part(1740, 2240) ** 2;
      const run = hit ? 0 : ease(1240, 1440);
      const shock = hit && t > 1360 ? 1 : 0;
      const recoil = hit ? 0 : ease(1440, 1740);
      const tangled = !hit && t >= 1690 ? 1 : 0;
      const pull = hit ? sin(PI * part(1450, 1800)) : 0;
      const jump = sin(PI * enter);
      const cowX = 323 + 38 * ease(100, 530) + 17 * run + (hit ? -535 * drag : 335 * part(1400,2010) ** 2);
      const cowY = 337 - 87 * sin(PI * part(1180, 1600)) * (hit ? 0 : 1)
        - (shock ? 16 * Math.abs(sin((t-1360)*.019)) + 42*drag : run * 13 * Math.abs(sin(t*.02)));
      const bossX = mix(-100, 121, 1 - (1-enter)**2) - 19 * pull - (hit ? 395 * drag : 0);
      const bossY = 337 - jump * 92 + 9 * land - 10 * sin(PI * part(1660,1860)) * tangled;
      const handX = bossX + 82, handY = bossY - 22;
      const spin = wind * PI * 4;
      const loopX = mix(bossX + 36 + 31 * cos(spin), hit ? cowX + 13 : 311, cast);
      const loopY = mix(bossY - 191 + 17 * sin(spin), hit ? cowY - 10 : 361, cast) - 90 * sin(PI * cast);
      const x = mix(loopX, bossX, recoil);
      const y = mix(loopY, bossY - 12, recoil) - 131 * sin(PI * recoil);
      const radius = mix(26 + 60 * ease(513,680) + 12 * sin(spin), 136, cast) - 52 * snap;
      const height = 17 + 9 * cos(spin) + 32 * sin(PI * cast) + 9 * cast - 12 * snap;
      const tilt = .14 * sin(spin) + .36 * sin(PI * cast) - .22 * sin(PI * recoil);
      const loop = front => frame(x,y,tilt,1,1,() => {
        const h = height * (front ? 1 : -1);
        rope([[-radius,0],[-radius,-.1*h,-radius*.85,h,0,h],[radius*.7,h,radius,h*.55,radius,0]]);
      });
      const shadow = (x, size) => {
        oval(x, 390, size, 7, "#dedbd4", 0);
        line([[x-size,391],[x+size,388],[x-size*.53,396],[x+size*.8,393]], 2, "#c2bab1");
      };
      shadow(cowX,87);
      shadow(bossX,58-jump*24);
      const missed = !hit && t >= 1220 && t < 1650;
      if (t > 515) {
        loop(false);
        if (missed) loop(true);
      }
      const kicking = shock || run;
      frame(cowX, cowY, -.03 + .05 * sin(t * .011) + shock * -.14, 1, 1, () => cow(kicking,shock,run));
      frame(bossX,bossY,jump*.28-pull*.18,1+land*.12,1-land*.16,() => hamster(tangled,pull));
      if (t > 515) {
        const knotX = x - radius * cos(tilt), knotY = y - radius*sin(tilt);
        const slack = (1-cast)*42 + 19*(1-snap) + 30*recoil;
        rope([[handX,handY],[(handX + knotX)/2 + 55*(1-cast),(handY+knotY)/2 + slack,knotX,knotY]]);
        if (!missed) loop(true);
        dot(knotX, knotY, 6, "#814222");
        dot(knotX, knotY, 3.3, gold);
      }
      dust(85,387,part(625,940),-1);
      dust(386,388,part(hit ? 1760 : 1430,hit ? 2320 : 1910),hit ? 1 : -1);
      if (t < 560) bubble(169,95,"下班咯！",-.09,paper);
      else if (t < 1280) {
        bubble(302,54,"等一下！",.045,"#ffec70");
        if (t > 730 && t < 1070) {
          line([[48,128],[71,106,129,110]],3,red);
          line([[52,109],[72,100,91,99]],2,red);
        }
      } else if (t < 1810) {
        star(hit ? 473 : 46,hit ? 235 : 171,22,gold,t*.005);
        star(hit ? 217 : 209,hit ? 150 : 219,13,red,-t*.006);
      }
      if (t > 1800) {
        const n = ease(1800,2020);
        const z = n + .21 * sin(PI * n);
        frame(hit ? 284 : 370, 160, -.11 + .02*wobble,z,z, () => {
          const w = hit ? 119 : 102;
          path([[-w,-42],[w,-46],[w+3,39],[-w+2,42]], paper, 5, red);
          line([[-w+9,31],[w-9,29]], 2, red);
          label(hit ? "加班 +1" : "准点溜了", 0, -1, hit ? 50 : 40, red);
          star(-w-18,-47,16,gold);
          star(w+9,53,12,blue);
        });
      }
      const msg = t < 540 ? "牛马的下班倒计时…" : t < 1290 ? "直属领导 +1 突然出现！" :
        t < 1710 ? (hit ? "哎？说好的准点下班呢！" : "嘿！没套着！") :
        hit ? "牛马已被领导拉回去加班" : "套住了自己，牛马准点下班";
      const width = msg.length * 12;
      line([[268-width,451],[272+width,446],[275-width,455],[267+width,451]],10,hit || t < 1290 ? "#ffe471" : "#9af0ce");
      label(msg,270,441,24);
    }

    ctx.save();
    try {
      if (pose) {
        ctx.lineCap = ctx.lineJoin = "round";
        cow(pose.kick, pose.shock, 0);
        return;
      }
      ctx.beginPath();
      ctx.rect(0,0,W,H);
      ctx.clip();
      ctx.lineCap = ctx.lineJoin = "round";
      stage();
    } finally {
      ctx.restore();
    }
  }
  function drawCow(ctx, ms, pose) {
    draw(ctx, ms, false, pose);
  }
  const api = { draw, drawCow, width: W, height: H, duration };
  // Vite may also supply a CommonJS wrapper in production builds.
  if (typeof root.requestAnimationFrame === "function") root.BaosLasso = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
