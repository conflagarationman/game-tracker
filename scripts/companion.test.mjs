// companion.js, the second screen's logic. A browser script, so it runs in a VM context.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({});
for (const f of ["pick.js", "hunts.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const C = ctx.GTCompanion, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

const games = [
  { id: 13, t: "Zelda: Oracle of Seasons", p: "retro", s: "soon", h: "12h" },
  { id: 22, t: "Pokemon Lazarus", p: "ayn", s: "playing", h: "30h", lastPlayed: "2026-10-28" },
  { id: 527, t: "Minishoot' Adventures", p: "steam", s: "playing", h: "7.5h", actualHours: 2.4, lastPlayed: "2026-12-17" },
  { id: 40, t: "Card Farm", p: "steam", s: "soon" },
  { id: 41, t: "Tetris", p: "switch", s: "playing", lastPlayed: "2026-01-01" },
  { id: 1, t: "Forever Game", p: "switch2", s: "ongoing", trackedH: 39.3, h: "20h", lastPlayed: "2026-12-20" },
];
const locked = { games: { 13: { src: "ra", ref: 676, at: "2026-12-22", n: [13, 59], left: [{ n: "X", d: "x", pct: 5 }] } } };
const D = { games, locked }, T = Date.parse("2026-12-22T12:00:00Z"), ago = (m) => new Date(T - m * 60000).toISOString();

test("a live game finds its tracker record by source id, then by exact title", () => {
  assert.equal(C.trackedFor("ra", 676, "whatever", games, locked).id, 13);
  assert.equal(C.trackedFor("ra", 34108, "~Hack~ Pokémon Lazarus", games, locked).id, 22);
  assert.equal(C.trackedFor("ra", 677, "Legend of Zelda, The: Oracle of Ages", games, locked), null);
  assert.equal(C.trackedFor("ra", 9, "Tetris", games, locked), null, "a Switch game is not a RetroAchievements one");
});
const card = (n, over = {}) => ({ n, r: "r", nudge: "n", hint: "h", full: ["f"], ...over });
const routes = { id: 527, beat: { grab: ["Second Thoughts"], parts: [{ t: "One", d: "", a: [card("Find it"), card("Beat the boss", { ach: "Boss" }), card("Go on")] }] }, parts: [{ t: "All", d: "", a: [card("Second Thoughts"), card("Boss"), card("Grind")] }] };
const viewAt = (over = {}) => ({ key: "id:527", g: { ...games[2], ...over }, src: "steam", ref: 1 });
test("a guide that is only a way to the credits has no cards, and still says what's next", () => {
  const only = [{ id: 527, beat: { parts: routes.beat.parts } }];
  assert.equal(C.cardsFor(viewAt(), only).size, 0);
  const r = C.routeFor(viewAt(), only, [], { from: "sync", left: [] }, {});
  assert.deepEqual(plain([r.beat, r.next.n, r.key, r.n, r.way]), [true, "Find it", "527:beat:findit", [0, 3], null]);
});
test("the next step follows ticks, the unlock log, and a live list that's ahead of the log", () => {
  const r = (list, log = [], ticks = {}, over) => C.routeFor(viewAt(over), [routes], log, list, ticks), sync = { from: "sync", left: [] };
  assert.equal(r(sync).next.n, "Find it");
  assert.equal(r(sync, [], { "527:beat:findit": 1 }).next.n, "Beat the boss");
  assert.equal(r(sync, [{ id: 527, name: "Boss", ts: 5 }]).next.n, "Go on");
  assert.equal(r({ from: "live", n: [1, 9], left: [{ n: "Second Thoughts" }, { n: "Grind" }] }).next.n, "Go on");
  assert.equal(r({ from: "live", n: [1, 9], left: [{ n: "Second Thoughts" }, { n: "Grind" }, { n: "Boss" }] }).next.n, "Find it");
  assert.equal(r(sync, [], { "527:beat:goon": 1 }).next, null);
  assert.equal(r({ from: "live", n: [0, 0], left: [] }).next.n, "Find it", "an empty answer isn't everything earned");
  assert.equal(r({ from: "live", n: [3, 3], left: [] }).next.n, "Go on");
});
test("going for everything, the next one is the guide's first open card, and nothing is held back", () => {
  const r = C.routeFor(viewAt({ mastery: "in-progress" }), [routes], [], { from: "live", n: [1, 9], left: [{ n: "Boss" }, { n: "Grind" }] }, {});
  assert.deepEqual(plain([r.beat, r.next.n, r.way]), [false, "Boss", null]);
  assert.ok(C.routeFor(viewAt(), [routes], [], null, {}).way.has("secondthoughts"));
});
test("no guide, an untracked game or a just-for-fun one has no route", () => {
  assert.equal(C.routeFor(viewAt(), [], [], null, {}), null);
  assert.equal(C.routeFor({ key: "ra:5", g: null }, [routes], [], null, {}), null);
  assert.equal(C.routeFor(viewAt({ casual: true }), [routes], [], null, {}), null);
});
test("RetroAchievements within ten minutes is playing now; hours ago is last played; yesterday is nothing", () => {
  const now = (m) => ({ ra: { ref: 2816, title: "Pokémon Mystery Dungeon: Red Rescue Team", at: ago(m) } });
  const p = C.playingNow(now(3), D, T);
  assert.deepEqual([p.live, p.view.key, p.view.g, p.view.src], [true, "ra:2816", null, "ra"]);
  assert.equal(C.playingNow(now(120), D, T).live, false);
  assert.equal(C.playingNow(now(1500), D, T), null);
});
test("Steam counts only for a game in play, so ASF farming cards never takes the screen", () => {
  assert.equal(C.playingNow({ steam: { ref: 1, title: "Card Farm" } }, D, T), null);
  assert.equal(C.playingNow({ steam: { ref: 2, title: "Not Tracked" } }, D, T), null);
  assert.equal(C.playingNow({ steam: { ref: 1634860, title: "Minishoot' Adventures" }, ra: { ref: 5, title: "Old", at: ago(60) } }, D, T).view.key, "id:527");
  assert.equal(C.playingNow(null, D, T), null);
});
test("the menu: Now Playing by last played, then Ongoing", () => assert.deepEqual(plain(C.choices(games).map(g => g.id)), [527, 22, 41, 1]));
test("the menu always has the games with a live view, finished or not, and each only once", () => {
  ctx.GTLive = { games: [{ id: 13 }, { id: 22 }, { id: 999 }], forRef: () => null };
  try { assert.deepEqual(plain(C.menu(games).map(g => g.id)), [13, 527, 22, 41, 1]); } finally { delete ctx.GTLive; }
  assert.deepEqual(plain(C.menu(games).map(g => g.id)), [527, 22, 41, 1]);
});
test("a tracked game knows where its achievements live", () => {
  assert.deepEqual(plain(C.refFor(games[0], locked, {})), { src: "ra", ref: 676 });
  assert.deepEqual(plain(C.refFor(games[1], locked, { ra: [{ gameId: 34108, title: "~Hack~ Pokémon Lazarus" }] })), { src: "ra", ref: 34108 });
  assert.deepEqual(plain(C.refFor(games[2], locked, { steam: [{ appid: 7, name: "Minishoot' Adventures" }] })), { src: "steam", ref: 7 });
  assert.deepEqual(plain(C.refFor(games[4], locked, { ra: [{ gameId: 1, title: "Tetris" }] })), { src: null, ref: null });
});
test("easiest first; unknown rarity, then nobody has it, then the get-them-all one", () => {
  const l = C.easiest([{ n: "all", d: "Unlock all other achievements", pct: 90 }, { n: "zero", pct: 0 }, { n: "none", pct: null }, { n: "rare", pct: 1 }, { n: "easy", pct: 60 }]);
  assert.deepEqual(plain(l.map(a => a.n)), ["easy", "rare", "none", "zero", "all"]);
});
test("live list beats the daily one, and an unlock between two looks is named", () => {
  const v = C.viewOf(games[0], locked, {});
  assert.equal(C.listFor(v, null, locked).from, "sync");
  const old = C.listFor(v, null, locked, [{ id: 13, name: "X", ts: 1 }]);
  assert.deepEqual(plain([old.left, old.n]), [[], [14, 59]], "an older list never offers something already earned");
  assert.equal(C.listFor(v, { src: "ra", ref: 1, n: [0, 1], left: [] }, locked).from, "sync", "another game's answer is ignored");
  const a = C.listFor(v, { src: "ra", ref: 676, n: [1, 3], left: [{ n: "A", pct: 5 }, { n: "B", pct: 9 }] }, locked);
  const b = C.listFor(v, { src: "ra", ref: 676, n: [2, 3], left: [{ n: "A", pct: 5 }] }, locked);
  assert.deepEqual(plain(C.justUnlocked(a, b)), ["B"]);
  assert.deepEqual(plain(C.justUnlocked(C.listFor(v, null, locked), b)), []);
});
test("how far in: tracker hours, RetroAchievements' clock, IGDB's estimate, past it, never-ending", () => {
  const v = (g) => ({ key: "id:" + g.id, g, title: g.t, src: "ra", ref: 1 });
  assert.equal(C.length(v(games[2])).text, "2.4h of about 7.5h");
  assert.equal(C.length(v(games[1]), { mins: 90 }).text, "1.5h of about 30h");
  assert.equal(C.length(v({ id: 5, t: "Q" }), { mins: 60, igdb: { 5: { ttb: { normally: 10 } } } }).share, 0.1);
  assert.equal(C.length({ g: null, src: "ra", title: "Dig Dug" }, { hltb: { a: { t: "Dig Dug", h: "0.9h" } }, mins: 120 }).over, true);
  assert.equal(C.length(v(games[5])).text, "39h played");
  assert.equal(C.length({ g: null, src: "ra", title: "Z" }).text, "No length known");
});
test("a casual game shows no achievements from either source, and an idle game no hours", () => {
  const g = { ...games[0], casual: true }, v = C.viewOf(g, locked, {});
  for (const live of [null, { src: "ra", ref: 676, n: [1, 3], left: [{ n: "A", pct: 5 }], mins: 60 }]) assert.deepEqual(plain([C.listFor(v, live, locked).n, C.listFor(v, live, locked).left]), [null, []]);
  const l = C.length({ g: { ...games[2], g: "Idle Clicker" } }, { mins: 600 });
  assert.deepEqual([l.played, l.share], [null, null]);
});
test("notes: open first, and ones made before the game was tracked still show", () => {
  const doc = { games: { "id:22": { notes: [{ id: "a", x: "1", at: "2026-12-01", done: true }, { id: "b", x: "2", at: "2026-12-02" }] }, "ra:34108": { notes: [{ id: "c", x: "3", at: "2026-12-03" }] } } };
  assert.deepEqual(plain(C.notesFor({ key: "id:22", src: "ra", ref: 34108 }, doc).map(n => [n.id, n.key])), [["c", "ra:34108"], ["b", "id:22"], ["a", "id:22"]]);
});
test("clock: this device's own time without AM or PM, and the battery only when it's shared", () => {
  const at = new Date(2026, 11, 24, 22, 5), html = (cell, l = "en-US") => C.clock(at, cell, l), fill = (h) => Number(/M2 2h(\d+)v6/.exec(h)[1]);
  assert.equal(html(null), "<b>10:05</b>"); assert.equal(html(null, "en-GB"), "<b>22:05</b>");
  for (const level of [NaN, undefined, null, -1, 2]) assert.equal(html({ level }), "<b>10:05</b>", `level ${level}`);
  const full = html({ level: 1, charging: false }), mid = html({ level: 0.84, charging: false });
  assert.match(mid, /aria-label="Battery 84%"/); assert.match(mid, /<b>84<\/b><\/span>$/); assert.ok(!/low|bolt/.test(mid));
  assert.deepEqual([fill(full), fill(mid), fill(html({ level: 0 }))], [12, 10, 1], "never empty, never past the edge");
  assert.match(html({ level: 0.2, charging: false }), /class="low".*Battery 20%, low/); assert.ok(!/low/.test(html({ level: 0.21, charging: false })));
  const plugged = html({ level: 0.05, charging: true }); assert.match(plugged, /Battery 5%, charging/); assert.match(plugged, /class="bolt"/); assert.ok(!/low/.test(plugged));
});
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
