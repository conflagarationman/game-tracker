// Insights (the Stats tab): the live view of the whole log, where Wrapped is the year in review.
// Jonny, 2026-12-05: "Count and build the insight stuff."
//
//   - Activity: hours played per day for the last 12 weeks, from ledger.json, plus the current
//     and longest streak. Same rules as Wrapped's steamDays: a day's play is a game's hours rising
//     above its previous high, a game's first snapshot is a baseline (not play), idle-genre games
//     don't count, and under 0.1h in a day is a launcher opened, not a day played. The ledger's
//     hours are net of ASF card idling from 2026-10-12 (RAW_UNTIL in scripts/ledger.mjs).
//   - The log by status, platform and genre (games.json).
//   - Beat the clock: finished games against HowLongToBeat (GTWrapped.vsHltb, all years).
//   - The backlog: Up Next + Someday hours by HowLongToBeat, and how long at your recent pace.
//
// DOM-free and unit-tested (scripts/insights.test.mjs); index.html paints it.
(function (root) {
  const W = root.GTWrapped || (typeof require === 'function' ? require('./wrapped-stats.js') : null);
  const r1 = (x) => Math.round(x * 10) / 10;
  const dayNum = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
  const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const PLAY_MIN = 0.1 - 1e-6, WEEKS = 12, PACE_DAYS = 30;   // the hair off 0.1: see wrapped-stats.js

  // { 'YYYY-MM-DD': hours } for every logged day with play.
  function dailyHours(ledger, games) {
    if (!ledger || !ledger.days) return {};
    const byId = new Map(games.map(g => [g.id, g]));
    const high = {}, out = {};
    for (const d of Object.keys(ledger.days).sort()) {
      let total = 0;
      for (const [k, h] of Object.entries(ledger.days[d])) {
        const id = Number(k);
        if (!(id in high)) { high[id] = h; continue; }
        if (h > high[id]) { const g = byId.get(id); if (g && !W.isIdle(g)) total += h - high[id]; high[id] = h; }
      }
      if (total >= PLAY_MIN) out[d] = r1(total);
    }
    return out;
  }

  // Streaks over the played days. The current one may end yesterday (today isn't synced yet).
  function streaks(daily, today) {
    const days = Object.keys(daily).sort();
    let longest = { len: 0, from: null, to: null }, run = 0;
    days.forEach((d, i) => {
      run = i && dayNum(d) - dayNum(days[i - 1]) === 1 ? run + 1 : 1;
      if (run > longest.len) longest = { len: run, from: days[i - run + 1], to: d };
    });
    let cur = 0, n = dayNum(today);
    if (!daily[isoOf(n)]) n -= 1;
    while (daily[isoOf(n)]) { cur++; n--; }
    return { current: cur, longest };
  }

  // The last WEEKS full weeks as columns of 7 (Sunday first), ending with this week.
  function heatmap(daily, today, weeks = WEEKS) {
    const t = dayNum(today), start = t - new Date(t * 86400000).getUTCDay() - (weeks - 1) * 7;
    const cols = [];
    for (let w = 0; w < weeks; w++) {
      const col = [];
      for (let k = 0; k < 7; k++) { const n = start + w * 7 + k; const d = isoOf(n); col.push({ d, h: daily[d] || 0, future: n > t }); }
      cols.push(col);
    }
    return cols;
  }

  function counts(games, keyOf, keep = 8) {
    const m = new Map();
    for (const g of games) for (const k of [].concat(keyOf(g) || [])) if (k) m.set(k, (m.get(k) || 0) + 1);
    const rows = [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
    if (rows.length <= keep) return rows;
    const other = rows.slice(keep - 1).reduce((s, r) => s + r.n, 0);
    return rows.slice(0, keep - 1).concat({ k: 'Other', n: other, other: true });
  }

  const STATUS_ORDER = ['playing', 'queue', 'soon', 'ongoing', 'done', 'dropped'];

  function compute(games, ledger, today) {
    const daily = dailyHours(ledger, games);
    const t = dayNum(today);
    const last = (n) => Object.entries(daily).filter(([d]) => dayNum(d) > t - n && dayNum(d) <= t).reduce((s, [, h]) => s + h, 0);
    const recent = last(PACE_DAYS);
    const shortlist = games.filter(g => g.s === 'queue' || g.s === 'soon');
    const est = shortlist.map(g => W.parseHltb(g.h)).filter(x => x != null && x > 0);
    const backlogH = est.reduce((a, b) => a + b, 0);
    const perWeek = recent / PACE_DAYS * 7;
    const byStatus = STATUS_ORDER.map(s => ({ k: s, n: games.filter(g => g.s === s).length })).filter(r => r.n);
    return {
      since: ledger && ledger.since || null,
      daily, heat: heatmap(daily, today), streak: streaks(daily, today),
      hours30: r1(recent), hours7: r1(last(7)), perWeek: r1(perWeek),
      byStatus,
      byPlatform: counts(games, g => g.p, 8),
      byGenre: counts(games, g => String(g.g || '').split(/\s*[,/]\s*/).filter(Boolean), 8),
      clock: W.vsHltb(games.filter(g => g.s === 'done')),
      backlog: { games: shortlist.length, withEst: est.length, hours: Math.round(backlogH),
        weeks: perWeek >= 0.5 ? Math.round(backlogH / perWeek) : null },
    };
  }

  const api = { compute, dailyHours, streaks, heatmap, counts, STATUS_ORDER, WEEKS, PACE_DAYS };
  root.GTInsights = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
