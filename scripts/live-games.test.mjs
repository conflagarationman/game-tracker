// live-games.js and smrpg.js: reading the bridge's answers, and Super Mario RPG's memory. The
// memory here is built by hand from the documented layout; nothing comes from the game itself.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({ AbortController, setTimeout, clearTimeout });
for (const f of ["pick.js", "hunts.js", "live-games.js", "smrpg.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, S = ctx.GTSmrpg, C = ctx.GTCompanion, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

export function memory(over = {}) {
  const m = new Uint8Array(0x24000).fill(0);
  const o = { lv: 20, hp: 150, max: 180, fp: 40, fpMax: 80, coins: 512, frog: 64, music: 0x10, battle: 0, boxes: 31, best: 42, party: [0, 4, 3], foes: [], jumps: 0, thump: 24, prize30: 1, ...over };
  const w16 = (a, v) => { m[a] = v & 255; m[a + 1] = v >> 8; };
  for (let i = 0; i < 5; i++) { const a = 0x1F800 + i * 20; m[a] = o.lv - i; w16(a + 1, o.hp - i); w16(a + 3, o.max); m[a + 12] = [5, 25, 13, 31, 32][i]; m[a + 13] = 0xFF; m[a + 14] = i ? 0xFF : 76; }
  m.fill(0xFF, 0x1F864, 0x1F8AF);
  [96, 96, 102].forEach((id, i) => { m[0x1F882 + i] = id; }); m[0x1F864] = 93; m[0x1F8A0] = 140;
  w16(0x1F8AF, o.coins); m[0x1F8B1] = o.fp; m[0x1F8B2] = o.fpMax; w16(0x1F8B3, o.frog); m[0x1F8C0] = o.best;
  m[0x1D04] = o.music; m[0x3021] = o.battle; m[0xE010] = o.jumps >> 1; m[0xE011] = o.jumps & 1;
  for (let k = 0; k < 12; k++) m[0xFA00 + k * 128] = 0x80;
  const slot = (k, id, hp, max, st = 0, flag = 0) => { const a = 0xFA00 + k * 128; m[a] = flag; m[a + 1] = id; w16(a + 0x11, hp); w16(a + 0x13, max); m[a + 0x40] = st; };
  o.party.forEach((id, k) => slot(k + 1, id, o.slotHp ?? 90, o.max, k ? 0 : 4));
  o.foes.forEach(([id, hp, max], k) => slot(4 + k, id, hp, max));
  m[0x230C8] = o.boxes; m[0x23092] = o.prize30; m[0x230EC] = o.thump;
  return m;
}
export const answer = (m, ranges) => Object.fromEntries(ranges.map(([a, n]) => [a.toString(16), [...m.slice(a, a + n)].map(b => b.toString(16).padStart(2, "0")).join("")]));
const look = (over, prev = null) => { const r = S.ranges(prev); return S.decode(L.reader(r, answer(memory(over), r)), prev); };

await test("the reader gives null for what the emulator didn't, never a wrong number", () => {
  const r = L.reader([[0x10, 2], [0x20, 1], [0x30, 2]], { 10: "ff01", 20: null, 30: "zz00" });
  assert.deepEqual([r.u8(0x10), r.u16(0x10), r.u8(0x20), r.u16(0x11), r.u8(0x30), r.bit(0x11, 0), r.bit(0x20, 0)], [255, 511, null, null, null, true, null]);
});
await test("the USA game is recognised by checksum; a hack or another region is not", () => {
  const st = (crc, game = "Super Mario RPG (USA)", state = "PLAYING") => L.forStatus({ state, game, crc });
  assert.equal(st("1b8a0625"), S); assert.equal(st("1b8a0625", "x", "PAUSED"), S);
  assert.equal(st("deadbeef"), null); assert.equal(st("1b8a0625", "x", "CONTENTLESS"), null); assert.equal(L.forStatus(null), null);
  assert.equal(st("", "Super Mario RPG - Legend of the Seven Stars (USA)"), S, "newer RetroArch sends no checksum");
  assert.equal(st("", "Super Metroid"), null);
});
await test("every range stays inside what the bridge allows", () => {
  const r = S.ranges(null);
  assert.ok(r.length <= 12);
  for (const [a, n] of r) assert.ok(n >= 1 && n <= 2048 && (a + n <= 0x20000 || a >= 0x20000 && a + n <= 0x24000), `${a.toString(16)}:${n}`);
});
await test("a save on the field: party, bag, purse and the counters", () => {
  const s = look();
  assert.deepEqual([s.battle, s.coins, s.frog, s.fp, s.fpMax, s.boxes, s.best, s.room, s.thump, s.jump30, s.jump100, s.tip], [false, 512, 64, 40, 80, 31, 42, 26, 24, true, false, false]);
  assert.deepEqual(plain(s.party.filter(p => p.in).map(p => p.n)), ["Mario", "Geno", "Mallow"]);
  assert.deepEqual(plain(s.party[0]), { n: "Mario", i: 0, lv: 20, hp: 150, max: 180, exp: 0, gear: ["Hammer", null, "Jump Shoes"], in: true });
  assert.deepEqual(plain(s.bag), [{ n: "Mushroom", x: 2 }, { n: "Pick Me Up", x: 1 }]);
  assert.deepEqual(plain([s.spare, s.keys]), [[{ n: "Signal Ring", x: 1 }], [{ n: "Room Key", x: 1 }]]);
});
await test("title screen, file select and junk are not a game", () => {
  for (const o of [{ music: 0x1D }, { music: 0x36 }, { lv: 0 }, { lv: 0x56 }, { hp: 500 }, { fp: 90 }, { fpMax: 200, fp: 1 }]) assert.equal(look(o), null, JSON.stringify(o));
  const r = S.ranges(null);
  assert.equal(S.decode(L.reader(r, {}), null), null, "nothing readable");
});
await test("save flags out of reach: the rest still shows", () => {
  const r = S.ranges(null), a = answer(memory(), r); a["23040"] = null;
  const s = S.decode(L.reader(r, a), null);
  assert.deepEqual([s.coins, s.boxes, s.thump, s.tip], [512, null, null, null]);
  assert.ok(!S.goals(s, null).some(g => g.boxes));
});
await test("a battle: HP from the fight, status, and enemies only when asked", () => {
  const s = look({ battle: 1, slotHp: 30, foes: [[6, 5, 16], [255, 4096, 4096]] });
  assert.deepEqual(plain(s.party[0]), { n: "Mario", i: 0, lv: 20, hp: 30, max: 180, exp: 0, gear: ["Hammer", null, "Jump Shoes"], in: true, down: false, st: ["Poison"] });
  assert.deepEqual(plain(s.foes), [{ n: "Goomba", hp: 5, max: 16, down: false }, { n: "Culex", hp: 4096, max: 4096, down: false }]);
  const opts = { esc: String };
  assert.ok(!/Goomba|4096/.test(S.view(s, opts)), "enemy HP is off to start with");
  assert.match(S.view(s, { ...opts, foes: true }), /Goomba[\s\S]*5\/16/);
});
await test("the jump count is only believed while it climbs, and goes when the fight ends", () => {
  let s = null; const step = (o) => { s = look({ battle: 1, ...o }, s); return s.jumps; };
  assert.equal(step({ jumps: 97 }), null, "leftover junk");
  assert.equal(step({ jumps: 0 }), null);
  assert.deepEqual([1, 2, 4, 5].map(j => step({ jumps: j })), [null, null, 4, 5]);
  assert.equal(step({ jumps: 5 }), 5);
  assert.equal(step({ jumps: 200 }), 5, "a leap is another move using the same memory");
  assert.equal(step({ battle: 0 }), null);
});
await test("goals: what's still locked first, by how close; earned ones are marked", () => {
  const s = look(), all = [{ n: "Hidden Treasure Hunter" }, { n: "Where's My Super Suit" }, { n: "Flower Power Wizard" }, { n: "Frog Coin Collector" }];
  assert.deepEqual(plain(S.goals(s, all).map(g => [g.n, g.at, g.of])), [["Max FP", 80, 99], ["Hidden boxes", 31, 39], ["Frog Coins", 64, 100], ["Super Jumps", 42, 100]]);
  assert.deepEqual(plain(S.goals(s, all.slice(0, 1)).map(g => g.earned)), [false, true, true, true]);
  assert.ok(S.goals(s, null).every(g => !g.earned), "list unknown: show them all");
  assert.equal(S.goals(look({ frog: 640 }), null).find(g => g.a === "Frog Coin Collector").at, 100);
});
await test("39 boxes, and names from the game never reach the page unescaped", () => {
  assert.equal(S.BOXES.length, 39);
  const s = look(); s.bag = [{ n: "<img>", x: 1 }];
  assert.ok(!S.view(s, { esc: (x) => String(x).replace(/</g, "&lt;") }).includes("<img>"));
  assert.equal((S.view(s, { esc: String, boxes: true, ticked: [2] }).match(/ checked/g) || []).length, 1);
});
await test("each live game and its tracker record find each other, though the titles differ", async () => {
  const games = JSON.parse(await readFile(new URL("../games.json", import.meta.url), "utf8"));
  for (const m of L.games) {
    const g = games.find(x => x.id === m.id);
    assert.equal(C.trackedFor("ra", m.ref, "Super Mario RPG: Legend of the Seven Stars", games, null), g);
    assert.equal(g.t, m.title, `tracker id ${m.id} isn't ${m.title}`);
    assert.deepEqual(plain(C.refFor(g, null, null)), { src: "ra", ref: m.ref });
  }
});
await test("hardcore counts by default; softcore only when asked", () => {
  const view = { key: "ra:471", g: null, src: "ra", ref: 471 }, live = { src: "ra", ref: 471, n: [84, 99], left: [{ n: "A", pct: 1 }, { n: "B", pct: 9, soft: 1 }], mins: 5 };
  assert.deepEqual(plain(C.listFor(view, live, null, []).n), [84, 99]); assert.equal(C.listFor(view, live, null, []).left.length, 2);
  const soft = C.listFor(view, live, null, [], { hardcore: false });
  assert.deepEqual(plain([soft.n, soft.left.map(a => a.n)]), [[85, 99], ["A"]]);
});
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
