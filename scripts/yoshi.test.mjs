// yoshi.js: Yoshi's Island on the second screen. The memory here is built by hand from the layout in
// the module; nothing comes from the game itself.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({ AbortController, setTimeout, clearTimeout });
for (const f of ["pick.js", "hunts.js", "live-games.js", "smrpg-mini.js", "smrpg.js", "yoshi.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, Y = ctx.GTYoshi, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

const KEY = Object.fromEntries(Object.entries(Y.ROOMS).map(([k, [no]]) => [no, k])), itemsOf = (no) => plain(Y.listOf(Y.ROOMS[KEY[no]][1]));
// A level as the game has it in memory. Screens with something to pick up have the numbers the game gives them, the rest what's free; every room gets a floor.
// marks: what's taken, as [room, x, y]. out: loose objects, by type. clock: frames played. alive: objects about, by number. gone: objects that were about and aren't any more.
export function yoshiMemory(over = {}) {
  const m = new Uint8Array(0x24000), o = { mode: 0x0F, stage: 0, room: 0, red: 0, flowers: 0, stars: 10, lives: 3, coins: 0, scores: {}, marks: [], alive: [], gone: [], out: [], clock: 0, pounded: [], at: [40, 100], exits: [], ...over };
  const w16 = (a, v) => { m[a] = v & 255; m[a + 1] = v >> 8 & 255; };
  m[0x118] = o.mode; w16(0x21A, o.stage); w16(0x218, Math.floor(o.stage / 12) * 2);
  for (const [st, v] of Object.entries(o.scores)) m[0x2B8 + Number(st)] = v;
  w16(0x379, o.lives); w16(0x37B, o.coins); w16(0x3B4, o.red); w16(0x3B6, o.stars * 10); w16(0x3B8, o.flowers);
  const items = o.items || itemsOf(o.room), used = [...new Set([...items.map(p => [p.x, p.y]), o.at, ...o.more || []].map(([x, y]) => (y >> 4) * 16 + (x >> 4)))].sort((a, b) => a - b), ids = new Map(), at = (x, y) => (y >> 4) * 16 + (x >> 4), id = (x, y) => ids.get(at(x, y)), known = (no, x, y) => Y.BY_NO[no].find(p => p.x === x && p.y === y);
  if (!o.items) for (const p of Y.BY_NO[o.room]) ids.set(at(p.x, p.y), p.id); for (const s of used) if (!ids.has(s)) { let n = 0; while ([...ids.values()].includes(n)) n++; ids.set(s, n); }
  m.fill(0x80, 0x20CAA, 0x20CAA + 128); for (const s of used) m[0x20CAA + s] = ids.get(s) | (o.bit && ids.get(s) ? 0x80 : 0);
  const tile = (x, y, v) => w16(0x18000 + id(x, y) * 512 + ((y & 15) * 16 + (x & 15)) * 2, v);
  for (const s of used) for (let k = 0; k < 16; k++) tile((s & 15) * 16 + k, (s >> 4) * 16 + 15, 0x0101);
  for (const p of items) if (p.k === "r") tile(p.x, p.y, 0x6000); else if (p.k === "p" && !o.pounded.includes(p.i + "," + p.x)) tile(p.x, p.y, 0xA300);
  for (const [no, x, y] of o.marks) { const p = known(no, x, y), a = 0x3C0 + p.page * 128 + p.id * 2; w16(a, m[a] | m[a + 1] << 8 | 0x8000 >> (x & 15)); }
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
  assert.equal(new Set(nos).size, nos.length); assert.equal(new Set(used).size, used.length); assert.deepEqual([...used].sort((a, b) => a - b), nos.filter(no => no !== 54 && no !== 55).sort((a, b) => a - b), "54 and 55 are shared by five levels");
  for (const [key, [no, list, marks = "0"]] of Object.entries(Y.ROOMS)) { assert.match(key, /^[0-9a-f]{4,6}$/); assert.equal(list.length % 7, 0, `room ${no}`); assert.equal(marks.length, 1 + list.length / 7, `room ${no}'s marks`); assert.ok(Y.BY_NO[no].every(p => p.page >= 0 && p.page < 4 && p.id >= 0 && p.id < 64));
    for (const p of itemsOf(no)) assert.ok("rybieqpfwhj".includes(p.k) && p.x < 256 && p.y < 128 && p.i < 256, `room ${no}: ${JSON.stringify(p)}`); }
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
  assert.equal(s.room.left.length, items.length); assert.deepEqual(plain(s.rooms[0]), { red: items.filter(p => p.red).length, flowers: items.filter(p => !p.red).length });
  const t = look({ red: 1, marks: [[0, coin.x, coin.y]] }, s);
  assert.equal(t.room.left.length, items.length - 1); assert.ok(!t.room.left.some(p => p.x === coin.x && p.y === coin.y));
  const far = itemsOf(58).find(p => p.k === "r"), u = look({ red: 1, marks: [[58, far.x, far.y]] }); assert.equal(u.room.left.length, items.length, "a mark of another room"); assert.equal(u.rooms[58].red, itemsOf(58).filter(p => p.red).length - 1);
});
await test("a Fly Guy's coin: there while he's about, gone once he is", () => {
  const no = Object.values(Y.ROOMS_OF).flat().find(n => itemsOf(n).some(p => p.k === "y")), guy = itemsOf(no).find(p => p.k === "y"), st = Number(Object.entries(Y.ROOMS_OF).find(([, r]) => r.includes(no))[0]), o = { stage: st, room: no };
  const has = (over) => look({ ...o, ...over }).room.left.some(p => p.i === guy.i && p.x === guy.x);
  assert.deepEqual([has({}), has({ alive: [guy.i] }), has({ gone: [guy.i] }), has({ alive: [guy.i], marks: [[no, guy.x, guy.y]] })], [true, true, false, true]);
});
await test("a post keeps its coin until it's pounded all the way", () => {
  const no = Object.values(Y.ROOMS_OF).flat().find(n => itemsOf(n).some(p => p.k === "p")), post = itemsOf(no).find(p => p.k === "p"), st = Number(Object.entries(Y.ROOMS_OF).find(([, r]) => r.includes(no))[0]);
  const s = look({ stage: st, room: no }), has = (s) => s.room.left.some(p => p.k === "p" && p.x === post.x && p.y === post.y);
  assert.ok(has(s)); assert.ok(Y.ranges(s).length > 9, "its tile isn't looked at again"); assert.ok(!has(look({ stage: st, room: no, red: 1, pounded: [`${post.i},${post.x}`] }, s)));
});
await test("rooms he left keep their count, and the doors say what's behind them", () => {
  const first = itemsOf(0), coin = first.find(p => p.k === "r"), a = look({ red: 1, marks: [[0, coin.x, coin.y]], exits: [[(first[0].y >> 4) * 16 + (first[0].x >> 4), 58, 3, 4]] });
  assert.deepEqual(plain(a.room.exits.map(e => [e.to, e.game])), [[58, false]]);
  const mid = once({ mode: 0x0C, red: 1, room: 58 }, a); assert.equal(mid.room.no, 0, "between rooms the old map stays"); assert.ok(!/NaN|undefined/.test(html(mid)), "Yoshi lost his place on it");
  const s = look({ red: 1, room: 58, marks: [[0, coin.x, coin.y]] }, mid);
  assert.equal(s.room.no, 58); assert.equal(s.rooms[0].red, first.filter(p => p.red).length - 1);
});
await test("a coin that got away: said once it's sure, not while one is still falling", () => {
  const coin = itemsOf(0).find(p => p.k === "r"), at = { marks: [[0, coin.x, coin.y]] };
  const rooms = (s) => text(html(s)).match(/Elsewhere (\d+)/)[1], far = rooms(look({}));
  let s = look(at, look({}), 5); assert.equal(rooms(s), far, "a coin in the air counts as being in another room"); assert.equal(s.most, 100); assert.ok(!/at most this time/.test(html(s)));
  s = look({ ...at, red: 1 }, s, 30); assert.equal(s.most, 100, "caught after all");
  s = look(at, look({}), 20); assert.equal(s.most, 99); assert.match(text(html(s)), /99 at most this time/);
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
  for (const gone of [0x20F00, 0x21360, 0x2008C, 0x357, 0x22600]) { let t = s; for (let k = 0; k < (gone === 0x357 ? 10 : 20); k++) t = once(at, t, (a) => a === gone); assert.equal(t.most, 100, `without ${gone.toString(16)}`); assert.deepEqual([t.x, t.y], [60, 100]); assert.ok(!/at most this time|NaN/.test(html(t))); }
  assert.equal(look({ stage: 11, key: 0x123456, items: [] }, null, 20).most, null, "practice"); assert.ok(!/at most this time/.test(html(look({ stage: 11, key: 0x123456, items: [] }, null, 20))));
});
await test("Elsewhere is what the other rooms really have, spares and all", () => {
  const rooms = plain(Y.ROOMS_OF[54]), room = rooms[0], here = itemsOf(room), rest = rooms.slice(1).flatMap(itemsOf), s = look({ stage: 54, room });
  assert.deepEqual(plain(s.away), { red: rest.filter(p => p.red).length, flowers: rest.filter(p => !p.red).length }); assert.equal(here.filter(p => !p.red).length + s.away.flowers, 6);
  assert.equal(look({ stage: 54, room, flowers: 5 }).away.flowers, 0, "a spare one isn't worth a detour");
});
await test("6-8: only the door he takes counts, and a coin lost behind it does too", () => {
  const door = [198, 216, 217], o = { stage: 67, room: 198 }, coin = itemsOf(198).find(p => p.k === "r") || itemsOf(198).find(p => p.red), s = look(o);
  assert.equal(s.most, 100); assert.deepEqual(plain(s.door), door); assert.equal(look({ stage: 67, room: 52 }).most, 100, "before any door");
  const g = coin.k === "p" ? { pounded: [`${coin.i},${coin.x}`] } : { gone: [coin.i], marks: [[198, coin.x, coin.y]] };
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
  for (const mode of [0, 1, 5, 0x0A, 0xFF]) assert.equal(once({ mode }), null, `mode ${mode}`);
  assert.equal(once({}, null, (a) => a < 0x200), null, "no mode, no guess");
  const far = once({ red: 4 }, null, (a) => a >= 0x20000); assert.deepEqual([far.kind, far.score, far.room], ["level", 14, null], "cartridge memory out of reach: the score still shows"); assert.ok(!/NaN|undefined/.test(html(far)));
  const odd = look({ key: 0x123456, items: [] }); assert.equal(odd.room.no, null); assert.match(html(odd), /isn’t in the list/);
});

// Found by playing the whole game on a computer and replaying it to the page, 2026-12-24.
await test("the victory scene counts his coins down to nothing: the score stays up, and so does the way out", () => {
  const s = look({ stars: 30, red: 12, flowers: 4 });
  for (const mode of [0x10, 0x1F, 0x1E, 0x31]) for (const red of [12, 3, 0, 65535]) { const t = once({ mode, stars: 0, red, flowers: 0 }, s); assert.deepEqual([t && t.kind, t.score, t.red], ["level", 82, 12], `${mode.toString(16)} ${red}`); }
  assert.equal(once({ mode: 0x10, red: 65535 }).kind, "map", "opened just then");
});
await test("game over, a story scene, the ending and the credits keep the island up", () => {
  const scores = { 0: 88, 3: 100 }, s = look({ mode: 0x22, scores });
  assert.match(text(html(once({ mode: 0x40, scores }, s))), /World 1 Game over 1 88/);
  for (const mode of [0x08, 0x0A]) assert.match(text(html(once({ mode }, s))), /World 1 Best scores 1 88/, "a story scene after a world");
  let t = s; for (const mode of [0x16, 0x18, 0x1B, 0x1D]) { t = once({ mode, stage: 67 }, t); assert.match(text(html(t)), /World 1 The end 1 88/, "the credits wipe the scores"); }
});
await test("a game against a Bandit, a middle ring or a page opened halfway: the other rooms are still told right", () => {
  const got = itemsOf(0).filter(p => p.k === "r").slice(0, 2), at = { room: 58, red: 2, marks: got.map(p => [0, p.x, p.y]) }, want = itemsOf(0).filter(p => p.red).length - 2;
  const s = look(at), back = look(at, once({ ...at, mode: 0x2E }, s)); assert.deepEqual([s.away.red, back.away.red, back.most], [want, want, 100]);
  const lost = look({ ...at, red: 1 }, null, 20); assert.equal(lost.most, 99); assert.equal(once({ ...at, red: 1 }, once({ ...at, mode: 0x30, red: 1 }, lost)).most, 99, "forgotten over a game");
});
await test("6-8 opened behind a door: the marks tell which", () => {
  const p = itemsOf(205).find(p => p.k === "r"); assert.deepEqual(plain(look({ stage: 67, room: 151, red: 1, marks: [[205, p.x, p.y]] }).door), [205, 214]);
});
await test("the old room stays up until the new one is here whole, and it's read while it fades in", () => {
  const a = look({}), next = { room: 58, mode: 0x0D }; let s = once(next, a); assert.equal(s.room.no, 0); assert.ok(s.room.d);
  s = once(next, s); assert.equal(s.room.no, 58); assert.ok(s.room.d, "no ground");
  let t = a; const dark = (x) => x >= 0x18000 && x < 0x20000; for (let k = 0; k < 12; k++) t = once({ room: 58 }, t, dark); assert.equal(t.room.no, 58, "it never comes: show what there is"); assert.ok(!/NaN|undefined/.test(html(t)));
});
await test("a lost coin stays lost while another one is in the air or counted a look early", () => {
  const [a, b, c] = itemsOf(0).filter(p => p.k === "r"), m = [[0, a.x, a.y]], both = [...m, [0, b.x, b.y]], lost = look({ marks: m }, look({}), 20); assert.equal(lost.most, 99);
  assert.equal(look({ marks: both, out: [0x115] }, lost, 5).most, 99, "in the air"); assert.equal(once({ marks: m, red: 1 }, lost).most, 99, "counted before its mark");
  assert.equal(look({ marks: m, red: 1 }, lost, 5).most, 100, "it was that one after all");
  let two = look({ marks: both }, look({}), 20); assert.equal(two.most, 98); two = once({ marks: both, red: 1 }, once({ marks: both, red: 1 }, two));
  two = once({ marks: both, red: 2 }, two); assert.equal(two.most, 98, "one look clears nothing");   // the third coin, counted before its mark
  assert.equal(look({ marks: [...both, [0, c.x, c.y]], red: 2 }, two, 5).most, 99, "one of the two turned up");
});
await test("a lost answer about where he is keeps the page up, but not for good", () => {
  const s = look({ red: 3 }); let t = s; for (let k = 0; k < 8; k++) { t = once({ red: 3 }, t, (a) => a < 0x300); assert.ok(t && t.room, `look ${k}`); }
  assert.equal(once({ red: 3 }, t).held, 0); for (let k = 0; k < 8; k++) t = once({}, t, (a) => a < 0x300); assert.equal(t, null);
  t = s; for (let k = 0; k < 20; k++) t = once({ red: 3 }, t, (a) => a === 0x357); assert.equal(t, null, "the counters never come back");
});
await test("tips for bonus items and egg blocks; the pipe rooms five levels share; over the top of a room", () => {
  const near = (st, no, k) => { const p = itemsOf(no).find(p => p.k === k); return text(html(look({ stage: st, room: no, at: [p.x, p.y] }))); };
  assert.match(near(53 - 2, 39, "j"), /Nearest flower It drops once every enemy on screen is beaten/); assert.match(near(44, 35, "q"), /flashing egg block: hit it, then throw/);
  for (const no of [54, 55]) { const s = look({ stage: 0, room: no, items: [] }); assert.equal(s.room.no, no); assert.ok(!/isn’t in the list/.test(html(s))); }
  assert.deepEqual(plain(look({ exits: [[(itemsOf(0)[0].y >> 4) * 16 + (itemsOf(0)[0].x >> 4), 54, 7, 0]] }).room.exits.map(e => e.to)), [54]);
  const m = yoshiMemory({ clock: 1 }); m[0x20090] = 0xE0; m[0x20091] = 0xFF; const r = Y.ranges(null), s = Y.decode(L.reader(r, answer(m, r)), look({})); assert.equal(s.y, -2);
  const small = html(s).match(/class="yi-all" viewBox="(\S+) (\S+) (\S+) (\S+)".*?<circle class="me" cx="(\S+)" cy="(\S+)"/); assert.ok(small, "no small map here"); const [x, y, w, h, cx, cy] = small.slice(1).map(Number); assert.ok(cx >= x && cx <= x + w && cy >= y && cy <= y + h, `on the small map: ${cx} ${cy}`);
});
await test("marks: the address and bit the game itself set when each of these was picked up", () => {
  // Room, tile, address, bit: seen in the running game, not worked out from the module's own table.
  for (const [no, x, y, at, bit] of [[42, 106, 8, 0x3C0, 0x20], [3, 155, 68, 0x3D4, 0x10], [8, 101, 113, 0x3CA, 0x400], [9, 67, 74, 0x3D0, 0x1000], [19, 172, 51, 0x3DE, 0x8], [26, 48, 120, 0x3C8, 0x8000], [41, 91, 76, 0x3F8, 0x10], [45, 70, 119, 0x3CC, 0x200], [49, 53, 65, 0x3D0, 0x400], [53, 237, 117, 0x3DA, 0x4], [62, 143, 93, 0x458, 0x1], [69, 101, 123, 0x454, 0x400], [124, 35, 108, 0x4EC, 0x1000], [141, 109, 58, 0x454, 0x4], [144, 38, 124, 0x4C6, 0x200], [190, 37, 64, 0x54E, 0x400], [198, 79, 122, 0x4D8, 0x1]]) { const p = Y.BY_NO[no].find(p => p.x === x && p.y === y); assert.deepEqual([0x3C0 + p.page * 128 + p.id * 2, 0x8000 >> (p.x & 15)], [at, bit], `room ${no}`); }
});
await test("6-8 opened where two doors share a mark: no guess, and nothing called lost", () => {
  const p = itemsOf(211).find(p => itemsOf(216).some(q => { const a = Y.BY_NO[211].find(z => z.i === p.i), b = Y.BY_NO[216].find(z => z.i === q.i); return a.page === b.page && a.id === b.id && (a.x & 15) === (b.x & 15); }));
  const s = look({ stage: 67, room: 151, red: 0, marks: [[211, p.x, p.y]] }, null, 30); assert.equal(s.door, undefined); assert.equal(s.most, 100);
  assert.equal(s.away, null); assert.match(text(html(s)), /Here/); assert.ok(!/Elsewhere|NaN|null/.test(text(html(s))), "a guess at what's behind the door");
});
await test("without an art pack the page is the one it always was; with one, both maps are painted and the rest stays", async () => {
  const s = look({ red: 3 }), before = html(s); assert.match(before, /<svg class="yi-near"/); assert.match(before, /<svg class="yi-all"/);
  vm.runInContext(await readFile(new URL("../yoshi-stage.js", import.meta.url), "utf8"), ctx); const real = ctx.GTYoshiStage;
  try {
    assert.equal(html(s), before, "the stage alone changes nothing"); assert.deepEqual(Object.keys(plain(real.SIZE)).filter(k => !Y.pack.test(k)), []); assert.deepEqual(plain(Y.whole()), plain(real.SIZE));
    ctx.GTYoshiStage = { ...real, on: (no) => no === s.room.no }; const cut = (h) => h.replace(/<(svg|canvas) class="yi-(near|all)".*?<\/\1>/g, "[$2]"), after = html(s);
    assert.match(after, /<canvas class="yi-near" role="img" aria-label="Map of the room around Yoshi">/); assert.match(after, /<canvas class="yi-all"/); assert.ok(!/<svg class="yi-(near|all)"/.test(after)); assert.equal(cut(after), cut(before), "counters, doors and arrows are the same");
    ctx.GTYoshiStage = { ...real, on: () => false }; assert.equal(html(s), before, "a room the pack leaves out keeps our drawing");
  } finally { delete ctx.GTYoshiStage; }
});
await test("a tile out of a pack: four pictures, turned over and coloured the way its list says", async () => {
  vm.runInContext(await readFile(new URL("../yoshi-stage.js", import.meta.url), "utf8"), ctx); const { pixels } = ctx.GTYoshiStage; delete ctx.GTYoshiStage;
  const N = 127 * 64, pack = { pix: [new Uint8Array(512 * 512), new Uint8Array(512 * 512)], set: new Uint8Array(512 * 512), def: new Uint8Array(512 * 128), room: new Uint8Array(768), pal: new Uint32Array(128 * 256) }, no = 9, tile = 0x0203;
  pack.room[no] = 1; pack.room[256 + no] = 2;   // the second set, the third colours
  pack.pix[0][5 * 8] = 3 * 17; pack.pix[1][64 * 8 * 8 + 7] = 4 * 17;   // picture 5: its top left pixel; picture 4096 + 64: its top right one
  pack.set[2048 + 1] = 5; pack.set[2048 + 2] = 64; pack.set[2048 + 1024 + 2] = 16;
  pack.def[4] = 0x50; const at = (0x50 >> 3) + 3, put = (k, w) => { pack.def[512 + k * 2 * N + at] = w & 255; pack.def[512 + (k * 2 + 1) * N + at] = w >> 8; };   // page 2 starts 80 bytes in
  put(0, 1); put(1, 1 | 0x4000 | 5 << 10); put(2, 2 | 0x8000); put(3, 7); pack.pal[2 * 128 + 3] = 111; pack.pal[2 * 128 + 5 * 16 + 3] = 222; pack.pal[2 * 128 + 4] = 333;
  const tiles = new Uint8Array(2048), cell = 512 + (2 * 16 + 1) * 2; tiles[cell] = tile & 255; tiles[cell + 1] = tile >> 8; tiles[cell + 2] = 9; tiles[cell + 3] = 0xF0;   // its neighbour is no tile the game has
  const out = pixels(pack, { no, tiles }, 1, new Uint32Array(65536)), found = {}; out.forEach((v, i) => { if (v) found[`${i % 256},${i >> 8}`] = v; });
  assert.deepEqual(found, { "16,32": 111, "31,32": 222, "23,47": 333 });
});

await test("a screen's number can carry a mark: its ground is drawn and its posts are read all the same", () => {
  const no = Number(Object.keys(Y.BY_NO).find(n => Y.BY_NO[n].some(p => p.k === "p" && p.id))), st = Number(Object.keys(Y.ROOMS_OF).find(k => Y.ROOMS_OF[k].includes(no))), p = itemsOf(no).find(p => p.k === "p"), o = { stage: st, room: no };
  const a = look(o), b = look({ ...o, bit: true }); assert.ok(b.room.ids.some(v => v > 128)); assert.equal(b.room.d, a.room.d); assert.deepEqual(plain(b.room.left), plain(a.room.left));
  assert.equal(look({ ...o, bit: true, pounded: [`${p.i},${p.x}`] }).room.left.length, a.room.left.length - 1);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
