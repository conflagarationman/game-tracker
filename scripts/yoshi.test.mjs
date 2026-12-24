// yoshi.js: Yoshi's Island on the second screen. The memory here is built by hand from the layout in
// the module; nothing comes from the game itself.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({ AbortController, setTimeout, clearTimeout });
for (const f of ["pick.js", "hunts.js", "live-games.js", "smrpg.js", "yoshi.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, Y = ctx.GTYoshi, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

const KEY = Object.fromEntries(Object.entries(Y.ROOMS).map(([k, [no]]) => [no, k])), itemsOf = (no) => plain(Y.listOf(Y.ROOMS[KEY[no]][1]));
// A level as the game has it in memory. The screens in use are numbered in order, as the game does; every room gets a floor.
// marks: what's taken, as [room's page, x, y]. out: loose objects, by type. clock: frames played. alive: objects about, by number. gone: objects that were about and aren't any more.
export function yoshiMemory(over = {}) {
  const m = new Uint8Array(0x24000), o = { mode: 0x0F, stage: 0, room: 0, page: 0, red: 0, flowers: 0, stars: 10, lives: 3, coins: 0, scores: {}, marks: [], alive: [], gone: [], out: [], clock: 0, pounded: [], at: [40, 100], exits: [], ...over };
  const w16 = (a, v) => { m[a] = v & 255; m[a + 1] = v >> 8 & 255; };
  m[0x118] = o.mode; w16(0x21A, o.stage); w16(0x218, Math.floor(o.stage / 12) * 2);
  for (const [st, v] of Object.entries(o.scores)) m[0x2B8 + Number(st)] = v;
  w16(0x379, o.lives); w16(0x37B, o.coins); w16(0x3B4, o.red); w16(0x3B6, o.stars * 10); w16(0x3B8, o.flowers); w16(0x3BE, o.page);
  const items = o.items || itemsOf(o.room), used = [...new Set([...items.map(p => [p.x, p.y]), o.at, ...o.more || []].map(([x, y]) => (y >> 4) * 16 + (x >> 4)))].sort((a, b) => a - b), id = (x, y) => used.indexOf((y >> 4) * 16 + (x >> 4));
  m.fill(0x80, 0x20CAA, 0x20CAA + 128); used.forEach((s, i) => { m[0x20CAA + s] = i; });
  const tile = (x, y, v) => w16(0x18000 + id(x, y) * 512 + ((y & 15) * 16 + (x & 15)) * 2, v);
  for (const s of used) for (let k = 0; k < 16; k++) tile((s & 15) * 16 + k, (s >> 4) * 16 + 15, 0x0101);
  for (const p of items) if (p.k === "r") tile(p.x, p.y, 0x6000); else if (p.k === "p" && !o.pounded.includes(p.i + "," + p.x)) tile(p.x, p.y, 0xA300);
  for (const [page, x, y] of o.marks) { const a = 0x3C0 + page * 128 + id(x, y) * 2; w16(a, m[a] | m[a + 1] << 8 | 0x8000 >> (x & 15)); }
  o.alive.forEach((n, k) => { m[0x20F00 + k * 4] = 0x10; m[0x214A0 + k * 4] = n; });
  o.out.forEach((type, k) => { const s = o.alive.length + k; m[0x20F00 + s * 4] = 0x10; m[0x214A0 + s * 4] = 0xFF; w16(0x21360 + s * 4, type); }); w16(0x3A9, o.clock);
  for (const n of [...o.alive, ...o.gone]) m[0x228CA + n] = 0xFF;
  for (const [screen, to, x, y] of o.exits) m.set([to, x, y, 0], 0x17E00 + screen * 4);
  const key = o.key ?? parseInt(KEY[o.room], 16); m[0x22600] = key & 255; m[0x22601] = key >> 8 & 255; m[0x22602] = key >> 16;
  w16(0x2008C, o.at[0] * 16); w16(0x20090, o.at[1] * 16);
  return m;
}
const answer = (m, ranges) => Object.fromEntries(ranges.map(([a, n]) => [a.toString(16), [...m.slice(a, a + n)].map(b => b.toString(16).padStart(2, "0")).join("")]));
let clock = 0;   // half a second of play goes by between looks, unless a test says otherwise
const once = (over, prev = null, drop = () => false) => { const r = Y.ranges(prev), a = answer(yoshiMemory({ clock: clock += 30, ...over }), r); for (const [at] of r) if (drop(at)) a[at.toString(16)] = null; return Y.decode(L.reader(r, a), prev); };
const look = (over, prev = null, times = 3) => { for (let k = 0; k < times; k++) prev = once(over, prev); return prev; };
const esc = (t) => String(t).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), html = (s, left = null) => Y.view(s, { esc, left }), text = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

await test("only the USA game he has: another revision, region or a hack is not it", () => {
  const st = (crc, game) => L.forStatus({ state: "PLAYING", game, crc });
  assert.equal(st("cf98ddaa", "x"), Y); assert.equal(st("deadbeef", "Super Mario World 2 - Yoshi's Island (USA)"), null);
  for (const n of ["Super Mario World 2 - Yoshi's Island (USA) (Rev 1)", "Super Mario World 2 - Yoshi's Island (USA) (Rev A)", "Super Mario World 2 - Yoshi's Island (U) (V1.1)", "Yoshi's Island"]) assert.equal(st("", n), Y, `newer RetroArch sends no checksum: ${n}`);
  for (const n of ["Super Mario World 2 - Yoshi's Island (Europe)", "Super Mario - Yoshi Island (Japan)", "Super Mario World 2 - Yoshi's Island (J) [!]", "Yoshi's Island Randomizer", "Super Mario Advance 3 - Yoshi's Island (USA)", "Super Mario World (USA)", "Super Mario World 2 - Yoshi's Island (USA) (Rev 2)", "Super Mario World 2 - Yoshi's Island (U) (V1.0)", "Super Mario World 2 - Yoshi's Island (USA) (Rev 1.2)", "Yoshi's Island DS (USA)", "Yoshi's New Island (USA)"]) assert.equal(st("", n), null, n);
  assert.equal(L.forStatus({ state: "PLAYING", game: "x", crc: "1b8a0625" }), ctx.GTSmrpg, "Mario RPG still finds its own");
});
await test("every level has its 20 red coins and 5 flowers on the map", () => {
  assert.equal(Object.keys(Y.ROOMS_OF).length, 54);
  const spare = { "32,true": 21, "54,false": 6 };   // 3-Extra has a red coin to spare, 5-7 a flower
  for (const [st, rooms] of Object.entries(Y.ROOMS_OF)) if (Number(st) !== 67) for (const red of [true, false])
    assert.equal(rooms.flatMap(itemsOf).filter(p => p.red === red).length, spare[`${st},${red}`] || (red ? 20 : 5), `level ${st}, ${red ? "red coins" : "flowers"}`);
});
await test("rooms: each has one number, belongs to one level, and keeps its items inside the map", () => {
  const nos = Object.values(Y.ROOMS).map(([no]) => no), used = Object.values(Y.ROOMS_OF).flat();
  assert.equal(new Set(nos).size, nos.length); assert.equal(new Set(used).size, used.length); assert.deepEqual([...used].sort((a, b) => a - b), [...nos].sort((a, b) => a - b));
  for (const [key, [no, list]] of Object.entries(Y.ROOMS)) { assert.match(key, /^[0-9a-f]{4,6}$/); assert.equal(list.length % 7, 0, `room ${no}`);
    for (const p of itemsOf(no)) assert.ok("rybiepfwhj".includes(p.k) && p.x < 256 && p.y < 128 && p.i < 256, `room ${no}: ${JSON.stringify(p)}`); }
});
await test("every look stays inside what the bridge allows, in every room", () => {
  for (const no of Object.values(Y.ROOMS_OF).flat()) { let s = null; const st = Number(Object.entries(Y.ROOMS_OF).find(([, r]) => r.includes(no))[0]);
    for (let k = 0; k < 4; k++) { const r = Y.ranges(s); assert.ok(r.length <= 24, `room ${no}: ${r.length} pieces`);
      for (const [a, n] of r) assert.ok(n >= 1 && n <= 2048 && (a + n <= 0x20000 || a >= 0x20000 && a + n <= 0x28000), `${a.toString(16)}:${n}`);
      s = once({ stage: st, room: no }, s); }
    assert.equal(s.room.no, no); assert.equal(s.room.got, s.room.blocks, `room ${no} never finished loading`); assert.ok(!/NaN|undefined|null/.test(html(s)), `room ${no}`); }
});
await test("the score is the game's: a star a point, a red coin a point, a flower ten", () => {
  const s = look({ stars: 25, red: 7, flowers: 3, scores: { 0: 88 } });
  assert.deepEqual([s.kind, s.stage, s.stars, s.red, s.flowers, s.score, s.best, s.lives], ["level", 0, 25, 7, 3, 62, 88, 3]);
  assert.equal(look({ stars: 30, red: 20, flowers: 5 }).score, 100); assert.match(text(html(look({ stars: 30, red: 20, flowers: 5 }))), /Perfect!/);
});
await test("what's left in the room follows the game's marks", () => {
  const items = itemsOf(0), coin = items.find(p => p.k === "r"), s = look();
  assert.equal(s.room.left.length, items.length); assert.deepEqual(plain(s.rooms[0]), { red: items.filter(p => p.red).length, flowers: items.filter(p => !p.red).length, been: true });
  const t = look({ red: 1, marks: [[0, coin.x, coin.y]] }, s);
  assert.equal(t.room.left.length, items.length - 1); assert.ok(!t.room.left.some(p => p.x === coin.x && p.y === coin.y));
  assert.equal(look({ red: 1, page: 1, marks: [[0, coin.x, coin.y]] }).room.left.length, items.length, "a mark on another room's page");
});
await test("a Fly Guy's coin: there while he's about, gone once he is", () => {
  const no = Object.values(Y.ROOMS_OF).flat().find(n => itemsOf(n).some(p => p.k === "y")), guy = itemsOf(no).find(p => p.k === "y"), st = Number(Object.entries(Y.ROOMS_OF).find(([, r]) => r.includes(no))[0]), o = { stage: st, room: no };
  const has = (over) => look({ ...o, ...over }).room.left.some(p => p.i === guy.i && p.x === guy.x);
  assert.deepEqual([has({}), has({ alive: [guy.i] }), has({ gone: [guy.i] }), has({ alive: [guy.i], marks: [[0, guy.x, guy.y]] })], [true, true, false, true]);
});
await test("a post keeps its coin until it's pounded all the way", () => {
  const no = Object.values(Y.ROOMS_OF).flat().find(n => itemsOf(n).some(p => p.k === "p")), post = itemsOf(no).find(p => p.k === "p"), st = Number(Object.entries(Y.ROOMS_OF).find(([, r]) => r.includes(no))[0]);
  const s = look({ stage: st, room: no }), has = (s) => s.room.left.some(p => p.k === "p" && p.x === post.x && p.y === post.y);
  assert.ok(has(s)); assert.ok(Y.ranges(s).length > 9, "its tile isn't looked at again"); assert.ok(!has(look({ stage: st, room: no, red: 1, pounded: [`${post.i},${post.x}`] }, s)));
});
await test("rooms he left keep their count, and the doors say what's behind them", () => {
  const first = itemsOf(0), coin = first.find(p => p.k === "r"), a = look({ red: 1, marks: [[0, coin.x, coin.y]], exits: [[(first[0].y >> 4) * 16 + (first[0].x >> 4), 58, 3, 4]] });
  assert.deepEqual(plain(a.room.exits.map(e => [e.to, e.game])), [[58, false]]);
  const mid = once({ mode: 0x0C, red: 1, room: 58, page: 1 }, a); assert.equal(mid.room.no, 0, "between rooms the old map stays"); assert.ok(!/NaN|undefined/.test(html(mid)), "Yoshi lost his place on it");
  const m = yoshiMemory({ red: 1, marks: [[0, coin.x, coin.y]] }), keep = m.slice(0x3C0, 0x3C0 + 128);
  let s = mid; for (let k = 0; k < 3; k++) { const n = yoshiMemory({ red: 1, room: 58, page: 1 }); n.set(keep, 0x3C0); const r = Y.ranges(s); s = Y.decode(L.reader(r, answer(n, r)), s); }
  assert.equal(s.room.no, 58); assert.equal(s.rooms[0].red, first.filter(p => p.red).length - 1); assert.equal(s.rooms[0].been, true);
});
await test("a coin that got away: said once it's sure, not while one is still falling", () => {
  const coin = itemsOf(0).find(p => p.k === "r"), at = { marks: [[0, coin.x, coin.y]] };
  const rooms = (s) => text(html(s)).match(/Elsewhere (\d+)/)[1], far = rooms(look({}));
  let s = look(at, look({}), 5); assert.equal(rooms(s), far, "a coin in the air counts as being in another room"); assert.equal(s.most, 100); assert.ok(!/most this time/.test(html(s)));
  s = look({ ...at, red: 1 }, s, 30); assert.equal(s.most, 100, "caught after all");
  s = look(at, look({}), 20); assert.equal(s.most, 99); assert.match(text(html(s)), /99 is the most this time/);
  assert.equal(once({ ...at, mode: 0x0C }, s).most, 99, "forgotten between rooms");
  assert.equal(look({ stage: 1, room: 1 }, s).most, 100, "carried into another level");
});
await test("not lost: a pause with the coin in the air, a coin that's still about, a flashing egg he carries along", () => {
  const coin = itemsOf(0).find(p => p.k === "r"), at = { marks: [[0, coin.x, coin.y]] }, start = look({});
  assert.equal(look({ ...at, clock: clock + 30 }, start, 200).most, 100, "the clock stood still");
  for (const type of [0x115, 0x8D, 0x22]) { const s = look({ ...at, out: [type] }, start, 200); assert.equal(s.most, 100, `object ${type.toString(16)}`); assert.equal(look(at, s, 20).most, 99, "and then it's gone"); }
  assert.equal(look({ ...at, out: [0xFA] }, start, 200).most, 99, "a flower doesn't explain a red coin");
  const flower = itemsOf(0).find(p => !p.red); assert.equal(look({ marks: [[0, flower.x, flower.y]] }, start, 20).most, 90);
  const s = look({ ...at, clock: 9000 }, look({ clock: 8990 }), 2); assert.equal(look({ ...at, clock: 5 }, s, 3).most, 100, "the clock started over");
});
await test("half an answer never costs him a coin or moves Yoshi", () => {
  const coin = itemsOf(0).find(p => p.k === "r"), at = { marks: [[0, coin.x, coin.y]], out: [0x115], at: [60, 100] }; let s = look(at, look({}), 5);
  for (const gone of [0x20F00, 0x21360, 0x2008C, 0x357, 0x22600]) { let t = s; for (let k = 0; k < 20; k++) t = once(at, t, (a) => a === gone); assert.equal(t.most, 100, `without ${gone.toString(16)}`); assert.deepEqual([t.x, t.y], [60, 100]); assert.ok(!/most this time|NaN/.test(html(t))); }
  assert.equal(look({ stage: 11, key: 0x123456, items: [] }, null, 20).most, null, "practice"); assert.ok(!/most this time/.test(html(look({ stage: 11, key: 0x123456, items: [] }, null, 20))));
});
await test("Elsewhere is what the other rooms really have, spares and all", () => {
  const rooms = plain(Y.ROOMS_OF[54]), room = rooms[0], here = itemsOf(room), rest = rooms.slice(1).flatMap(itemsOf), s = look({ stage: 54, room });
  assert.deepEqual(plain(s.away), { red: rest.filter(p => p.red).length, flowers: rest.filter(p => !p.red).length }); assert.equal(here.filter(p => !p.red).length + s.away.flowers, 6);
  assert.equal(look({ stage: 54, room, flowers: 5 }).away.flowers, 0, "a spare one isn't worth a detour");
});
await test("6-8: only the door he takes counts, and a coin lost behind it does too", () => {
  const door = [198, 216, 217], o = { stage: 67, room: 198 }, coin = itemsOf(198).find(p => p.k === "r") || itemsOf(198).find(p => p.red), s = look(o);
  assert.equal(s.most, 100); assert.deepEqual(plain(s.door), door); assert.equal(look({ stage: 67, room: 52 }).most, 100, "before any door");
  const g = coin.k === "p" ? { pounded: [`${coin.i},${coin.x}`] } : { gone: [coin.i], marks: [[0, coin.x, coin.y]] };
  assert.equal(look({ ...o, ...g }, s, 20).most, 99);
  for (const first of [184, 198, 205, 211]) { const d = plain(look({ stage: 67, room: first }).door), rooms = [52, 151, 107, 221, ...d].flatMap(itemsOf); assert.deepEqual([rooms.filter(p => p.red).length, rooms.filter(p => !p.red).length], [20, 5], `the door to room ${first}`); }
});
await test("a look that came back without the ways out asks for them again", () => {
  const o = { exits: [[(itemsOf(0)[0].y >> 4) * 16 + (itemsOf(0)[0].x >> 4), 58, 3, 4]] }, dark = (a) => a === 0x17E00;
  let s = once(o); s = once(o, s, dark); s = once(o, s, dark); assert.equal(s.room.got, s.room.blocks); assert.ok(s.room.d && !/NaN|undefined/.test(html(s)));
  s = once(o, s); assert.deepEqual(plain(s.room.exits.map(e => e.to)), [58]); assert.ok(!Y.ranges(s).some(([a]) => a === 0x17E00), "and not once it has them");
});
await test("losing a life or starting over is a new go", () => {
  const coins = itemsOf(0).filter(p => p.k === "r").slice(0, 3), s = look({ red: 3, marks: coins.map(p => [0, p.x, p.y]) });
  const t = look({}, s); assert.equal(t.room.left.length, itemsOf(0).length); assert.equal(t.most, 100);
});
await test("the island: each level's best, what's closest to 100, and nothing asked twice a second", () => {
  const s = look({ mode: 0x22, stage: 13, scores: { 12: 100, 13: 88, 14: 97, 20: 40 } });
  assert.deepEqual([s.kind, s.world, !!s.quick], ["map", 1, false]);
  assert.match(text(html(look({ mode: 0x22, stage: 13, scores: { 12: 100, 13: 88, 20: 95 } }))), /Closest to 100 2-Extra/); assert.match(text(html(s, [{ n: "Bigger Scare", d: "100 points in the fort" }])), /2-4 Bigger Scare/);
  assert.match(text(html(s)), /World 2 Best scores 1 2 88 3 97 4 – .*Extra 40 Closest to 100 2-3, What’s Gusty Taste Like\?: 3 to go/);
});
await test("goals: only what's still locked, and the level's own ones where he is", () => {
  const left = [{ n: "One Cat's Worth" }, { n: "Egg Savior", d: "Beat it <without> eggs" }, { n: "Slimeball" }], names = (o, l) => plain(Y.goals(look(o), l).map(g => [g.a, g.at, g.of]));
  assert.deepEqual(names({ lives: 5 }, left), [["One Cat's Worth", 5, 9]]);
  assert.deepEqual(names({ stage: 7, room: 7, red: 4, lives: 12 }, left), [["Slimeball", 14, 100], ["One Cat's Worth", 9, 9]]);
  const h = html(look(), left); assert.match(text(h), /Goal here Egg Savior/); assert.ok(!h.includes("<without>"), "a goal's words reach the page as code");
  assert.ok(!/Goal here/.test(html(look({ stage: 1, room: 1 }), left)));
});
await test("title screen, half an answer and rooms it doesn't know", () => {
  for (const mode of [0, 1, 5, 0x40, 0xFF]) assert.equal(once({ mode }), null, `mode ${mode}`);
  assert.equal(once({}, null, (a) => a < 0x200), null, "no mode, no guess");
  const far = once({ red: 4 }, null, (a) => a >= 0x20000); assert.deepEqual([far.kind, far.score, far.room], ["level", 14, null], "cartridge memory out of reach: the score still shows"); assert.ok(!/NaN|undefined/.test(html(far)));
  const odd = look({ key: 0x123456, items: [] }); assert.equal(odd.room.no, null); assert.match(html(odd), /isn’t in the list/);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
