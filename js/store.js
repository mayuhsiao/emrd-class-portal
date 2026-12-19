/* =========================================================
 * EMRD Lucky Draw — 資料儲存（localStorage）
 * ========================================================= */
(function (LD) {
  'use strict';

  function defaultParticipants() {
    return LD.DEFAULT_NAMES.map(function (name, i) { return { id: i + 1, name: name }; });
  }

  function defaultState() {
    return {
      version: 2, // 2：交換禮物預設改成雙向互換（2026-12-19）
      rosterVersion: (LD.ROSTER_ADDITIONS || []).length, // 已補上幾批後來加入的人
      title: LD.DEFAULT_TITLE,
      participants: defaultParticipants(),
      nextId: LD.DEFAULT_NAMES.length + 1,
      mode: 'exchange', // exchange 交換禮物 | prize 抽禮物
      count: 1, // 抽禮物：一次抽 1 或 2 人
      // swap 雙向互換 | random 單向 | chain 單向接力；count 一次抽幾組（雙向）或幾人（單向）：1、2、5
      exchange: { drawerMode: 'swap', count: 5, records: [] },
      prize: { prizeName: '', records: [] },
      settings: { sound: true, bgm: false, voice: false, panel: true }
    };
  }

  var newcomers = []; // 這次開啟時自動補進名單的人

  /**
   * 舊版存下來的名單，補上後來加入的人（LD.ROSTER_ADDITIONS），編號接在最後面。
   * 已經有同名的人就不重複加；名單若已換成別的活動（舊預設的人剩不到一半）就不補。
   */
  function addNewcomers(s, from) {
    var batches = LD.ROSTER_ADDITIONS || [];
    var added = [];
    for (var b = Math.max(0, from); b < batches.length; b++) {
      var later = [].concat.apply([], batches.slice(b));
      var older = LD.DEFAULT_NAMES.filter(function (n) { return later.indexOf(n) < 0; });
      var has = {};
      s.participants.forEach(function (p) { has[p.name] = true; });
      var kept = older.filter(function (n) { return has[n]; }).length;
      if (kept * 2 < older.length) continue;
      batches[b].forEach(function (n) {
        if (has[n]) return;
        has[n] = true;
        s.participants.push({ id: s.nextId++, name: n });
        added.push(n);
      });
    }
    return added;
  }

  /** 讀進來的資料逐欄檢查，壞掉的欄位用預設值補上 */
  function sanitize(raw) {
    var d = defaultState();
    if (!raw || typeof raw !== 'object') return d;
    var s = {
      version: d.version,
      rosterVersion: d.rosterVersion,
      title: typeof raw.title === 'string' && raw.title.trim() && (LD.OLD_DEFAULT_TITLES || []).indexOf(raw.title) < 0
        ? raw.title
        : d.title,
      participants: Array.isArray(raw.participants)
        ? raw.participants.filter(function (p) {
            return p && typeof p.id === 'number' && typeof p.name === 'string' && p.name.trim();
          })
        : d.participants,
      nextId: typeof raw.nextId === 'number' ? raw.nextId : d.nextId,
      mode: raw.mode === 'prize' ? 'prize' : 'exchange',
      count: raw.count === 2 ? 2 : 1,
      exchange: {
        // 舊版存的是單向（random / chain）：第一次開啟改成雙向，之後照使用者的選擇
        drawerMode: raw.version >= 2 && raw.exchange && ['random', 'chain'].indexOf(raw.exchange.drawerMode) >= 0
          ? raw.exchange.drawerMode
          : d.exchange.drawerMode,
        count: raw.exchange && (raw.exchange.count === 1 || raw.exchange.count === 2) ? raw.exchange.count : d.exchange.count,
        records: raw.exchange && Array.isArray(raw.exchange.records) ? raw.exchange.records : []
      },
      prize: {
        prizeName: raw.prize && typeof raw.prize.prizeName === 'string' ? raw.prize.prizeName : '',
        records: raw.prize && Array.isArray(raw.prize.records) ? raw.prize.records : []
      },
      settings: Object.assign({}, d.settings, raw.settings || {})
    };
    var maxId = s.participants.reduce(function (m, p) { return Math.max(m, p.id); }, 0);
    if (s.nextId <= maxId) s.nextId = maxId + 1;
    if (Array.isArray(raw.participants)) {
      newcomers = addNewcomers(s, typeof raw.rosterVersion === 'number' ? raw.rosterVersion : 0);
    }
    return s;
  }

  function load() {
    try {
      var raw = window.localStorage.getItem(LD.STORAGE_KEY);
      if (raw) return sanitize(JSON.parse(raw));
    } catch (e) {
      console.warn('[EMRD] 讀取 localStorage 失敗，改用預設值', e);
    }
    return defaultState();
  }

  var state = load();
  var timer = 0;
  if (newcomers.length) saveNow();

  function saveNow() {
    clearTimeout(timer);
    try {
      window.localStorage.setItem(LD.STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error('[EMRD] 寫入 localStorage 失敗', e);
      if (LD.ui && LD.ui.toast) LD.ui.toast('⚠️ 無法寫入瀏覽器儲存空間（localStorage），請匯出 CSV 備份');
      return false;
    }
  }

  function save() {
    clearTimeout(timer);
    timer = setTimeout(saveNow, 120);
  }

  /** 重要操作前另存一份快照，萬一按錯還找得回來 */
  function backup() {
    try { window.localStorage.setItem(LD.BACKUP_KEY, JSON.stringify(state)); } catch (e) { /* 空間不足時略過 */ }
  }

  LD.store = {
    get state() { return state; },
    newcomers: newcomers,
    save: save,
    saveNow: saveNow,
    backup: backup,
    defaultState: defaultState,
    defaultParticipants: defaultParticipants
  };
})(window.LD = window.LD || {});
