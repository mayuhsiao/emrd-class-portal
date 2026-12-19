/* =========================================================
 * EMRD 背景音樂：浮動視窗（入口頁、抽獎頁共用）
 * ---------------------------------------------------------
 * ・音樂來源有兩種，每一首分開選：
 *     音樂檔   沒有廣告、不用網路。先用「放入音樂檔」選的檔案（存在這台電腦的瀏覽器，不會上傳），
 *              沒有的話用 assets/music 資料夾裡的檔案（只在自己的電腦上，不放上 GitHub）
 *     YouTube  沒有音樂檔時改播 YouTube：需要網路，會有廣告；直接開檔案（file://）時 YouTube 不給播
 * ・視窗可以收合成一小條，不擋照片：點一下展開，再點標題列或「收合」就收回去；展開、收合都可以拖曳
 *     YouTube 規定播放中的影片要看得到、至少 200×200，所以播 YouTube 時收合後會留一個小畫面
 * ・每首記得播到哪裡，換頁或重新整理後接著播
 * ・「出場」是短曲：每次按都從頭播，播完馬上再從頭，一直循環
 * ・關閉視窗＝停止音樂
 * ・抽獎頁：抽獎時音樂自動調小；跟內建的「🎵 音樂」只會擇一播放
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

  // ===== 歌單：要換歌就改這裡 =====
  // file   音樂檔的位置；資料夾裡沒有這個檔案就改播 YouTube
  // url    沒有音樂檔時播的 YouTube 影片（貼網址即可；網址裡的 &t=662s 代表從 11:02 開始播）；沒有就留空白
  // short  幾分鐘以內的短曲：每次按都從頭播（播放中再按一次也會從頭），不停循環
  // alias  「放入音樂檔」一次選好幾個檔案時，檔名有歌單名稱、或用這裡的字開頭，就自動放到這一首
  // sec、gain  原本那個音樂檔的長度（秒）和音量倍率。長度相符才套用倍率和網址裡的開始時間；換成別的檔案就照原樣從頭播
  const TRACKS = [
    { key: 'welcome', icon: '🎄', name: '迎賓', note: '迎賓入場', file: 'assets/music/迎賓.mp3', alias: ['Merry Christmas Music Playlist'], url: 'https://www.youtube.com/watch?v=3ln83Gu0zwE' },
    { key: 'dinner', icon: '🍽️', name: '用餐', note: '用餐：聖誕老歌', file: 'assets/music/用餐.m4a', alias: ['Best Christmas Songs All Time'], url: 'https://www.youtube.com/watch?v=CLrCTiAALAE' },
    { key: 'gift', icon: '🎁', name: '交換禮物', note: '交換禮物＆遊戲：活潑的聖誕舞曲', file: 'assets/music/交換禮物.m4a', alias: ['Disco Christmas Remix'], sec: 4154.7, gain: 0.63, url: 'https://www.youtube.com/watch?v=vAnIorHJP_s&t=662s' },
    { key: 'stage', icon: '🎤', name: '出場', note: '出場音樂：有人上台時按，每次都從頭播，會一直循環', file: 'assets/music/出場.mp3', alias: ['4.mp3'], url: 'https://www.youtube.com/watch?v=H-mPZuAC95U', short: true },
    { key: 'award', icon: '🏆', name: '頒獎', note: '頒獎音樂：頒獎時按，每次都從頭播，會一直循環', file: 'assets/music/頒獎.mp3', alias: ['award'], sec: 95.3, gain: 1.48, url: '', short: true }
  ].map((t) => Object.assign(t, parseYouTube(t.url)));

  const ONLINE = 'https://mayuhsiao.github.io/emrd-class-portal/';
  const PREF_KEY = 'emrd-bgm-v1'; // 音量、收合、視窗大小與位置（一直記著）
  const SESSION_KEY = 'emrd-bgm-session-v1'; // 這個分頁：開著沒、在播哪首、每首播到哪（關掉分頁就清掉）
  const DB_NAME = 'emrd-bgm'; // 「放入音樂檔」選的檔案（IndexedDB）
  const DUCK = 0.35; // 抽獎時音量降到原本的 35%
  const EDGE = 12; // 視窗離螢幕邊緣至少 12px
  const EDGE_MINI = 6; // 收合後更貼邊，不碰到頁面上的按鈕（抽獎頁右下角就是「重置」）
  const IS_FILE = location.protocol === 'file:';
  const ST = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  const TAB = Math.random().toString(36).slice(2);

  const me = document.currentScript;
  const cfg = (me && me.dataset) || {};
  const PAGE = cfg.page || 'page';
  const TOP = Number(cfg.top) || 0;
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
  let pill, pillText, pickInput, srcBox, nowBox, seekInput, seekAt, seekEnd;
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
  let noClick = false; // 剛拖曳完：放開時的那一下不算點擊
  let freshAt = null; // 剛點小條展開、滑鼠還沒移開的位置：在這裡再點一下就收合
  let msgKind = '';

  // 音樂檔
  const mine = {}; // 使用者放的檔案：{ gift: [{ id, name, blob }] }
  const folder = {}; // assets/music 裡有沒有這一首：{ gift: true }
  const au = new Audio();
  au.preload = 'auto';
  let auKey = ''; // 目前載入的檔案：歌單的 key／檔案 id
  let auUrl = ''; // 目前檔案的 blob: 網址，換檔時釋放
  let auGain = 1; // 目前檔案的音量倍率
  let auSeek = null; // 檔案讀到長度後要跳到的位置
  let auOk = false; // 這個檔案讀得出來
  let auBad = 0; // 連續幾個檔案播不出來
  let auRetryAt = 0;
  let stopping = false; // 正在淡出，準備暫停
  let filesState = 0; // 音樂檔清單：0 還沒找 → 1 正在找 → 2 好了
  const fileWaiters = [];
  let noteTimer = 0;
  let srcDrawn = '';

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
    const p = { vol: 70, big: false, mini: false, yt: {}, pos: {} };
    if (typeof r.vol === 'number' && r.vol >= 0 && r.vol <= 100) p.vol = Math.round(r.vol);
    p.big = r.big === true;
    p.mini = r.mini === true;
    if (r.yt && typeof r.yt === 'object') TRACKS.forEach((t) => { if (r.yt[t.key] === true) p.yt[t.key] = true; });
    if (r.pos && typeof r.pos === 'object') {
      Object.keys(r.pos).forEach((k) => { const q = r.pos[k]; if (q && isFrac(q.x) && isFrac(q.y)) p.pos[k] = { x: q.x, y: q.y }; });
    }
    return p;
  }
  function loadSession() {
    const r = readJSON('sessionStorage', SESSION_KEY);
    const s = { open: r.open === true, playing: r.playing === true, track: 0, at: {}, noSeek: {}, f: {} };
    if (Number.isInteger(r.track) && r.track >= 0 && r.track < TRACKS.length) s.track = r.track;
    if (r.at && typeof r.at === 'object') {
      Object.keys(r.at).forEach((k) => { if (typeof r.at[k] === 'number' && r.at[k] >= 0) s.at[k] = r.at[k]; });
    }
    if (r.f && typeof r.f === 'object') { // 音樂檔：第幾個檔案、第幾秒
      Object.keys(r.f).forEach((k) => { const q = r.f[k]; if (q && Number.isInteger(q.i) && q.i >= 0 && q.t >= 0) s.f[k] = { i: q.i, t: q.t }; });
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
  // 第 i 首的音樂檔：使用者放的優先，其次是 assets/music 資料夾
  function listOf(i) {
    const t = TRACKS[i];
    if (mine[t.key] && mine[t.key].length) return mine[t.key];
    return folder[t.key] ? [{ id: 'folder', name: t.file.split('/').pop(), src: t.file }] : [];
  }
  function hasYt(i) { // 第 i 首（不寫就是目前這首）可不可以播 YouTube：直接開檔案時都不行
    return !IS_FILE && !!TRACKS[i === undefined ? sess.track : i].id;
  }
  function useFile(i) { // 第 i 首用音樂檔播，不是 YouTube
    const n = i === undefined ? sess.track : i;
    return listOf(n).length > 0 && !(hasYt(n) && pref.yt[TRACKS[n].key]);
  }
  function filePos(i) { // 音樂檔播到哪：第幾個檔案、第幾秒
    const q = sess.f[TRACKS[i].key];
    return q && q.i < listOf(i).length ? q : { i: 0, t: 0 };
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
      '<button class="bgm-pill" type="button" data-act="open" aria-expanded="false">' +
        '<span class="bgm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="bgm-pill-t"></span></button>' +
      '<div class="bgm-head" title="點一下收合，拖曳可以移動視窗">' +
        '<span class="bgm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
        '<strong class="bgm-title">背景音樂</strong>' +
        '<span class="bgm-vol" title="音量">' + ICON.vol + '<input type="range" min="0" max="100" step="1" aria-label="音量"></span>' +
        '<button class="bgm-ico" type="button" data-act="size"></button>' +
        '<button class="bgm-ico" type="button" data-act="close" title="關閉視窗（音樂會停止）" aria-label="關閉並停止音樂">' + ICON.close + '</button>' +
        // 「收合」放最右邊：跟收合後的小條同一個位置，點開後在原地再點一下就收合
        '<button class="bgm-fold" type="button" data-act="fold" aria-expanded="true" title="收合成一小條，音樂繼續播">收合</button>' +
      '</div>' +
      '<div class="bgm-body">' +
        '<div class="bgm-screen"><div class="bgm-holder"></div></div>' +
        '<div class="bgm-file">' +
          '<div class="bgm-now"></div>' +
          '<div class="bgm-seek"><span></span><input type="range" min="0" max="1000" step="1" value="0" aria-label="播放進度"><span></span></div>' +
        '</div>' +
        '<div class="bgm-msg" hidden></div>' +
      '</div>' +
      '<div class="bgm-row">' +
        '<button class="bgm-play" type="button" data-act="play"></button>' +
        TRACKS.map((t, i) => '<button class="bgm-track" type="button" data-track="' + i + '" title="' + esc(t.note) + '">' +
          '<b aria-hidden="true">' + t.icon + '</b><span>' + esc(t.name) + '</span></button>').join('') +
      '</div>' +
      '<div class="bgm-src"></div>' +
      '<input class="bgm-pick" type="file" multiple hidden accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mp4">';
    document.body.appendChild(root);
    holder = root.querySelector('.bgm-holder');
    msgBox = root.querySelector('.bgm-msg');
    playBtn = root.querySelector('.bgm-play');
    sizeBtn = root.querySelector('[data-act="size"]');
    volInput = root.querySelector('.bgm-vol input');
    pill = root.querySelector('.bgm-pill');
    pillText = root.querySelector('.bgm-pill-t');
    pickInput = root.querySelector('.bgm-pick');
    srcBox = root.querySelector('.bgm-src');
    nowBox = root.querySelector('.bgm-now');
    seekInput = root.querySelector('.bgm-seek input');
    [seekAt, seekEnd] = root.querySelectorAll('.bgm-seek span');
    trackBtns = Array.from(root.querySelectorAll('.bgm-track'));
    root.classList.toggle('is-big', pref.big);
    volInput.value = String(pref.vol);
  }

  function sync() {
    if (!root) return;
    const open = isOpen();
    const live = playing && wantPlay;
    const showPause = wantPlay && msgKind !== 'resume' && !isTrouble();
    const file = useFile();
    const video = !file && (!pref.mini || (wantPlay && hasYt())); // 收合時，只有正在播 YouTube 才留畫面
    const t = TRACKS[sess.track];
    root.classList.toggle('is-playing', live);
    root.classList.toggle('is-mini', pref.mini);
    root.classList.toggle('is-file', file);
    root.classList.toggle('has-video', video);
    root.classList.toggle('is-wide', open && (!pref.mini || video)); // 佔版面的大小：css/password.css 會讓位置
    pillText.textContent = msgKind === 'resume' ? '點一下繼續播放' : isTrouble() ? t.name + '：不能播' : t.name;
    pill.title = '背景音樂「' + t.name + '」' + (live ? '播放中' : '已暫停') + '（點一下展開，拖曳可以移動）';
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
    drawSource();
    drawFile();
    place();
  }
  function isTrouble() { return msgKind === 'error' || msgKind === 'file' || msgKind === 'offline' || msgKind === 'bad'; }

  // 最下面一列：選音樂來源、放音樂檔
  function drawSource() {
    const file = useFile();
    const chip = (act, text, on) => '<button class="bgm-chip' + (on ? ' is-on' : '') + '" type="button" data-act="' + act + '" aria-pressed="' + on + '">' + text + '</button>';
    const tip = esc('可以一次選好幾個檔案：檔名有「' + TRACKS.map((t) => t.name).join('、') + '」的會自動放到那一首，其他的放進「' + TRACKS[sess.track].name + '」。檔案只存在這台電腦的瀏覽器，不會上傳');
    const html = listOf(sess.track).length
      ? '<span class="bgm-chips">' + chip('use-file', '音樂檔', file) + (hasYt() ? chip('use-yt', 'YouTube', !file) : '') + '</span>' +
        '<button class="bgm-link" type="button" data-act="pick" title="' + tip + '">換音樂檔</button>'
      : '<span>' + (hasYt() ? 'YouTube 會有廣告' : '這一首還沒有音樂檔') + '</span><button class="bgm-link is-main" type="button" data-act="pick" title="' + tip + '">放入音樂檔</button>';
    if (html === srcDrawn || noteTimer) return; // 正在顯示通知：先不要蓋掉
    srcDrawn = html;
    srcBox.innerHTML = html;
  }
  function note(text, ms) { // 在最下面一列顯示幾秒的通知
    clearTimeout(noteTimer);
    srcBox.innerHTML = '<span class="bgm-note" role="status">' + esc(text) + '</span>';
    srcDrawn = '';
    noteTimer = setTimeout(endNote, ms || 5000);
  }
  function endNote() {
    if (!noteTimer) return;
    clearTimeout(noteTimer);
    noteTimer = 0;
    drawSource();
  }
  // 音樂檔：檔名、第幾個、播到哪
  function drawFile() {
    if (!useFile()) return;
    const list = listOf(sess.track);
    const n = filePos(sess.track).i;
    const html = '<b title="' + esc(list[n].name) + '">' + esc(list[n].name.replace(/\.\w{2,4}$/, '')) + '</b>' +
      (list.length > 1 ? '<span>' + (n + 1) + '／' + list.length + '</span>' +
        '<button class="bgm-link" type="button" data-act="prev">上一首</button><button class="bgm-link" type="button" data-act="next">下一首</button>' : '');
    if (nowBox.dataset.html !== html) { nowBox.dataset.html = html; nowBox.innerHTML = html; }
    drawTime();
  }
  function drawTime() {
    const ok = isLoaded(sess.track) && au.readyState >= 1;
    const d = ok ? au.duration : NaN;
    const at = ok && auSeek === null ? au.currentTime : filePos(sess.track).t;
    const a = clock(at), z = clock(d);
    if (seekAt.textContent !== a) seekAt.textContent = a;
    if (seekEnd.textContent !== z) seekEnd.textContent = z;
    seekInput.disabled = !Number.isFinite(d) || d <= 0;
    if (!seekInput.matches(':active')) seekInput.value = seekInput.disabled ? 0 : Math.round(at / d * 1000);
  }
  function clock(v) {
    if (!Number.isFinite(v)) return '--:--';
    const n = Math.max(0, Math.floor(v)), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60;
    const two = (x) => String(x).padStart(2, '0');
    return (h ? h + ':' + two(m) : m) + ':' + two(n % 60);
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
      const online = IS_FILE && t.id; // 這一首在線上版可以播 YouTube
      html = '<p><b>「' + esc(t.name) + '」還沒有音樂檔</b>' + (online ? '直接開檔案時，YouTube 不讓播放。請放入音樂檔，或改用網址開啟這一頁：' : '按「放入音樂檔」選一個 mp3 或 m4a 檔。') + '</p>' +
        '<p class="bgm-btns"><button class="bgm-btn" type="button" data-act="pick">放入音樂檔</button>' +
        (online ? '<a class="bgm-btn is-line" href="' + esc(onlineUrl()) + '" target="_blank" rel="noopener">開啟線上版 ↗</a>' : '') + '</p>';
    } else if (kind === 'bad') {
      html = '<p><b>這個音樂檔不能播放</b>請換成 mp3 或 m4a 檔' + (hasYt() ? '，或先播 YouTube' : '') + '。</p>' +
        '<p class="bgm-btns"><button class="bgm-btn" type="button" data-act="pick">換音樂檔</button>' +
        (hasYt() ? '<button class="bgm-btn is-line" type="button" data-act="use-yt">播 YouTube</button>' : '') + '</p>';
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
    const vw = Math.min(de.clientWidth || window.innerWidth, Math.floor(de.getBoundingClientRect().width) || Infinity); // 首頁右邊固定留著捲軸的位置，視窗不能放進去
    const vh = de.clientHeight || window.innerHeight;
    const edge = pref.mini ? EDGE_MINI : EDGE;
    const top = Math.max(edge, TOP);
    return { left: edge, top: top, rx: Math.max(0, vw - root.offsetWidth - edge * 2), ry: Math.max(0, vh - root.offsetHeight - top - edge) };
  }
  function place() {
    if (!root) return;
    const p = pref.pos[page] || { x: def[0], y: def[1] };
    const b = bounds();
    const x = Math.round(b.left + p.x * b.rx) + 'px';
    const y = Math.round(b.top + p.y * b.ry) + 'px';
    if (root.style.left !== x) root.style.left = x;
    if (root.style.top !== y) root.style.top = y;
  }
  function moveTo(x, y) {
    const b = bounds();
    const r3 = (v) => Math.round(v * 1000) / 1000;
    pref.pos[page] = {
      x: b.rx ? r3(clamp01((x - b.left) / b.rx)) : 0,
      y: b.ry ? r3(clamp01((y - b.top) / b.ry)) : 0
    };
    place();
  }
  // 同一頁裡蓋滿畫面的遊戲（js/password.js）：開著時換一組位置，不帶參數就換回來；兩組位置分開記
  function setPage(name, x, y) {
    page = name || PAGE;
    def = name ? [x, y] : DEF;
    place();
  }
  // 標題列、收合後的小條都可以拖；移動不到 5px 就算點一下（展開／收合）
  function dragStart(e) {
    if (e.button !== 0 || (e.currentTarget !== pill && e.target.closest('button, input, a'))) return;
    const r = root.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器 */ }
    e.preventDefault();
  }
  function dragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      root.classList.add('is-dragging');
    }
    moveTo(e.clientX - drag.dx, e.clientY - drag.dy);
  }
  function dragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      noClick = true; // 放開滑鼠時，瀏覽器還會送一個「點擊」
      setTimeout(() => { noClick = false; }, 60);
      savePref();
    }
    drag = null;
    root.classList.remove('is-dragging');
  }
  function setMini(v) {
    if (pref.mini === !!v) return;
    pref.mini = !!v;
    savePref();
    sync();
    root.classList.remove('is-pop');
    void root.offsetWidth; // 讓展開、收合的小動畫重新播一次
    root.classList.add('is-pop');
  }
  // 點小條展開後，滑鼠沒動再點一下就收合：底下剛好是 ✕ 或網頁上的按鈕時，不會按到
  function setFresh(at) {
    freshAt = at;
    root.classList.toggle('is-fresh', !!at);
    const set = at ? 'addEventListener' : 'removeEventListener';
    document[set]('pointermove', leaveSpot, true);
    document[set]('click', clickSpot, true);
  }
  function onSpot(e) { return !!freshAt && Math.hypot(e.clientX - freshAt.x, e.clientY - freshAt.y) <= 8; }
  function leaveSpot(e) { if (!onSpot(e)) setFresh(null); }
  function clickSpot(e) {
    if (!freshAt) return;
    const same = e.detail > 0 && onSpot(e); // detail 0 ＝ 用鍵盤按的
    setFresh(null);
    if (!same || pref.mini) return;
    e.preventDefault();
    e.stopPropagation();
    setMini(true);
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
    setFileVol();
    if (ready) { try { player.setVolume(curVol); } catch (e) { /* 播放器還沒好 */ } }
  }
  function setFileVol() { au.volume = Math.min(1, Math.max(0, curVol) / 100 * auGain); }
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
    if (isOpen() && !useFile() && hasYt()) showMsg('offline');
  }
  function ensurePlayer() {
    if (IS_FILE) { showMsg('file'); return; }
    if (player) return; // 播放器建立中：好了之後會照 wantPlay 播放
    if (apiState === 'failed') { retry(); return; }
    loadApi(createPlayer);
  }
  function createPlayer() {
    if (player || useFile() || !hasYt()) return; // 載入途中改用音樂檔了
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
    apiTimer = setTimeout(() => { if (!ready && !useFile() && hasYt()) showMsg('offline'); }, 25000);
  }
  function retry() {
    hideMsg();
    if (player && !ready) {
      try { player.destroy(); } catch (e) { /* 沒建好 */ }
      player = null;
      const h = document.createElement('div');
      h.className = 'bgm-holder';
      root.querySelector('.bgm-screen').appendChild(h);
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
    if (useFile() || !hasYt()) return; // 已經改用音樂檔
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
    if (useFile()) return;
    if (loadInfo) loadInfo.blocked = true;
    needGesture();
  }

  function onState(e) {
    const s = e.data;
    if (useFile() || !hasYt()) { // 已經改用音樂檔：YouTube 不能再出聲
      if (s === ST.PLAYING) { try { player.pauseVideo(); } catch (err) { /* 略過 */ } }
      return;
    }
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
      loadInfo = null; // 播起來了
      switchUntil = 0;
      clearTimeout(checkTimer);
      started();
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
  function started() { // 真的在播了（音樂檔或 YouTube）
    playing = true;
    disarmGesture();
    if (msgKind) hideMsg();
    if (chan) chan.postMessage({ type: 'play', tab: TAB });
    document.dispatchEvent(new CustomEvent('bgm:play'));
  }
  function onError(e) {
    if (useFile() || !hasYt()) return;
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
    if (!t.short || !ready || !playing || useFile() || Date.now() - jumpAt < 2000) return;
    try {
      const d = player.getDuration();
      if (d > 5 && currentId() === t.id && player.getCurrentTime() > d - 0.45) jumpToStart(t);
    } catch (e) { /* 略過 */ }
  }
  function rememberTime() {
    if (useFile()) {
      if (isLoaded(sess.track) && auSeek === null && au.readyState >= 1) {
        sess.f[TRACKS[sess.track].key] = { i: filePos(sess.track).i, t: Math.round(au.currentTime * 10) / 10 };
        saveSession();
      }
      return;
    }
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
    if (!wantPlay || !ready || msgKind === 'error' || useFile()) return;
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
    if (!wantPlay || !(useFile() || hasYt()) || isTrouble()) return;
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

  /* ---------- 音樂檔 ---------- */
  function openDb() {
    return new Promise((ok, no) => {
      const q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'key' }); // { key: 'gift', at: 時間, files: [{ name, blob }] }
      q.onsuccess = () => ok(q.result);
      q.onerror = () => no(q.error);
      q.onblocked = () => no(new Error('blocked'));
    });
  }
  async function loadMine() { // 讀出之前放進這台電腦瀏覽器的音樂檔
    const db = await openDb();
    try {
      const rows = await new Promise((ok, no) => {
        const q = db.transaction('songs').objectStore('songs').getAll();
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      TRACKS.forEach((t) => {
        const r = rows.find((x) => x.key === t.key);
        if (r && r.files && r.files.length) mine[t.key] = r.files.map((f, n) => ({ id: r.at + '-' + n, name: f.name, blob: f.blob }));
        else delete mine[t.key];
      });
    } finally { db.close(); }
  }
  async function saveMine(groups, at) {
    const db = await openDb();
    try {
      await new Promise((ok, no) => {
        const tx = db.transaction('songs', 'readwrite');
        Object.keys(groups).forEach((k) => tx.objectStore('songs').put({ key: k, at: at, files: groups[k].map((f) => ({ name: f.name, blob: f })) }));
        tx.oncomplete = () => ok();
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    } finally { db.close(); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // 請瀏覽器不要自動清掉
  }
  function probeFolder(t) { // assets/music 裡有沒有這個檔案
    if (!IS_FILE) {
      return fetch(t.file, { method: 'HEAD' })
        .then((r) => { folder[t.key] = r.ok && !/text\/html/.test(r.headers.get('content-type') || ''); }, () => { folder[t.key] = false; });
    }
    return new Promise((ok) => { // 直接開檔案時不能用 fetch：試著讀讀看
      const a = new Audio();
      const end = (v) => {
        a.onloadedmetadata = a.onerror = null;
        a.removeAttribute('src');
        folder[t.key] = v;
        ok();
      };
      a.preload = 'metadata';
      a.onloadedmetadata = () => end(true);
      a.onerror = () => end(false);
      a.src = t.file;
    });
  }
  function whenFiles(cb) { // 第一次打開視窗時找音樂檔，找完再播
    if (filesState === 2) { cb(); return; }
    fileWaiters.push(cb);
    if (filesState === 1) return;
    filesState = 1;
    let timer = 0;
    const done = () => {
      if (filesState === 2) { filesChanged(); return; } // 等太久，已經先播 YouTube 了：換成音樂檔
      filesState = 2;
      clearTimeout(timer);
      fileWaiters.splice(0).forEach((f) => f());
      document.dispatchEvent(new CustomEvent('bgm:files'));
    };
    timer = setTimeout(done, IS_FILE ? 15000 : 4000); // 直接開檔案時沒有 YouTube 可以先播：多等一下
    Promise.all([loadMine().catch(() => {}), ...TRACKS.map(probeFolder)]).then(done, done);
  }
  function filesChanged() { // 清單變了（比較晚才找到、別的分頁放了新檔案）：目前這首有新的音樂檔就換過去
    if (isOpen() && useFile() && (wantPlay ? !isLoaded(sess.track) : msgKind === 'file')) play();
    else sync();
  }
  function isLoaded(i) { // 現在載入的，就是第 i 首該播的那個檔案（剛換成新檔案時不是）
    const f = listOf(i)[filePos(i).i];
    return !!f && auKey === TRACKS[i].key + '/' + f.id && !au.error;
  }
  function loadFile(i, pos) { // 載入第 i 首的第 pos.i 個檔案，停在 pos.t 秒（0 ＝ 開頭）
    const t = TRACKS[i];
    const f = listOf(i)[pos.i];
    const key = t.key + '/' + f.id;
    sess.f[t.key] = { i: pos.i, t: pos.t };
    saveSession();
    auSeek = pos.t;
    if (key === auKey && !au.error) {
      if (au.readyState >= 1) applySeek();
      return;
    }
    const old = auUrl;
    auKey = key;
    auOk = false;
    auGain = 1;
    auUrl = f.blob ? URL.createObjectURL(f.blob) : '';
    au.loop = false;
    au.src = auUrl || f.src;
    if (old) URL.revokeObjectURL(old);
  }
  function applySeek() { // 讀到檔案長度了：跳到上次的位置
    if (!isLoaded(sess.track)) return;
    const t = TRACKS[sess.track];
    const d = au.duration;
    const same = !!t.sec && Math.abs(d - t.sec) < 3; // 就是歌單寫的那個檔案
    const first = same ? t.start : 0;
    const at = auSeek > 0 && !(auSeek > d - 1) ? auSeek : first;
    auOk = true;
    auSeek = null;
    auGain = (same && t.gain) || 1;
    setFileVol();
    if (Math.abs(au.currentTime - at) > 0.05) au.currentTime = at;
    au.loop = listOf(sess.track).length === 1 && !first; // 只有一個檔案：瀏覽器直接循環，中間不會停
    drawFile();
  }
  function playFile(fadeMs) {
    const i = sess.track;
    if (!isLoaded(i)) loadFile(i, filePos(i));
    if (au.paused) setVol(0);
    const p = au.play();
    if (p) p.catch((e) => { if (e.name === 'NotAllowedError' && useFile()) needGesture(); }); // 其他原因由 error 事件處理
    fadeTo(targetVol(), fadeMs || 900);
  }
  function nextFile(step) { // 同一首歌單的上一個、下一個檔案；播完最後一個回到第一個
    const i = sess.track;
    const n = listOf(i).length;
    if (!n) return;
    loadFile(i, { i: ((filePos(i).i + step) % n + n) % n, t: 0 });
    if (wantPlay) playFile(300);
    sync();
  }
  function quietFile() { if (!au.paused) au.pause(); }
  function quietYouTube() {
    clearTimeout(checkTimer);
    if (!ready) return;
    try {
      const s = player.getPlayerState();
      if (s === ST.PLAYING || s === ST.BUFFERING || s === ST.UNSTARTED) player.pauseVideo();
    } catch (e) { /* 略過 */ }
  }
  function bindFile() {
    const draw = () => { if (isOpen() && !pref.mini && useFile()) drawTime(); };
    au.addEventListener('loadedmetadata', applySeek);
    au.addEventListener('durationchange', draw);
    au.addEventListener('timeupdate', draw);
    au.addEventListener('playing', () => {
      if (!useFile() || !isOpen()) { au.pause(); return; }
      auBad = 0;
      if (!wantPlay) {
        if (stopping) return; // 剛按了暫停，正在淡出
        wantPlay = true; // 按了鍵盤上的播放鍵
        sess.playing = true;
        saveSession();
        stopFade();
        setVol(targetVol());
      }
      if (!playing) started();
      sync();
    });
    au.addEventListener('pause', () => {
      if (!useFile()) return;
      if (playing) rememberTime();
      playing = false;
      sync();
      setTimeout(() => { // 鍵盤的暫停鍵、拔掉耳機：瀏覽器自己停的，當作按了暫停（換檔時馬上又會播，不算）
        if (!wantPlay || !useFile() || !au.paused || au.ended || au.error || msgKind === 'resume' || !isOpen()) return;
        wantPlay = false;
        sess.playing = false;
        saveSession();
        sync();
      }, 400);
    });
    au.addEventListener('ended', () => { if (useFile() && isLoaded(sess.track)) nextFile(1); }); // 換歌淡出時舊的那首剛好播完：不理它
    au.addEventListener('error', onFileError);
  }
  function onFileError() {
    const t = TRACKS[sess.track];
    const was = auKey;
    if (!useFile() || was.indexOf(t.key + '/') !== 0) return;
    auKey = '';
    playing = false;
    if (auOk && Date.now() - auRetryAt > 15000) { // 播到一半讀不到（例如隨身碟拔掉）：重新載入接著播
      auRetryAt = Date.now();
      if (wantPlay) playFile(300);
      sync();
      return;
    }
    if (was === t.key + '/folder') { // 資料夾裡的檔案不見了：改播 YouTube
      folder[t.key] = false;
      if (wantPlay) play(); else sync();
      return;
    }
    auBad++;
    if (auBad < listOf(sess.track).length) { nextFile(1); return; } // 這個不能播：跳下一個
    auBad = 0;
    showMsg('bad');
  }
  // 使用者選了音樂檔：檔名有歌單名稱的放到那一首，其他的放進目前這一首
  function addFiles(files) {
    const groups = {};
    const at = Date.now();
    const order = new Intl.Collator('zh-Hant', { numeric: true });
    Array.from(files)
      .filter((f) => /^(audio|video)\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|opus|flac|mp4)$/i.test(f.name))
      .sort((a, b) => order.compare(a.name, b.name))
      .forEach((f) => {
        const t = TRACKS.find((x) => f.name.indexOf(x.name) >= 0 || x.alias.some((k) => f.name.indexOf(k) === 0)) || TRACKS[sess.track];
        (groups[t.key] = groups[t.key] || []).push(f);
      });
    const keys = Object.keys(groups);
    if (!keys.length) { note('這些不是音樂檔，請選 mp3 或 m4a 檔'); return Promise.resolve(false); }
    keys.forEach((k) => {
      mine[k] = groups[k].map((f, n) => ({ id: at + '-' + n, name: f.name, blob: f }));
      delete pref.yt[k];
      delete sess.f[k];
    });
    savePref();
    saveSession();
    const what = keys.map((k) => TRACKS.find((t) => t.key === k).name).join('、');
    note('正在存進這台電腦的瀏覽器…', 120000);
    if (groups[TRACKS[sess.track].key]) play(); else sync();
    return saveMine(groups, at).then(loadMine).then(() => {
      if (msgKind === 'bad') endNote(); else note('已放入：' + what);
      if (chan) chan.postMessage({ type: 'files', tab: TAB });
      sync();
      return true;
    }, () => {
      note('已放入：' + what + '。瀏覽器存不下，換頁後要再放一次', 12000);
      sync();
      return false;
    });
  }
  function setSource(yt) { // 這一首改播 YouTube，或改回音樂檔
    const t = TRACKS[sess.track];
    if (!!pref.yt[t.key] !== yt) {
      rememberTime();
      if (yt) pref.yt[t.key] = true; else delete pref.yt[t.key];
      savePref();
      playing = false;
      if (msgKind) hideMsg();
    } else if (wantPlay && !msgKind) return;
    play();
  }

  /* ---------- 播放控制 ---------- */
  function isOpen() { return !!root && !root.classList.contains('is-closed'); }

  function play(fadeMs) {
    wantPlay = true;
    sess.playing = true;
    saveSession();
    disarmGesture();
    stopping = false;
    if (msgKind === 'resume' || msgKind === 'error' || msgKind === 'bad') hideMsg();
    if (useFile()) {
      if (msgKind) hideMsg();
      quietYouTube();
      playFile(fadeMs);
      sync();
      return;
    }
    quietFile();
    if (!hasYt()) { noSource(); return; }
    if (!ready) { ensurePlayer(); sync(); return; }
    const id = currentId();
    if (id && id !== TRACKS[sess.track].id) { loadTrack(sess.track, startOf(sess.track)); sync(); return; } // 剛從音樂檔換過來，播放器裡還是別首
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
  function noSource() { // 沒有音樂檔，也不能播 YouTube
    quietYouTube();
    wantPlay = false;
    sess.playing = false;
    saveSession();
    showMsg('file');
  }
  function pause(ms) {
    rememberTime();
    wantPlay = false;
    sess.playing = false;
    saveSession();
    clearTimeout(checkTimer);
    disarmGesture();
    if (msgKind === 'resume') hideMsg();
    if (useFile()) {
      stopping = true;
      fadeTo(0, ms || 350, () => {
        stopping = false;
        quietFile();
        setVol(targetVol());
      });
    } else if (ready) {
      fadeTo(0, ms || 350, () => {
        try { player.pauseVideo(); } catch (e) { /* 略過 */ }
        setVol(targetVol());
      });
    }
    sync();
  }
  function selectTrack(i) {
    if (!TRACKS[i]) return;
    const file = useFile(i);
    if (i === sess.track && (file || !ready || currentId() === TRACKS[i].id)) {
      if (TRACKS[i].short && file) { loadFile(i, { i: 0, t: 0 }); play(150); return; }
      if (TRACKS[i].short && ready && restart()) return;
      if (!(wantPlay && playing)) play();
      return;
    }
    rememberTime();
    if (TRACKS[i].short) {
      sess.at[TRACKS[i].id] = TRACKS[i].start;
      delete sess.f[TRACKS[i].key];
    }
    sess.track = i;
    wantPlay = true;
    sess.playing = true;
    saveSession();
    disarmGesture();
    stopping = false;
    if (msgKind && (file || msgKind !== 'loading')) hideMsg();
    sync();
    const go = () => { // 音樂檔和 YouTube 同時只會有一個在播
      playing = false;
      if (file) {
        quietYouTube();
        loadFile(i, filePos(i));
        playFile(TRACKS[i].short ? 150 : 1200); // 出場音樂要一開始就夠大聲
        sync();
        return;
      }
      quietFile();
      if (!hasYt()) { noSource(); return; }
      if (!ready) { ensurePlayer(); sync(); return; } // 播放器好了會載入這首
      loadTrack(i, startOf(i));
    };
    if (playing) fadeTo(0, 450, go);
    else go();
  }
  function open(byUser) {
    sess.open = true;
    if (byUser) { wantPlay = true; sess.playing = true; }
    saveSession();
    root.classList.remove('is-closed');
    sync();
    whenFiles(() => {
      if (!isOpen()) return;
      sync();
      if (useFile() && !wantPlay) { loadFile(sess.track, filePos(sess.track)); return; } // 上一頁按了暫停：停在同一個位置
      if (useFile() || !hasYt()) { play(); return; }
      if (!ready) { ensurePlayer(); return; }
      if (wantPlay) play();
    });
  }
  function show() { // 從別的地方開始播（例如師長致詞的「背景音樂」）：視窗也要是開著的
    if (isOpen()) return;
    sess.open = true;
    saveSession();
    root.classList.remove('is-closed');
    sync();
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
    if (wantPlay && (ready || useFile())) fadeTo(targetVol(), on ? 500 : 1500);
  }

  // 從下一頁按「上一頁」回來（瀏覽器直接還原整頁）：照最新的分頁狀態重新接上
  function resync() {
    const s = loadSession();
    sess.open = s.open;
    sess.playing = s.playing;
    sess.track = s.track;
    sess.at = s.at;
    sess.f = s.f;
    Object.assign(pref, loadPref());
    disarmGesture();
    quietFile();
    auKey = ''; // 位置可能變了：重新載入
    if (!sess.open) {
      wantPlay = false;
      playing = false;
      if (ready) { try { player.pauseVideo(); } catch (e) { /* 略過 */ } }
      root.classList.add('is-closed');
      sync();
      return;
    }
    wantPlay = sess.playing;
    root.classList.remove('is-closed');
    const i = sess.track;
    if (useFile() || !hasYt() || filesState < 2) { open(false); return; }
    if (!ready) { ensurePlayer(); sync(); return; }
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
    endNote();
    if (b.dataset.track) whenFiles(() => selectTrack(Number(b.dataset.track)));
    else {
      switch (b.dataset.act) {
        case 'open': if (noClick) break; if (msgKind === 'resume') play(); else { setMini(false); if (e.detail > 0) setFresh({ x: e.clientX, y: e.clientY }); } break;
        case 'fold': setMini(true); break;
        case 'pick': pickInput.value = ''; pickInput.click(); break;
        case 'use-file': setSource(false); break;
        case 'use-yt': setSource(true); break;
        case 'prev': nextFile(-1); break;
        case 'next': nextFile(1); break;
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
    [head, pill].forEach((g) => {
      g.addEventListener('pointerdown', dragStart);
      g.addEventListener('pointermove', dragMove);
      g.addEventListener('pointerup', dragEnd);
      g.addEventListener('pointercancel', dragEnd);
    });
    head.addEventListener('click', (e) => { if (!noClick && !e.target.closest('button, input, a')) setMini(true); });
    pickInput.addEventListener('change', () => { if (pickInput.files.length) addFiles(pickInput.files); });
    seekInput.addEventListener('input', () => {
      if (Number.isFinite(au.duration)) au.currentTime = seekInput.value / 1000 * au.duration;
      drawTime();
    });
    seekInput.addEventListener('change', () => { rememberTime(); seekInput.blur(); });
    seekInput.addEventListener('pointerup', () => setTimeout(() => seekInput.blur(), 0));
    seekInput.addEventListener('keydown', (e) => e.stopPropagation());
    bindFile();
    if ('ResizeObserver' in window) new ResizeObserver(place).observe(root); // 展開、收合、換來源時大小會變：貼回原本的角落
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
    if (chan) {
      chan.onmessage = (e) => {
        const d = e.data || {};
        if (d.tab === TAB) return;
        if (d.type === 'play' && wantPlay) pause(); // 別的分頁開始播：這邊停
        else if (d.type === 'files' && filesState === 2) loadMine().then(filesChanged, () => {}); // 別的分頁放了新的音樂檔
      };
    }
    setInterval(() => { if (playing) rememberTime(); }, 5000);
    setInterval(loopShort, 100);
  }

  function boot() {
    build();
    bind();
    sync();
    if (IS_FILE) whenFiles(sync); // 直接開檔案：先看有沒有音樂檔（師長致詞的按鈕要知道能不能播）
    if (sess.open) { // 同一個分頁換頁或重新整理：接著播
      wantPlay = sess.playing;
      open(false);
    }
  }

  LD.bgm = {
    open: () => open(true),
    close: close,
    play: () => { show(); whenFiles(() => play()); },
    pause: () => pause(),
    playNext: () => { sess.playing = true; saveSession(); }, // 這一頁先不出聲，換頁後接著播
    select: (i) => { show(); whenFiles(() => selectTrack(i)); },
    replay: () => { show(); whenFiles(() => selectTrack(sess.track)); }, // 短曲（出場）從頭播，其他的歌接著播
    isShort: () => !!TRACKS[sess.track].short, // 目前選的是「出場」這種短曲
    duck: duck,
    setPage: setPage,
    isActive: () => wantPlay, // 正在播，或等使用者點一下就會播
    isPlaying: () => playing && wantPlay,
    canPlay: () => useFile() || hasYt(), // 直接開檔案時，有音樂檔才能播
    source: () => (useFile() ? 'file' : 'youtube'),
    fold: setMini, // true 收合、false 展開
    isFolded: () => pref.mini,
    addFiles: addFiles,
    audio: () => au,
    tracks: TRACKS,
    player: () => player
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
