// Unit tests for the DOM-free part of hunts.js, plus a check of the real hunts.json.
// Run: node scripts/hunts.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const H = createRequire(import.meta.url)("../hunts.js");
const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));

let pass = 0, fail = 0;
const test = (name, fn) => {
  try { fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

const card = (n) => ({ n, r: "r", nudge: "n", hint: "h", full: ["f"] });
const hunt = { id: 7, made: "2026-12-21", sources: [], parts: [
  { t: "One", d: "", a: [card("Ohhhh, Maaaan"), card("Jackpot!")] },
  { t: "Two", d: "", extra: true, a: [card("Yōtei's Peak")] }] };
const u = (name, over = {}) => ({ src: "steam", id: 7, key: "k" + name, ts: 100, name, pct: 5, ...over });

test("a synced unlock ticks its card whatever the case, accents or punctuation", () => {
  const p = H.progress(hunt, { achCount: [2, 5] }, [u("ohhhh maaaan"), u("Yotei’s peak")]);
  assert.deepEqual(p.parts.flatMap(x => x.cards.map(c => c.state)), ["done", "open", "done"]);
  assert.equal(p.next.n, "Jackpot!");
  assert.equal(p.parts[0].left, 1);
});
test("another game's unlock with the same name doesn't", () => {
  assert.equal(H.progress(hunt, null, [u("Jackpot!", { id: 8 }), u("Jackpot!", { id: null })]).parts[0].left, 2);
});
test("counts come from the game, not the guide, and never pass the total", () => {
  const p = H.progress(hunt, { achCount: [17, 24] }, [u("Jackpot!")]);
  assert.deepEqual([p.earned, p.total, p.left], [17, 24, 7]);
  assert.equal(H.progress(hunt, { achCount: [1, 2] }, [u("Jackpot!"), u("Ohhhh, Maaaan"), u("Extra")]).earned, 2);
});
test("a hand tick is its own state, counted apart, and gives way to the sync", () => {
  const ticks = { [H.keyOf(hunt, "Jackpot!")]: 1 };
  const a = H.progress(hunt, { achCount: [1, 5] }, [], ticks);
  assert.equal(a.parts[0].cards[1].state, "mine");
  assert.deepEqual([a.mine, a.earned], [1, 1]);
  const b = H.progress(hunt, { achCount: [2, 5] }, [u("Jackpot!")], ticks);
  assert.equal(b.parts[0].cards[1].state, "done");
  assert.equal(b.mine, 0);
});
test("the goal leaves extra parts out", () => {
  const g = H.progress({ ...hunt, goal: "Platinum" }, null, [u("Yōtei's Peak"), u("Jackpot!")]).goal;
  assert.deepEqual(g, { name: "Platinum", earned: 1, total: 2 });
});
test("the same trophy on two lists keeps the first date", () => {
  assert.equal(H.unlockedBy(7, [u("Jackpot!", { ts: 200 }), u("Jackpot!", { ts: 50 })]).jackpot.ts, 50);
});
test("an achievement called Constructor isn't unlocked until it is", () => {
  const h = { ...hunt, parts: [{ t: "One", d: "", a: [card("Constructor"), card("toString")] }] };
  assert.deepEqual(H.progress(h, null, []).parts[0].cards.map(c => c.state), ["open", "open"]);
  assert.equal(H.progress(h, null, [u("Constructor")]).parts[0].cards[0].state, "done");
});
test("a casual game's guide stays out, and so does one whose game is gone", () => {
  const games = { 1: { id: 1 }, 2: { id: 2, casual: true } };
  assert.deepEqual(H.shown([{ id: 1 }, { id: 2 }, { id: 3 }], id => games[id]).map(x => x.h.id), [1]);
  assert.deepEqual(H.shown(null, () => null), []);
});
test("unlock dates are Eastern on any device: 11:30 PM Dec 21 isn't Dec 22", () => {
  assert.equal(H.day(Date.parse("2026-12-22T04:30:00Z") / 1000), "Dec 21");
  assert.equal(H.day(Date.parse("2026-12-22T05:30:00Z") / 1000), "Dec 22");
});
test("closest to done first, finished guides last", () => {
  const x = (left) => ({ pr: { left } });
  assert.deepEqual(H.order([x(0), x(9), x(2)]).map(y => y.pr.left), [2, 9, 0]);
});
test("problems() names what's wrong", () => {
  const bad = { hunts: [{ id: 1, made: "soon", parts: [{ t: "", a: [{ n: "A" }, card("a")] }] }] };
  const p = H.problems(bad, [{ id: 2 }]).join("\n");
  for (const m of [/no game/, /isn't a date/, /no title/, /repeated/, /no nudge/, /no full answer/]) assert.match(p, m);
});
test("problems() catches a guide that would break the page when opened", () => {
  const bad = { hunts: [{ id: 1, made: "2026-12-22", counters: { x: [{ n: "Altars" }] }, parts: [{ t: "One", a: [{ ...card("A"), full: "one line" }] }] }] };
  const p = H.problems(bad, [{ id: 1 }]).join("\n");
  for (const m of [/"sources" isn't a list/, /a counter has no name or total/, /full that isn't a list/]) assert.match(p, m);
});
test("hunts.json is sound and every guide's game is in the tracker", () => {
  assert.deepEqual(H.problems(read("hunts.json"), read("games.json")), []);
});
// The join is the achievement's name, so a typo in a guide would leave a card that never ticks.
// These were all in the log when the guides moved in, and the log never drops a row.
test("the unlocks already in the log tick their cards in the real guides", () => {
  const { hunts } = read("hunts.json"), { unlocks } = read("achievements-log.json");
  const done = (id) => H.progress(hunts.find(h => h.id === id), null, unlocks).parts.flatMap(p => p.cards).filter(c => c.state === "done").map(c => c.a.n);
  for (const n of ["Efficiency Expert", "Category Complete", "Master Sorter", "Egg-cellent Timing", "Maxed Out", "Boooooooooom!!!", "Nice Choice", "Ohhhh, Maaaan", "Send Help"]) assert.ok(done(566).includes(n), n);
  for (const n of ["The Snake", "Fireside Performance", "Naming a Friend", "Inheritance", "Purely Decorative"]) assert.ok(done(556).includes(n), n);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
