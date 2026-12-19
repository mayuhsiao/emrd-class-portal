/* =========================================================
 * 終極密碼（入口頁 index.html）
 * ---------------------------------------------------------
 * 主持人藏一個數字，大家輪流猜，每猜一次範圍就縮小；猜中的人受罰（或得獎）。
 * 開啟：首頁卡片、導覽列「終極密碼」、G 鍵、網址 index.html#password
 * 關閉：左上「回首頁」、G 或 Esc、瀏覽器的「上一頁」。玩到一半離開，再打開會接著玩。
 *
 * 密碼不能被看到（整個畫面都投影給全場看）：
 *   ・設定密碼時沒有輸入框，直接收鍵盤：瀏覽器的自動完成、「顯示密碼」的眼睛、注音選字窗都不會出現
 *   ・輸入的數字只留在變數裡，不會寫到畫面、標題、網址或 console
 *   ・轉盤、亂碼和音效都跟按了哪個鍵無關，而且會自己亂動，看不出也聽不出輸入了幾個數字
 *   ・主持人也看不到自己打了什麼，所以要輸入兩次，兩次一樣才算數
 *
 * 畫面：中間是一片晶圓，每顆晶粒是一個數字，猜過就熄滅；外圈刻度和左右的大數字是目前的範圍。
 * ========================================================= */
(function () {
  'use strict';

  const root = document.getElementById('passwordGame');
  if (!root) return;

  const LD = (window.LD = window.LD || {});
  const el = {};
  root.querySelectorAll('[data-pw]').forEach((n) => { el[n.dataset.pw] = n; });
  ['reset', 'sound', 'full'].forEach((k) => { el[k] = root.querySelector(`[data-pw-act="${k}"]`); });
  const stage = root.querySelector('.pw-stage');
  const guessBox = root.querySelector('.pw-guess');
  const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const TOUCH = window.matchMedia('(pointer: coarse)');
  const HASH = '#password';
  const KEY = 'emrd-password-v1'; // sessionStorage：這一局（不小心重新整理也能接著玩，關掉分頁就清掉）
  const TAU = Math.PI * 2;
  const SWEEP = 270; // 外圈刻度佔幾度，缺口朝下
  const GLYPHS = 'ΩλμσεΔΦψρθΣπφκητβγξζ#%&@*+?/'; // 上鎖前的亂碼：不放數字，免得被當成提示
  // 晶粒排法：剛好 50、100、200 顆完整的晶粒，排起來最接近圓形（a 晶粒寬高比；R 晶圓可用半徑，以晶粒高為單位）
  const WAFER = {
    50: { a: 1.355, R: 5.244, rows: [1, 5, 5, 7, 7, 7, 7, 5, 5, 1] },
    100: { a: 1.235, R: 6.866, rows: [5, 7, 9, 9, 9, 11, 11, 9, 9, 9, 7, 5] },
    200: { a: 1.355, R: 9.952, rows: [6, 8, 10, 10, 12, 12, 14, 14, 14, 14, 14, 14, 12, 12, 10, 10, 8, 6] }
  };

  let G = load(); // 這一局：{ n 範圍上限, mode 受罰或得獎, sound, secret 密碼（0 = 還沒設定）, guesses 猜過的數字 }
  let lo = 1; // 目前還可以猜的範圍（含頭尾）
  let hi = G.n;
  let phase = 'set'; // set 設定密碼 → lock 上鎖 → play 等人猜 → test 揭曉前 → safe 沒中 → …… → hit 猜中
  let buf = ''; // 正在輸入的數字。設定密碼時只留在這裡，不可以寫到畫面上
  let first = 0; // 第一次輸入的密碼，等第二次核對
  let badNum = false; // 剛才輸入的數字不能猜，下一個按鍵重新開始
  let hitAt = 0;

  let isOpen = false;
  let pushed = false; // 開啟時在瀏覽紀錄加了一筆 → 關閉時用「上一頁」退回去
  let opener = null;
  let built = 0; // 目前畫好的晶圓是幾顆
  let gridFor = 0; // 格線是照幾顆畫的
  let dies = []; // dies[n]：晶粒 n 的位置（圓心為原點、半徑為 1）與元素
  let ticks = [];
  let labels = [];
  let arc = null;
  let jaws = [];
  let dialAngle = 0;
  let sheenAnim = null;
  let flickerTimer = 0;
  let decoyTimer = 0;
  let idleTimer = 0;
  let resizeTimer = 0;
  let sureTimer = 0;
  let run = 0; // 換一段流程就加 1，前一段還沒跑完的數字動畫會自己停
  const timers = new Set();
  const anims = new Set();

  /* ---------- 小工具 ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  function later(ms, fn) {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
  }
  function animate(node, frames, opt) {
    const a = node.animate(frames, opt);
    anims.add(a);
    a.finished.then(() => { if (opt.fill !== 'forwards') anims.delete(a); }, () => {});
    return a;
  }
  function cancel() { // 中斷進行中的流程與動畫
    run++;
    timers.forEach(clearTimeout);
    timers.clear();
    anims.forEach((a) => a.cancel());
    anims.clear();
    clearTimeout(decoyTimer);
    sfx('riserStop');
    if (sheenAnim) sheenAnim.playbackRate = 1;
  }
  function layer(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  function randomInt(max) { // 1～max，每個數字機會相同
    const a = new Uint32Array(1);
    const limit = Math.floor(4294967296 / max) * max;
    do { crypto.getRandomValues(a); } while (a[0] >= limit);
    return (a[0] % max) + 1;
  }
  function sfx(name, arg) {
    if (G.sound && LD.sound && LD.sound[name]) LD.sound[name](arg);
  }
  function duck(on) { if (LD.bgm) LD.bgm.duck(on); } // 揭曉時音樂先變小聲

  /* ---------- 存檔 ---------- */
  function load() {
    const s = { n: 100, mode: 'boom', sound: true, secret: 0, guesses: [] };
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { /* 讀不到就當作新的一局 */ }
    if (!r || typeof r !== 'object') return s;
    if (WAFER[r.n]) s.n = r.n;
    if (r.mode === 'prize') s.mode = 'prize';
    s.sound = r.sound !== false;
    const inRange = (v) => Number.isInteger(v) && v >= 1 && v <= s.n;
    if (inRange(r.secret) && Array.isArray(r.guesses)) {
      s.secret = r.secret;
      s.guesses = r.guesses.filter(inRange);
    }
    return s;
  }
  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(G)); } catch (e) { /* 存不了就算了 */ }
    syncChip();
  }

  /* ---------- 規則 ---------- */
  function rangeOf(guesses) {
    let a = 1;
    let b = G.n;
    guesses.forEach((g) => {
      if (g < G.secret) a = Math.max(a, g + 1);
      else if (g > G.secret) b = Math.min(b, g - 1);
    });
    return [a, b];
  }
  const isHit = () => G.secret > 0 && G.guesses[G.guesses.length - 1] === G.secret;
  const left = () => hi - lo + 1;
  const heat = () => 1 - Math.log(left()) / Math.log(G.n); // 0 剛開始 → 1 只剩一個數字

  // 首頁卡片上的進度
  function syncChip() {
    const chip = document.getElementById('passwordStatus');
    if (!chip) return;
    const [a, b] = rangeOf(G.guesses);
    chip.textContent = G.secret && !isHit() ? `進行中：${a} 到 ${b}，剩 ${b - a + 1} 個數字` : `1 到 ${G.n} · 還沒出題`;
  }

  /* ---------- 晶圓與刻度 ---------- */
  const angleOf = (n) => -SWEEP / 2 + (SWEEP * (n - 1)) / (G.n - 1);

  function build() {
    const { a, R, rows } = WAFER[G.n];
    const rim = R * 1.055; // 最外圈的晶粒到晶圓邊緣留一點空
    const pc = (v) => (50 + v * 50).toFixed(3) + '%';
    dies = [null];
    rows.forEach((c, j) => {
      for (let i = 0; i < c; i++) {
        dies.push({ x: ((i - (c - 1) / 2) * a) / rim, y: (j - (rows.length - 1) / 2) / rim, w: a / rim, h: 1 / rim });
      }
    });
    el.dies.innerHTML = dies.slice(1).map((d, i) =>
      `<i class="pw-die" data-n="${i + 1}" style="left:${pc(d.x - d.w / 2)};top:${pc(d.y - d.h / 2)};width:${(d.w * 50).toFixed(3)}%;height:${(d.h * 50).toFixed(3)}%"><span></span></i>`).join('');
    Array.from(el.dies.children).forEach((n, i) => {
      dies[i + 1].el = n;
      dies[i + 1].t = n.firstChild;
    });
    const d1 = dies[1]; // 字級：晶粒高的 1/1.55，而且放得下最多位數的數字；0.405 = 晶圓半徑佔外圈直徑的比例
    el.dies.style.setProperty('--fk', (Math.min(d1.h / 1.55, d1.w / (String(G.n).length * 0.56 + 0.5)) * 0.405).toFixed(4));

    const step = G.n / 10;
    const major = (n) => n === 1 || n % step === 0;
    const at = (r, deg) => [Math.sin((deg / 180) * Math.PI) * r, -Math.cos((deg / 180) * Math.PI) * r].map((v) => v.toFixed(2)).join(' ');
    const arcPath = (r) => `M${at(r, -SWEEP / 2)}A${r} ${r} 0 1 1 ${at(r, SWEEP / 2)}`;
    let svg = `<path class="rail" d="${arcPath(84)}"/><path class="arc" d="${arcPath(91.6)}" pathLength="${SWEEP}"/>`;
    for (let n = 1; n <= G.n; n++) svg += `<line class="t${major(n) ? ' ten' : ''}" y1="-90" y2="${major(n) ? -85 : -87.2}" transform="rotate(${angleOf(n).toFixed(3)})"/>`;
    for (let n = 1; n <= G.n; n++) {
      if (!major(n)) continue;
      const [x, y] = at(n === 1 || n === G.n ? 100 : 97, angleOf(n)).split(' ');
      svg += `<text class="lb" data-n="${n}" x="${x}" y="${y}">${n}</text>`;
    }
    svg += '<path class="jaw" d="M0-85.6-2.7-94.4H2.7z"/><path class="jaw" d="M0-85.6-2.7-94.4H2.7z"/>';
    el.dial.innerHTML = svg;
    ticks = [null].concat(Array.from(el.dial.querySelectorAll('.t')));
    labels = Array.from(el.dial.querySelectorAll('.lb'));
    arc = el.dial.querySelector('.arc');
    jaws = Array.from(el.dial.querySelectorAll('.jaw'));
    built = G.n;
    paintGrid();
  }

  // 虹彩：晶粒上密密麻麻的線路就像光柵，光從不同角度反射出不同顏色（照 d·sinθ = mλ 算）
  function paintSheen() {
    const n = el.sheen.width;
    const g = el.sheen.getContext('2d');
    const img = g.createImageData(n, n);
    const light = [-0.5, -0.82, 1.25];
    const eye = [0.12, 0.1, 2.7];
    const bump = (x) => { const v = 1 - x * x; return v > 0 ? v : 0; };
    const PITCH = [2050, 2050];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * 2 - 1;
        const y = ((j + 0.5) / n) * 2 - 1;
        const r2 = x * x + y * y;
        if (r2 > 1.01) continue;
        const vx = eye[0] - x;
        const vy = eye[1] - y;
        const vl = 1 / Math.hypot(vx, vy, eye[2]);
        const wx = light[0] - x;
        const wy = light[1] - y;
        const wl = 1 / Math.hypot(wx, wy, light[2]);
        const h = [vx * vl + wx * wl, vy * vl + wy * wl];
        let cr = 0;
        let cg = 0;
        let cb = 0;
        for (let k = 0; k < 2; k++) { // 橫線路、直線路各一組光柵
          const s = Math.abs(h[k]) * PITCH[k];
          const fall = Math.exp(-h[1 - k] * h[1 - k] * 2.2);
          for (let m = 1; m <= 5; m++) {
            const w = (s / m - 400) / 300; // 0 = 紫（400 nm）、1 = 紅（700 nm）
            if (w < -0.2 || w > 1.2) continue;
            const q = fall / Math.sqrt(m);
            cr += q * (bump(3.1 * (w - 0.8)) + 0.35 * bump(6 * (w - 0.02)));
            cg += q * bump(2.9 * (w - 0.48));
            cb += q * bump(2.9 * (w - 0.18));
          }
        }
        const spec = Math.exp(-(h[0] * h[0] + h[1] * h[1]) * 26); // 正反射的亮斑
        const edge = 1 - 0.34 * r2 * r2;
        const p = (j * n + i) * 4;
        img.data[p] = clamp((30 + 150 * cr + 170 * spec) * edge, 0, 255);
        img.data[p + 1] = clamp((44 + 138 * cg + 185 * spec) * edge, 0, 255);
        img.data[p + 2] = clamp((92 + 150 * cb + 200 * spec) * edge, 0, 255);
        img.data[p + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  // 晶粒格線、每顆晶粒裡的線路、邊緣不完整的晶粒、定位缺口
  function paintGrid() {
    const size = el.wafer.clientWidth;
    if (!size) return;
    const px = Math.round(size * Math.min(window.devicePixelRatio || 1, 2));
    if (el.grid.width === px && gridFor === G.n) return; // 大小和顆數都沒變就不用重畫
    gridFor = G.n;
    el.grid.width = el.grid.height = px;
    const g = el.grid.getContext('2d');
    const r = px / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, px, px);
    g.setTransform(r, 0, 0, r, r, r); // 圓心為原點、半徑為 1
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.fillStyle = 'rgba(5, 9, 24, .94)';
    g.fill();
    g.save();
    g.beginPath();
    g.arc(0, 0, 0.978, 0, TAU);
    g.clip();
    const { w, h } = dies[1];
    const gap = Math.max(0.0022, h * 0.035);
    const ox = (((dies[1].x - w / 2) % w) + w) % w; // 格線對齊編號的晶粒
    const oy = (((dies[1].y - h / 2) % h) + h) % h;
    const whole = new Set(dies.slice(1).map((d) => Math.round((d.x - w / 2 - ox) / w) + ',' + Math.round((d.y - h / 2 - oy) / h)));
    for (let j = Math.floor(-1 / h) - 1; j * h + oy < 1; j++) {
      for (let i = Math.floor(-1 / w) - 1; i * w + ox < 1; i++) {
        const x = i * w + ox + gap;
        const y = j * h + oy + gap;
        const dw = w - gap * 2;
        const dh = h - gap * 2;
        if (Math.hypot(clamp(0, x, x + dw), clamp(0, y, y + dh)) > 0.98) continue;
        const full = whole.has(i + ',' + j);
        g.globalCompositeOperation = 'destination-out'; // 開窗，透出下面的虹彩
        g.fillStyle = '#000';
        g.fillRect(x, y, dw, dh);
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = full ? 'rgba(6, 12, 34, .34)' : 'rgba(5, 9, 24, .84)';
        g.fillRect(x, y, dw, dh);
        // 晶片線路：每一顆都一樣，真的晶圓也是這樣
        const line = h * 0.014;
        g.fillStyle = full ? 'rgba(214, 232, 255, .3)' : 'rgba(214, 232, 255, .1)';
        for (let k = 0; k < 9; k++) { // 上下兩排焊墊
          const bx = x + dw * (0.08 + k * 0.1);
          g.fillRect(bx, y + dh * 0.06, dw * 0.045, dh * 0.05);
          g.fillRect(bx, y + dh * 0.89, dw * 0.045, dh * 0.05);
        }
        g.strokeStyle = full ? 'rgba(214, 232, 255, .17)' : 'rgba(214, 232, 255, .06)';
        g.lineWidth = line;
        g.strokeRect(x + dw * 0.07, y + dh * 0.17, dw * 0.86, dh * 0.66);
        g.beginPath();
        for (let k = 1; k < 5; k++) {
          g.moveTo(x + dw * 0.07, y + dh * (0.17 + k * 0.132));
          g.lineTo(x + dw * (k % 2 ? 0.3 : 0.2), y + dh * (0.17 + k * 0.132));
          g.moveTo(x + dw * 0.93, y + dh * (0.17 + k * 0.132));
          g.lineTo(x + dw * (k % 2 ? 0.8 : 0.7), y + dh * (0.17 + k * 0.132));
        }
        g.stroke();
      }
    }
    g.restore();
    // 邊緣倒角
    g.lineWidth = 0.011;
    const rim = g.createLinearGradient(-0.8, -0.8, 0.8, 0.8);
    rim.addColorStop(0, 'rgba(226, 240, 255, .95)');
    rim.addColorStop(0.45, 'rgba(120, 160, 225, .45)');
    rim.addColorStop(1, 'rgba(190, 215, 255, .7)');
    g.strokeStyle = rim;
    g.beginPath();
    g.arc(0, 0, 0.991, 0, TAU);
    g.stroke();
    // 定位缺口
    g.fillStyle = '#070c1e';
    g.beginPath();
    g.moveTo(-0.03, 1.01);
    g.lineTo(0, 0.955);
    g.lineTo(0.03, 1.01);
    g.fill();
  }

  /* ---------- 範圍：晶粒、刻度、左右大數字 ---------- */
  // 剩越少越緊張：藍 → 金 → 橘 → 紅（得獎模式到金色為止），最後 10 個數字背景開始跳動
  function tension() {
    const k = left();
    const lv = k > 30 ? 0 : k > 10 ? 1 : k > 3 ? 2 : 3;
    const C = G.mode === 'boom' ? ['127, 212, 255', '255, 211, 120', '255, 140, 58', '255, 72, 48'] : ['127, 212, 255', '255, 222, 150', '255, 208, 104', '255, 198, 76'];
    root.style.setProperty('--hot', C[lv]);
    root.dataset.heat = lv;
  }

  // from：縮小前的範圍 [最小, 最大]；有給的話，淘汰的晶粒從外側往裡面一顆一顆熄滅
  function applyRange(from) {
    const wave = from && !CALM.matches ? 0.72 : 0;
    for (let n = 1; n <= G.n; n++) {
      const off = n < lo || n > hi;
      const cut = !!from && off && n >= from[0] && n <= from[1];
      const delay = !cut ? 0 : n < lo ? (wave * (n - from[0])) / Math.max(1, lo - from[0]) : (wave * (from[1] - n)) / Math.max(1, from[1] - hi);
      const d = dies[n];
      d.el.style.setProperty('--d', delay.toFixed(3) + 's');
      d.el.classList.toggle('off', off);
      d.el.classList.toggle('was', G.guesses.includes(n));
      d.el.classList.toggle('burn', cut && wave > 0);
      d.el.classList.remove('aim');
      ticks[n].style.setProperty('--d', delay.toFixed(3) + 's');
      ticks[n].classList.toggle('on', !off);
    }
    labels.forEach((t) => t.classList.toggle('on', Number(t.dataset.n) >= lo && Number(t.dataset.n) <= hi));
    const a = angleOf(lo);
    const b = angleOf(hi);
    arc.style.strokeDasharray = Math.max(1, b - a).toFixed(2) + ' 999';
    arc.style.strokeDashoffset = (-(a + SWEEP / 2) + (b - a < 1 ? 0.5 : 0)).toFixed(2);
    jaws[0].style.transform = `rotate(${a}deg)`;
    jaws[1].style.transform = `rotate(${b}deg)`;
    tension();
    if (from && !CALM.matches) {
      roll(el.lo, from[0], lo);
      roll(el.hi, from[1], hi);
    } else {
      [[el.lo, lo], [el.hi, hi]].forEach(([node, v]) => {
        node.textContent = v;
        node.parentNode.classList.remove('is-rolling');
      });
    }
    const last = left() === 1;
    el.turn.innerHTML = `第 <b>${G.guesses.length + 1}</b> 次`;
    el.left.innerHTML = last ? `只剩 <b>${lo}</b>` : `還剩 <b>${left()}</b> 個數字`;
    root.classList.toggle('can-undo', G.guesses.length > 0);
  }
  function roll(node, a, b) {
    node.parentNode.classList.toggle('is-rolling', a !== b);
    if (a === b) return;
    const me = run;
    const t0 = performance.now();
    const step = (now) => {
      if (me !== run) return;
      const u = clamp((now - t0) / 780, 0, 1);
      node.textContent = Math.round(a + (b - a) * (1 - Math.pow(1 - u, 3)));
      if (u < 1) requestAnimationFrame(step);
      else node.parentNode.classList.remove('is-rolling');
    };
    requestAnimationFrame(step);
  }
  function numberDies() { for (let n = 1; n <= G.n; n++) dies[n].t.textContent = n; }

  /* ---------- 流程 ---------- */
  function setPhase(p) {
    phase = p;
    root.dataset.phase = p;
  }
  function say(text) { el.live.textContent = text; }
  function clearNum() {
    buf = '';
    badNum = false;
    el.num.textContent = '';
    root.classList.remove('has-num');
    guessBox.classList.remove('is-bad');
    el.cross.classList.remove('is-aim');
  }

  // 依照這一局的進度，直接畫出現在應該有的畫面（開啟、收回、重新整理後）
  function render() {
    cancel();
    fx.stop();
    duck(false);
    clearNum();
    first = 0;
    root.dataset.mode = G.mode;
    root.classList.remove('has-input', 'is-open', 'is-done');
    el.result.hidden = true;
    el.result.classList.remove('is-in');
    el.sound.classList.toggle('is-on', G.sound);
    el.sound.setAttribute('aria-pressed', String(G.sound));
    el.sound.textContent = G.sound ? '音效' : '音效已關';
    unsure();
    root.querySelectorAll('[data-pw-n]').forEach((b) => mark(b, Number(b.dataset.pwN) === G.n));
    root.querySelectorAll('[data-pw-mode]').forEach((b) => mark(b, b.dataset.pwMode === G.mode));
    el.rule.textContent = `1 到 ${G.n} 藏著一個數字。每猜一次，範圍就縮小；猜中的人，${G.mode === 'boom' ? '爆！' : '中獎！'}`;
    if (built !== G.n) build();
    [lo, hi] = rangeOf(G.guesses);
    applyRange();
    turnDial(0);
    if (!G.secret) {
      setPhase('set');
      for (let n = 1; n <= G.n; n++) dies[n].t.textContent = glyph();
      askSecret();
      flicker();
      return;
    }
    numberDies();
    if (isHit()) {
      setPhase('hit');
      showResult(false);
    } else {
      setPhase('play');
      invite();
    }
  }
  function mark(b, on) {
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  }

  /* ---------- 設定密碼：畫面上只看得出「有沒有開始輸入」 ---------- */
  function ask(text, bad) {
    el.ask.textContent = text;
    el.ask.classList.remove('is-bad');
    if (bad) {
      void el.ask.offsetWidth; // 連續兩次錯誤也要重新晃動
      el.ask.classList.add('is-bad');
    }
  }
  function askSecret() {
    const touch = TOUCH.matches;
    const enter = touch ? '按「確定」' : '按\u00a0Enter'; // 不斷行的空白：「按 Enter」不要拆成兩行
    Array.from(el.steps.children).forEach((li, i) => {
      li.classList.toggle('is-on', i === (first ? 1 : 0));
      li.classList.toggle('is-done', i === 0 && first > 0);
    });
    if (!touch && !document.hasFocus()) ask('先點一下這個畫面，再輸入密碼'); // 不然打的字會跑到別的視窗
    else if (buf) ask(`收到了，輸入完${enter}`);
    else if (first) ask(`再輸入一次同樣的數字，${enter}`);
    else ask(`用${touch ? '數字鍵' : '鍵盤'}輸入 1 到 ${G.n} 的數字，再${enter}`);
  }
  function secretKey(k) {
    if (k === 'enter') { secretEnter(); return; }
    if (k === 'back') buf = buf.slice(0, -1);
    else if (buf.length < 6) buf += k; // 多打的也收下來，按 Enter 時才會發現超出範圍
    root.classList.toggle('has-input', buf !== '');
    nudge();
    decoy();
    askSecret();
  }
  function secretEnter() {
    const typed = buf !== '';
    const v = Number(buf);
    buf = '';
    clearTimeout(decoyTimer);
    root.classList.remove('has-input');
    if (!typed) { ask('還沒輸入數字', true); sfx('error'); return; }
    if (first) {
      if (v === first) { lockIn(v); return; }
      first = 0;
      askSecret();
      ask('兩次輸入的不一樣，請從頭再輸入一次', true);
      sfx('error');
      return;
    }
    if (v < 1 || v > G.n) { ask(`要在 1 到 ${G.n} 之間，請重新輸入`, true); sfx('error'); return; }
    first = v;
    askSecret();
    sfx('blip', true);
  }
  function turnDial(deg) {
    dialAngle = deg;
    el.dial.style.transform = `rotate(${deg}deg)`;
  }
  // 轉盤亂轉一格、喀一聲：跟按了哪個鍵無關
  function nudge() {
    turnDial(dialAngle + (Math.random() < 0.5 ? -1 : 1) * rand(22, 88));
    sfx('dial');
  }
  // 假動作：開始輸入之後轉盤會自己亂轉，看不出也聽不出按了幾下
  function decoy() {
    clearTimeout(decoyTimer);
    if (phase !== 'set' || !buf) return;
    decoyTimer = setTimeout(() => {
      nudge();
      decoy();
    }, rand(130, 560));
  }
  function flicker() {
    clearTimeout(flickerTimer);
    if (!isOpen || phase !== 'set' || document.hidden) return;
    const n = CALM.matches ? 1 : Math.round(G.n / 14);
    for (let k = 0; k < n; k++) dies[1 + Math.floor(Math.random() * G.n)].t.textContent = glyph();
    Array.from(el.slots.children).forEach((s) => { if (!s.textContent || Math.random() < 0.4) s.textContent = glyph(); });
    flickerTimer = setTimeout(flicker, CALM.matches ? 400 : 85);
  }

  function lockIn(v) {
    cancel();
    G.secret = v;
    G.guesses = [];
    first = 0;
    save();
    [lo, hi] = [1, G.n];
    setPhase('lock');
    say(`密碼已鎖定，請猜 1 到 ${G.n}`);
    sfx('lock');
    Array.from(el.slots.children).forEach((s) => { s.textContent = '●'; });
    const go = CALM.matches ? 700 : 1050;
    later(go, () => { // 亂碼一顆一顆翻成數字
      root.classList.add('is-open');
      turnDial(Math.round(dialAngle / 360) * 360);
      sfx('whoosh');
      if (CALM.matches) { numberDies(); return; }
      for (let n = 1; n <= G.n; n++) {
        const d = dies[n];
        const delay = (Math.hypot(d.x, d.y) * 520) + Math.random() * 120; // 從圓心往外
        animate(d.el, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)', filter: 'brightness(2.6)' }], { duration: 130, delay, easing: 'ease-in' });
        animate(d.el, [{ transform: 'scaleX(0)', filter: 'brightness(2.6)' }, { transform: 'scaleX(1)', filter: 'brightness(1)' }], { duration: 260, delay: delay + 130, easing: 'ease-out' });
        later(delay + 130, () => { d.t.textContent = n; });
      }
    });
    later(go + (CALM.matches ? 100 : 620), () => {
      setPhase('play');
      applyRange();
      invite();
    });
  }

  /* ---------- 等人猜 ---------- */
  function hint(text, bad) {
    el.hint.textContent = text;
    el.hint.classList.toggle('is-bad', !!bad);
  }
  const REVEAL = () => (TOUCH.matches ? '按「確定」揭曉' : '按 Enter 揭曉');
  function invite() {
    const k = left();
    if (k === 1) {
      hint(`下一位沒得選了，${REVEAL()}`);
      type(String(lo));
    } else if (!G.guesses.length) hint(TOUCH.matches ? '大家喊一個數字，主持人點晶粒或按數字鍵' : '大家喊一個數字，主持人輸入後按 Enter 揭曉');
    else hint(k <= 20 ? `下一個數字猜中的機會是 ${k} 分之 1` : '');
  }
  function aim(n) {
    const d = dies[n];
    const on = !!d && n >= lo && n <= hi;
    dies.forEach((x, i) => { if (x) x.el.classList.toggle('aim', on && i === n); });
    el.cross.classList.toggle('is-aim', on);
    if (!on) return;
    el.cross.style.setProperty('--x', 50 + d.x * 50 + '%');
    el.cross.style.setProperty('--y', 50 + d.y * 50 + '%');
    el.cross.style.setProperty('--w', d.w * 50 + '%');
    el.cross.style.setProperty('--h', d.h * 50 + '%');
  }
  function type(text) {
    buf = text;
    badNum = false;
    guessBox.classList.remove('is-bad');
    el.num.textContent = buf;
    root.classList.toggle('has-num', buf !== '');
    aim(Number(buf));
  }
  function guessKey(k) {
    if (k === 'enter') { submit(); return; }
    if (k === 'back') { type(badNum ? '' : buf.slice(0, -1)); if (!buf) invite(); return; }
    const base = badNum ? '' : buf;
    if (!base && k === '0') return;
    if (base.length >= String(G.n).length) return;
    type(base + k);
    hint(REVEAL());
    sfx('tick', 1);
  }
  function submit() {
    const n = Number(buf);
    if (badNum || !buf) return;
    if (n < lo || n > hi) {
      badNum = true;
      guessBox.classList.remove('is-bad');
      void guessBox.offsetWidth;
      guessBox.classList.add('is-bad');
      hint(`${n} ${n > G.n ? '超出範圍' : '已經排除了'}，請猜 ${lo} 到 ${hi}`, true);
      sfx('error');
      return;
    }
    G.guesses.push(n); // 先存再揭曉：揭曉途中不小心重新整理，結果也不會變
    save();
    suspense(n);
  }

  /* ---------- 揭曉 ---------- */
  function suspense(n) {
    setPhase('test');
    hint('');
    aim(n);
    duck(true);
    const h = heat();
    const T = 1250 + 1750 * h; // 剩越少越久：1.3～3 秒
    if (sheenAnim) sheenAnim.playbackRate = 12;
    sfx('riser', T / 1000);
    // 光點在範圍裡來回跑，越來越靠近這次猜的數字
    const at = angleOf(n);
    const swings = 4 + Math.round(h * 3);
    const frames = [];
    for (let i = 0; i < swings; i++) {
      const k = 1 - i / swings;
      frames.push({ transform: `rotate(${i % 2 ? at + (angleOf(hi) - at) * k : at - (at - angleOf(lo)) * k}deg)`, easing: 'ease-in-out' });
    }
    frames.push({ transform: `rotate(${at}deg)` });
    animate(el.scan, frames, { duration: T, fill: 'forwards' });
    let gap = 560 - 150 * h;
    for (let t = 60; t < T - 140; t += gap, gap = Math.max(250, gap * 0.88)) {
      later(t, () => {
        sfx('heartbeat', h);
        if (CALM.matches) return;
        animate(el.num, [{ transform: 'scale(1)' }, { transform: 'scale(1.075)', offset: 0.25 }, { transform: 'scale(1)' }], { duration: 250, easing: 'ease-out' });
        animate(el.glow.firstChild, [{ opacity: 0 }, { opacity: 0.35 + 0.65 * h, offset: 0.2 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
      });
    }
    later(T, () => {
      sfx('riserStop');
      later(190, () => { // 揭曉前安靜一下
        if (sheenAnim) sheenAnim.playbackRate = 1;
        if (n === G.secret) hit(n);
        else miss(n);
      });
    });
  }

  function miss(n) {
    const from = [lo, hi];
    const bigger = n < G.secret;
    el.word.textContent = G.mode === 'boom' ? '安全' : '沒中';
    el.dir.textContent = `密碼比 ${n} ${bigger ? '大' : '小'}`;
    setPhase('safe');
    [lo, hi] = rangeOf(G.guesses);
    say(`${n}，${el.word.textContent}。${el.dir.textContent}，請猜 ${lo} 到 ${hi}`);
    sfx(G.mode === 'boom' ? 'safe' : 'blip', false);
    later(1050, () => {
      root.classList.add('is-done');
      applyRange(from);
      sfx('thunk', bigger ? 0 : 2);
      duck(false);
    });
    later(1050 + 820, settle);
  }
  // 結束「沒中」的動畫，回到等人猜；主持人已經開始打下一個數字時會提早呼叫
  function settle() {
    cancel();
    duck(false);
    clearNum();
    root.classList.remove('is-done');
    applyRange();
    setPhase('play');
    invite();
  }

  function hit(n) {
    const me = dies[n];
    const box = el.wafer.getBoundingClientRect();
    const c = { x: box.left + box.width * (0.5 + me.x / 2), y: box.top + box.height * (0.5 + me.y / 2) };
    hitAt = performance.now();
    say(`猜中了，密碼就是 ${n}`);
    if (G.mode === 'prize') {
      setPhase('hit');
      showResult(true);
      flash(0.55, '#ffe9b0');
      fx.party();
      sfx('impact');
      sfx('fanfare');
      sfx('chimes', 16);
      later(3200, () => duck(false));
      return;
    }
    if (!CALM.matches) {
      fx.crack(c, box);
      animate(stage, [{ transform: 'translate(0, 0)' }, { transform: 'translate(-4px, 3px)' }, { transform: 'translate(5px, -2px)' }, { transform: 'translate(0, 0)' }], { duration: 150 });
      sfx('thunk', 0);
    }
    later(CALM.matches ? 0 : 190, () => {
      const pic = snapshot();
      setPhase('hit');
      showResult(true);
      fx.shatter(pic, c, box);
      flash(CALM.matches ? 0.25 : 0.9, '#fff3d6');
      sfx('explode');
      if (!CALM.matches) shake();
    });
    later(3400, () => duck(false));
  }
  function showResult(live) {
    const k = G.guesses.length;
    el.shout.innerHTML = G.mode === 'boom' ? '爆<i>！</i>' : '猜中了<i>！</i>';
    el.answer.textContent = G.secret;
    el.count.textContent = k === 1 ? '第 1 次就猜中' : `第 ${k} 次猜中`;
    el.result.hidden = false;
    el.result.classList.toggle('is-in', live);
    if (!live) hitAt = 0;
  }
  function flash(alpha, color) {
    el.flash.style.background = color;
    animate(el.flash, [{ opacity: alpha }, { opacity: alpha * 0.8, offset: 0.12 }, { opacity: 0 }], { duration: 620, easing: 'ease-out' });
  }
  function shake() {
    const u = window.innerHeight / 1080;
    const frames = [];
    for (let i = 0; i < 16; i++) {
      const k = Math.pow(1 - i / 16, 1.6) * 30 * u;
      frames.push({ transform: `translate(${rand(-k, k).toFixed(1)}px, ${rand(-k, k).toFixed(1)}px) rotate(${rand(-k, k).toFixed(1) * 0.04}deg)` });
    }
    frames.push({ transform: 'none' });
    animate(el.result, frames, { duration: 760 });
    animate(el.fx, frames, { duration: 760 });
  }

  function undo() {
    if ((phase !== 'play' && phase !== 'safe') || !G.guesses.length) return;
    const n = G.guesses.pop();
    save();
    render();
    hint(`已收回 ${n}`);
    sfx('blip', false);
  }
  function newGame() {
    G.secret = 0;
    G.guesses = [];
    save();
    render();
    root.focus({ preventScroll: true });
  }
  // 「重新出題」要按兩下，免得玩到一半誤觸
  function unsure() {
    clearTimeout(sureTimer);
    el.reset.textContent = '重新出題';
    el.reset.classList.remove('is-sure');
  }
  function resetClick() {
    if (el.reset.classList.contains('is-sure')) { newGame(); return; }
    el.reset.textContent = '放棄這一局？再按一次';
    el.reset.classList.add('is-sure');
    sureTimer = setTimeout(unsure, 3500);
  }

  // 所有輸入（鍵盤、畫面上的數字鍵）都從這裡進來；k：'0'～'9'、'enter'、'back'
  function press(k) {
    if (phase === 'set') secretKey(k);
    else if (phase === 'play') guessKey(k);
    else if (phase === 'safe' && k !== 'enter') { settle(); guessKey(k); }
    else if (phase === 'hit' && k === 'enter' && performance.now() - hitAt > 1600) newGame();
  }

  /* ---------- 特效：晶圓碎裂、火花、紙花 ---------- */
  function sheenAngle() {
    if (!sheenAnim) return 0;
    const dur = sheenAnim.effect.getTiming().duration;
    return (((Number(sheenAnim.currentTime) || 0) % dur) / dur) * TAU;
  }
  // 把現在的晶圓（虹彩、線路、數字）畫成一張圖，爆炸時切成碎片
  function snapshot() {
    const n = el.grid.width;
    const c = layer(n, n);
    const g = c.getContext('2d');
    g.save();
    g.beginPath();
    g.arc(n / 2, n / 2, n / 2, 0, TAU);
    g.clip();
    g.translate(n / 2, n / 2);
    g.rotate(sheenAngle());
    g.drawImage(el.sheen, -n / 2, -n / 2, n, n);
    g.restore();
    g.drawImage(el.grid, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const size = (parseFloat(getComputedStyle(dies[1].t).fontSize) / el.wafer.clientWidth) * n;
    g.font = `600 ${size}px ${getComputedStyle(dies[1].t).fontFamily}`;
    dies.forEach((d, i) => {
      if (!d) return;
      const x = (0.5 + d.x / 2) * n;
      const y = (0.5 + d.y / 2) * n;
      const off = i < lo || i > hi;
      if (off) {
        g.fillStyle = 'rgba(6, 10, 23, .5)';
        g.fillRect(x - (d.w * n) / 4, y - (d.h * n) / 4, (d.w * n) / 2, (d.h * n) / 2);
      }
      g.fillStyle = off ? 'rgba(190, 206, 240, .75)' : '#fff';
      g.fillText(i, x, y);
    });
    return c;
  }

  const fx = (() => {
    const cv = el.fx;
    const g = cv.getContext('2d');
    const glows = {};
    let W = 0;
    let H = 0;
    let dpr = 1;
    let raf = 0;
    let last = 0;
    let parts = [];
    let emit = null;
    let cracks = null;

    function glow(rgb) {
      if (glows[rgb]) return glows[rgb];
      const c = layer(64, 64);
      const q = c.getContext('2d');
      const grd = q.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255, 252, 240, 1)');
      grd.addColorStop(0.18, `rgba(${rgb}, .95)`);
      grd.addColorStop(0.45, `rgba(${rgb}, .3)`);
      grd.addColorStop(1, `rgba(${rgb}, 0)`);
      q.fillStyle = grd;
      q.fillRect(0, 0, 64, 64);
      return (glows[rgb] = c);
    }
    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = root.clientWidth;
      H = root.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    function start() {
      if (raf || !isOpen) return;
      if (cv.width !== Math.round(root.clientWidth * dpr) || cv.height !== Math.round(root.clientHeight * dpr)) size();
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
    function stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      parts = [];
      emit = null;
      cracks = null;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
    }

    const DRAW = {
      // 晶圓碎片：翻滾，有些會朝觀眾飛過來
      shard(p, dt, u) {
        p.vy += 1500 * u * dt;
        p.z += p.vz * dt;
        p.rot += p.vr * dt;
        p.tum += p.vt * dt;
        const s = 1 / Math.max(0.2, 1 - p.z);
        const c = Math.cos(p.tum);
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.scale(s, s * c);
        g.globalAlpha = clamp((p.life - p.t) / 0.5, 0, 1);
        if (c > 0) {
          g.drawImage(p.pic, p.sx, p.sy, p.sw, p.sh, -p.w / 2, -p.h / 2, p.w, p.h);
          if (p.t < 0.45) { // 剛炸開時是燒紅的
            g.globalCompositeOperation = 'lighter';
            g.fillStyle = `rgba(255, 140, 50, ${(0.75 * (1 - p.t / 0.45)).toFixed(3)})`;
            g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
        } else { // 晶背：沒有線路的矽
          g.fillStyle = '#2a2433';
          g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          g.strokeStyle = 'rgba(255, 168, 104, .55)';
          g.lineWidth = 1.2;
          g.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        g.restore();
      },
      spark(p, dt, u) {
        p.vy += 900 * u * dt;
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 1 - p.t / p.life;
        g.strokeStyle = p.color;
        g.lineWidth = p.w;
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        g.stroke();
      },
      fire(p) {
        const k = p.t / p.life;
        const r = p.r * (0.35 + 1.1 * Math.pow(k, 0.5));
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.85 * Math.pow(1 - k, 1.4);
        g.drawImage(glow(p.rgb), p.x - r, p.y - r, r * 2, r * 2);
      },
      ring(p, dt, u) {
        const k = p.t / p.life;
        const e = 1 - Math.pow(1 - k, 3);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = (1 - k) * 0.85;
        g.strokeStyle = p.color;
        g.lineWidth = (1 - k) * p.w * u + 1;
        g.beginPath();
        g.arc(p.x, p.y, p.r * e, 0, TAU);
        g.stroke();
      },
      ember(p, dt, u) {
        p.ph += dt * p.sp;
        p.x += Math.sin(p.ph) * 26 * u * dt;
        const k = p.t / p.life;
        const r = p.r * (1 - k * 0.5);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.08)) * 0.95;
        g.drawImage(glow(p.rgb), p.x - r, p.y - r, r * 2, r * 2);
      },
      paper(p, dt, u) {
        const drag = Math.pow(0.22, dt);
        p.vx *= drag;
        p.vy = p.vy * drag + 620 * u * dt;
        p.ph += dt * p.sp;
        p.rot += p.vr * dt;
        p.x += Math.sin(p.ph) * 60 * u * dt;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.scale(1, Math.cos(p.ph * 1.7));
        g.globalAlpha = clamp((p.life - p.t) / 0.8, 0, 1);
        g.fillStyle = p.color;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
    };

    function drawCracks(dt) {
      cracks.t += dt;
      const k = Math.min(1, cracks.t / 0.13);
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = 'rgba(255, 246, 220, .95)';
      g.lineWidth = 2.4;
      g.shadowColor = 'rgba(255, 150, 60, 1)';
      g.shadowBlur = 16;
      g.beginPath();
      cracks.lines.forEach((pts) => {
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i <= Math.ceil((pts.length - 1) * k); i++) g.lineTo(pts[i][0], pts[i][1]);
      });
      g.stroke();
      g.shadowBlur = 0;
    }

    function tick(now) {
      raf = requestAnimationFrame(tick);
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const u = Math.min(W, H) / 1080;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      if (cracks) drawCracks(dt);
      if (emit) emit(dt, u);
      parts.forEach((p) => {
        p.t += dt;
        if (p.t < 0) return;
        if (p.vx) p.x += p.vx * dt;
        if (p.vy) p.y += p.vy * dt;
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        DRAW[p.k](p, dt, u);
      });
      parts = parts.filter((p) => p.t < p.life && p.y < H * 1.4);
      if (!parts.length && !emit && !cracks) stop();
    }

    // 裂縫從猜中的那顆晶粒往外跑
    function crack(c, box) {
      size();
      const R = box.width / 2;
      const cx = box.left + R;
      const cy = box.top + R;
      const lines = [];
      for (let i = 0; i < 11; i++) {
        let ang = (i / 11) * TAU + rand(-0.2, 0.2);
        let [x, y] = [c.x, c.y];
        const pts = [[x, y]];
        while (Math.hypot(x - cx, y - cy) < R && pts.length < 40) {
          ang += rand(-0.5, 0.5);
          const step = R * rand(0.05, 0.13);
          x += Math.cos(ang) * step;
          y += Math.sin(ang) * step;
          pts.push([x, y]);
        }
        lines.push(pts);
      }
      cracks = { t: 0, lines };
      start();
    }

    function shatter(pic, c, box) {
      size();
      const u = Math.min(W, H) / 1080;
      const calm = CALM.matches;
      cracks = null;
      const k = box.width / pic.width;
      const { w, h } = dies[1];
      const R = box.width / 2;
      const far = Math.hypot(c.x - (box.left + R), c.y - (box.top + R)) + R;
      // 每顆晶粒一片（含邊緣不完整的）
      const ox = (((dies[1].x - w / 2) % w) + w) % w;
      const oy = (((dies[1].y - h / 2) % h) + h) % h;
      for (let j = Math.floor(-1 / h) - 1; j * h + oy < 1 && !calm; j++) {
        for (let i = Math.floor(-1 / w) - 1; i * w + ox < 1; i++) {
          const x = i * w + ox;
          const y = j * h + oy;
          if (Math.hypot(clamp(0, x, x + w), clamp(0, y, y + h)) > 0.97) continue;
          const px = box.left + R * (1 + x + w / 2);
          const py = box.top + R * (1 + y + h / 2);
          const d = Math.hypot(px - c.x, py - c.y);
          const a = Math.atan2(py - c.y, px - c.x) + rand(-0.3, 0.3);
          const v = (1 - (0.62 * d) / far) * rand(700, 2100) * u;
          parts.push({
            k: 'shard', t: 0, life: rand(1.6, 2.6), pic,
            sx: ((1 + x) / 2) * pic.width, sy: ((1 + y) / 2) * pic.height, sw: (w / 2) * pic.width, sh: (h / 2) * pic.height,
            w: (w / 2) * pic.width * k, h: (h / 2) * pic.height * k, x: px, y: py,
            vx: Math.cos(a) * v, vy: Math.sin(a) * v - rand(80, 420) * u,
            z: 0, vz: Math.random() < 0.22 ? rand(0.35, 0.8) : rand(-0.25, 0.2),
            rot: 0, vr: rand(-7, 7), tum: 0, vt: rand(-11, 11)
          });
        }
      }
      for (let i = 0; i < (calm ? 4 : 16); i++) {
        const a = rand(0, TAU);
        const r = Math.random() * R * 0.75;
        parts.push({ k: 'fire', t: -rand(0, 0.12), life: rand(0.5, 1.15), x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, r: rand(200, 520) * u, rgb: ['255, 168, 60', '255, 108, 30', '255, 64, 24'][i % 3] });
      }
      for (let i = 0; i < (calm ? 0 : 130); i++) {
        const a = rand(0, TAU);
        const v = rand(500, 2600) * u;
        parts.push({ k: 'spark', t: 0, life: rand(0.35, 1.1), x: c.x, y: c.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: rand(1.2, 3.4) * u + 0.4, color: ['#fff1c9', '#ffc861', '#ff8a3a'][i % 3] });
      }
      parts.push({ k: 'ring', t: 0, life: 0.75, x: c.x, y: c.y, r: W * 0.62, w: 46, color: '#ffe2ae' });
      parts.push({ k: 'ring', t: -0.09, life: 0.95, x: c.x, y: c.y, r: W * 0.8, w: 18, color: '#ff9a4a' });
      embers(calm ? 8 : 34);
      start();
    }

    // 結果畫面上持續往上飄的火星
    function embers(rate) {
      let acc = 0;
      emit = (dt, u) => {
        for (acc += dt * rate; acc >= 1; acc -= 1) {
          parts.push({ k: 'ember', t: 0, life: rand(2.2, 4.8), x: rand(0, W), y: H + 8, vx: rand(-24, 24) * u, vy: -rand(120, 330) * u, r: rand(4, 15) * u + 1, ph: rand(0, TAU), sp: rand(1.2, 3.6), rgb: Math.random() < 0.6 ? '255, 140, 46' : '255, 84, 32' });
        }
      };
    }

    const PAPER = ['#ffe7ae', '#e8c67a', '#7fd4ff', '#ffffff', '#ff7a6b', '#7ff0bd'];
    function paper(x, y, vx, vy) {
      const u = Math.min(W, H) / 1080;
      const s = rand(0.7, 1.3) * u;
      parts.push({ k: 'paper', t: 0, life: rand(4, 7), x, y, vx, vy, w: 20 * s + 3, h: 11 * s + 2, rot: rand(0, TAU), vr: rand(-5, 5), ph: rand(0, TAU), sp: rand(2, 6), color: PAPER[Math.floor(Math.random() * PAPER.length)] });
    }
    function party() {
      size();
      const u = Math.min(W, H) / 1080;
      const n = CALM.matches ? 24 : 130;
      for (let i = 0; i < n * 2; i++) { // 左右兩支紙花砲
        const right = i % 2;
        const a = -Math.PI / 2 + (right ? -1 : 1) * rand(0.18, 0.78);
        const v = rand(1100, 3000) * u;
        paper(right ? W + 10 : -10, H * rand(0.86, 1), Math.cos(a) * v, Math.sin(a) * v);
      }
      parts.push({ k: 'ring', t: 0, life: 0.9, x: W / 2, y: H / 2, r: W * 0.55, w: 30, color: '#ffe2ae' });
      let acc = 0;
      let t = 0;
      emit = (dt) => { // 接著從上面慢慢飄一陣子
        t += dt;
        if (t > 14) { emit = null; return; }
        for (acc += dt * (CALM.matches ? 5 : 26); acc >= 1; acc -= 1) paper(rand(0, W), -20, rand(-40, 40), rand(40, 180) * u);
      };
      start();
    }
    return { crack, shatter, party, stop, size, embers: () => { size(); embers(CALM.matches ? 8 : 34); start(); }, count: () => parts.length };
  })();

  /* ---------- 全螢幕、控制列：做法和師長致詞背景牆一樣 ---------- */
  const navFull = () => document.getElementById('navFull');
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function syncFull() {
    const nf = navFull();
    el.full.hidden = !nf || nf.hidden;
    mark(el.full, isFull());
    el.full.title = isFull() ? '離開全螢幕（F 或 Esc）' : '全螢幕（F）';
  }
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('webkitfullscreenchange', syncFull);

  function poke() {
    if (!isOpen) return;
    root.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (isOpen) root.classList.add('is-idle'); }, 2600);
  }
  root.addEventListener('pointermove', poke);
  root.addEventListener('pointerdown', poke);

  /* ---------- 開關 ---------- */
  function openGame(push) {
    if (isOpen) return;
    isOpen = true;
    opener = document.activeElement;
    root.hidden = false;
    document.documentElement.classList.add('password-on');
    document.dispatchEvent(new CustomEvent('password:change', { detail: { open: true } }));
    if (!sheenAnim) {
      paintSheen();
      sheenAnim = el.sheen.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: CALM.matches ? 240000 : 70000, iterations: Infinity });
    }
    sheenAnim.play();
    render();
    paintGrid();
    if (phase === 'hit' && G.mode === 'boom') fx.embers();
    if (LD.bgm && LD.bgm.setPage) { // 音樂視窗移到左下角：右邊是主持人的選項和數字鍵；直式手機改放最上面
      if (window.innerWidth > window.innerHeight) LD.bgm.setPage('password', 0, 1);
      else LD.bgm.setPage('password', 0.5, 0);
    }
    root.focus({ preventScroll: true }); // 焦點要在遊戲上，打的數字才不會跑去別的地方
    if (push && location.hash !== HASH) {
      history.pushState({ password: true }, '', HASH);
      pushed = true;
    }
    syncFull();
    poke();
  }

  function closeGame(fromHistory) {
    if (!isOpen) return;
    isOpen = false;
    cancel();
    fx.stop();
    buf = '';
    first = 0;
    clearTimeout(flickerTimer);
    clearTimeout(idleTimer);
    duck(false);
    if (sheenAnim) sheenAnim.pause();
    root.hidden = true;
    root.classList.remove('is-idle');
    document.documentElement.classList.remove('password-on');
    document.dispatchEvent(new CustomEvent('password:change', { detail: { open: false } }));
    if (LD.bgm && LD.bgm.setPage) LD.bgm.setPage();
    syncChip();
    if (!fromHistory) {
      if (pushed) history.back(); // 退回開啟前的那一筆（不留下 #password）
      else if (location.hash === HASH) history.replaceState(history.state, '', location.pathname + location.search);
    }
    pushed = false;
    if (opener && opener !== document.body && document.contains(opener) && opener.focus) {
      try { opener.focus({ preventScroll: true }); } catch (e) { /* 略過 */ }
    }
    opener = null;
  }

  const onHash = () => {
    if (location.hash === HASH) openGame(false);
    else closeGame(true);
  };
  window.addEventListener('popstate', onHash);
  window.addEventListener('hashchange', onHash);

  /* ---------- 鍵盤 ---------- */
  // 用按鍵的位置判斷數字：數字鍵盤沒開 NumLock、輸入法是中文都收得到
  function digitOf(e) {
    const m = /^(Digit|Numpad)([0-9])$/.exec(e.code || '');
    if (m && !(m[1] === 'Digit' && e.shiftKey)) return m[2];
    const k = String(e.key || '').normalize('NFKC');
    return /^[0-9]$/.test(k) ? k : null;
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!isOpen) {
      if ((e.key !== 'g' && e.key !== 'G') || e.repeat || e.isComposing || document.querySelector('dialog[open]')) return;
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      if (LD.speech && LD.speech.isOpen()) location.hash = HASH; // 從師長致詞直接換過來：背景牆看到網址變了會自己關
      else openGame(true);
      return;
    }
    const d = digitOf(e);
    const own = () => { // 遊戲開著時，首頁的快速鍵（S、方向鍵）都不作用
      e.preventDefault();
      e.stopPropagation();
    };
    if (d !== null) {
      own();
      if (!e.repeat) press(d);
      return;
    }
    switch (e.key) {
      case 'Enter':
      case ' ': {
        const a = document.activeElement;
        if (a && a !== root && a.matches('button, a, input') && a.matches(':focus-visible')) return; // 用 Tab 選到按鈕時，是按那顆按鈕
        own();
        if (!e.repeat) press('enter');
        return;
      }
      case 'Backspace':
      case 'Delete':
        own();
        if (!e.repeat) press('back');
        return;
      case 'Escape':
        if (isFull()) return; // 這一下是瀏覽器用來離開全螢幕的
        own();
        if (phase === 'play' && buf && left() > 1) { clearNum(); aim(0); invite(); } else closeGame(false);
        return;
      case 'f':
      case 'F':
      case 'Tab':
      case 'Shift':
        return; // 全螢幕由 js/portal.js 處理
      case 'g':
      case 'G':
        own();
        if (!e.repeat) closeGame(false);
        return;
      case 'm':
      case 'M':
        own();
        if (!e.repeat) toggleSound();
        return;
      case 'z':
      case 'Z':
        own();
        if (!e.repeat) undo();
        return;
      default:
        e.stopPropagation();
    }
  }, true);
  function toggleSound() {
    G.sound = !G.sound;
    save();
    mark(el.sound, G.sound);
    el.sound.textContent = G.sound ? '音效' : '音效已關';
    sfx('blip', true);
  }
  // 視窗沒有焦點時，打的數字會跑到別的視窗：設定密碼前先提醒
  const onFocusChange = () => setTimeout(() => { if (isOpen && phase === 'set') askSecret(); }, 60);
  window.addEventListener('focus', onFocusChange);
  window.addEventListener('blur', onFocusChange);

  /* ---------- 滑鼠、觸控 ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest('[data-password-open]')) {
      e.preventDefault();
      openGame(true);
      return;
    }
    if (!isOpen || !root.contains(t)) return;
    const b = t.closest('button');
    if (!b) {
      const die = t.closest('.pw-die');
      if (die && phase === 'play') { // 點晶粒＝輸入那個數字
        const n = Number(die.dataset.n);
        if (n >= lo && n <= hi) {
          type(String(n));
          hint(REVEAL());
          sfx('tick', 1);
        }
      }
      return;
    }
    const byMouse = e.detail > 0;
    if (b.dataset.pwKey) {
      if (phase === 'set' && e.pointerType === 'mouse') { ask('用滑鼠點，大家會看到游標停在哪個數字。請改用鍵盤輸入', true); return; }
      press(b.dataset.pwKey);
    } else if (b.dataset.pwN) {
      G.n = Number(b.dataset.pwN);
      save();
      render();
    } else if (b.dataset.pwMode) {
      G.mode = b.dataset.pwMode;
      save();
      render();
    } else {
      switch (b.dataset.pwAct) {
        case 'close': closeGame(false); return;
        case 'random': if (phase === 'set') lockIn(randomInt(G.n)); break;
        case 'go': press('enter'); break;
        case 'undo': undo(); break;
        case 'again': newGame(); break;
        case 'reset': resetClick(); break;
        case 'sound': toggleSound(); break;
        case 'full': { const nf = navFull(); if (nf) nf.click(); break; }
        default: return;
      }
    }
    if (byMouse && isOpen) root.focus({ preventScroll: true }); // 不留焦點在按鈕上，之後按 Enter 才不會又按到它
  });
  el.pad.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'enter'].map((k) =>
    `<button type="button" data-pw-key="${k}"${k.length > 1 ? ' class="is-key"' : ''}>${k === 'back' ? '退格' : k === 'enter' ? '確定' : k}</button>`).join('');

  document.addEventListener('visibilitychange', flicker);
  if (window.ResizeObserver) new ResizeObserver(() => { if (isOpen) paintGrid(); }).observe(el.wafer); // 換投影解析度、手機轉向
  window.addEventListener('resize', () => {
    if (!isOpen) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (isOpen) fx.size();
    }, 120);
  });

  LD.password = {
    open: () => openGame(true),
    close: () => closeGame(false),
    isOpen: () => isOpen,
    state: () => ({ phase, n: G.n, mode: G.mode, lo, hi, guesses: G.guesses.slice(), particles: fx.count() }) // 不含密碼
  };

  syncChip();
  // 網址帶 #password：直接打開
  const boot = () => { if (location.hash === HASH) openGame(false); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
