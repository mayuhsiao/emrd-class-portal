/* =========================================================
 * 師長致詞背景牆（入口頁 index.html）
 * ---------------------------------------------------------
 * 開啟：導覽列「師長致詞」、S 鍵、網址 index.html#speech（例如從抽獎頁直接連過來）
 * 關閉：左上「回首頁」、S 或 Esc、瀏覽器的「上一頁」
 * 開啟時歌單淡出暫停（關閉時接著播；「出場」「頒獎」例外，會繼續播），輪播與影片暫停；全螢幕維持不變。
 * 背景動畫（canvas）：
 *   晶圓　　：晶粒一顆顆點亮、虹彩光澤旋轉、檢測掃描線，整片慢慢轉
 *   高分子　：3D 球棍模型的高分子鏈（苯環側基、氧原子），在兩側緩緩上升、自轉
 *   電路走線：從晶圓邊緣延伸到畫面兩側，訊號光點往外跑
 *   光點　　：金色與淡藍色的小光點緩緩上升、閃爍
 * Windows 關閉「動畫效果」時（prefers-reduced-motion）動畫放慢、拿掉掃光。
 * ========================================================= */
(function () {
  'use strict';

  const wall = document.getElementById('speechWall');
  if (!wall) return;

  const LD = (window.LD = window.LD || {});
  const canvas = wall.querySelector('.speech-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const copy = wall.querySelector('.speech-copy');
  const titleEl = wall.querySelector('.speech-title');
  const bar = wall.querySelector('.speech-bar');
  const musicBtn = wall.querySelector('[data-speech="music"]');
  const fullBtn = wall.querySelector('[data-speech="full"]');
  const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const HASH = '#speech';
  const TAU = Math.PI * 2;
  const RGB = { cyan: '127,212,255', blue: '110,160,255', gold: '255,212,132', white: '236,245,255' };

  let isOpen = false;
  let pushed = false; // 開啟時在瀏覽紀錄加了一筆 → 關閉時用「上一頁」退回去
  let opener = null; // 開啟前有焦點的按鈕，關閉後把焦點還回去
  let musicWasOn = false; // 開啟時音樂正在播 → 關閉時接著播
  let musicByUser = false; // 在背景牆上自己按了播放
  let raf = 0;
  let lastT = 0;
  let clock = 0;
  let idleTimer = 0;
  let resizeTimer = 0;
  let SPR = null; // 光暈小圖
  let S = null; // 場景（依畫面大小產生）
  const stats = { frames: 0, ms: 0 };

  /* ---------- 小工具 ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function rng(seed) { // 固定亂數：每次開啟的構圖都一樣
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function layer(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  function glow(rgb) {
    const px = 64;
    const c = layer(px, px);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
    grd.addColorStop(0, 'rgba(' + rgb + ',1)');
    grd.addColorStop(0.16, 'rgba(' + rgb + ',.85)');
    grd.addColorStop(0.42, 'rgba(' + rgb + ',.22)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, px, px);
    return c;
  }

  /* ---------- 場景 ---------- */
  function makeScene() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const W = Math.max(320, wall.clientWidth);
    const H = Math.max(240, wall.clientHeight);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    // 晶圓中心對準「師長致詞」（用 offsetTop，不受進場位移影響）
    const top = copy.getBoundingClientRect().top + titleEl.offsetTop + titleEl.offsetHeight / 2;
    const s = {
      W, H, dpr, cx: W / 2, cy: clamp(top || H * 0.53, H * 0.3, H * 0.7),
      R: Math.min(H * 0.43, W * 0.34), unit: Math.min(W, H) / 1080, lit: [], litAcc: 0, pulses: []
    };
    const rand = rng(20261220);
    s.wafer = makeWafer(s);
    s.traces = makeTraces(s, rand);
    s.bg = makeBackground(s);
    s.chains = makeChains(s, rand);
    s.sparks = makeSparks(s, rand);
    return s;
  }

  // 晶圓外形：圓形，下方有定位缺口（notch）
  function waferPath(g, r) {
    const a = 0.032;
    g.beginPath();
    g.arc(0, 0, r, Math.PI / 2 + a, Math.PI / 2 - a + TAU);
    g.lineTo(0, r * 0.955);
    g.closePath();
  }

  function makeWafer(s) {
    const { R, dpr } = s;
    const half = Math.ceil(R * 1.1);
    const c = layer(half * 2 * dpr, half * 2 * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(half, half);
    // 外緣光暈
    g.save();
    g.shadowColor = 'rgba(110, 190, 255, .6)';
    g.shadowBlur = R * 0.07;
    waferPath(g, R);
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(160, 210, 255, .6)';
    g.stroke();
    g.restore();
    // 本體：深藍，左上偏亮
    const body = g.createRadialGradient(-R * 0.35, -R * 0.42, R * 0.05, 0, 0, R * 1.05);
    body.addColorStop(0, 'rgba(58, 112, 200, .46)');
    body.addColorStop(0.55, 'rgba(20, 52, 116, .42)');
    body.addColorStop(1, 'rgba(8, 24, 64, .52)');
    waferPath(g, R);
    g.fillStyle = body;
    g.fill();
    // 晶粒：邊緣不完整的也畫（像真的晶圓），完整的才會被點亮
    const d = R / 8.2;
    const gap = Math.max(1.2, d * 0.055);
    const usable = R * 0.94;
    const n = Math.ceil(R / d) + 1;
    const dies = [];
    g.save();
    waferPath(g, R * 0.975);
    g.clip();
    g.lineWidth = 1;
    for (let iy = -n; iy < n; iy++) {
      for (let ix = -n; ix < n; ix++) {
        const x = ix * d;
        const y = iy * d;
        const near = Math.hypot(clamp(0, x, x + d), clamp(0, y, y + d));
        if (near > R) continue;
        const far = Math.max(Math.hypot(x, y), Math.hypot(x + d, y), Math.hypot(x, y + d), Math.hypot(x + d, y + d));
        const whole = far <= usable;
        if (whole) dies.push([x, y]);
        g.globalAlpha = whole ? 1 : 0.5;
        g.fillStyle = 'rgba(120, 180, 255, .05)';
        g.fillRect(x + gap, y + gap, d - gap * 2, d - gap * 2);
        g.strokeStyle = 'rgba(150, 205, 255, .24)';
        g.strokeRect(x + gap, y + gap, d - gap * 2, d - gap * 2);
        if (!whole) continue;
        // 晶片內部：核心區與上下兩排焊墊
        const m = d * 0.26;
        g.strokeStyle = 'rgba(150, 205, 255, .12)';
        g.strokeRect(x + m, y + m, d - m * 2, d - m * 2);
        g.fillStyle = 'rgba(170, 215, 255, .2)';
        const p = Math.max(1, d * 0.04);
        for (let k = 1; k < 5; k++) {
          const t = x + gap + (k * (d - gap * 2)) / 5 - p / 2;
          g.fillRect(t, y + gap * 2.4, p, p);
          g.fillRect(t, y + d - gap * 2.4 - p, p, p);
        }
      }
    }
    g.restore();
    // 邊緣排除區（虛線）與外緣倒角
    g.setLineDash([2, 7]);
    g.strokeStyle = 'rgba(160, 210, 255, .2)';
    g.beginPath();
    g.arc(0, 0, usable, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    waferPath(g, R * 0.99);
    g.strokeStyle = 'rgba(200, 230, 255, .25)';
    g.stroke();
    return { img: c, half, dies, d, gap };
  }

  // 電路走線：從晶圓邊緣水平出去，轉一個 45 度彎，再一路到畫面外
  function makeTraces(s, rand) {
    const { W, R, cx, cy } = s;
    const list = [];
    [-1, 1].forEach((side) => {
      const count = 7;
      for (let k = 0; k < count; k++) {
        const ang = (side < 0 ? Math.PI : 0) + side * ((k - (count - 1) / 2) * 0.16 + (rand() - 0.5) * 0.05);
        const x0 = cx + Math.cos(ang) * R * 1.04;
        const y0 = cy + Math.sin(ang) * R * 1.04;
        const x1 = x0 + side * R * (0.1 + rand() * 0.22);
        const jog = (rand() - 0.5) * R * 0.5;
        let x2 = x1 + side * Math.abs(jog);
        x2 = side < 0 ? Math.max(x2, 8) : Math.min(x2, W - 8);
        const y2 = y0 + jog * Math.min(1, Math.abs(x2 - x1) / (Math.abs(jog) || 1));
        const x3 = side < 0 ? -40 : W + 40;
        const pts = [[x0, y0], [x1, y0], [x2, y2], [x3, y2]];
        const segs = [];
        let len = 0;
        for (let i = 1; i < pts.length; i++) {
          const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          segs.push(l);
          len += l;
        }
        list.push({ pts, segs, len, gold: k % 3 === 1, next: rand() * 4 });
      }
    });
    return list;
  }

  function makeBackground(s) {
    const { W, H, dpr, cx, cy, R } = s;
    const c = layer(W * dpr, H * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const far = Math.hypot(W, H) * 0.62;
    const base = g.createRadialGradient(cx, cy, 0, cx, cy, far);
    base.addColorStop(0, '#0f2d66');
    base.addColorStop(0.3, '#0a1e4a');
    base.addColorStop(0.65, '#05112d');
    base.addColorStop(1, '#020612');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // 藍圖格線：對齊晶圓中心，每 4 格一條粗線
    const step = Math.max(26, Math.round(R / 9));
    g.lineWidth = 1;
    for (let k = -Math.ceil(cx / step); cx + k * step <= W; k++) {
      const x = Math.round(cx + k * step) + 0.5;
      g.strokeStyle = k % 4 === 0 ? 'rgba(140, 190, 255, .075)' : 'rgba(140, 190, 255, .035)';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let k = -Math.ceil(cy / step); cy + k * step <= H; k++) {
      const y = Math.round(cy + k * step) + 0.5;
      g.strokeStyle = k % 4 === 0 ? 'rgba(140, 190, 255, .075)' : 'rgba(140, 190, 255, .035)';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    // 走線與導孔
    g.lineCap = 'round';
    g.lineJoin = 'round';
    s.traces.forEach((t) => {
      const rgb = t.gold ? RGB.gold : RGB.cyan;
      g.strokeStyle = 'rgba(' + rgb + ',.14)';
      g.lineWidth = 1.4;
      g.beginPath();
      t.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
      g.strokeStyle = 'rgba(' + rgb + ',.3)';
      t.pts.slice(1, -1).forEach(([x, y]) => {
        g.beginPath();
        g.arc(x, y, 2.6, 0, TAU);
        g.stroke();
      });
      g.fillStyle = 'rgba(' + rgb + ',.4)';
      g.fillRect(t.pts[0][0] - 2.5, t.pts[0][1] - 2.5, 5, 5);
    });
    // 四周暗角
    const v = g.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, far);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, .5)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    return c;
  }

  // 高分子鏈：鋸齒狀碳主鏈，隨機掛上苯環或氧原子（k：0 碳、1 氧、2 苯環）
  function makeMolecule(rand, n, pRing, pOxy) {
    const atoms = [];
    const bonds = [];
    const rings = [];
    for (let i = 0; i < n; i++) {
      atoms.push({ x: (i - (n - 1) / 2) * 0.84, y: i % 2 ? 0.36 : -0.36, z: 0, k: 0 });
      if (i) bonds.push([i - 1, i]);
    }
    for (let i = 1; i < n - 1; i++) {
      const side = i % 2 ? 1 : -1; // 側基朝鋸齒的外側
      const tw = rand() < 0.5 ? 1 : -1;
      const dy = side * Math.cos(0.5);
      const dz = tw * Math.sin(0.5);
      const b = atoms[i];
      const r = rand();
      if (r < pRing) {
        const L = 1;
        const rr = 0.7;
        const start = atoms.length;
        for (let k = 0; k < 6; k++) {
          const t = (k / 6) * TAU;
          atoms.push({ x: b.x + Math.sin(t) * rr, y: b.y + dy * (L + rr - Math.cos(t) * rr), z: b.z + dz * (L + rr - Math.cos(t) * rr), k: 2 });
        }
        bonds.push([i, start]);
        for (let k = 0; k < 6; k++) bonds.push([start + k, start + ((k + 1) % 6)]);
        rings.push(start);
      } else if (r < pRing + pOxy) {
        atoms.push({ x: b.x, y: b.y + dy * 0.95, z: b.z + dz * 0.95, k: 1 });
        bonds.push([i, atoms.length - 1]);
      }
    }
    return { atoms, bonds, rings, half: (n * 0.84) / 2 + 1.8 };
  }

  function sideX(s, side, r) {
    return side < 0 ? s.W * (0.05 + r * 0.2) : s.W * (0.75 + r * 0.2);
  }

  function makeChains(s, rand) {
    const list = [];
    const depths = [1, 0.62, 0.84, 0.46];
    for (let k = 0; k < 8; k++) {
      const side = k % 2 ? 1 : -1;
      const depth = depths[k >> 1];
      const m = makeMolecule(rand, 9 + Math.floor(rand() * 6), k % 4 === 0 ? 0.34 : 0.18, 0.22);
      list.push({
        m, side, depth,
        x: sideX(s, side, rand()),
        y: ((k >> 1) / 4 + rand() * 0.2) * s.H,
        sc: (30 + 26 * depth) * s.unit, // 每個單位幾 px
        vy: -(6 + 10 * depth) * s.unit, // 慢慢往上飄
        spin: (0.18 + rand() * 0.22) * (rand() < 0.5 ? -1 : 1),
        a: rand() * TAU,
        b: (rand() - 0.5) * 0.9,
        tilt: (rand() - 0.5) * 1.1,
        wob: rand() * TAU
      });
    }
    return list;
  }

  function makeSparks(s, rand) {
    const n = Math.round(40 + 110 * Math.min(1.4, (s.W * s.H) / (1920 * 1080)));
    const list = [];
    for (let i = 0; i < n; i++) {
      list.push({
        x: rand() * s.W, y: rand() * s.H, r: 0.6 + rand() * 1.8, vy: 4 + rand() * 14,
        sway: rand() * TAU, tw: 0.6 + rand() * 1.8, ph: rand() * TAU, gold: rand() < 0.62
      });
    }
    return list;
  }

  /* ---------- 每一格的畫面 ---------- */
  function pointAt(t, dist) {
    let d = dist;
    for (let i = 0; i < t.segs.length; i++) {
      if (d <= t.segs[i]) {
        const k = d / t.segs[i];
        const a = t.pts[i];
        const b = t.pts[i + 1];
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      }
      d -= t.segs[i];
    }
    return t.pts[t.pts.length - 1];
  }

  function drawPulses(dt) {
    const u = S.unit;
    S.traces.forEach((t) => {
      t.next -= dt;
      if (t.next <= 0) {
        S.pulses.push({ t, d: 0, v: (190 + Math.random() * 170) * u });
        t.next = 2.4 + Math.random() * 5;
      }
    });
    ctx.globalCompositeOperation = 'lighter';
    S.pulses.forEach((p) => {
      p.d += p.v * dt;
      const spr = p.t.gold ? SPR.gold : SPR.cyan;
      for (let k = 0; k < 6; k++) { // 光點加一段拖尾
        const d = p.d - k * 11 * u;
        if (d < 0 || d > p.t.len) continue;
        const [x, y] = pointAt(p.t, d);
        const r = (k ? 9 - k : 13) * u;
        ctx.globalAlpha = k ? 0.5 * (1 - k / 6) : 0.95;
        ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
      }
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    S.pulses = S.pulses.filter((p) => p.d < p.t.len + 80 * u);
  }

  function drawWafer(dt) {
    const { cx, cy, R, wafer: w } = S;
    const ang = (clock * TAU) / 300; // 5 分鐘轉一圈
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.drawImage(w.img, -w.half, -w.half, w.half * 2, w.half * 2);

    // 檢測掃描線：每 11 秒由上往下掃過一次，掃到的晶粒會亮起來
    const period = 11;
    const dur = 3.4;
    const ph = clock % period;
    const scanY = ph < dur ? -R + (ph / dur) * 2 * R : null;
    S.litAcc += dt * (CALM.matches ? 1.4 : 3.2); // 每秒隨機點亮幾顆
    while (S.litAcc >= 1) {
      S.litAcc -= 1;
      S.lit.push({ i: Math.floor(Math.random() * w.dies.length), t: 0, life: 1.3 + Math.random() * 1.7, gold: Math.random() < 0.22 });
    }
    if (scanY !== null) { // 掃描線經過的晶粒陸續亮起（每秒約 10 顆，不要一次全亮）
      S.scanAcc = (S.scanAcc || 0) + dt * 10;
      while (S.scanAcc >= 1) {
        S.scanAcc -= 1;
        for (let k = 0; k < 12; k++) {
          const i = Math.floor(Math.random() * w.dies.length);
          const [x, y] = w.dies[i];
          const sy = (x + w.d / 2) * sa + (y + w.d / 2) * ca; // 晶粒中心轉回螢幕方向的 y
          if (Math.abs(sy - scanY) < w.d * 0.6) {
            S.lit.push({ i, t: 0, life: 1.6, gold: false });
            break;
          }
        }
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    S.lit.forEach((L) => {
      L.t += dt;
      const p = L.t / L.life;
      if (p >= 1) return;
      const [x, y] = w.dies[L.i];
      // 「師長致詞」那一帶的晶粒暗一點，字才清楚
      const sy = (x + w.d / 2) * sa + (y + w.d / 2) * ca;
      const a = Math.sin(Math.PI * p) * (0.45 + 0.55 * clamp((Math.abs(sy) - R * 0.3) / (R * 0.25), 0, 1));
      const rgb = L.gold ? RGB.gold : RGB.cyan;
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(' + rgb + ',' + (0.28 * a).toFixed(3) + ')';
      ctx.fillRect(x + w.gap, y + w.gap, w.d - w.gap * 2, w.d - w.gap * 2);
      ctx.globalAlpha = 0.45 * a;
      ctx.drawImage(L.gold ? SPR.gold : SPR.cyan, x - w.d * 0.5, y - w.d * 0.5, w.d * 2, w.d * 2);
    });
    S.lit = S.lit.filter((L) => L.t < L.life);
    ctx.globalAlpha = 1;
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.99, 0, TAU);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    // 虹彩光澤：像晶圓表面反光，16 秒轉一圈
    if (ctx.createConicGradient) {
      const g = ctx.createConicGradient((clock * TAU) / 16, cx, cy);
      g.addColorStop(0, 'rgba(120, 200, 255, 0)');
      g.addColorStop(0.07, 'rgba(120, 200, 255, .13)');
      g.addColorStop(0.14, 'rgba(185, 150, 255, .09)');
      g.addColorStop(0.21, 'rgba(255, 214, 140, .1)');
      g.addColorStop(0.3, 'rgba(120, 200, 255, 0)');
      g.addColorStop(0.5, 'rgba(120, 200, 255, 0)');
      g.addColorStop(0.57, 'rgba(120, 200, 255, .08)');
      g.addColorStop(0.64, 'rgba(120, 200, 255, 0)');
      g.addColorStop(1, 'rgba(120, 200, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    }
    if (scanY !== null) {
      const y = cy + scanY;
      const band = R * 0.16;
      const g = ctx.createLinearGradient(0, y - band, 0, y + 2);
      g.addColorStop(0, 'rgba(127, 212, 255, 0)');
      g.addColorStop(0.86, 'rgba(127, 212, 255, .1)');
      g.addColorStop(1, 'rgba(225, 246, 255, .32)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, y - band, R * 2, band + 2);
    }
    ctx.restore();
  }

  function drawChains(dt) {
    const { cx, R, H } = S;
    S.chains.forEach((ch) => {
      ch.a += ch.spin * dt;
      ch.y += ch.vy * dt;
      ch.wob += dt * 0.3;
      const ext = ch.m.half * ch.sc;
      if (ch.y < -ext) {
        ch.y = H + ext;
        ch.x = sideX(S, ch.side, Math.random());
      }
      const ca = Math.cos(ch.a);
      const sa = Math.sin(ch.a);
      const b = ch.b + Math.sin(ch.wob) * 0.25;
      const cb = Math.cos(b);
      const sb = Math.sin(b);
      const ct = Math.cos(ch.tilt);
      const st = Math.sin(ch.tilt);
      const pts = ch.m.atoms.map((p) => {
        const y1 = p.y * ca - p.z * sa; // 繞主鏈自轉
        const z1 = p.y * sa + p.z * ca;
        const x2 = p.x * cb + z1 * sb; // 左右擺動
        const z2 = -p.x * sb + z1 * cb;
        const x3 = x2 * ct - y1 * st; // 整條鏈的傾斜
        const y3 = x2 * st + y1 * ct;
        const f = 7 / (7 + z2); // 透視
        return { x: ch.x + x3 * ch.sc * f, y: ch.y + y3 * ch.sc * f, z: z2, f, k: p.k };
      });
      // 靠近中間（文字後面）的淡一點
      const fade = clamp((Math.abs(ch.x - cx) - R * 0.35) / (R * 0.45), 0.25, 1);
      const alpha = ch.depth * fade;
      ctx.lineWidth = Math.max(1, 2.2 * ch.depth * S.unit);
      ctx.strokeStyle = 'rgba(150, 205, 255,' + (0.5 * alpha).toFixed(3) + ')';
      ctx.beginPath();
      ch.m.bonds.forEach(([i, j]) => {
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[j].x, pts[j].y);
      });
      ctx.stroke();
      // 苯環中間的內圈（芳香環）
      ctx.strokeStyle = 'rgba(150, 205, 255,' + (0.3 * alpha).toFixed(3) + ')';
      ch.m.rings.forEach((s0) => {
        let mx = 0;
        let my = 0;
        for (let k = 0; k < 6; k++) {
          mx += pts[s0 + k].x / 6;
          my += pts[s0 + k].y / 6;
        }
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const p = pts[s0 + k];
          const x = mx + (p.x - mx) * 0.6;
          const y = my + (p.y - my) * 0.6;
          if (k) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      });
      // 原子：由遠到近畫
      ctx.globalCompositeOperation = 'lighter';
      pts.slice().sort((p, q) => q.z - p.z).forEach((p) => {
        const r = (p.k === 1 ? 0.42 : 0.34) * ch.sc * p.f;
        ctx.globalAlpha = clamp(alpha * (0.55 + 0.45 * p.f), 0, 1);
        ctx.drawImage(p.k === 1 ? SPR.gold : p.k === 2 ? SPR.blue : SPR.cyan, p.x - r, p.y - r, r * 2, r * 2);
        const c = r * 0.32;
        ctx.drawImage(SPR.white, p.x - c, p.y - c, c * 2, c * 2);
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }

  function drawSparks(dt) {
    const { W, H, unit } = S;
    ctx.globalCompositeOperation = 'lighter';
    S.sparks.forEach((p) => {
      p.y -= p.vy * dt * unit;
      if (p.y < -6) {
        p.y = H + 6;
        p.x = Math.random() * W;
      }
      const x = p.x + Math.sin(clock * 0.4 + p.sway) * 6 * unit;
      ctx.globalAlpha = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(clock * p.tw + p.ph));
      const r = p.r * 4 * unit;
      ctx.drawImage(p.gold ? SPR.gold : SPR.white, x - r, p.y - r, r * 2, r * 2);
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // 每 13 秒一道斜斜的掃光
  function drawSweep() {
    if (CALM.matches) return;
    const p = (clock % 13) / 2.8;
    if (p >= 1) return;
    const { W, H } = S;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(-W * 0.4 + p * W * 1.8, 0);
    ctx.rotate(0.35);
    const g = ctx.createLinearGradient(-W * 0.12, 0, W * 0.12, 0);
    g.addColorStop(0, 'rgba(160, 210, 255, 0)');
    g.addColorStop(0.5, 'rgba(160, 210, 255, .055)');
    g.addColorStop(1, 'rgba(160, 210, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-W * 0.12, -H, W * 0.24, H * 3);
    ctx.restore();
  }

  function draw(dt) {
    const t0 = performance.now();
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(S.bg, 0, 0, S.W, S.H);
    drawPulses(dt);
    drawWafer(dt);
    drawChains(dt);
    drawSparks(dt);
    drawSweep();
    stats.frames++;
    stats.ms += performance.now() - t0;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const real = clamp((now - lastT) / 1000, 0, 0.05);
    lastT = now;
    const dt = real * (CALM.matches ? 0.35 : 1);
    clock += dt;
    draw(dt);
  }
  function start() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!isOpen || document.hidden) return;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------- 背景音樂（js/bgm.js 的歌單） ---------- */
  const bgm = () => LD.bgm;
  const canMusic = () => !!bgm() && bgm().canPlay();
  function syncMusic() {
    const b = bgm();
    const on = !!(b && b.isActive());
    musicBtn.hidden = !canMusic();
    musicBtn.classList.toggle('is-on', on);
    musicBtn.setAttribute('aria-pressed', String(on));
    musicBtn.title = on ? '暫停背景音樂' : '播放背景音樂';
  }
  function pauseMusic() {
    const b = bgm();
    const on = !!(b && b.isActive());
    musicByUser = on && b.isShort(); // 出場音樂：老師正要走上台，繼續播；要停就按控制列的「背景音樂」
    musicWasOn = on && !musicByUser;
    if (musicWasOn) b.pause();
    syncMusic();
  }
  function resumeMusic() {
    const b = bgm();
    if (musicWasOn && b && !b.isActive()) b.play();
    musicWasOn = false;
    musicByUser = false;
  }
  function toggleMusic() {
    const b = bgm();
    if (!b) return;
    musicWasOn = false; // 自己決定了：關閉背景牆時就照現在的狀態
    if (b.isActive()) {
      musicByUser = false;
      b.pause();
    } else {
      musicByUser = true;
      b.replay();
    }
    syncMusic();
  }
  document.addEventListener('bgm:files', () => { if (isOpen) syncMusic(); }); // 找到音樂檔了：直接開檔案時也能播
  // 背景牆開著時音樂自己開始播（例如從別頁換過來接著播、或被擋後點了一下）：先停，回首頁再播
  document.addEventListener('bgm:play', () => {
    if (!isOpen) return;
    if (!musicByUser) {
      musicWasOn = true;
      const b = bgm();
      if (b) b.pause();
    }
    syncMusic();
  });

  // 背景牆開著就換頁（例如按了控制列的「交換禮物」）：音樂只是為了致詞才停，下一頁照樣接著播
  window.addEventListener('pagehide', () => {
    const b = bgm();
    if (isOpen && musicWasOn && b && !b.isActive()) b.playNext();
  });
  window.addEventListener('pageshow', (e) => { // 按「上一頁」從快取回到開著的背景牆：再停一次
    if (e.persisted && isOpen) pauseMusic();
  });

  /* ---------- 全螢幕：沿用導覽列的全螢幕按鈕 ---------- */
  function navFull() { return document.getElementById('navFull'); }
  function syncFull() {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const nf = navFull();
    fullBtn.hidden = !nf || nf.hidden;
    fullBtn.classList.toggle('is-on', on);
    fullBtn.setAttribute('aria-pressed', String(on));
    fullBtn.title = on ? '離開全螢幕（F 或 Esc）' : '全螢幕（F）';
  }
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('webkitfullscreenchange', syncFull);

  /* ---------- 控制列：滑鼠停 2.6 秒就隱藏（連游標一起；滑鼠停在控制列上也一樣） ---------- */
  function poke() {
    if (!isOpen) return;
    wall.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (isOpen) wall.classList.add('is-idle');
    }, 2600);
  }
  wall.addEventListener('pointermove', poke);
  wall.addEventListener('pointerdown', poke);

  /* ---------- 字型：Google Fonts 依字切檔，先把背景牆用到的字載好，打開時才不會先閃一下替代字型 ---------- */
  function warmFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([
      document.fonts.load('900 64px "Noto Serif TC"', titleEl.textContent),
      document.fonts.load('400 20px "Noto Sans TC"', copy.textContent),
      document.fonts.load('500 20px "Noto Sans TC"', copy.textContent),
      document.fonts.load('400 20px "JetBrains Mono"', 'FACULTY REMARKS')
    ]).catch(() => {}); // 沒網路就用電腦裡的字型
  }
  const fontsReady = warmFonts();

  /* ---------- 開關 ---------- */
  function openWall(push) {
    if (isOpen) return;
    isOpen = true;
    opener = document.activeElement;
    wall.hidden = false;
    wall.classList.remove('is-in', 'is-idle');
    document.documentElement.classList.add('speech-on');
    document.dispatchEvent(new CustomEvent('speech:change', { detail: { open: true } }));
    if (!SPR) SPR = { cyan: glow(RGB.cyan), blue: glow(RGB.blue), gold: glow(RGB.gold), white: glow(RGB.white) };
    S = makeScene();
    draw(0);
    // 字型好了（最多等 0.9 秒）才進場；晶圓位置跟著標題重新對齊
    Promise.race([fontsReady, new Promise((r) => setTimeout(r, 900))]).then(() => {
      if (!isOpen) return;
      const top = copy.getBoundingClientRect().top + titleEl.offsetTop + titleEl.offsetHeight / 2;
      if (top && Math.abs(clamp(top, S.H * 0.3, S.H * 0.7) - S.cy) > 2) S = makeScene(); // 走線、格線一起重畫
      void wall.offsetWidth; // 讓進場動畫從頭開始
      wall.classList.add('is-in');
    });
    try { wall.focus({ preventScroll: true }); } catch (e) { wall.focus(); }
    if (push && location.hash !== HASH) {
      history.pushState({ speech: true }, '', HASH);
      pushed = true;
    }
    pauseMusic();
    syncFull();
    poke();
    start();
  }

  function closeWall(fromHistory) {
    if (!isOpen) return;
    isOpen = false;
    cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(idleTimer);
    wall.classList.remove('is-in', 'is-idle');
    wall.hidden = true;
    document.documentElement.classList.remove('speech-on');
    document.dispatchEvent(new CustomEvent('speech:change', { detail: { open: false } }));
    if (!fromHistory) {
      if (pushed) history.back(); // 退回開啟前的那一筆（不留下 #speech）
      else if (location.hash === HASH) history.replaceState(history.state, '', location.pathname + location.search);
    }
    pushed = false;
    resumeMusic();
    if (opener && opener !== document.body && document.contains(opener) && opener.focus) {
      try { opener.focus({ preventScroll: true }); } catch (e) { /* 略過 */ }
    }
    opener = null;
  }

  const onHash = () => {
    if (location.hash === HASH) openWall(false);
    else closeWall(true);
  };
  window.addEventListener('popstate', onHash);
  window.addEventListener('hashchange', onHash);

  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest('[data-speech-open]')) {
      e.preventDefault();
      openWall(true);
      return;
    }
    const b = t.closest('[data-speech]');
    if (!b || !wall.contains(b)) return;
    const act = b.dataset.speech;
    if (act === 'close') closeWall(false);
    else if (act === 'music') toggleMusic();
    else if (act === 'full') {
      const nf = navFull();
      if (nf) nf.click(); // 用導覽列同一套全螢幕
      b.blur();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 's' || e.key === 'S') {
      if (e.repeat || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (isOpen) closeWall(false);
      else openWall(true);
    } else if (e.key === 'Escape' && isOpen) {
      // 全螢幕時的 Esc 是瀏覽器用來離開全螢幕的：這一下只離開全螢幕，背景牆留著（再按一次才回首頁）
      if (document.fullscreenElement || document.webkitFullscreenElement) return;
      closeWall(false);
    } else if (isOpen) {
      poke();
    }
  });

  document.addEventListener('visibilitychange', start);
  window.addEventListener('resize', () => {
    if (!isOpen) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!isOpen) return;
      S = makeScene();
      draw(0);
    }, 120);
  });

  LD.speech = {
    open: () => openWall(true),
    close: () => closeWall(false),
    isOpen: () => isOpen,
    stats: () => ({ frames: stats.frames, avgMs: stats.frames ? +(stats.ms / stats.frames).toFixed(2) : 0 })
  };

  // 網址帶 #speech（例如從抽獎頁連過來）：直接打開
  const boot = () => { if (location.hash === HASH) openWall(false); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
