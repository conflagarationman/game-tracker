// Unit tests for One Sitting's ranking (sitting.js, DOM-free part). Run: node scripts/sitting.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const S = createRequire(import.meta.url)("../sitting.js");

let pass = 0, fail = 0;
const test = (name, fn) => {
  try { fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

// 40 past unlocks at 60% rarity 10 min apart, 40 at 7% rarity 80 min apart, 5 at 2%.
const log = [];
const run = (game, pct, gapMin, n) => { for (let i = 0; i <= n; i++) log.push({ src: "steam", id: null, game, name: `${game}${i}`, pct, ts: 1e9 + i * gapMin * 60 }); };
run("common", 60, 10, 40); run("rare", 7, 80, 40); run("ultra", 2, 5, 5);
const g = (id, over = {}) => ({ id, t: `G${id}`, p: "steam", s: "done", casual: false, achCount: [5, 9], ...over });
const lock = (map) => ({ games: Object.fromEntries(Object.entries(map).map(([id, xs]) => [id, { src: "steam", at: "2026-12-22", n: [5, 9], left: xs.map(([n, pct, o]) => ({ n, pct, d: `Do ${n}`, ...o })) }])) });
const names = (r) => r.map(x => x.a.n);

test("the pace is his own gaps by rarity; pop-togethers and first unlocks don't count", () => {
  const same = [{ src: "s", game: "x", pct: 60, ts: 0 }, { src: "s", game: "x", pct: 60, ts: 30 }];
  assert.equal(S.pace(same).reduce((n, b) => n + b.gaps.length, 0), 0);
  assert.deepEqual(S.odds(S.pace(log), 60, 45), { hit: 40, of: 40, share: 1 });
  assert.deepEqual(S.odds(S.pace(log), 7, 45), { hit: 0, of: 40, share: 0 });
  assert.equal(S.odds(S.pace(log), 7, 90).share, 1);
});
test("too few past unlocks this rare means no guess", () => assert.equal(S.odds(S.pace(log), 2, 180), null));
test("the game closest to 100% by effort leads: few and common beats few and rare beats many", () => {
  const r = S.rank([g(1), g(2), g(3)], lock({ 1: Array.from({ length: 30 }, (_, i) => [`m${i}`, 60]), 2: [["hard", 1], ["ok", 55]], 3: [["a", 60], ["b", 55]] }), log, { mins: 45 });
  assert.deepEqual(r.slice(0, 3).map(x => x.g.id), [3, 2, 1]);
  assert.equal(r[0].left, 4, "the game's own count, which includes a platinum the list leaves out");
});
test("a longer sitting aims at the rarest one that still fits", () => {
  const L = lock({ 1: [["easy", 60], ["tough", 7], ["mythic", 2]] });
  assert.equal(names(S.rank([g(1)], L, log, { mins: 45 }))[0], "easy");
  const long = S.rank([g(1)], L, log, { mins: 90 });
  assert.deepEqual([long[0].a.n, long[0].fits], ["tough", true]);
  assert.equal(names(long).at(-1), "mythic");
});
test("nothing fits: the most common leftover, marked as a long shot, after games where something fits", () => {
  const r = S.rank([g(1), g(2)], lock({ 1: [["x", 7]], 2: [["y", 60], ["z", 60], ["w", 60], ["v", 3], ["u", 3]] }), log, { mins: 45 });
  assert.deepEqual([r[0].a.n, r[1].a.n, r[1].fits], ["w", "x", false]);
});
test("another one goes round the games before giving one a second turn", () => {
  const r = S.rank([g(1), g(2)], lock({ 1: [["a", 60], ["b", 61]], 2: [["c", 60], ["d", 61], ["e", 62]] }), log, {});
  assert.deepEqual(r.map(x => x.g.id), [1, 2, 1, 2, 2]);
});
test("already unlocked, unobtainable, rarity unknown, capstones and long guide cards are never offered", () => {
  const L = lock({ 1: [["Done!", 60], ["broken", 0], ["unknown", null], ["cap", 60, { d: "Unlock all other achievements" }], ["Whole Run", 60], ["yes", 60]] });
  const hunts = [{ id: 1, parts: [{ a: [{ n: "Whole run", long: true }, { n: "Yes", nudge: "n" }] }] }];
  const r = S.rank([g(1)], L, [...log, { src: "steam", id: 1, name: "done", game: "G1", pct: 60, ts: 5 }], { hunts });
  assert.deepEqual(names(r), ["yes"]);
  assert.equal(r[0].card.nudge, "n");
});
test("just beating it offers only the easy grabs; going for 100% offers the lot", () => {
  const c = (n) => ({ n, r: "r", nudge: "n", hint: "h", full: ["f"] });
  const hunts = [{ id: 1, beat: { parts: [{ t: "One", a: [c("Step")] }], grab: ["Cheap"] }, parts: [{ t: "All", a: [c("Cheap"), c("Grind")] }] }];
  const L = lock({ 1: [["Cheap", 60], ["Grind", 61]], 2: [["Other", 60]] });
  assert.deepEqual(names(S.rank([g(1), g(2)], L, log, { hunts })).sort(), ["Cheap", "Other"]);
  assert.deepEqual(names(S.rank([g(1, { mastery: "in-progress" }), g(2)], L, log, { hunts })).sort(), ["Cheap", "Grind", "Other"]);
  const { parts, ...only } = hunts[0];   // no 100% route in the guide: nothing to hold back
  assert.deepEqual(names(S.rank([g(1)], L, log, { hunts: [only] })).sort(), ["Cheap", "Grind"]);
});
test("a grab that is really the whole game stays in the guide and out of One Sitting", () => {
  const c = (n, over) => ({ n, r: "r", nudge: "n", hint: "h", full: ["f"], ...over });
  const hunts = [{ id: 1, beat: { parts: [{ t: "One", a: [c("Step")] }], grab: ["Cheap", "Finish It"] }, parts: [{ t: "All", a: [c("Cheap"), c("Finish It", { long: true })] }] }];
  assert.deepEqual(names(S.rank([g(1)], lock({ 1: [["Cheap", 60], ["Finish It", 61]] }), log, { hunts })), ["Cheap"]);
});
test("a normal achievement that mentions trophies isn't taken for a capstone", () => {
  assert.deepEqual(names(S.rank([g(1)], lock({ 1: [["t", 60, { d: "Display 3 trophies in the hall" }]] }), log, {})), ["t"]);
});
test("device, casual, dropped and set-aside games are respected; a set-aside lapses", () => {
  const L = lock({ 1: [["a", 60]], 2: [["b", 60]], 3: [["c", 60]], 4: [["d", 60]] });
  const games = [g(1), g(2, { p: "ps5" }), g(3, { casual: true }), g(4, { s: "dropped" })];
  assert.deepEqual(names(S.rank(games, L, log, {})), ["a", "b"]);
  assert.deepEqual(names(S.rank(games, L, log, { plats: ["ps5"] })), ["b"]);
  assert.deepEqual(names(S.rank(games, L, log, { skip: { 1: "2027-01-01" }, today: "2026-12-22" })), ["b"]);
  assert.deepEqual(names(S.rank(games, L, log, { skip: { 1: "2026-12-22" }, today: "2026-12-22" })), ["a", "b"]);
});
test("a hidden achievement nothing describes comes after everything he could go and do", () => {
  const L = lock({ 1: [["Mystery", 60, { d: undefined, h: 1 }]], 2: Array.from({ length: 9 }, (_, i) => [`t${i}`, 7]) });
  const r = S.rank([g(1), g(2)], L, log, { mins: 45 });
  assert.deepEqual([r[0].g.id, r.at(-1).a.n], [2, "Mystery"]);
  // A guide card describes it, so it's a real suggestion again.
  assert.equal(S.rank([g(1), g(2)], L, log, { mins: 45, hunts: [{ id: 1, parts: [{ a: [{ n: "Mystery", nudge: "n" }] }] }] })[0].a.n, "Mystery");
  // Hidden with a description (PlayStation, RetroAchievements) can be shown on request, so it keeps its place.
  assert.equal(S.rank([g(1), g(2)], lock({ 1: [["Told", 60, { h: 1 }]], 2: [["x", 7]] }), log, { mins: 45 })[0].a.n, "Told");
});
test("a game finished or reset since the list was saved is never offered", () => {
  const L = lock({ 1: [["a", 60]], 2: [["b", 60]], 3: [["c", 60]] });
  assert.deepEqual(names(S.rank([g(1, { achCount: [9, 9] }), g(2, { achCount: [0, 9] }), g(3, { achCount: [8, 9] })], L, log, {})), ["c"]);
  assert.deepEqual(names(S.rank([g(1, { achCount: null })], L, log, {})), []);
});
test("one he ticked by hand in a guide isn't offered again", () => {
  assert.deepEqual(names(S.rank([g(1)], lock({ 1: [["Jackpot!", 60], ["b", 60]] }), log, { ticks: { "1:jackpot": 1 } })), ["b"]);
});
test("no data is an empty list, not an error", () => {
  assert.deepEqual(S.rank([g(1)], null, [], {}), []);
  assert.equal(S.rank([g(1)], lock({ 1: [["a", 60]] }), [], {})[0].odds, null);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
