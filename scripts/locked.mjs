// ach-locked.json: what's still locked in the games Jonny has started, with how rare each one is.
// achievements-log.json only ever holds unlocks, so One Sitting (sitting.js, the Hunts tab) had
// nothing to choose from. Bot-owned and rebuilt from the APIs; never edit it by hand.
//
//   { games: { "<tracker id>": { src, ref: that source's own id for the game, at: "YYYY-MM-DD", n: [earned, total],
//       left: [{ n: name, d?: description, pct: % of players who have it | null,
//                h?: 1 hidden, miss?: 1 missable, b?: its badge's number on RetroAchievements (that site only) }],
//       soft?: the same rows, for RetroAchievements he has in softcore only. `n` counts them as earned } } }
//
// Only games with at least one unlock, not finished, not `casual`, not dropped. A game is asked
// about again when its count changes, its row is a week old (rarity drifts slowly), or it now points
// at another game (`src`/`ref`, so a platform or match change can't keep the old one's list). A normal
// day costs a call or two. A failed or missing answer keeps the last good row; the page also drops
// anything the unlock log already has, so a kept row can't offer something you've done.
// Runs inside the daily sync (sync-apis.mjs main) and must never fail it.

export const STALE_DAYS = 7;
// 0.1 precision, but a real share under 0.05% keeps two decimals (floor 0.01) instead of reading as
// 0, which means nobody has it. The same rule as fillRaPcts in sync-apis.mjs.
const round1 = (x) => x >= 0.05 || x <= 0 ? Math.round(x * 10) / 10 : Math.max(0.01, Math.round(x * 100) / 100);
const pctOf = (x) => { const n = Number(x); return x != null && x !== "" && Number.isFinite(n) ? round1(n) : null; };
const row = (n, d, pct, { hidden = false, missable = false, soft = false, badge = null } = {}) => ({ n, ...(d ? { d } : {}), pct, ...(hidden ? { h: 1 } : {}), ...(missable ? { miss: 1 } : {}), ...(soft ? { soft: 1 } : {}), ...(/^\d+$/.test(badge) ? { b: String(badge) } : {}) });

export function eligible(g) {
  return Array.isArray(g.achCount) && !g.casual && g.s !== "dropped" && g.achCount[0] >= 1 && g.achCount[0] < g.achCount[1];
}

// Steam leaves a hidden achievement's description blank, which is the only sign of it here.
export function steamLocked(achievements, pcts) {
  return (achievements || []).filter(a => a.achieved !== 1)
    .map(a => row(a.name || a.apiname, a.description, pcts.has(a.apiname) ? pctOf(pcts.get(a.apiname)) : null, { hidden: !a.description }));
}

// Softcore counts as earned, the same as everywhere else in the tracker. With `hardcore` (the second
// screen's live list) only a hardcore unlock does, and one he has in softcore alone is marked `soft`.
export function raLocked(game, { hardcore = false } = {}) {
  const players = Number(game.NumDistinctPlayers ?? game.NumDistinctPlayersCasual) || 0;
  return Object.values(game.Achievements || {}).filter(a => !a.DateEarnedHardcore && (hardcore || !a.DateEarned))
    .map(a => row(a.Title, a.Description, players ? pctOf(Number(a.NumAwarded) / players * 100) : null, { missable: a.type === "missable", soft: !!a.DateEarned, badge: a.BadgeName }));
}

// The platinum is the reward for the rest, never something to go and do.
export function psnLocked(defs, mine) {
  const byId = new Map((mine || []).map(t => [t.trophyId, t]));
  return (defs || []).filter(d => d.trophyType !== "platinum" && !byId.get(d.trophyId)?.earned)
    .map(d => row(d.trophyName, d.trophyDetail, pctOf(byId.get(d.trophyId)?.trophyEarnedRate), { hidden: !!d.trophyHidden }));
}

const same = (prev, src, ref) => prev.src === src && String(prev.ref) === String(ref);

export function needsFetch(prev, game, today, src, ref) {
  if (!prev || !Array.isArray(prev.left) || !same(prev, src, ref)) return true;
  if (prev.n?.[0] !== game.achCount[0] || prev.n?.[1] !== game.achCount[1]) return true;
  if (prev.soft?.length && prev.at !== today) return true;   // earning one again in hardcore doesn't move the count
  return (Date.parse(today) - Date.parse(prev.at)) / 86400000 >= STALE_DAYS;
}

// `fetchers`: src -> async (game) => locked rows, or null when this source doesn't know the game.
// `srcOf`: game -> { src, ref } or null.
export async function buildLocked(games, prevDoc, { srcOf, fetchers, today, log = [], wait = 0 }) {
  const prev = prevDoc?.games || {}, out = {};
  let asked = 0, failed = 0;
  for (const g of games) {
    if (!eligible(g)) continue;
    const old = prev[g.id], { src, ref } = srcOf(g) || {};
    if (src && fetchers[src] && needsFetch(old, g, today, src, ref)) {
      if (asked++ && wait) await new Promise(r => setTimeout(r, wait));
      try {
        const left = await fetchers[src](g);
        // Rows with no rarity can't be ranked and would hide the game for a week: keep the old list.
        if (left?.length && left.every(x => x.pct == null)) throw new Error(`${src} sent no rarity`);
        if (left && left.length) { out[g.id] = { src, ref, at: today, n: [...g.achCount], left: [...left], ...(left.soft?.length ? { soft: left.soft } : {}) }; continue; }
      } catch (e) { failed++; log.push(`Locked list failed for "${g.t}": ${e.message}`); }
    }
    // No answer today: yesterday's row still holds, unless it was another game's.
    if (old && (!src || same(old, src, ref))) out[g.id] = old;
  }
  if (asked) log.push(`Locked achievements: asked about ${asked} games${failed ? `, ${failed} failed` : ""}`);
  return { games: out };
}

// One achievement per line, so a day's commit is only what changed.
export function formatLocked(doc) {
  const ids = Object.keys(doc.games).map(Number).sort((a, b) => a - b);
  return `{"games": {${ids.map(id => {
    const { left, ...head } = doc.games[id];
    return `\n"${id}": {${JSON.stringify(head).slice(1, -1)}, "left": [\n${left.map(x => "  " + JSON.stringify(x)).join(",\n")}\n]}`;
  }).join(",")}\n}}\n`;
}
