// Unit tests for ach-locked.json (locked.mjs) and its wiring in the sync, against stubbed APIs.
// Run: node scripts/locked.test.mjs
import assert from "node:assert/strict";
import { eligible, steamLocked, raLocked, psnLocked, needsFetch, buildLocked, formatLocked } from "./locked.mjs";
import { syncLocked } from "./sync-apis.mjs";

process.env.STEAM_API_KEY = "fake"; process.env.RA_USER = "tester"; process.env.RA_API_KEY = "fake";
let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};
const g = (id, over = {}) => ({ id, t: `Game ${id}`, p: "steam", s: "done", casual: false, achCount: [1, 3], ...over });

await test("only started, unfinished, non-casual, non-dropped games", () => {
  assert.deepEqual([g(1), g(2, { achCount: [3, 3] }), g(3, { achCount: [0, 3] }), g(4, { casual: true }), g(5, { s: "dropped" }), g(6, { achCount: null })].filter(eligible).map(x => x.id), [1]);
});
await test("Steam: locked ones only, rarity joined by api name, a blank description means hidden", () => {
  const pcts = new Map([["A", 50], ["B", "12.34"], ["C", 0]]);
  assert.deepEqual(steamLocked([{ apiname: "A", achieved: 1, name: "Got" }, { apiname: "B", achieved: 0, name: "Bee", description: "Do it" },
    { apiname: "C", achieved: 0, name: "Sea", description: "" }, { apiname: "D", achieved: 0 }], pcts),
  [{ n: "Bee", d: "Do it", pct: 12.3 }, { n: "Sea", pct: 0, h: 1 }, { n: "D", pct: null, h: 1 }]);
});
await test("RetroAchievements: softcore counts as earned, rarity from players, missable kept", () => {
  const game = { NumDistinctPlayers: 200, Achievements: { 1: { Title: "Soft", DateEarned: "2026-01-01" }, 2: { Title: "Hard", DateEarnedHardcore: "2026-01-01" },
    3: { Title: "Left", Description: "x", NumAwarded: 30, type: "missable" }, 4: { Title: "Plain", NumAwarded: 1, type: "progression" } } };
  assert.deepEqual(raLocked(game), [{ n: "Left", d: "x", pct: 15, miss: 1 }, { n: "Plain", pct: 0.5 }]);
  assert.equal(raLocked({ ...game, NumDistinctPlayers: undefined, NumDistinctPlayersCasual: 100 })[0].pct, 30);
  assert.equal(raLocked({ Achievements: { 1: { Title: "x", NumAwarded: 3 } } })[0].pct, null);
});
await test("PSN: the platinum is left out, hidden trophies are marked", () => {
  assert.deepEqual(psnLocked([{ trophyId: 0, trophyType: "platinum", trophyName: "All" }, { trophyId: 1, trophyType: "gold", trophyName: "G", trophyDetail: "d", trophyHidden: true },
    { trophyId: 2, trophyType: "bronze", trophyName: "B" }], [{ trophyId: 1, earned: false, trophyEarnedRate: "4.2" }, { trophyId: 2, earned: true }]),
  [{ n: "G", d: "d", pct: 4.2, h: 1 }]);
});
await test("asked again when the count moves or after a week, not before", () => {
  const prev = { at: "2026-12-20", n: [1, 3], left: [] };
  assert.equal(needsFetch(prev, g(1), "2026-12-26"), false);
  assert.equal(needsFetch(prev, g(1), "2026-12-27"), true);
  assert.equal(needsFetch(prev, g(1, { achCount: [2, 3] }), "2026-12-21"), true);
  assert.equal(needsFetch(undefined, g(1), "2026-12-21"), true);
});
await test("a failure or an unknown source keeps the old row; a finished game leaves", async () => {
  const old = (id) => ({ src: "steam", at: "2026-01-01", n: [1, 3], left: [{ n: `old${id}`, pct: 1 }] });
  const log = [];
  const doc = await buildLocked([g(1), g(2), g(3, { achCount: [3, 3] }), g(4)], { games: { 1: old(1), 2: old(2), 3: old(3) } }, {
    today: "2026-12-22", log, srcOf: x => x.id === 2 ? null : "steam",
    fetchers: { steam: async x => { if (x.id === 1) throw new Error("503"); return [{ n: "new", pct: 9 }]; } } });
  assert.deepEqual(Object.keys(doc.games), ["1", "2", "4"]);
  assert.equal(doc.games[1].left[0].n, "old1");
  assert.deepEqual(doc.games[4], { src: "steam", at: "2026-12-22", n: [1, 3], left: [{ n: "new", pct: 9 }] });
  assert.match(log.join(" "), /503/);
});
await test("the file round-trips, one achievement per line, empty included", async () => {
  const doc = { games: { 12: { src: "ra", at: "2026-12-22", n: [1, 3], left: [{ n: 'Say "hi"', pct: 2 }, { n: "b", pct: null }] }, 3: { src: "steam", at: "2026-12-22", n: [1, 2], left: [{ n: "c", pct: 1 }] } } };
  assert.deepEqual(JSON.parse(formatLocked(doc)), doc);
  assert.equal(formatLocked(doc).split("\n").filter(l => l.startsWith("  {")).length, 3);
  assert.deepEqual(JSON.parse(formatLocked({ games: {} })), { games: {} });
});
await test("the sync asks the right source per game, once, and skips games it can't match", async () => {
  const asked = [];
  globalThis.fetch = async (url, opts) => {
    const u = new URL(String(url)); asked.push(u.pathname + (u.searchParams.get("gameid") || u.searchParams.get("g") || ""));
    const body = u.host.includes("steampowered") ? { achievementpercentages: { achievements: [{ name: "B", percent: "20.5" }] } }
      : u.host.includes("retroachievements") ? { NumDistinctPlayers: 10, Achievements: { 1: { Title: "Ra left", NumAwarded: 5 } } }
        : u.pathname.includes("/users/me/") ? { trophies: [{ trophyId: 1, earned: false, trophyEarnedRate: "9.9" }] } : { trophies: [{ trophyId: 1, trophyType: "bronze", trophyName: "Psn left" }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const games = [g(1), g(2, { t: "Zelda: X", p: "ayn" }), g(3, { p: "ps5" }), g(4, { p: "switch" })];
  const src = { steamAch: { 1: [{ apiname: "B", name: "Steam left", description: "d", achieved: 0 }] }, appidOf: { 1: 77 }, raGames: [{ Title: "The Legend of Zelda: X", GameID: 88 }],
    psnToken: "tok", psnMatched: [{ game: games[2], title: { npCommunicationId: "NP1", npServiceName: "trophy2" } }] };
  const doc = await syncLocked(games, null, src, [], "2026-12-22", 0);
  assert.deepEqual(Object.values(doc.games).map(x => [x.src, x.left[0].n, x.left[0].pct]), [["steam", "Steam left", 20.5], ["ra", "Ra left", 50], ["psn", "Psn left", 9.9]]);
  assert.equal(asked.length, 4);
  assert.ok(asked.some(a => a.endsWith("77")) && asked.some(a => a.endsWith("88")));
  asked.length = 0;
  await syncLocked(games, doc, src, [], "2026-12-23", 0);
  assert.equal(asked.length, 0, "a day later with no change should cost nothing");
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
