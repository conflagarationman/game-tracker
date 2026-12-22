// Unit tests for sitting-pick.json. Run: node scripts/sitting-pick.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { sittingPick, format, easternDay, PER_GAME } from "./sitting-pick.mjs";
const S = createRequire(import.meta.url)("../sitting.js");

let pass = 0, fail = 0;
const test = (name, fn) => {
  try { fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};
const games = [{ id: 1, t: "One", p: "steam", s: "done", achCount: [5, 9] }, { id: 2, t: "Two", p: "ps5", s: "done", achCount: [5, 9] }];
const locked = { games: { 1: { left: [{ n: "a", d: "Do a", pct: 60 }, { n: "b", d: "Do b", pct: 50 }, { n: "c", d: "Do c", pct: 40 }] },
  2: { left: [{ n: "s", d: "The twist", h: 1, miss: 1, pct: 30 }, { n: "g", h: 1, pct: 20 }] } } };
const hunts = [{ id: 2, parts: [{ a: [{ n: "G", r: "Find it", nudge: "Look up", hint: "SECRET HINT", full: ["SECRET ANSWER"], flag: "Back up" }] }] }];
const out = sittingPick(S, games, locked, [], hunts, "2026-12-22");

test("every time keeps the page's own order, at most two per game", () => {
  assert.deepEqual(Object.keys(out.times), Object.keys(S.TIMES));
  for (const mins of Object.keys(S.TIMES)) {
    const n = {}, page = S.rank(games, locked, [], { mins: Number(mins), hunts }).filter(o => (n[o.g.id] = (n[o.g.id] || 0) + 1) <= PER_GAME);
    assert.deepEqual(out.times[mins].map(([i]) => out.offers[i].n), page.map(o => o.a.n));
  }
});
test("the nudge and warning come along; the hint and the answer never do", () => {
  const g = out.offers.find(o => o.n === "g");
  assert.deepEqual([g.d, g.nudge, g.flag, g.h], ["Find it", "Look up", "Back up", 1]);
  assert.ok(!format(out).includes("SECRET"));
});
test("hidden and missable are marked, and too little history is null, not zero", () => {
  const s = out.offers.find(o => o.n === "s");
  assert.deepEqual([s.h, s.miss], [1, 1]);
  assert.deepEqual(out.times["45"][0].slice(1), [0, null, null]);
});
test("the date is Eastern: an 8 PM run isn't dated tomorrow", () => {
  assert.equal(easternDay(new Date("2026-12-23T01:00:00Z")), "2026-12-22");
  assert.equal(easternDay(new Date("2026-12-23T05:00:00Z")), "2026-12-23");
});
test("page code the sync runs waits for a person, like pick.js", () => {
  const yml = fs.readFileSync(new URL("../.github/workflows/auto-merge-code.yml", import.meta.url), "utf8");
  const held = new RegExp(yml.match(/held=\$\(grep -E '([^']+)'/)[1]);
  for (const f of ["sitting.js", "hunts.js", "pick.js", "scripts/locked.mjs"]) assert.ok(held.test(f), f);
  assert.ok(!held.test("theme.css"));
});
test("the file is valid JSON and an empty list is fine", () => {
  assert.deepEqual(JSON.parse(format(out)), out);
  assert.deepEqual(JSON.parse(format(sittingPick(S, games, { games: {} }, [], [], "2026-12-22"))).offers, []);
});
test("the daily sync writes and commits it, and can't fail over it", () => {
  const yml = fs.readFileSync(new URL("../.github/workflows/sync-games.yml", import.meta.url), "utf8");
  assert.match(yml, /continue-on-error: true\n\s+run: node scripts\/sitting-pick\.mjs/);
  assert.match(yml, /git add sitting-pick\.json/);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
