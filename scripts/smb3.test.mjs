// smb3.js: Super Mario Bros. 3 on the second screen. The memory here is built by hand from the layout in
// the module; the levels in it are made up, nothing comes from the game itself.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({ AbortController, setTimeout, clearTimeout });
for (const f of ["pick.js", "hunts.js", "live-games.js", "smrpg-mini.js", "smrpg.js", "yoshi.js", "smb3.js", "smb3-stage.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, S = ctx.GTSmb3, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message.slice(0, 600)}`); } };

const MAPTILE = { A: 0x67, B: 0x67, C: 0x67, h: 0x50, s: 0xE8, w: 0x5F, d: 0x68, p: 0x69, t: 0xE6, k: 0xC9, b: 0xCC, "-": 0x51, "|": 0x52, T: 0x0C };
// The game's memory. ts: 0 on the world map, 7 in a house, 15 to 17 in a card game, else a level. done: spots cleared, as "column,row".
// tiles: what's in the level, as [x, y, tile]; solid ground is laid along the bottom. objs: what's about on the world map, as [id, column, row, item].
export function smb3Memory(over = {}) {
  const m = new Uint8Array(0x8000), o = { ts: 0, world: 0, player: 0, at: [2, 2], spot: [4, 0], coins: 0, score: 0, got: 0, need: 0, time: 300, wide: 7, up: false, him: [2, 23], suit: 0, tiles: [], objs: [], bag: [], done: [], cards: [], pswitch: 0, bonus: 0, box: 0, ship: 0, white: 0, next: 8000, layout: 1, blank: false, ...over }, me = o.player;
  m[0x70A] = o.ts; m[0x727] = o.world; m[0x726] = me; m[0x736 + me] = 4; m[0x442] = o.bonus; m[0x3EB] = o.box; m[0x567] = o.pswitch; m[0xED] = o.suit;
  m.set([o.score >> 16, o.score >> 8 & 255, o.score & 255], 0x715); m.set([o.next >> 16, o.next >> 8 & 255, o.next & 255], 0x7968); m.set(String(o.time).padStart(3, "0").split("").map(Number), 0x5EE);
  m[0x7965] = o.need ? 1 : 0; m[0x7966] = o.need; m[0x7967] = o.got; m[0x7971] = o.white; m[0x7972] = o.ship; m[0x7DA2 + me * 0x23] = o.coins; m.set(o.bag, 0x7D80 + me * 0x23); m.set(o.cards, 0x7E82);
  o.objs.forEach(([id, c, r, item = 0], i) => { m[0x7F15 + i] = id; m[0x7F07 + i] = c >> 4; m[0x7EF9 + i] = (c & 15) * 16; m[0x7EEB + i] = (r + 2) * 16; if (i < 13) m[0x7956 + i] = item; });
  m.set([0x0E, 0x40, 0xC0, 0xC0, 0x26, 0x51, 0xA2, 0xE2], 0x7E94); m[0x7EB9] = o.layout;
  m.set([0x08, 0x3C, 0x00, 0x01, 0x02, 0x03], 0x719); m.set([0x21, 0x0F, 0x30, 0x31, 0x21, 0x0F, 0x36, 0x27, 0x21, 0x0F, 0x36, 0x16, 0x21, 0x0F, 0x30, 0x29, 0x21, 0x16, 0x36, 0x0F, 0x21, 0x0F, 0x30, 0x16, 0x21, 0x0F, 0x30, 0x2A, 0x21, 0x0F, 0x36, 0x27], 0x7DDE); m.fill(0xF8, 0x200, 0x300);   // pictures and colours in use, nothing standing about
  m[0x1C] = o.off ? 0 : 1; m[0x100] = o.show ?? 0xC0;
  if (o.blank) return m;
  if (!o.ts) {
    const put = (c, r, v) => { m[0x6000 + (c >> 4) * 0x1B0 + 0x110 + r * 16 + (c & 15)] = v; };
    for (let r = 0; r < 9; r++) for (let c = 0; c < 64; c++) put(c, r, r % 2 ? 0x42 : 0x45);
    for (const p of S.SPOTS[o.world] || []) put(p.c, p.r, o.done.includes(p.c + "," + p.r) ? (/[-|]/.test(p.l) ? 0x45 : 0x60) : MAPTILE[p.l] || Number(p.l) + 2);
    m[0x75 + me] = (o.at[1] + 2) * 16; m[0x77 + me] = o.at[0] >> 4; m[0x79 + me] = (o.at[0] & 15) * 16; return m;
  }
  m[0x7976 + me] = (o.spot[1] + 2) * 16; m[0x7978 + me] = o.spot[0] >> 4; m[0x797A + me] = (o.spot[0] & 15) * 16;
  m[0x22] = o.wide; m[0x3EF] = o.up ? 1 : 0; m[0x75] = o.him[0] >> 4; m[0x90] = (o.him[0] & 15) * 16; m[0x87] = o.him[1] >> 4; m[0xA2] = (o.him[1] & 15) * 16;
  const cam = Math.max(0, Math.min((o.up ? (o.wide + 1) * 240 : 431) - 192, o.him[1] * 16 - 96)); m[0x13] = Math.floor(cam / 240); m[0xFC] = cam % 240; const left = Math.max(0, o.him[0] * 16 - 120); if (!o.up) { m[0x12] = left >> 8; m[0xFD] = left & 255; }   // the game's own camera, on him
  const W = o.up ? 16 : (o.wide + 1) * 16, H = o.up ? (o.wide + 1) * 15 : 27, put = (x, y, v) => { m[0x6000 + (o.up ? y * 16 + x : (x >> 4) * 0x1B0 + y * 16 + (x & 15))] = v; };
  for (let x = 0; x < W; x++) put(x, H - 1, 0xFF); for (const [x, y, v] of o.tiles) put(x, y, v);
  return m;
}
const answer = (m, ranges) => Object.fromEntries(ranges.map(([a, n]) => [a.toString(16), [...m.slice(a, a + n)].map(b => b.toString(16).padStart(2, "0")).join("")]));
const once = (over, prev = null, drop = () => false) => { const r = S.ranges(prev), a = answer(smb3Memory(over), r); for (const [at] of r) if (drop(at)) a[at.toString(16)] = null; return S.decode(L.reader(r, a), prev); };
const look = (over, prev = null, times = 10) => { for (let k = 0; k < times; k++) prev = once(over, prev); return prev; };
const esc = (t) => String(t).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), html = (s, left = null) => S.view(s, { esc, left }), text = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const HB = [3, 10, 6, 9];   // a Hammer Bro with a Starman

await test("only the USA game he has: another region, a hack or another Mario is not it", () => {
  const st = (crc, game) => L.forStatus({ state: "PLAYING", game, crc });
  for (const crc of ["0b742b33", "2e6301ed"]) assert.equal(st(crc, "x"), S);
  assert.equal(st("deadbeef", "Super Mario Bros. 3 (USA)"), null);
  for (const n of ["Super Mario Bros. 3 (USA) (Rev 1)", "Super Mario Bros. 3 (USA)", "Super Mario Bros 3 (U) (PRG1) [!]", "Super Mario Bros. 3"]) assert.equal(st("", n), S, n);
  for (const n of ["Super Mario Bros. 3 (Europe)", "Super Mario Bros. 3 (Japan)", "Super Mario Bros. 3 (J) [!]", "Super Mario Bros. 3 (E)", "Super Mario Advance 4 - Super Mario Bros. 3 (USA)", "Super Mario All-Stars (USA)", "Super Mario Bros. 2 (USA)", "Super Mario Bros. 3Mix", "smb30", "smb31 test", "Super Mario Bros. 3 Randomizer", "Super Mario Bros. (USA)"]) assert.equal(st("", n), null, n);
  assert.equal(st("1b8a0625", "x"), ctx.GTSmrpg); assert.equal(st("cf98ddaa", "x"), ctx.GTYoshi);
});
await test("the eight world maps: every level once, nothing on top of anything else", () => {
  const n = [6, 5, 9, 6, 9, 10, 9, 2];
  S.SPOTS.forEach((w, i) => { assert.equal(new Set(w.map(p => p.c + "," + p.r)).size, w.length, `world ${i + 1}`); assert.equal(w.filter(p => /[1-9T]/.test(p.l)).length, n[i], `levels in world ${i + 1}`);
    for (const p of w) assert.ok(p.r >= 0 && p.r < 9 && p.c >= 0 && p.c < 64, `world ${i + 1} ${p.l}`); });
});
await test("every look stays inside what the bridge allows", () => {
  for (const o of [{}, { ts: 1, wide: 14 }, { ts: 1, wide: 14, him: [235, 23] }, { ts: 1, up: true, wide: 7, him: [4, 100] }, { ts: 7 }, { ts: 17 }]) { let s = null;
    for (let k = 0; k < 9; k++) { const r = S.ranges(s); assert.ok(r.length <= 24, `${r.length} pieces`); for (const [a, l] of r) assert.ok(l >= 1 && l <= 2048 && (a + l <= 0x800 || a >= 0x6000 && a + l <= 0x8000), `${a.toString(16)}:${l}`); s = once(o, s); } }
});
await test("the title screen isn't a world", () => { assert.equal(once({ blank: true }), null); assert.equal(once({ blank: true, ts: 0, world: 0 }, null), null); });
await test("a dropped read of the world map keeps the map and his place on it", () => {
  const s = look({ world: 2, at: [12, 0] }), t = once({ world: 2, at: [12, 0] }, s, a => a === 0x6000); assert.deepEqual([t.kind, t.c, t.r], ["map", 12, 0]); assert.match(html(t), /data-s3="world"/);
  assert.equal(once({ world: 3 }, s, a => a === 0x6000), null, "another world's map"); assert.ok(!/Everything in World/.test(html(look({ world: 2, ts: 1, spot: [8, 0] }, s))), "the world's counters stay out of a level");
});
await test("a level as wide as the game has room for, and no wider", () => { const s = look({ ts: 1, wide: 14, tiles: [[239, 20, 0x40]] }); assert.equal(s.area.W, 240); assert.equal(s.area.marks.length, 1); assert.equal(look({ ts: 1, wide: 15 }), null); });
await test("world map: what's cleared, what's left, and who's about with what", () => {
  const s = look({ done: ["4,0", "8,4"], objs: [HB], bag: [12, 3, 3], at: [8, 0], score: 1234 }), t = text(html(s));
  assert.equal(s.kind, "map"); assert.deepEqual([s.c, s.r], [8, 0]);
  assert.match(t, /World 1/); assert.match(t, /Levels 1\/7 1\/1 0\/2/); assert.match(t, /Hammer Bro Starman/); assert.match(t, /Warp Whistle/); assert.match(t, /Super Leaf ×2/); assert.match(t, /at 80,000 points, 67,660 to go/);
  assert.match(text(html(look({ score: 9000 }))), /after the next level/);
});
await test("every world's page draws, and knows which spots still have a goal", () => {
  for (let w = 0; w < 8; w++) { const last = Math.max(...S.SPOTS[w].map(p => p.c)); for (const c of [2, last]) { const s = look({ world: w, at: [c, 2] }), h = html(s); assert.equal(s.kind, "map", `world ${w + 1}`); assert.ok(!/NaN|undefined|null/.test(h), `world ${w + 1}`); } }
  const mine = [{ n: "Goomba Massacre", d: "x" }]; assert.match(html(look({}), mine), /data-goals="8,0"/); assert.match(html(look({ done: ["8,0"] }), mine), /data-goals=""/); assert.match(text(html(look({ world: 8 }))), /Warp Zone/);
});
await test("a level: named after its spot, with what's hidden in it", () => {
  const s = look({ ts: 1, spot: [4, 0], tiles: [[10, 20, 0x40], [11, 20, 0x40], [12, 18, 0x63], [14, 18, 0x6E], [16, 18, 0x61], [20, 18, 0x69], [22, 18, 0x44], [30, 22, 0xAD], [31, 22, 0xAE]] }), h = html(s), t = text(h);
  assert.equal(s.name, "1-1"); assert.deepEqual([s.area.W, s.area.H], [128, 27]);
  assert.match(t, /1-1 4 1 \? 1/, "two coins, a ? Block and an unseen coin; one 1-Up; the leaf in a brick");
  assert.deepEqual(plain(s.area.marks.filter(p => p.k === "way").map(p => [p.x, p.y])), [[30.5, 22]]); assert.match(t, /A 1-Up inside a brick\./);
  assert.deepEqual(plain(s.area.marks.filter(p => /one|leaf/.test(p.k)).map(p => [p.k, p.x, p.y, !!p.hid])), [["one", 14, 18, true], ["leaf", 16, 18, false], ["leaf", 20, 18, true]]); assert.match(h, /data-s3="near"[\s\S]*data-s3="all"/);
});
await test("what's taken goes off the map", () => {
  const tiles = [[10, 20, 0x40], [14, 18, 0x6E]], a = look({ ts: 1, tiles }), b = look({ ts: 1, tiles: tiles.slice(0, 1) }, a);
  assert.equal(a.area.marks.length, 2); assert.equal(b.area.marks.length, 1); assert.equal(b.key, a.key);
});
await test("a piece of the level that didn't come: nothing drawn at first, then what was known stays", () => {
  const o = { ts: 1, tiles: [[10, 20, 0x40]] }, first = once(o, null, a => a === 0x6000 + 1728);
  assert.equal(first.area.tiles, null); assert.ok(!/data-s3/.test(html(first))); assert.equal(once(o, first).area.marks.length, 1);
  const s = look(o); assert.equal(once(o, s, a => a >= 0x6000 && a < 0x7950).area.marks.length, 1); let gone = s; for (let k = 0; k < 16; k++) { gone = once(o, gone, () => true); assert.equal(gone.name, "1-1", "no answer at all"); } assert.equal(once(o, gone, () => true), null, "old news after a while"); assert.equal(once(o, once(o, s, () => true)).miss, undefined); assert.equal(once(o, s, a => a === 0x12).area.W, 128, "without his place there's no telling how wide it is");
});
await test("going down a pipe is another room of the same level", () => {
  const a = look({ ts: 1, layout: 1, tiles: [[10, 20, 0x40]] }), b = look({ ts: 1, layout: 9, wide: 0, tiles: [[5, 5, 0x40], [6, 5, 0x40]] }, a);
  assert.equal(b.name, "1-1"); assert.equal(b.area.W, 16); assert.equal(b.area.marks.length, 2);
});
await test("a shaft: rows run on through the screens, and he's where he stands", () => {
  const s = look({ ts: 1, world: 6, spot: [2, 3], up: true, wide: 7, him: [2, 113], tiles: [[4, 100, 0x40], [5, 60, 0x6E]] }), h = html(s);
  assert.equal(s.name, "7-1"); assert.deepEqual([s.area.W, s.area.H, s.y], [16, 120, 113]); assert.equal(s.area.up, true); assert.equal(s.x, 2); assert.match(h, /data-s3="near"/);
});
await test("pipes and doors: the ones that go somewhere, the way each set of tiles has them", () => {
  const ways = (ts, up, v) => look({ ts, up, tiles: [[8, 10, v], [8, 12, 0xFF]] }).area.marks.filter(p => p.k === "way" || p.k === "big").length;
  for (const [ts, up, v, n] of [[1, false, 0xAD, 1], [1, false, 0xAF, 1], [1, false, 0xB3, 1], [1, true, 0xB3, 0], [1, false, 0xB1, 0], [2, false, 0x42, 1], [1, false, 0x42, 0], [3, false, 0xBD, 1], [1, false, 0xBD, 0], [1, true, 0x91, 1], [1, false, 0x91, 0]]) assert.equal(ways(ts, up, v), n, `tile ${v.toString(16)} in set ${ts}${up ? ", a shaft" : ""}`);
  assert.equal(look({ ts: 2, tiles: [[8, 10, 0x43], [8, 11, 0x43], [8, 12, 0xFF]] }).area.marks.length, 1, "a door is two tiles high, and one door");
  assert.equal(look({ ts: 2, tiles: [[8, 10, 0x43], [8, 11, 0x43]] }).area.marks.length, 0, "one that hangs in the air only lets him out"); assert.equal(look({ ts: 2, tiles: [[8, 10, 0x43], [8, 11, 0x43], [8, 12, 0x40]] }).area.marks.filter(p => p.k === "way").length, 0, "a coin is nothing to stand on");
  const iced = (above) => look({ ts: 12, world: 5, spot: [36, 6], tiles: [[8, 9, above], [8, 10, 0xAF], [9, 10, 0xB0]] }).area.marks.find(p => p.k === "big").how; assert.match(iced(0x56), /frozen Munchers/); assert.equal(iced(0x80), "This pipe goes to a giant ? Block."); assert.equal(look({ ts: 12, tiles: [[8, 9, 0x56], [8, 10, 0xAD], [9, 10, 0xAE]] }).area.marks.find(p => p.k === "way").how, "You can go in this pipe.");
});
await test("White Mushroom House: the level's own number, and only while it's still to do", () => {
  const o = { ts: 4, spot: [10, 2], need: 44, got: 31 }, s = look(o), mine = [{ n: "White Mushroom 1", d: "Make the white mushroom spawn in World 1" }];
  assert.deepEqual(plain(S.goals(s, mine)).map(g => [g.a, g.at, g.of]), [["White Mushroom 1", 31, 44]]); assert.match(text(html(s, mine)), /White house 31\/44/); assert.deepEqual(plain(S.goals(s, [])), []);
  assert.deepEqual(plain(S.goals(look({ ...o, white: 1 }), mine)), [], "one a world");
});
await test("coins taken with the P-Switch on are counted from the moment it's hit", () => {
  const o = { ts: 11, world: 3, spot: [12, 6] }; let s = look({ ...o, got: 5 }); assert.equal(s.name, "4-5"); const at = () => plain(S.goals(s)).find(g => g.a === "The Big Bucks").at;
  assert.equal(at(), 0); s = once({ ...o, got: 6, pswitch: 120 }, s); assert.equal(at(), 1); s = once({ ...o, got: 20, pswitch: 60 }, s); assert.equal(at(), 15); s = once({ ...o, got: 25 }, s); assert.equal(at(), 15, "a coin after it ran out doesn't count");
});
await test("treasure ship: the coins, the score and the clock, as finishing a level in the game showed", () => {
  const t = (coins, score, more = {}) => plain(S.treasure({ ship: false, got: 1, objs: [{ id: 3 }], coins, score, ...more }));
  assert.deepEqual(t(11, 31), { more: 0, bricks: 0, end: "even" }); assert.deepEqual(t(11, 26), { more: 0, bricks: 0, end: "odd" }); assert.deepEqual(t(33, 33), { more: 0, bricks: 0, end: "even" });
  assert.deepEqual(t(12, 0), { more: 10, to: "22" }); assert.deepEqual(t(95, 0), { more: 4, to: "99" }); assert.deepEqual(t(22, 20), { more: 0, bricks: 2, end: "even" });
  assert.equal(t(11, 31, { ship: true }), null); assert.equal(t(11, 31, { objs: [{ id: 4 }] }), null, "only a Hammer Bro turns into it"); assert.equal(t(0, 0, { got: 0 }), null, "nothing to say before the first coin");
});
await test("a fight on the map is named after who it is, with what he carries", () => {
  const s = look({ ts: 3, spot: [10, 6], objs: [HB], wide: 0 }); assert.equal(s.name, "Hammer Bro"); assert.match(text(html(s)), /Hammer Bro Has a Starman/); assert.match(text(html(look({ ts: 3, spot: [10, 6], objs: [[3, 4, 4, 11], HB], wide: 0 }))), /Has a Starman/, "the one he met, not the first"); assert.equal(look({ ts: 10, spot: [30, 1] }).name, "Airship");
});
await test("Mushroom House: what the boxes hold, and that it doesn't matter which", () => {
  const house = (box) => text(html(look({ ts: 7, world: 3, spot: [24, 6], box })));
  assert.match(house(4), /Mushroom House In every box Tanooki Suit\./); assert.match(house(7), /Mushroom, Fire Flower or Super Leaf, by luck/); assert.match(house(10), /Anchor/); assert.ok(!/In every box/.test(house(0))); assert.ok(!/In every box/.test(house(200)));
});
await test("N-Spade: the cards stay folded away until he asks, and a turned one is marked", () => {
  const cards = [129, 5, 0, 2, 3, 1, 3, 1, 4, 0, 5, 2, 0, 4, 2, 0, 1, 2], h = html(look({ ts: 17, spot: [4, 2], objs: [[9, 4, 2]], cards }));
  assert.match(h, /<details class="s3-cards"><summary>/); assert.equal((h.match(/<li /g) || []).length, 18); assert.equal((h.match(/class="gone"/g) || []).length, 1); assert.match(h, /aria-label="20 coins"/);
  const talk = html(look({ ts: 15, bonus: 2, cards })); assert.match(talk, /N-Spade/); assert.ok(!/<li /.test(talk), "the last game's cards"); assert.match(text(html(look({ ts: 15, bonus: 1 }))), /Spade Panel/); assert.match(text(html(look({ ts: 16 }))), /Spade Panel/);
});
await test("the world map stays up in a house and a card game", () => { const map = look({}), h = html(look({ ts: 7, spot: [6, 6], box: 7 }, map)); assert.match(h, /data-s3="world"/); assert.match(text(h), /Mushroom House In every box/); });
await test("player 2 has a bag, coins and a place of their own", () => { const s = look({ player: 1, at: [12, 0], bag: [8], coins: 42 }); assert.deepEqual([s.c, s.r, s.coins, plain(s.bag)], [12, 0, 42, [8]]); });
await test("achievements: named for their spot, gone from the page when he has them", () => {
  const names = Object.values(S.HERE).flatMap(w => Object.values(w).flat()); assert.equal(new Set(names).size, names.length);
  for (const [w, spots] of Object.entries(S.HERE)) for (const k of Object.keys(spots)) assert.ok(k === "*" || S.SPOTS[w].some(p => p.l === k), `world ${Number(w) + 1} ${k}`);
  const mine = [{ n: "Goomba Massacre", d: "Beat them <all>" }], h = html(look({ ts: 3, spot: [8, 0] }), mine); assert.match(text(h), /Goal here Goomba Massacre/); assert.ok(!h.includes("<all>")); assert.ok(!/Goal here/.test(html(look({ ts: 3, spot: [8, 0] }), [])));
  assert.match(text(html(look({}), mine)), /1-2 Goomba Massacre/); assert.ok(!/Goomba/.test(html(look({ done: ["8,0"] }), mine)), "a cleared level can't be played again");
});
await test("the stage gets what it paints from: the picture banks, the colours, and where the screen is", () => {
  const s = look({ ts: 1 }), w = look({}); for (const g of [s.gfx, w.board.gfx]) { assert.equal(g.bank.length, 6); assert.equal(g.bank[1], 0x3C); assert.equal(g.pal.length, 32); assert.equal(g.pal[0], 0x21); }
  assert.equal(s.gfx.oam.length, 256); assert.deepEqual(plain(s.gfx.cam), [0, 239]); assert.equal(once({ ts: 1 }, s, a => a === 0x200).kind, "level", "nothing known about who stands where: the level still shows");
  assert.equal(S.kindOf(0xAD, 1, s.area.attr), "pipe"); assert.equal(S.kindOf(0xFF, 1, s.area.attr), "ground"); assert.equal(S.kindOf(0x6E, 1, s.area.attr), "brick"); assert.equal(S.mapKind(0x45), "road"); assert.equal(S.mapKind(0x46), "roadup");
});
await test("a piece that didn't come is no news: the clock and the P-Switch stay as they were", () => {
  const o = { ts: 4, world: 2, spot: [8, 0], time: 290, pswitch: 90 }, s = look(o), t = once(o, s, a => a === 0x5EE || a === 0x567); assert.equal(s.time, 290); assert.equal(s.on, true); assert.equal(t.time, 290); assert.equal(t.on, true);
  const next = { ...o, spot: [16, 0], layout: 9, wide: 14, time: 200, pswitch: 0 }, u = once(next, once(next, s), a => a === 0x5EE || a === 0x567); assert.equal(u.name, "3-6"); assert.equal(u.time, null, "not the last level's clock"); assert.equal(u.on, false);
  const hands = S.SPOTS[7].filter(p => p.l === "t"), hand = (k, x) => ({ ts: 11, world: 7, spot: [hands[k].c, hands[k].r], ...x }), h1 = look(hand(0, { time: 290, pswitch: 90 })), to = hand(1, { layout: 9, time: 200 }), h2 = once(to, once(to, h1), a => a === 0x5EE || a === 0x567); assert.equal(h2.time, null, "nor another hand's"); assert.equal(h2.on, false);
  const rush = [{ n: "Hurry, He's Hungry", d: "x" }], first = once(o, null, a => a === 0x5EE); assert.equal(first.time, null); assert.ok(!/Too late|spare/.test(html(first, rush))); assert.match(html(s, rush), /10s spare/);
});
await test("small pictures: every one the pack can bring has a drawing of ours or a name beside it", () => {
  const icons = plain(ctx.GTSmb3Stage.ICONS); assert.equal(icons.length, 31); assert.equal(new Set(icons).size, 31);
  const h = html(look({ bag: [4, 3, 12] })); assert.match(h, /class="s3-i real only" style="--n:17"[^>]*><\/span>Frog Suit/); assert.match(h, /class="s3-i real" style="--n:16"[^>]*><svg/); assert.match(h, /--n:25"/);
});
await test("any memory at all gives a page or nothing, never a crash", () => {
  let seed = 7; const rnd = () => (seed = seed * 1103515245 + 12345 & 0x7FFFFFFF) >> 16 & 255;
  for (let k = 0; k < 300; k++) { const m = new Uint8Array(0x8000).map(rnd); if (k % 3) { m[0x70A] = k % 19; m[0x727] = k % 9; m[0x22] = k % 16; } let s = null; for (let j = 0; j < 3; j++) { const r = S.ranges(s); assert.ok(r.length <= 24); s = S.decode(L.reader(r, answer(m, r)), s); if (s) { const h = html(s); assert.ok(!/NaN|undefined/.test(h), `try ${k}: ${(h.match(/.{40}(NaN|undefined)/) || [])[0]}`); } } }
});

// What a whole recorded game, from the first level to The End, showed was wrong.
await test("while the game lays out a room the picture is off, and the last page stays", () => {
  const a = look({ ts: 1, tiles: [[10, 20, 0x40]] }), b = once({ ts: 1, layout: 9, off: true, tiles: [[5, 5, 0x40], [6, 5, 0x40]] }, a); assert.equal(b.key, a.key); assert.equal(b.area.marks.length, 1);
  assert.equal(once({ off: true, ts: 1 }), null); let s = a; for (let k = 0; k < 20 && s; k++) s = once({ off: true, ts: 1 }, s); assert.equal(s, null, "but not for ever");
});
await test("through a door: the last room stays up for the one look it takes to ask for the new one", () => {
  const a = look({ ts: 1 }), next = { ts: 1, layout: 9, wide: 0, tiles: [[5, 5, 0x40]] }, b = once(next, a, at => at === 0x6000 + 1728); assert.equal(b.key, a.key); assert.equal(b.fresh, true);
  assert.equal(S.ranges(b).filter(([at]) => at >= 0x6000 && at < 0x7950).length, 4, "all of it is asked for"); const c = once(next, b); assert.equal(c.area.W, 16); assert.equal(c.area.marks.length, 1); assert.equal(c.fresh, undefined);
});
await test("The End: its own page, and a lost piece doesn't turn it back into the castle", () => {
  const o = { ts: 2, world: 7, spot: [42, 4], score: 123456 }, s = look({ ...o, show: 0x20 }), t = text(html(s)); assert.equal(s.kind, "end"); assert.match(t, /The End Score ?1,234,560/); assert.match(t, /Press Start here/); assert.ok(!/Castle/.test(t));
  assert.equal(once({ ...o, show: 0x20 }, s, a => a === 0x100).kind, "end"); assert.equal(look(o).kind, "level"); assert.equal(once(o, look(o), a => a === 0x100).kind, "level"); assert.equal(look({ ...o, world: 3, show: 0x20 }).kind, "level");
});
await test("one N-Spade at a time: nothing about the next while one is out", () => {
  assert.match(text(html(look({ objs: [[9, 4, 2]] }))), /N-Spade on the map\. No other one comes until it’s played\./); assert.ok(!/Next N-Spade/.test(html(look({ objs: [[9, 4, 2]] })))); assert.match(text(html(look({}))), /Next N-Spade at 80,000 points/);
});
await test("World 8 counts its tanks and ships, which leave the map when they're beaten", () => {
  const all = [[14, 4, 0], [13, 8, 0], [15, 12, 0], [14, 16, 0]], t = (objs, done = []) => text(html(look({ world: 7, objs, done }))).match(/Levels (\d+\/\d+)/)[1];
  assert.equal(t(all), "0/11"); assert.equal(t(all.slice(1)), "1/11"); assert.equal(t([]), "4/11");
  const mine = [{ n: "Headaches for Sprained Ankles", d: "x" }]; assert.match(text(html(look({ world: 7, objs: all }), mine)), /8-Airship Headaches/); assert.ok(!/Headaches/.test(html(look({ world: 7, objs: all.slice(0, 2) }), mine)), "beaten already");
});
await test("the treasure ship is only told of in a level that can bring it", () => {
  const o = { ts: 1, coins: 11, score: 31, got: 3, objs: [[3, 20, 6, 9]] }, has = (x) => /Treasure Ship/.test(html(look({ ...o, ...x })));
  assert.equal(has({ spot: [4, 0] }), true); assert.equal(has({ spot: [20, 6], ts: 3 }), false, "in a fight on the map"); assert.equal(has({ spot: [31, 1], ts: 10 }), false, "on the airship");
});
await test("in front of the king: the castle, not the airship that stood there", () => {
  const k = S.SPOTS[0].find(p => p.l === "k"), o = { spot: [k.c, k.r], objs: [[2, k.c, k.r]] }, s = look({ ...o, ts: 2 }), t = text(html(s)); assert.equal(s.name, "Castle"); assert.equal(s.at, "k"); assert.ok(!/1-Ups left/.test(html(s)), "nothing to count there");
  assert.equal(look({ ...o, ts: 10 }).name, "Airship"); assert.match(t, /Castle/);
});
await test("an airship's goal goes by the suit he has on", () => {
  const mine = [{ n: "So Long, Brittle Koopaling!", d: "x" }, { n: "Yo Waddup, I'm a Frog", d: "y" }], t = (suit, world = 0) => text(html(look({ ts: 10, spot: [30, 1], suit, world }), mine));
  assert.match(t(2), /Goal here So Long/); assert.match(t(4), /Goal here Yo Waddup/); assert.ok(!/Goal here/.test(t(0))); assert.ok(!/Goal here/.test(t(2, 7)));
});
await test("the tower keeps its name when the game lets go of its spot halfway", () => {
  const w = S.SPOTS[4].find(p => p.l === "w"), a = look({ ts: 2, world: 4, spot: [w.c, w.r] }), b = look({ ts: 2, world: 4, spot: [w.c, w.r + 1], layout: 5 }, a); assert.equal(a.name, "5-Tower"); assert.equal(b.name, "5-Tower");
});
await test("above the top of the level he's above it, not at the bottom", () => { const s = look({ ts: 1, him: [6, 0xFFF] }); assert.equal(s.y, -1); assert.ok(!/NaN/.test(html(s))); });

console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
