/* =========================================================
 * EMRD 背景音樂：YouTube 浮動播放器（入口頁、抽獎頁共用）
 * ---------------------------------------------------------
 * ・歌單可切換；每首記得播到哪裡，換頁或重新整理後接著播
 * ・「出場」是短曲：每次按都從頭播，快播完時直接跳回開頭，一直循環
 * ・視窗可拖曳（拖標題列）、可放大縮小；每一頁的位置分開記
 * ・關閉視窗＝停止音樂（YouTube 規定播放器要看得到，不能藏起來播）
 * ・抽獎頁：抽獎時音樂自動調小；跟內建的「🎵 音樂」只會擇一播放
 * ・需要網路；直接開檔案（file://）時 YouTube 不給播，會提示改用網址開啟
 *
 * 頁面用法：<script src="js/bgm.js" data-page="draw" data-pos="1,1" data-top="88"></script>
 *   data-page  記位置用的頁面名稱
 *   data-pos   預設位置，0～1 的「左→右,上→下」，例如 1,1 是右下角
 *   data-top   上方要讓出的高度（px），例如固定在上方的導覽列
 *   頁面上有 data-bgm-toggle 屬性的按鈕，會變成「開／關音樂視窗」的開關
 * ========================================================= */
(function () {
  'use strict';
  const LD = (window.LD = window.LD || {});

  // ===== 歌單：要換歌就改這裡（貼 YouTube 網址即可；網址裡的 &t=662s 代表從 11:02 開始播） =====
  // short: true ＝ 幾分鐘以內的短曲：每次按都從頭播（播放中再按一次也會從頭），不停循環
  const TRACKS = [
    { icon: '🎄', name: '迎賓', note: '迎賓入場：聖誕純音樂', url: 'https://www.youtube.com/watch?v=3ln83Gu0zwE' },
    { icon: '🍽️', name: '用餐', note: '用餐：聖誕歌曲（有人聲）', url: 'https://www.youtube.com/watch?v=CLrCTiAALAE' },
    { icon: '🎁', name: '交換禮物', note: '交換禮物＆遊戲：活潑的聖誕舞曲', url: 'https://www.youtube.com/watch?v=vAnIorHJP_s&t=662s' },
    { icon: '🎤', name: '出場', note: '出場音樂：有人上台時按，每次都從頭播，會一直循環', url: 'https://www.youtube.com/watch?v=H-mPZuAC95U', short: true }
  ].map((t) => Object.assign(t, parseYouTube(t.url)));

  const ONLINE = 'https://mayuhsiao.github.io/emrd-class-portal/';
  const PREF_KEY = 'emrd-bgm-v1'; // 音量、視窗大小與位置（一直記著）
  const SESSION_KEY = 'emrd-bgm-session-v1'; // 這個分頁：開著沒、在播哪首、每首播到哪（關掉分頁就清掉）
  const DUCK = 0.35; // 抽獎時音量降到原本的 35%
  const EDGE = 12; // 視窗離螢幕邊緣至少 12px
  const IS_FILE = location.protocol === 'file:';
  const ST = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  const TAB = Math.random().toString(36).slice(2);

  const me = document.currentScript;
  const cfg = (me && me.dataset) || {};
  const PAGE = cfg.page || 'page';
  const TOP = Math.max(EDGE, Number(cfg.top) || 0);
  const DEF = (cfg.pos || '1,1').split(',').map((v) => clamp01(Number(v)));
  let page = PAGE; // 現在用哪一組位置（setPage 可以暫時換一組）
  let def = DEF;

  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 5.2v13.6L19 12z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
    grow: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/></svg>',
    shrink: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10h-6V4M4 14h6v6M14 10l6.5-6.5M10 14l-6.5 6.5"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    vol: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>'
  };

  const pref = loadPref();
  const sess = loadSession();
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('emrd-bgm') : null;

  let root, holder, msgBox, playBtn, sizeBtn, volInput;
  let trackBtns = [];
  let toggles = [];
  let player = null;
  let ready = false; // YouTube 播放器可以操作了
  let apiState = 'idle'; // idle | loading | ready | failed
  let apiTimer = 0;
  let hookInstalled = false;
  const apiWaiters = [];
  let wantPlay = false; // 使用者要音樂（正在播，或等點一下就會播）
  let playing = false; // YouTube 真的在播
  let ducked = false;
  let curVol = -1;
  let fadeTimer = 0;
  let fadeToken = 0;
  let checkTimer = 0;
  let adProbe = null; // 上次檢查時播放器的時間：「還沒開始」但時間在走 = 正在播廣告
  let gestureArmed = false;
  let lastInside = 0; // 最近一次點進 YouTube 播放器的時間
  let switchUntil = 0; // 換歌中：YouTube 會先送一個「暫停」，這段時間內不當真
  let jumpAt = 0; // 最近一次跳回開頭的時間（短曲循環）
  let retryAt = 0; // 最近一次播到一半出錯、自動重新載入的時間
  let loadInfo = null; // 最近一次載入：{ id, offset, t0, blocked, fellBack }，播起來就清掉
  let drag = null;
  let msgKind = '';

  /* ---------- 小工具 ---------- */
  function parseYouTube(url) {
    const id = (/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/.exec(url) || [])[1] || '';
    let start = 0;
    const m = /[?&#](?:t|start)=([0-9hms]+)/.exec(url);
    if (m) {
      if (/^\d+$/.test(m[1])) start = Number(m[1]);
      else m[1].replace(/(\d+)([hms])/g, (_, n, u) => { start += Number(n) * (u === 'h' ? 3600 : u === 'm' ? 60 : 1); return ''; });
    }
    return { id, start };
  }
  function clamp01(v) { return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1; }
  function isFrac(v) { return typeof v === 'number' && v >= 0 && v <= 1; }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function storage(kind) { try { return window[kind]; } catch (e) { return null; } }
  function readJSON(kind, key) {
    try {
      const v = JSON.parse(storage(kind).getItem(key) || 'null');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }
  function writeJSON(kind, key, obj) {
    try { storage(kind).setItem(key, JSON.stringify(obj)); } catch (e) { /* 存不了就算了 */ }
  }

  function loadPref() {
    const r = readJSON('localStorage', PREF_KEY);
    const p = { vol: 70, big: false, pos: {} };
    if (typeof r.vol === 'number' && r.vol >= 0 && r.vol <= 100) p.vol = Math.round(r.vol);
    p.big = r.big === true;
    if (r.pos && typeof r.pos === 'object') {
      Object.keys(r.pos).forEach((k) => { const q = r.pos[k]; if (q && isFrac(q.x) && isFrac(q.y)) p.pos[k] = { x: q.x, y: q.y }; });
    }
    return p;
  }
  function loadSession() {
    const r = readJSON('sessionStorage', SESSION_KEY);
    const s = { open: r.open === true, playing: r.playing === true, track: 0, at: {}, noSeek: {} };
    if (Number.isInteger(r.track) && r.track >= 0 && r.track < TRACKS.length) s.track = r.track;
    if (r.at && typeof r.at === 'object') {
      Object.keys(r.at).forEach((k) => { if (typeof r.at[k] === 'number' && r.at[k] >= 0) s.at[k] = r.at[k]; });
    }
    if (r.noSeek && typeof r.noSeek === 'object') {
      Object.keys(r.noSeek).forEach((k) => { if (r.noSeek[k] === true) s.noSeek[k] = true; });
    }
    return s;
  }
  function savePref() { writeJSON('localStorage', PREF_KEY, pref); }
  function saveSession() { writeJSON('sessionStorage', SESSION_KEY, sess); }

  function startOf(i) {
    const t = TRACKS[i];
    if (sess.noSeek[t.id]) return 0; // 這部在這台電腦跳不到中間：從頭播
    const at = sess.at[t.id];
    return typeof at === 'number' && at > t.start + 1 ? at : t.start;
  }
  function currentId() {
    try { return (player.getVideoData() || {}).video_id || ''; } catch (e) { return ''; }
  }
  function targetVol() { return pref.vol * (ducked ? DUCK : 1); }

  /* ---------- 畫面 ---------- */
  function build() {
    root = document.createElement('section');
    root.className = 'bgm is-closed';
    root.tabIndex = -1;
    root.setAttribute('aria-label', '背景音樂播放器');
    root.innerHTML =
      '<div class="bgm-head" title="拖曳這一列可以移動視窗">' +
        '<span class="bgm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
        '<strong class="bgm-title">背景音樂</strong>' +
        '<span class="bgm-vol" title="音量">' + ICON.vol + '<input type="range" min="0" max="100" step="1" aria-label="音量"></span>' +
        '<button class="bgm-ico" type="button" data-act="size"></button>' +
        '<button class="bgm-ico" type="button" data-act="close" title="關閉視窗（音樂會停止）" aria-label="關閉並停止音樂">' + ICON.close + '</button>' +
      '</div>' +
      '<div class="bgm-screen"><div class="bgm-holder"></div><div class="bgm-msg" hidden></div></div>' +
      '<div class="bgm-row">' +
        '<button class="bgm-play" type="button" data-act="play"></button>' +
        TRACKS.map((t, i) => '<button class="bgm-track" type="button" data-track="' + i + '" title="' + esc(t.note) + '">' +
          '<b aria-hidden="true">' + t.icon + '</b><span>' + esc(t.name) + '</span></button>').join('') +
      '</div>';
    document.body.appendChild(root);
    holder = root.querySelector('.bgm-holder');
    msgBox = root.querySelector('.bgm-msg');
    playBtn = root.querySelector('.bgm-play');
    sizeBtn = root.querySelector('[data-act="size"]');
    volInput = root.querySelector('.bgm-vol input');
    trackBtns = Array.from(root.querySelectorAll('.bgm-track'));
    root.classList.toggle('is-big', pref.big);
    volInput.value = String(pref.vol);
  }

  function sync() {
    if (!root) return;
    const open = isOpen();
    const live = playing && wantPlay;
    const showPause = wantPlay && msgKind !== 'resume' && msgKind !== 'error' && msgKind !== 'file' && msgKind !== 'offline';
    root.classList.toggle('is-playing', live);
    trackBtns.forEach((b, i) => {
      b.classList.toggle('is-on', i === sess.track);
      b.setAttribute('aria-pressed', String(i === sess.track));
    });
    playBtn.innerHTML = showPause ? ICON.pause : ICON.play;
    playBtn.setAttribute('aria-label', showPause ? '暫停' : '播放');
    playBtn.title = showPause ? '暫停' : '播放';
    sizeBtn.innerHTML = pref.big ? ICON.shrink : ICON.grow;
    sizeBtn.title = pref.big ? '縮小視窗' : '放大視窗';
    sizeBtn.setAttribute('aria-label', sizeBtn.title);
    toggles.forEach((b) => {
      b.classList.toggle('off', !open);
      b.classList.toggle('bgm-live', open && live);
      b.setAttribute('aria-pressed', String(open));
    });
  }

  function showMsg(kind, code) {
    msgKind = kind;
    const t = TRACKS[sess.track];
    let html = '';
    if (kind === 'loading') {
      html = '<p class="bgm-wait"><span class="bgm-spin" aria-hidden="true"></span>正在連線到 YouTube…</p>';
    } else if (kind === 'offline') {
      html = '<p><b>連不到 YouTube</b>請確認這台電腦有連上網路，再按「重試」。</p>' +
        '<button class="bgm-btn" type="button" data-act="retry">重試</button>';
    } else if (kind === 'file') {
      html = '<p><b>直接開檔案時，YouTube 不讓播放</b>請改用網址開啟這一頁（需要網路）：</p>' +
        '<a class="bgm-btn" href="' + esc(onlineUrl()) + '" target="_blank" rel="noopener">開啟線上版 ↗</a>';
    } else if (kind === 'error') {
      html = '<p><b>「' + esc(t.name) + '」現在無法播放</b>' + esc(errText(code)) + '可以改選別首，或</p>' +
        '<a class="bgm-btn" href="https://www.youtube.com/watch?v=' + encodeURIComponent(t.id) + '" target="_blank" rel="noopener">到 YouTube 播放 ↗</a>';
    } else if (kind === 'resume') {
      html = '<button class="bgm-btn bgm-resume" type="button" data-act="resume">' + ICON.play + '點一下繼續播放</button>';
    }
    msgBox.className = 'bgm-msg is-' + kind;
    msgBox.innerHTML = html;
    msgBox.hidden = false;
    sync();
  }
  function hideMsg(kind) {
    if (kind && msgKind !== kind) return;
    msgKind = '';
    msgBox.hidden = true;
    msgBox.innerHTML = '';
    sync();
  }
  function errText(code) {
    if (code === 100) return '影片已被移除或設為私人（錯誤 100）。';
    if (code === 101 || code === 150) return '影片擁有者不允許在其他網站播放（錯誤 ' + code + '）。';
    if (code === 2) return '影片網址有誤（錯誤 2）。';
    if (code === 5) return '瀏覽器無法播放這部影片（錯誤 5）。';
    return 'YouTube 回報錯誤 ' + code + '。';
  }
  function onlineUrl() {
    const file = location.pathname.split('/').pop() || '';
    return ONLINE + (/\.html?$/i.test(file) ? file : '') + location.search;
  }

  /* ---------- 位置：存成 0～1 的比例，換解析度（筆電→投影機）也會留在同一個角落 ---------- */
  function bounds() {
    const de = document.documentElement;
    const vw = de.clientWidth || window.innerWidth;
    const vh = de.clientHeight || window.innerHeight;
    return { rx: Math.max(0, vw - root.offsetWidth - EDGE * 2), ry: Math.max(0, vh - root.offsetHeight - TOP - EDGE) };
  }
  function place() {
    if (!root) return;
    const p = pref.pos[page] || { x: def[0], y: def[1] };
    const b = bounds();
    root.style.left = Math.round(EDGE + p.x * b.rx) + 'px';
    root.style.top = Math.round(TOP + p.y * b.ry) + 'px';
  }
  function moveTo(x, y) {
    const b = bounds();
    const r3 = (v) => Math.round(v * 1000) / 1000;
    pref.pos[page] = {
      x: b.rx ? r3(clamp01((x - EDGE) / b.rx)) : 0,
      y: b.ry ? r3(clamp01((y - TOP) / b.ry)) : 0
    };
    place();
  }
  // 同一頁裡蓋滿畫面的遊戲（js/password.js）：開著時換一組位置，不帶參數就換回來；兩組位置分開記
  function setPage(name, x, y) {
    page = name || PAGE;
    def = name ? [x, y] : DEF;
    place();
  }
  function dragStart(e) {
    if (e.button !== 0 || e.target.closest('button, input, a')) return;
    const r = root.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器 */ }
    root.classList.add('is-dragging');
    e.preventDefault();
  }
  function dragMove(e) {
    if (drag && e.pointerId === drag.id) moveTo(e.clientX - drag.dx, e.clientY - drag.dy);
  }
  function dragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    root.classList.remove('is-dragging');
    savePref();
  }
  function setBig(v) {
    pref.big = !!v;
    savePref();
    root.classList.toggle('is-big', pref.big);
    place();
    sync();
  }

  /* ---------- 音量（淡入淡出） ---------- */
  function setVol(v) {
    curVol = Math.max(0, Math.min(100, Math.round(v)));
    if (ready) { try { player.setVolume(curVol); } catch (e) { /* 播放器還沒好 */ } }
  }
  function stopFade() {
    fadeToken++;
    clearTimeout(fadeTimer);
  }
  function fadeTo(to, ms, done) {
    stopFade();
    const token = fadeToken;
    const from = curVol < 0 ? to : curVol;
    const t0 = performance.now();
    const step = () => {
      if (token !== fadeToken) return;
      const k = Math.min(1, (performance.now() - t0) / ms);
      setVol(from + (to - from) * k);
      if (k < 1) fadeTimer = setTimeout(step, 40);
      else if (done) done();
    };
    step();
  }
  function onVolume() {
    pref.vol = Number(volInput.value);
    if (wantPlay || !playing) { stopFade(); setVol(targetVol()); } // 正在淡出暫停時不打斷
  }

  /* ---------- YouTube IFrame API ---------- */
  function loadApi(cb) {
    if (window.YT && window.YT.Player) { apiState = 'ready'; cb(); return; }
    apiWaiters.push(cb);
    if (apiState === 'loading') return;
    apiState = 'loading';
    showMsg('loading');
    if (!hookInstalled) {
      hookInstalled = true;
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof prev === 'function') { try { prev(); } catch (e) { /* 別人的 */ } }
        apiState = 'ready';
        clearTimeout(apiTimer);
        apiWaiters.splice(0).forEach((f) => f());
      };
    }
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = apiFail;
    document.head.appendChild(s);
    clearTimeout(apiTimer);
    apiTimer = setTimeout(apiFail, 20000);
  }
  function apiFail() {
    if (apiState !== 'loading') return;
    apiState = 'failed';
    clearTimeout(apiTimer);
    if (isOpen()) showMsg('offline');
  }
  function ensurePlayer() {
    if (IS_FILE) { showMsg('file'); return; }
    if (player) return; // 播放器建立中：好了之後會照 wantPlay 播放
    if (apiState === 'failed') { retry(); return; }
    loadApi(createPlayer);
  }
  function createPlayer() {
    if (player) return;
    showMsg('loading');
    const i = sess.track;
    const vars = { autoplay: 0, controls: 1, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, start: Math.floor(startOf(i)) };
    if (/^https?:$/.test(location.protocol)) vars.origin = location.origin;
    try {
      player = new window.YT.Player(holder, {
        width: '100%',
        height: '100%',
        videoId: TRACKS[i].id,
        playerVars: vars,
        events: { onReady: onReady, onStateChange: onState, onError: onError, onAutoplayBlocked: onBlocked }
      });
    } catch (e) {
      player = null;
      showMsg('offline');
      return;
    }
    markLoad(TRACKS[i].id, vars.start);
    clearTimeout(apiTimer);
    apiTimer = setTimeout(() => { if (!ready) showMsg('offline'); }, 25000);
  }
  function retry() {
    hideMsg();
    if (player && !ready) {
      try { player.destroy(); } catch (e) { /* 沒建好 */ }
      player = null;
      const h = document.createElement('div');
      h.className = 'bgm-holder';
      root.querySelector('.bgm-screen').insertBefore(h, msgBox);
      root.querySelectorAll('.bgm-screen iframe').forEach((f) => f.remove());
      holder = h;
    }
    if (window.YT && !window.YT.Player) window.YT = undefined; // 上次只載到一半：重新載入
    if (apiState === 'failed') apiState = 'idle';
    loadApi(createPlayer);
  }

  function onReady() {
    ready = true;
    clearTimeout(apiTimer);
    if (msgKind === 'loading' || msgKind === 'offline') hideMsg();
    const i = sess.track;
    if (currentId() !== TRACKS[i].id) { // 建立播放器時使用者又換了歌
      const at = startOf(i);
      if (wantPlay) { loadTrack(i, at); sync(); return; } // 不能先 cue 再 play：YouTube 會漏掉 play，停著不播
      player.cueVideoById({ videoId: TRACKS[i].id, startSeconds: at });
      markLoad(TRACKS[i].id, at);
    }
    setVol(targetVol());
    if (wantPlay) play(); else sync();
  }

  // 載入第 i 首並從 at 秒開始播
  function loadTrack(i, at) {
    const t = TRACKS[i];
    switchUntil = Date.now() + 2500;
    markLoad(t.id, at);
    setVol(0);
    try {
      if (player.isMuted()) player.unMute();
      player.loadVideoById({ videoId: t.id, startSeconds: at });
    } catch (e) { /* 略過 */ }
    fadeTo(targetVol(), t.short ? 150 : 1200); // 出場音樂要一開始就夠大聲
    armCheck();
  }
  function markLoad(id, offset) {
    loadInfo = { id: id, offset: offset || 0, t0: Date.now(), blocked: false, fellBack: false };
  }
  // 有些影片（例如直播存檔）在嵌入播放器裡跳到中間會卡住 → 改成從頭播，這個分頁之後也都從頭播
  function fallbackToStart() {
    const t = TRACKS[sess.track];
    sess.noSeek[t.id] = true;
    sess.at[t.id] = 0;
    saveSession();
    loadTrack(sess.track, 0);
    loadInfo.fellBack = true;
  }
  function onBlocked() {
    if (loadInfo) loadInfo.blocked = true;
    needGesture();
  }

  function onState(e) {
    const s = e.data;
    if (s === ST.PLAYING) {
      if (!wantPlay) {
        if (Date.now() - lastInside < 4000) { // 在 YouTube 播放器裡直接按了播放
          wantPlay = true;
          sess.playing = true;
          saveSession();
          stopFade();
          setVol(targetVol());
        } else { // 剛按了暫停、播放器才開始播：照使用者的意思停下來
          try { player.pauseVideo(); } catch (err) { /* 略過 */ }
          return;
        }
      }
      playing = true;
      loadInfo = null; // 播起來了
      switchUntil = 0;
      clearTimeout(checkTimer);
      disarmGesture();
      if (msgKind) hideMsg();
      if (chan) chan.postMessage({ type: 'play', tab: TAB });
      document.dispatchEvent(new CustomEvent('bgm:play'));
    } else if (s !== ST.BUFFERING) {
      if (playing) rememberTime();
      playing = false;
      if (s === ST.ENDED) loopTrack();
      else if (s === ST.PAUSED && wantPlay && Date.now() > switchUntil) {
        if (Date.now() - lastInside < 4000) { // 在 YouTube 播放器裡按了暫停
          wantPlay = false;
          sess.playing = false;
          saveSession();
        } else {
          needGesture(); // 不是我們暫停的：多半是瀏覽器擋了自動播放
        }
      }
    }
    sync();
  }
  function onError(e) {
    const code = Number(e && e.data);
    playing = false;
    clearTimeout(checkTimer);
    disarmGesture();
    if (IS_FILE || (code === 153 && !/^https?:$/.test(location.protocol))) { showMsg('file'); return; }
    if (code === 5 && wantPlay && loadInfo && loadInfo.offset > 0 && !loadInfo.fellBack) { fallbackToStart(); return; }
    if (code === 5 && wantPlay && !loadInfo && Date.now() - retryAt > 15000) { // 播到一半斷掉：重新載入接著播，不要讓現場安靜下來
      retryAt = Date.now();
      if (TRACKS[sess.track].short) sess.at[TRACKS[sess.track].id] = TRACKS[sess.track].start;
      loadTrack(sess.track, startOf(sess.track));
      sync();
      return;
    }
    showMsg('error', code);
  }
  function loopTrack() { // 一首（其實是一小時以上的合輯）播完：從頭再播
    const t = TRACKS[sess.track];
    if (t.short && wantPlay && restart()) return;
    sess.at[t.id] = t.start;
    saveSession();
    if (wantPlay) loadTrack(sess.track, startOf(sess.track));
  }
  // 短曲：影片已經載入，直接跳回開頭就好。重新載入會停頓，YouTube 也可能又先播廣告
  function restart() {
    const t = TRACKS[sess.track];
    let s = ST.UNSTARTED;
    try { s = player.getPlayerState(); } catch (e) { /* 略過 */ }
    if (s === ST.UNSTARTED || s === ST.CUED) return false; // 還沒開始播（或正在播廣告）
    sess.at[t.id] = t.start;
    jumpToStart(t);
    play(150);
    return true;
  }
  function jumpToStart(t) {
    jumpAt = Date.now();
    switchUntil = jumpAt + 1500;
    try { player.seekTo(t.start, true); } catch (e) { /* 略過 */ }
  }
  // 短曲循環：快播完時先跳回開頭，不讓它真的播完
  function loopShort() {
    const t = TRACKS[sess.track];
    if (!t.short || !ready || !playing || Date.now() - jumpAt < 2000) return;
    try {
      const d = player.getDuration();
      if (d > 5 && currentId() === t.id && player.getCurrentTime() > d - 0.45) jumpToStart(t);
    } catch (e) { /* 略過 */ }
  }
  function rememberTime() {
    if (!ready || Date.now() < switchUntil) return; // 換歌中讀到的時間可能是另一首的
    try {
      const id = currentId();
      const t = player.getCurrentTime();
      if (id && t > 1) {
        sess.at[id] = Math.floor(t);
        saveSession();
      }
    } catch (e) { /* 略過 */ }
  }

  /* ---------- 瀏覽器擋自動播放：等使用者點一下或按任何鍵 ---------- */
  function armCheck(ms) {
    clearTimeout(checkTimer);
    if (!ms) adProbe = null;
    checkTimer = setTimeout(checkStart, ms || 4000);
  }
  function checkStart() {
    if (!wantPlay || !ready || msgKind === 'error') return;
    let s = ST.UNSTARTED;
    try { s = player.getPlayerState(); } catch (e) { /* 略過 */ }
    if (s === ST.PLAYING) {
      try { if (player.isMuted()) player.unMute(); } catch (e) { /* 略過 */ }
      return;
    }
    // YouTube 先播廣告時，播放器一直說「還沒開始」，時間卻在走：等廣告播完，不要叫人點、也不要改成從頭播
    if (s === ST.UNSTARTED) {
      let t = 0;
      try { t = player.getCurrentTime() || 0; } catch (e) { /* 略過 */ }
      const prev = adProbe;
      adProbe = t;
      if (prev === null) { armCheck(1000); return; } // 一秒後再看一次時間有沒有在走
      if (t > 0 && Math.abs(t - prev) > 0.2) {
        hideMsg('resume');
        armCheck(2000);
        return;
      }
    }
    const L = loadInfo;
    if (L && L.offset > 0 && !L.fellBack && !L.blocked) { // 從中間開始播，卻一直播不起來
      if (s === ST.BUFFERING && Date.now() - L.t0 < 10000) { armCheck(2000); return; }
      fallbackToStart();
      return;
    }
    if (s === ST.BUFFERING) { armCheck(2000); return; } // 網路慢：再等等
    needGesture();
  }
  function needGesture() {
    if (!wantPlay || IS_FILE || msgKind === 'error') return;
    showMsg('resume');
    if (gestureArmed) return;
    gestureArmed = true;
    document.addEventListener('pointerdown', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
  }
  function onGesture(e) {
    if (root.contains(e.target)) return; // 視窗裡的按鈕自己會處理
    if (e.type === 'keydown' && (e.key === 'Escape' || e.repeat || e.isComposing)) return;
    disarmGesture();
    if (wantPlay) play();
  }
  function disarmGesture() {
    if (!gestureArmed) return;
    gestureArmed = false;
    document.removeEventListener('pointerdown', onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
  }

  /* ---------- 播放控制 ---------- */
  function isOpen() { return !!root && !root.classList.contains('is-closed'); }

  function play(fadeMs) {
    wantPlay = true;
    sess.playing = true;
    saveSession();
    disarmGesture();
    if (msgKind === 'resume' || msgKind === 'error') hideMsg();
    if (!ready) { ensurePlayer(); sync(); return; }
    if (loadInfo) { loadInfo.t0 = Date.now(); loadInfo.blocked = false; }
    try {
      if (player.getPlayerState() !== ST.PLAYING) setVol(0);
      if (player.isMuted()) player.unMute();
      player.playVideo();
    } catch (e) { /* 略過 */ }
    fadeTo(targetVol(), fadeMs || 900);
    armCheck();
    sync();
  }
  function pause(ms) {
    rememberTime();
    wantPlay = false;
    sess.playing = false;
    saveSession();
    clearTimeout(checkTimer);
    disarmGesture();
    if (msgKind === 'resume') hideMsg();
    if (ready) {
      fadeTo(0, ms || 350, () => {
        try { player.pauseVideo(); } catch (e) { /* 略過 */ }
        setVol(targetVol());
      });
    }
    sync();
  }
  function selectTrack(i) {
    if (!TRACKS[i]) return;
    if (i === sess.track && (!ready || currentId() === TRACKS[i].id)) {
      if (TRACKS[i].short && ready && restart()) return;
      if (!(wantPlay && playing)) play();
      return;
    }
    rememberTime();
    if (TRACKS[i].short) sess.at[TRACKS[i].id] = TRACKS[i].start;
    sess.track = i;
    wantPlay = true;
    sess.playing = true;
    saveSession();
    disarmGesture();
    if (msgKind && msgKind !== 'loading') hideMsg();
    sync();
    if (!ready) { ensurePlayer(); return; } // 播放器好了會載入這首
    const go = () => loadTrack(i, startOf(i));
    if (playing) fadeTo(0, 450, go);
    else go();
  }
  function open(byUser) {
    sess.open = true;
    if (byUser) { wantPlay = true; sess.playing = true; }
    saveSession();
    root.classList.remove('is-closed');
    place();
    sync();
    if (IS_FILE) { showMsg('file'); return; }
    if (!ready) { ensurePlayer(); return; }
    if (wantPlay) play();
  }
  function close() {
    pause(250);
    sess.open = false;
    saveSession();
    root.classList.add('is-closed');
    sync();
  }
  function duck(on) {
    on = !!on;
    if (on === ducked) return;
    ducked = on;
    if (ready && wantPlay) fadeTo(targetVol(), on ? 500 : 1500);
  }

  // 從下一頁按「上一頁」回來（瀏覽器直接還原整頁）：照最新的分頁狀態重新接上
  function resync() {
    const s = loadSession();
    sess.open = s.open;
    sess.playing = s.playing;
    sess.track = s.track;
    sess.at = s.at;
    disarmGesture();
    if (!sess.open) {
      wantPlay = false;
      playing = false;
      if (ready) { try { player.pauseVideo(); } catch (e) { /* 略過 */ } }
      root.classList.add('is-closed');
      sync();
      return;
    }
    wantPlay = sess.playing && !IS_FILE;
    root.classList.remove('is-closed');
    place();
    if (!ready) { if (!IS_FILE) ensurePlayer(); sync(); return; }
    const i = sess.track;
    if (wantPlay) loadTrack(i, startOf(i));
    else {
      try { player.cueVideoById({ videoId: TRACKS[i].id, startSeconds: startOf(i) }); } catch (e) { /* 略過 */ }
      markLoad(TRACKS[i].id, startOf(i));
    }
    sync();
  }

  // 焦點跑進 YouTube 播放器的話，簡報筆和鍵盤（空白鍵、方向鍵）就控制不到網頁了 → 立刻拉回來
  function onWindowBlur() {
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a.tagName === 'IFRAME' && root.contains(a)) {
        lastInside = Date.now();
        root.focus({ preventScroll: true });
        root.blur();
      }
    }, 0);
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.track) selectTrack(Number(b.dataset.track));
    else {
      switch (b.dataset.act) {
        case 'play': if (wantPlay && msgKind !== 'resume') pause(); else play(); break;
        case 'resume': play(); break;
        case 'size': setBig(!pref.big); break;
        case 'close': close(); break;
        case 'retry': retry(); break;
        default: return;
      }
    }
    b.blur(); // 不留焦點：之後按空白鍵才不會又按到這顆
  }

  function bind() {
    root.addEventListener('click', onClick);
    volInput.addEventListener('input', onVolume);
    volInput.addEventListener('change', () => { savePref(); volInput.blur(); });
    volInput.addEventListener('pointerup', () => setTimeout(() => volInput.blur(), 0));
    volInput.addEventListener('keydown', (e) => e.stopPropagation()); // 方向鍵只調音量，不要換投影片
    const head = root.querySelector('.bgm-head');
    head.addEventListener('pointerdown', dragStart);
    head.addEventListener('pointermove', dragMove);
    head.addEventListener('pointerup', dragEnd);
    head.addEventListener('pointercancel', dragEnd);
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('button, input, a')) setBig(!pref.big); });
    toggles = Array.from(document.querySelectorAll('[data-bgm-toggle]'));
    toggles.forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      if (isOpen()) close(); else open(true);
      b.blur();
    }));
    window.addEventListener('resize', place);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pagehide', rememberTime);
    window.addEventListener('pageshow', (e) => { if (e.persisted) resync(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) rememberTime(); });
    if (chan) chan.onmessage = (e) => { const d = e.data || {}; if (d.type === 'play' && d.tab !== TAB && wantPlay) pause(); }; // 別的分頁開始播：這邊停
    setInterval(() => { if (playing) rememberTime(); }, 5000);
    setInterval(loopShort, 100);
  }

  function boot() {
    build();
    bind();
    place();
    sync();
    if (sess.open) { // 同一個分頁換頁或重新整理：接著播
      wantPlay = sess.playing && !IS_FILE;
      open(false);
    }
  }

  LD.bgm = {
    open: () => open(true),
    close: close,
    play: () => play(),
    pause: () => pause(),
    select: selectTrack,
    replay: () => selectTrack(sess.track), // 短曲（出場）從頭播，其他的歌接著播
    isShort: () => !!TRACKS[sess.track].short, // 目前選的是「出場」這種短曲
    duck: duck,
    setPage: setPage,
    isActive: () => wantPlay, // 正在播，或等使用者點一下就會播
    isPlaying: () => playing && wantPlay,
    tracks: TRACKS,
    player: () => player
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
