// The ledge look's pure parts (ledge.js): which look wins, the order of the cases, and the progress
// line, which must never claim a play time or an estimate the tracker doesn't have.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const L = createRequire(import.meta.url)("../ledge.js");
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

test("look: the link wins, then the saved choice, then the default; junk is ignored", () => {
  assert.equal(L.pickLook("?look=classic", "ledge"), "classic");
  assert.equal(L.pickLook("", "classic"), "classic");
  assert.equal(L.pickLook("?look=nope", "junk"), L.DEFAULT_LOOK);
  assert.equal(L.pickLook("", null), L.DEFAULT_LOOK);
  assert.equal(L.pickLook("", "ledge", "classic"), "classic");   // the everyone switch beats a saved choice
  assert.equal(L.pickLook("?look=ledge", "classic", "classic"), "ledge");
});
test("order: last played first, never-played last in list order, input untouched", () => {
  const g = [{ id: 1 }, { id: 2, lastPlayed: "2026-12-03" }, { id: 3 }, { id: 4, lastPlayed: "2026-12-19" }];
  assert.deepEqual(L.order(g).map(x => x.id), [4, 2, 1, 3]);
  assert.deepEqual(g.map(x => x.id), [1, 2, 3, 4]);
});
test("place: one, two, three and five games", () => {
  const at = (cur, n) => Array.from({ length: n }, (_, i) => L.place(i, cur, n));
  assert.deepEqual(at(0, 1), ["front"]);
  assert.deepEqual(at(1, 2), ["left", "front"]);
  assert.deepEqual(at(0, 3), ["front", "right", "left"]);
  assert.deepEqual(at(4, 5), ["right", "behind", "behind", "left", "front"]);
});
test("carousel: it loops without a jump, and a swipe lands where the thumb meant", () => {
  const x = (i, pos, n) => L.spot(L.away(i, pos, n));
  assert.deepEqual([L.spot(0), Math.round(L.spot(1).x * 1e6) / 1e6, Math.round(L.spot(-1).x * 1e6) / 1e6], [{ x: 0, scale: 1, dim: 0, show: 1 }, 66, -66]);
  for (const n of [3, 4, 5]) for (let i = 0; i < n; i++) for (let p = -n; p < n; p += 0.01) {
    const a = x(i, p, n), b = x(i, p + 0.01, n);
    assert.ok(Math.abs(a.x - b.x) < 3 && Math.abs(a.show - b.show) < 0.05, `case ${i} of ${n} jumps at ${p}`);
  }
  const at = d => L.spot(d);   // equally near: they must not overlap, or one pops over the other
  assert.ok(at(0.5).x - at(-0.5).x >= 100 * at(0.5).scale - 0.5);
  assert.equal(L.land(0, 0.2, 0, 3), 0);
  assert.equal(L.land(0, 0.6, 0, 3), 1);
  assert.equal(L.land(0, 0.1, 0.002, 3), 1);     // a light flick
  assert.equal(L.land(0, -0.1, -0.002, 3), -1);
  assert.equal(L.land(0, 0.3, -0.002, 3), 0);    // dragged one way, flicked back: stays
  assert.equal(L.land(0, 0.9, 0.05, 5), 2);      // a hard one: two, never more
  assert.equal(L.land(0, -0.2, -0.004, 2), 0);   // two games: the end is the end
});
test("the nearest case tracks the finger through the handoff, even on a long drag", () => {
  for (const width of [150, 183.3, 250]) for (const dx of [-60, -5, 0, 17, 60]) {
    const d = dx / (0.88 * width);
    assert.ok(Math.abs(L.spot(d).x * width / 100 - dx) < 0.001);
  }
  assert.equal(L.land(0, -2.8, 0, 5), -3);
});
test("release speed follows recent samples at either refresh rate and expires on hold", () => {
  for (const hz of [60, 120]) {
    const trail = Array.from({ length: hz / 10 + 1 }, (_, i) => ({ timeStamp: 1000 * i / hz, clientX: 200 - 500 * i / hz }));
    trail[0].clientX = 0;   // earlier travel was in the opposite direction
    assert.ok(Math.abs(L.velocity(trail, 100) + 0.5) < 1e-8);
    assert.equal(L.velocity(trail, 200), 0);
  }
  const jump = [{ timeStamp: 0, clientX: 200 }, { timeStamp: 95, clientX: 140 }];   // the phone stuttered: one late sample
  assert.ok(Math.abs(L.velocity(jump, 100) + 0.6) < 1e-8);
  assert.equal(L.velocity(jump, 200), 0);
  assert.equal(L.velocity([{ timeStamp: 0, clientX: 20 }, { timeStamp: 0, clientX: 10 }], 0), 0);
});
test("the glide starts at the finger's speed and settles inside half a second", () => {
  assert.deepEqual(L.spring(-0.6, 0.004, 0), { off: -0.6, speed: 0.004 });
  const step = (L.spring(-0.6, 0.004, 1).off - -0.6);
  assert.ok(Math.abs(step - 0.004) < 0.0004);
  assert.ok(Math.abs(L.spring(-0.6, 0.004, 480).off) < 0.01);
});
test("progress: says only what is known", () => {
  assert.deepEqual(L.progress({ actualHours: 5 }, 20), { part: 0.25, big: "5 hours", rest: "of about 20" });
  assert.deepEqual(L.progress({ trackedH: 1.5 }, null), { part: null, big: "1.5 hours logged", rest: "" });
  assert.deepEqual(L.progress({}, 30), { part: null, big: "", rest: "About 30 hours to beat" });
  assert.deepEqual(L.progress({}, null), { part: null, big: "", rest: "" });
  assert.deepEqual(L.progress({ actualHours: 35 }, 30), { part: 1, big: "35 hours", rest: "past the 30 hour estimate" });
});
test("progress: an idle game shows no hours, from either source", () => {
  for (const h of [{ actualHours: 900 }, { trackedH: 12 }]) assert.deepEqual(L.progress({ g: "Idle / Desk pet", ...h }, 20), { part: null, big: "", rest: "" });
});
test("progress: a replay counts only this run's hours", () => {
  assert.deepEqual(L.progress({ actualHours: 80, priorH: 75 }, 20), { part: 0.25, big: "5 hours", rest: "of about 20" });
  assert.equal(L.progress({ actualHours: 70, priorH: 75 }, 20).part, null);
  assert.equal(L.progress({ p: "switch2", trackedH: 2.6, beforeLogH: 102.4 }, null).big, "105 hours");
  assert.equal(L.progress({ p: "ayn", trackedH: 2.6, beforeLogH: 102.4 }, null).big, "2.6 hours logged");
});
test("a finish is filed under the month at home, not the device's", () => {
  assert.deepEqual(L.monthOf(new Date("2027-01-01T03:00:00Z")), [2026, 11]);
  assert.deepEqual(L.monthOf(new Date("2027-01-01T06:00:00Z")), [2027, 0]);
});
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
