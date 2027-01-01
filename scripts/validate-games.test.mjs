// The gate in front of auto-merge. Each refusal here is a change that would otherwise go live
// unreviewed, so the tests lean on what it must refuse rather than on the happy path.
import { validateGames, KEYS, MAX_MOVED, MAX_REMOVED } from "./validate-games.mjs";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

const rec = (id, over = {}) => ({
  ...Object.fromEntries(KEYS.map(k => [k, null])),
  id, t: `Game ${id}`, p: "steam", s: "queue", r: 0, gotmFlair: false, casual: false, ...over,
});
const lib = (n) => Array.from({ length: n }, (_, i) => rec(i + 1));
const clone = (x) => JSON.parse(JSON.stringify(x));

await test("the real games.json passes against itself", async () => {
  const games = JSON.parse(await readFile(new URL("../games.json", import.meta.url), "utf8"));
  const { errors } = validateGames(games, games);
  assert.deepEqual(errors, []);
});

await test("the everyday edit passes: finish a game, rate it 10, archive it", () => {
  const base = lib(5);
  const head = clone(base);
  Object.assign(head[2], { s: "done", r: 10, cy: 2026, cm: 9 });
  const { errors, summary } = validateGames(base, head);
  assert.deepEqual(errors, []);
  assert.match(summary[0], /changed: Game 3: s "queue" -> "done", r 0 -> 10, cy null -> 2026, cm null -> 9/);
});

await test("replay and priorH are optional: absent or valid passes, anything else is refused", () => {
  const base = lib(3);
  const head = clone(base);
  head[0].replay = true;
  const ok = validateGames(base, head);
  assert.deepEqual(ok.errors, []);
  assert.match(ok.summary.join(" "), /replay undefined -> true/);
  head[0].replay = "1.0";
  head[0].priorH = 75;
  assert.deepEqual(validateGames(base, head).errors, []);
  head[1].replay = "yes";
  head[2].priorH = -3;
  const errs = validateGames(base, head).errors.join(" ");
  assert.match(errs, /replay must be one of replay, 100pct, 1.0/);
  assert.match(errs, /priorH must be hours/);
});

await test("beforeLogH is optional: hours pass, also after a platform change (the pages ignore it); zero or less is refused", () => {
  const base = lib(3);
  const head = clone(base);
  head[0].p = "switch2"; head[0].beforeLogH = 102.4;
  assert.deepEqual(validateGames(base, head).errors, []);
  head[0].p = "steam";
  assert.deepEqual(validateGames(base, head).errors, []);
  head[0].beforeLogH = -1;
  head[1].beforeLogH = 0;
  assert.equal(validateGames(base, head).errors.filter(e => /beforeLogH must be hours/.test(e)).length, 2);
});

await test("igdb is optional: an IGDB id, false or null passes, anything else is refused", () => {
  const base = lib(3);
  const head = clone(base);
  head[0].igdb = 119171;
  head[1].igdb = false;
  head[2].igdb = null;
  assert.deepEqual(validateGames(base, head).errors, []);
  head[0].igdb = "119171";
  head[1].igdb = true;
  head[2].igdb = -4;
  const errs = validateGames(base, head).errors.join(" ");
  assert.equal((errs.match(/igdb must be an IGDB id/g) || []).length, 3);
});

await test("adding a record at the end and deleting one pass", () => {
  const base = lib(5);
  const head = clone(base).filter(r => r.id !== 4);
  head.push(rec(6, { t: "HELLDIVERS 2", s: "ongoing" }));
  assert.deepEqual(validateGames(base, head).errors, []);
});

await test("a missing key or an unknown one is refused", () => {
  const base = lib(3);
  const head = clone(base);
  delete head[0].h;
  head[1].rating = 9;
  const { errors } = validateGames(base, head);
  assert.ok(errors.some(e => /missing "h"/.test(e)));
  assert.ok(errors.some(e => /unknown field "rating"/.test(e)));
});

await test("the easy-to-get-wrong values are refused", () => {
  const base = lib(1);
  const bad = [
    { cm: 12 }, { cm: "Oct" }, { r: 11 }, { r: "10" }, { s: "finished" }, { p: "xbox" },
    { gotm: "October 2025" }, { start: "10/06/2026" }, { mastery: "complete" }, { gotmFlair: "yes" },
  ];
  for (const over of bad) {
    const { errors } = validateGames(base, [rec(1, over)]);
    assert.ok(errors.length, `${JSON.stringify(over)} should be refused`);
  }
});

await test("duplicate ids are refused", () => {
  const base = lib(2);
  const { errors } = validateGames(base, [...clone(base), rec(2, { t: "Copy" })]);
  assert.ok(errors.some(e => /id 2 appears more than once/.test(e)));
});

await test("moving a few Up Next games is fine; a re-sort is refused (array order is the priority)", () => {
  const base = lib(40);
  const few = clone(base);
  few.splice(0, 0, ...few.splice(10, 3)); // three games bumped to the top
  assert.deepEqual(validateGames(base, few).errors, []);

  const sorted = clone(base).sort((a, b) => (a.id % 7) - (b.id % 7) || a.id - b.id);
  const { errors } = validateGames(base, sorted);
  assert.ok(errors.some(e => /changed position/.test(e)), "a sorted file must not auto-merge");
  assert.ok(MAX_MOVED < 20);
});

await test("a truncated rewrite that drops many records is refused", () => {
  const base = lib(20);
  const { errors } = validateGames(base, clone(base).slice(0, 20 - (MAX_REMOVED + 1)));
  assert.ok(errors.some(e => /records removed/.test(e)));
});

await test("not an array is refused", () => {
  assert.ok(validateGames(lib(1), { games: [] }).errors.length);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
