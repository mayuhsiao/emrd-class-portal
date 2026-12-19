/* =========================================================
 * EMRD Lucky Draw — 抽獎核心邏輯（純函式，不碰畫面）
 *  - 使用 crypto.getRandomValues 產生公平亂數
 *  - 交換禮物：抽獎人 ID !== 禮物 ID，且保證最後不會卡在「只剩自己的禮物」
 *  - 雙向（預設）：兩人一組互換；單數時最後 3 人輪流換，不會有人落單
 * ========================================================= */
(function (LD) {
  'use strict';

  var cryptoObj = (typeof window !== 'undefined' && (window.crypto || window.msCrypto)) || null;
  var u32 = new Uint32Array(1);

  /** 0 ~ n-1 的均勻亂數（拒絕取樣，避免取餘數偏差） */
  function randInt(n) {
    if (n <= 1) return 0;
    if (!cryptoObj || !cryptoObj.getRandomValues) return Math.floor(Math.random() * n);
    var limit = Math.floor(4294967296 / n) * n;
    var x;
    do {
      cryptoObj.getRandomValues(u32);
      x = u32[0];
    } while (x >= limit);
    return x % n;
  }

  /** Fisher–Yates 洗牌（回傳新陣列） */
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(i + 1);
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function sample(list, k) {
    return shuffle(list).slice(0, Math.max(0, Math.min(k, list.length)));
  }

  function without(list, id) {
    return list.filter(function (x) { return x !== id; });
  }

  /** 是否可以把這份禮物給這位抽獎人（核心規則：不能抽到自己的禮物） */
  function canTake(drawerId, giftId) {
    return drawerId !== giftId;
  }

  /**
   * 二分圖最大匹配（Kuhn 演算法）：
   * 剩下的抽獎人最多能有幾位「各自分到一份不是自己的禮物」。
   */
  function maxMatching(drawerIds, giftIds) {
    var holder = new Map(); // giftId -> drawerId
    function tryAssign(drawerId, seen) {
      for (var i = 0; i < giftIds.length; i++) {
        var giftId = giftIds[i];
        if (!canTake(drawerId, giftId) || seen.has(giftId)) continue;
        seen.add(giftId);
        if (!holder.has(giftId) || tryAssign(holder.get(giftId), seen)) {
          holder.set(giftId, drawerId);
          return true;
        }
      }
      return false;
    }
    var size = 0;
    for (var k = 0; k < drawerIds.length; k++) {
      if (tryAssign(drawerIds[k], new Set())) size++;
    }
    return size;
  }

  /** 目前狀態是否還能「全部分完」 */
  function isFeasible(drawerIds, giftIds) {
    return maxMatching(drawerIds, giftIds) === Math.min(drawerIds.length, giftIds.length);
  }

  /**
   * 為本輪的抽獎人分配禮物。
   * 每一位抽獎人：從「不是自己的、還沒被抽走的禮物」中均勻亂數挑選，
   * 並且只挑「挑完之後，剩下的人仍然分得完」的禮物 → 永遠不會在最後一位卡關。
   * @returns {Array<{drawer:number, gift:number}>|null}
   */
  function assignGifts(roundDrawers, drawersLeft, giftsLeft) {
    var restDrawers = drawersLeft.slice();
    var restGifts = giftsLeft.slice();
    var pairs = [];

    for (var i = 0; i < roundDrawers.length; i++) {
      var drawerId = roundDrawers[i];
      restDrawers = without(restDrawers, drawerId);

      // 抽獎人 ID !== 禮物 ID：自己的禮物不在候選名單內
      var options = shuffle(restGifts.filter(function (giftId) { return canTake(drawerId, giftId); }));
      if (!options.length) return null;

      var need = Math.min(restDrawers.length, restGifts.length - 1);
      var chosen = null;
      for (var j = 0; j < options.length; j++) {
        if (maxMatching(restDrawers, without(restGifts, options[j])) >= need) {
          chosen = options[j];
          break;
        }
      }
      if (chosen === null) chosen = options[0]; // 名單被手動改到無解時的後備（仍然不會抽到自己）

      restGifts = without(restGifts, chosen);
      pairs.push({ drawer: drawerId, gift: chosen });
    }
    return pairs;
  }

  /** 決定本輪抽獎人：先放入指定的（接力），不足再從尚未抽的人隨機補 */
  function pickRoundDrawers(drawersLeft, count, preferred) {
    var picked = [];
    (preferred || []).forEach(function (id) {
      if (picked.length < count && drawersLeft.indexOf(id) >= 0 && picked.indexOf(id) < 0) picked.push(id);
    });
    var rest = drawersLeft.filter(function (id) { return picked.indexOf(id) < 0; });
    return picked.concat(sample(rest, count - picked.length));
  }

  /** 交換禮物：抽出一輪（count 組；剩下的人不足時，只抽剩下的人） */
  function drawExchange(drawersLeft, giftsLeft, count, preferredDrawers) {
    var n = Math.min(count, drawersLeft.length);
    if (n <= 0) return { ok: false, reason: 'empty' };
    if (!giftsLeft.length) return { ok: false, reason: 'no-gift' };
    var drawers = pickRoundDrawers(drawersLeft, n, preferredDrawers);
    var pairs = assignGifts(drawers, drawersLeft, giftsLeft);
    if (!pairs) return { ok: false, reason: 'infeasible' };
    return { ok: true, pairs: pairs };
  }

  /** 接力模式：上一輪被抽走禮物的人，若還沒抽過，就是下一位抽獎人 */
  function chainCandidates(lastPairs, drawersLeft) {
    return (lastPairs || [])
      .map(function (p) { return p.gift; })
      .filter(function (id) { return drawersLeft.indexOf(id) >= 0; });
  }

  /* ---------- 雙向：A 抽到 B，B 就拿 A 的禮物 ---------- */

  /**
   * 剩下的人怎麼分組。
   *  free   還沒換、自己的禮物也還在的人，兩兩一組互換
   *  groups 還能排幾組互換
   *  ring   人數是單數：最後留 3 個人輪流換（A 拿 B 的、B 拿 C 的、C 拿 A 的）
   *  rest   互換完還剩幾人要用單向抽。只有單向抽到一半才改成雙向時會出現：
   *         這些人的禮物已經被抽走，自己卻還沒抽
   */
  function swapPlan(drawersLeft, giftsLeft) {
    var free = drawersLeft.filter(function (id) { return giftsLeft.indexOf(id) >= 0; });
    var clean = free.length === drawersLeft.length && free.length === giftsLeft.length;
    var odd = free.length % 2 === 1;
    var ring = clean && odd && free.length >= 3;
    var groups = ring ? (free.length - 3) / 2 : Math.floor(free.length / 2);
    return { free: free, groups: groups, ring: ring, rest: ring ? 0 : drawersLeft.length - groups * 2 };
  }

  /** 雙向互換：從還沒換的人裡隨機湊出 n 組 */
  function drawSwap(freeIds, n) {
    var k = Math.min(n, Math.floor(freeIds.length / 2));
    if (k <= 0) return { ok: false, reason: 'empty' };
    var picked = sample(freeIds, k * 2);
    var pairs = [];
    for (var i = 0; i < k; i++) pairs.push({ drawer: picked[i * 2], gift: picked[i * 2 + 1] });
    return { ok: true, pairs: pairs };
  }

  /** 輪流換：順序隨機，每個人拿下一位的禮物，最後一位拿第一位的 */
  function drawRing(ids) {
    if (ids.length < 2) return { ok: false, reason: 'infeasible' };
    var a = shuffle(ids);
    return { ok: true, pairs: a.map(function (id, i) { return { drawer: id, gift: a[(i + 1) % a.length] }; }) };
  }

  /** 查核：標記為互換的紀錄是否成對（A 拿 B 的，B 也拿 A 的） */
  function auditSwap(records) {
    var got = new Map();
    records.forEach(function (r) { got.set(r.drawerId, r.giftId); });
    var swaps = records.filter(function (r) { return r.swap; });
    var broken = swaps.filter(function (r) { return got.get(r.giftId) !== r.drawerId; });
    return { groups: (swaps.length - broken.length) / 2, broken: broken, ok: !broken.length };
  }

  /** 抽禮物：從候選池抽出 k 位（不重複） */
  function drawWinners(pool, count) {
    return sample(pool, count);
  }

  /** 查核：交換禮物紀錄是否有人抽到自己、重複抽獎人、重複禮物 */
  function auditExchange(records) {
    var selfDraw = [], dupDrawer = [], dupGift = [];
    var seenDrawer = new Set(), seenGift = new Set();
    records.forEach(function (r) {
      if (!canTake(r.drawerId, r.giftId)) selfDraw.push(r);
      if (seenDrawer.has(r.drawerId)) dupDrawer.push(r); else seenDrawer.add(r.drawerId);
      if (seenGift.has(r.giftId)) dupGift.push(r); else seenGift.add(r.giftId);
    });
    return {
      selfDraw: selfDraw,
      dupDrawer: dupDrawer,
      dupGift: dupGift,
      ok: !selfDraw.length && !dupDrawer.length && !dupGift.length
    };
  }

  /** 查核：抽禮物紀錄是否有重複中獎 */
  function auditPrize(records) {
    var dup = [], seen = new Set();
    records.forEach(function (r) {
      if (seen.has(r.id)) dup.push(r); else seen.add(r.id);
    });
    return { dup: dup, ok: !dup.length };
  }

  LD.logic = {
    randInt: randInt,
    shuffle: shuffle,
    sample: sample,
    canTake: canTake,
    maxMatching: maxMatching,
    isFeasible: isFeasible,
    assignGifts: assignGifts,
    pickRoundDrawers: pickRoundDrawers,
    drawExchange: drawExchange,
    chainCandidates: chainCandidates,
    swapPlan: swapPlan,
    drawSwap: drawSwap,
    drawRing: drawRing,
    auditSwap: auditSwap,
    drawWinners: drawWinners,
    auditExchange: auditExchange,
    auditPrize: auditPrize
  };
})(window.LD = window.LD || {});
