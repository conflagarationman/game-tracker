// live-games.js and smrpg.js: reading the bridge's answers, and Super Mario RPG's memory. The
// memory here is built by hand from the documented layout; nothing comes from the game itself.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const ctx = vm.createContext({ AbortController, AbortSignal, setTimeout, clearTimeout });
for (const f of ["pick.js", "hunts.js", "live-games.js", "smrpg-mini.js", "smrpg.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, S = ctx.GTSmrpg, C = ctx.GTCompanion, plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

export function memory(over = {}) {
  const m = new Uint8Array(0x24000).fill(0);
  const o = { lv: 20, hp: 150, max: 180, fp: 40, fpMax: 80, coins: 512, frog: 64, music: 0x10, battle: 0, boxes: 31, best: 42, party: [0, 4, 3], foes: [], jumps: 0, thump: 24, prize30: 1, key: 140,
    flags: [[0x7081, 3]], chests: null, in: null, ...over };   // flags: the story so far. chests: treasure boxes opened, by the game's own number
  const w16 = (a, v) => { m[a] = v & 255; m[a + 1] = v >> 8; };
  for (let i = 0; i < 5; i++) { const a = 0x1F800 + i * 20; m[a] = o.lv - i; w16(a + 1, o.hp - i); w16(a + 3, o.max); m[a + 12] = [5, 25, 13, 31, 32][i]; m[a + 13] = 0xFF; m[a + 14] = i ? 0xFF : o.acc ?? 76;
    if (o.levels) m[a] = o.levels[i]; const own = (o.own || {})[i] || [20 + i, 10, 15, 10, 25]; [6, 7, 8, 9, 5].forEach((at, k) => { m[a + at] = own[k]; }); if ((o.maxes || {})[i]) w16(a + 3, o.maxes[i]); }
  m.fill(0xFF, 0x1F864, 0x1F8AF);
  [96, 96, 102].forEach((id, i) => { m[0x1F882 + i] = id; }); m[0x1F864] = 93; m[0x1F8A0] = o.key;
  w16(0x1F8AF, o.coins); m[0x1F8B1] = o.fp; m[0x1F8B2] = o.fpMax; w16(0x1F8B3, o.frog); m[0x1F8C0] = o.best;
  if (o.joined) { m.fill(0xFF, 0x820, 0x82A); o.joined.forEach((id, k) => w16(0x820 + 2 * k, id * 20)); m[0x830] = o.joined.length; }   // the game's own list of who has joined
  m[0x724] = o.locked || 0;   // commands an enemy has locked
  if (o.saved) m.set([...o.saved.length ? [o.saved.length, ...o.saved] : Array(6).fill(0xFF), 0, 0, 0, 0, 0].slice(0, 6), 0x1FBC2);   // the party as it was saved, [] for a new game
  for (const [i, bits] of Object.entries(o.spells || {})) for (let k = 0; k < 4; k++) m[0x1F800 + i * 20 + 16 + k] = bits >> 8 * k & 255;   // specials learned
  m[0x1F8BD] = o.power || 0;
  m[0x1D04] = o.music; m[0x3021] = o.battle; m[0x22CEB] = o.jumps;
  for (let k = 0; k < 12; k++) m[0xFA00 + k * 128] = 0x80;
  m[0xFA00] = o.round ?? 1;   // battle round
  m[0xFA0C] = o.fpNow ?? o.fp; m[0xFA0D] = o.fpNowMax ?? o.fpMax;   // a fight's own FP
  const slot = (k, id, hp, max, st = 0, flag = 0) => { const a = 0xFA00 + k * 128; m[a] = flag; m[a + 1] = id; w16(a + 0x11, hp); w16(a + 0x13, max); m[a + 0x40] = st; m[a + 0x4C] = m[a + 0x4D] = 0; };
  o.party.forEach((id, k) => slot(k + 1, id, o.slotHp ?? 90, o.max, k ? 0 : o.st ?? 4));
  o.foes.forEach(([id, hp, max, flag, weak = 0, blocks = 0, def = 0, mdef = 0, [x, y] = [0, 0]], k) => { slot(4 + k, id, hp, max, 0, flag); m[0xFA00 + (4 + k) * 128 + 0x3B] = x; m[0xFA00 + (4 + k) * 128 + 0x3C] = y; m[0xFA00 + (4 + k) * 128 + 0x17] = def; m[0xFA00 + (4 + k) * 128 + 0x19] = mdef; m[0xFA00 + (4 + k) * 128 + 0x4D] = weak; m[0xFA00 + (4 + k) * 128 + 0x4C] = blocks; });
  [0, 601, 471, 235, 31].forEach((x, i) => w16(0x1F800 + i * 20 + 10, (o.exps || {})[i] ?? x));   // everyone past what they join with
  if (o.bag) { m.fill(0xFF, 0x1F882, 0x1F8A0); o.bag.forEach((id, i) => { m[0x1F882 + i] = id; }); }
  m[0x230C8] = o.boxes; m[0x23092] = o.prize30; m[0x230EC] = o.thump;
  for (const [v, b] of o.flags) m[0x23000 + v - 0x7000] |= 1 << b;
  if (o.chests) { m.fill(0xFF, 0x23D80, 0x23D98); for (const n of o.chests) m[0x23D80 + (n >> 3)] &= ~(1 << (n & 7)); }
  // in: the room he's in, as [picture set, left, top, right, bottom, its first object's script, that object's column]
  if (o.in) { const [set, l, t, r, b, script = 0, col = 0] = o.in; m[0x3CC] = set; m[0x64] = l; m[0x66] = t; m[0x68] = r + 1; m[0x6A] = b + 1; w16(0x222F2, script); m[0x222DA] = col; }
  for (const [a, bytes] of o.raw || []) m.set(bytes, a);
  if (o.battle) for (let a = 0x23040; a < 0x23100; a++) if (a !== 0x230C8) m[a] ^= 0xA5;   // a real fight uses the story's memory for its own sums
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
  for (const n of ["Super Mario RPG (Japan)", "Super Mario RPG (J) [!]", "Super Mario RPG [J]", "Super Mario RPG (Europe)", "Super Mario RPG Randomizer 8.1", "Super Mario RPG Armageddon", "Super Mario RPG (USA) [T+Fre]"]) assert.equal(st("", n), null, n);
  assert.equal(st("", "Super Mario RPG - Legend of the Seven Stars (USA, Europe) (Virtual Console)"), S);
});
await test("the Flowers and Frog Coins left: every mark ticks its own stop, and the sums add up", () => {
  const all = { boxes: 2, chests: [1, 10], flags: [], fpMax: 82, frog: 74, bag: [96], raw: [[0x22D62, [0x80]]] }, has = (o) => look({ ...all, ...o }).hunt.map(h => h.filter(Boolean).length), pays = (o) => { const h = look({ ...all, ...o }).hunt; return [0, 1].map(k => S.HUNT.flatMap((x, i) => x.marks.filter((_, j) => h[i][j])).reduce((n, x) => n + x[k], 0)); }, none = S.HUNT.map(() => 0);
  const sum = (k) => S.HUNT.flatMap(h => h.marks).reduce((n, x) => n + x[k], 0); assert.deepEqual([sum(0), sum(1)], [21, 11]); assert.deepEqual(has({}), none);
  const at = (t) => S.HUNT.findIndex(h => h.t === t), one = (t, o, n = 1) => assert.deepEqual(has(o), none.map((_, i) => i === at(t) ? n : 0), t);
  for (const [t, ...boxes] of [["Smithy’s Factory", 154, 155], ["Barrel Volcano", 123, 124], ["Bean Valley, up the vines", 128, 130, 131], ["Bean Valley, five pipes", 97], ["Sunken Ship", 65], ["Kero Sewers, the box that bites", 14], ["Kero Sewers", 13]]) for (const n of boxes) one(t, { chests: [1, 10, n] });
  for (const [t, ...f] of [["Bean Valley, five pipes", [0x708C, 2]], ["Sunken Ship", [0x7058, 0]], ["Booster Tower, 7th floor", [0x708C, 1]], ["Booster Pass", [0x708C, 7]], ["Moleville Mines", [0x7057, 6]], ["Mushroom Kingdom, outside", [0x705D, 3]], ["Midas River", [0x7079, 6], [0x7079, 7], [0x7078, 6]], ["Marrymore hotel", [0x7063, 0]]]) for (const x of f) one(t, { flags: [x] });
  one("Rose Way", { raw: [[0x22D62, [0]]] }); for (const [n, k] of [[1, 1], [2, 1], [3, 2], [255, 2]]) one("Marrymore hotel", { raw: [...all.raw, [0x230D7, [n]]] }, k);
  // What each one pays, one by one.
  for (const n of [154, 155, 123, 124, 130, 131, 13]) assert.deepEqual(pays({ chests: [1, 10, n] }), [1, 0], `box ${n}`); for (const n of [128, 97, 65]) assert.deepEqual(pays({ chests: [1, 10, n] }), [0, 1], `box ${n}`); assert.deepEqual(pays({ chests: [1, 10, 14] }), [3, 0]);
  for (const x of [[0x708C, 2], [0x708C, 1], [0x708C, 7], [0x7057, 6], [0x705D, 3], [0x7079, 6], [0x7079, 7], [0x7078, 6]]) assert.deepEqual(pays({ flags: [x] }), [0, 1], String(x)); assert.deepEqual([pays({ flags: [[0x7058, 0]] }), pays({ flags: [[0x7063, 0]] }), pays({ raw: [[0x22D62, [0]]] })], [[1, 0], [5, 0], [1, 0]]);
  assert.deepEqual([1, 3].map(n => pays({ raw: [...all.raw, [0x230D7, [n]]] })), [[1, 0], [4, 0]]);
  // A fight borrows that memory, and marks that don't add up may be another save's: then it says so instead of guessing.
  const s = look({ ...all, chests: [1, 10, 13] }), esc = String; assert.deepEqual(plain(look({ ...all, chests: [1, 10, 13], battle: 1 }, s).hunt), plain(s.hunt)); assert.equal(look({ ...all, boxes: 9 }).hunt, null);
  const page = (o, x = {}) => S.view(look({ ...all, ...o }), { esc, boxes: "hunt", ...x }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(page({}), /Max FP 82 \/99, Frog Coins 74 \/100 21 FP left here, 4 more than you need\. 11 Frog Coins left here, which makes 85\./); assert.match(page({}), /The last 15 Frog Coins[^]*3 climbs/); assert.match(page({ boxes: 9 }), /Can’t read which ones/); assert.doesNotMatch(page({ boxes: 9 }), /climbs would|The last/);
  assert.match(page({ bag: [117], fpMax: 97 }), /Use the Flower Box in your bag\. It counts once it’s used: \+2 FP/); assert.doesNotMatch(page({ bag: [117], fpMax: 99 }), /in your bag/);
  assert.match(page({ bag: [116, 96], chests: [1, 10, 14] }), /Use the Flower Jar in your bag\. It counts once it’s used: \+3 FP\. 18 FP left here, 4 more/); assert.match(page({ fpMax: 99, frog: 100 }), /99 \/99, Frog Coins 100/); assert.doesNotMatch(page({ fpMax: 99, frog: 100 }), /The last|Spare Flowers|left here/);
  assert.match(page({ chests: [1, 10, 130] }), /You have part of this one/); assert.match(page({ chests: [1, 10, 13] }), /Done \(1\) Kero Sewers/);
  assert.match(S.view(look(all), { esc }), /data-live="hunt"[^]*data-live="hunt"/, "both goals open it");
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
  assert.deepEqual(plain(s.party[0]), { n: "Mario", i: 0, lv: 20, hp: 150, max: 180, exp: 0, own: [20, 10, 15, 10, 25], cap: 180, gear: ["Hammer", null, "Jump Shoes"], in: true });
  assert.deepEqual(plain(s.bag), [{ n: "Mushroom", x: 2 }, { n: "Pick Me Up", x: 1 }]);
  const gear = S.view(look({ raw: [[0x1F80C, [35]]] }), { esc: String }); assert.match(gear, /lv-gear[^]{0,80}Lucky Hammer/, "the game calls both Hammer, and only one of them is Lucky");
  assert.deepEqual(plain([s.spare, s.keys]), [[{ n: "Signal Ring", x: 1 }], [{ n: "Room Key", x: 1 }]]);
});
// The Level 3 route. The words here are made up: the real ones are a private file.
await test("the Level 3 route: the step he's on, what's still open, and what to do in a boss fight", () => {
  const seq = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 31, 25, 24, 26, 27, 28, 29, 30, 32, 33, 34];
  const file = { v: 1, ref: 471, route: { steps: seq.map(n => ({ n, t: `Step <${n}>`, skip: n === 19, have: n === 1, save: n === 13 ? "Slot 1" : "", lucky: n === 13 ? "Jewel 3" : "", do: [`Do ${n}`, 7], fight: n === 9 ? [] : [`Hit ${n}`] })), rules: ["Never sell it"] } };
  const odd = (x) => ({ ...file, route: { steps: [{ ...file.route.steps[0], ...x }] } }); for (const x of [{ n: 35 }, { n: 0 }, { n: "1" }, { skip: "false" }, { have: 1 }]) assert.equal(S.route(odd(x)), null, JSON.stringify(x));
  for (const bad of [null, {}, { ...file, v: 2 }, { ...file, ref: 1 }, { ...file, route: {} }, { ...file, route: { steps: [{ n: 1 }] } }, { ...file, route: { steps: [file.route.steps[0], file.route.steps[0]] } }]) assert.equal(S.route(bad), null);
  const plan = S.route(file); assert.equal(plan.steps.length, 34); assert.deepEqual(plain(plan.steps[0].do), ["Do 1"], "only text gets in");
  const MARK = { 1: S.STORY["Mushroom Way"], 2: S.STORY["Chase the thief"], 3: S.STORY["Free the castle"], 4: S.STORY["Kero Sewers"], 5: S.STORY["Button-locking boss"], 7: [0x23056, 5], 12: [0x2304C, 6] };
  const flags = (ns) => ns.map(n => MARK[n]).map(f => typeof f[0] === "number" ? f : f[0]).map(([a, b]) => [a - 0x23000 + 0x7000, b]);
  const esc = (x) => String(x).replace(/</g, "&lt;"), at = (s, ticks) => { const w = S.along(s, plan.steps, ticks); return [w.at && w.at.n, plain(w.open.map(x => x.n))]; };
  assert.deepEqual(at(look({ flags: [] })), [1, []]);
  assert.deepEqual(at(look({ flags: flags([1, 2, 3, 4, 5]) })), [6, []]); assert.deepEqual(at(look({ flags: flags([1, 2, 3, 4, 5]) }), [6]), [7, []]);
  assert.deepEqual(at(look({ flags: flags([1, 2]) }), [6]), [3, []], "an older save goes back, whatever he ticked");
  assert.deepEqual(at(look({ flags: flags([1, 2, 3, 4, 5, 7]) })), [8, [6]], "a race he skipped stays on the list"); assert.deepEqual(at(look({ flags: flags([1, 2, 4, 5, 7]) }), [6]), [8, [3]]);
  // The six doors count themselves, and at the end the page goes back to what he left open.
  const keep = [...flags([1, 2, 3, 4, 5, 7]), [0x708A, 5]], doors = (n) => look({ flags: [...keep, ...[0, 1, 2, 3, 4, 5].slice(0, n).map(b => [0x7080, b])] });
  assert.equal(at(doors(5))[0], 25); assert.match(S.view(doors(5), { esc, l3: true, route: plan }), /data-n="25"><p><b>25<\/b>[^]*?<em>5 of 6<\/em>/); assert.equal(at(doors(6))[0], 24);
  const end = look({ flags: Object.values(S.PASSED).map(f => typeof f[0] === "number" ? f : f[0]).filter(([a, b]) => !(a === 0x23082 && b === 0)).map(([a, b]) => [a - 0x23000 + 0x7000, b]) });
  assert.equal(at(end, [6, 25, 32, 33, 34])[0], 3); assert.ok(!at(end, [6, 25, 32, 33, 34])[1].includes(3)); assert.match(S.view(end, { esc, l3: true, route: plan, ticks: [6, 25, 32, 33, 34] }), /data-n="3"><p><b>3</);
  const map = S.view(look({ flags: flags([1, 2, 3, 4, 5, 7, 12]) }), { esc, l3: true, route: plan, next: "the guide's own" });
  assert.match(map, /data-live="route" data-n="13"><p><b>13<\/b> Step &lt;13> ›<em>Jewel 3<\/em><\/p><span>Save: Slot 1/); assert.doesNotMatch(map, /the guide's own|routefile/);
  const s = look({ flags: flags([1, 2, 3, 4, 5]) }), page = S.view(s, { esc, l3: true, route: plan, step: 6 });
  assert.match(page, /You’re here\. <b>6<\/b> of 34 done/); assert.match(page, /<li>Do 6<\/li>[^]*data-live="routetick" data-n="6"[^]*data-n="5"[^]*data-n="7"[^]*Never sell it/);
  assert.doesNotMatch(S.view(s, { esc, l3: true, route: plan, step: 7 }), /routetick/, "the game marks a boss itself"); assert.match(S.view(s, { esc, l3: true, route: plan, step: 1 }), /have this achievement already\. The run still needs it/);
  const none = S.view(s, { esc, route: plan }); assert.doesNotMatch(none, /lv-step|routefile/, "only with the Level 3 line on"); assert.match(S.view(s, { esc, l3: true }), /data-live="routefile"/);
  const fight = (id) => S.view(look({ battle: 1, foes: [[id, 90, 90]] }, s), { esc, l3: true, route: plan, step: 0 });
  assert.match(fight(224), /lv-plan"><p><b>3<\/b> Step &lt;3>[^]*<li>Hit 3/); assert.match(fight(234), /<b>33<\/b>/); assert.match(fight(237), /<b>34<\/b>/); assert.doesNotMatch(fight(6), /lv-plan/); for (const id of [33, 144, 212]) assert.match(fight(id), /<b>24<\/b>/, "Magikoopa and what he calls up"); assert.match(fight(139), /<b>25<\/b>/);
  const pair = (a, b) => S.view(look({ battle: 1, foes: [[a, 90, 90], [b, 90, 90]] }, s), { esc, l3: true, route: plan }); assert.match(pair(47, 139), /<b>25<\/b>/); assert.match(fight(47), /<b>24<\/b>/, "Magikoopa's Bahamutt");
  const door = (n) => S.view(doors(n), { esc, l3: true, route: plan, step: 25, ticks: [25] }); assert.match(door(5), /Not done after all/); assert.doesNotMatch(door(6), /routetick/, "the save shows it already"); assert.match(S.view(s, { esc, l3: true, route: plan, step: 26 }), /routetick/);
  const kit = { flags: flags([1, 2, 3, 4, 5, 7]), bag: [148], levels: [3, 9, 8, 6, 4], raw: [[0x1F80C, [35]]] }; assert.match(S.view(look({ ...kit, battle: 1, foes: [[114, 90, 90]] }, look(kit)), { esc, l3: true }), /land a timed Lucky Hammer hit/, "the Director too, so a Jewel use is kept");
  assert.equal(S.along({ steps: null }, plan.steps), null, "no guess while the story can't be read");
});
// The Level 3 run's line. `won`: the boss fights behind him, by the story's own marks.
const WON = [[0x7052, 6], [0x704D, 3], [0x7082, 0], [0x7055, 2], [0x7083, 6], [0x7056, 5]], won = (n) => ({ flags: WON.slice(0, n) });
const l3 = (s) => { const x = S.view(s, { esc: String, l3: true }), at = x.indexOf('<div class="lv-l3'); return at < 0 ? '' : x.slice(at, x.indexOf('</div>', at)); };
await test("Level 3: XP to spare has the coming bosses taken off, and is there only when it's on", () => {
  const at = (n, exps, o = {}) => look({ levels: [3, 9, 8, 6, 4], exps, ...won(n), ...o }), says = (s) => l3(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const early = at(2, [14, 600, 470, 234, 38], { party: [0, 4], levels: [1, 9, 8, 6, 2] });
  assert.match(says(early), /^Level 3 XP to spare Mario 12 Mallow 34/, "69 and 91 left to the limit, 57 of it spoken for");
  assert.match(says(at(5, [61, 600, 470, 254, 85])), /Mario 12 Geno 25 Mallow 34/); assert.match(says(at(6, [71, 600, 470, 264, 95])), /Mario 12 Geno 25 Mallow 34/, "the same once they're all won");
  assert.match(says(at(6, [71, 600, 470, 264, 83], { levels: [3, 9, 8, 6, 3] })), /Mallow 0/, "after Croco he stays at the level he has");
  assert.match(says(at(3, [38, 600, 470, 234, 62], { party: [0, 4], levels: [2, 9, 8, 6, 3] })), /Mario 0 Mallow 22/, "26 and 50 are what Mack leaves");
  assert.match(l3(at(2, [27, 600, 470, 234, 51], { party: [0, 4], levels: [2, 9, 8, 6, 3] })), /loud[^]*bosses to come: Mario 1 over/);
  assert.match(l3(at(6, [84, 600, 470, 264, 95])), /loud[^]*Mario over the limit/);
  // The levels after Croco stick: one gained since is over, whatever the limit says, until an older save brings it back.
  const low = { levels: [3, 9, 8, 6, 3], exps: [71, 600, 470, 264, 83], ...won(6) }, first = look(low), up = look({ ...low, levels: [3, 9, 8, 6, 4], exps: [71, 600, 470, 264, 85] }, first);
  assert.match(l3(up), /loud[^]*Mallow over the limit/); assert.match(says(look(low, up)), /Mallow 0/); assert.match(l3(look({ ...low, exps: [71, 600, 470, 264, 85], levels: [3, 9, 8, 6, 4], battle: 1, foes: [[6, 16, 16]] }, first)), /Mallow over the limit/);
  // Bowser and Toadstool on the bench with what they came with: the game's own list has them.
  assert.match(says(at(6, [71, 600, 470, 264, 95], { party: [0, 3, 4], joined: [0, 3, 4, 2, 1] })), /Bowser 67 Toadstool 99/);
  assert.match(says({ ...early, half: 1 }), /Waiting/); assert.match(says({ ...early, story: null }), /Can’t see the story/);
  const off = S.view(early, { esc: String }); assert.doesNotMatch(off, /lv-l3|lv-training/); assert.match(off, /data-live="l3" aria-pressed="false"/);
});
await test("Level 3 in a fight: what a win pays, by enemy, and what it does to what's left", () => {
  const fight = (n, o) => { const was = look({ levels: [3, 9, 8, 6, 4], exps: [71, 600, 470, 264, 95], ...won(n), ...o }); return l3(look({ battle: 1, levels: [3, 9, 8, 6, 4], exps: [71, 600, 470, 264, 95], ...o }, was)); };
  const two = { party: [0, 4], levels: [1, 9, 8, 6, 2], exps: [14, 600, 470, 234, 38] };
  assert.match(fight(2, { ...two, foes: [[224, 480, 480]] }), /12 XP each, planned for. Win it/); assert.match(fight(2, { ...two, foes: [[1, 20, 20], [1, 0, 20, 0xC0]] }), /1 XP each. A win leaves Mario 11 to spare/, "a beaten one counts");
  assert.match(fight(2, { ...two, foes: [[224, 480, 480]], acc: 80 }), /planned for/, "double still fits: 24 of 12 and 12"); assert.match(fight(2, { ...two, exps: [26, 600, 470, 234, 50], foes: [[224, 480, 480]], acc: 80 }), /loud[^]*double with the Booster puts Mario over/);
  assert.match(fight(6, { foes: [[14, 50, 50], [14, 50, 50]] }), /loud[^]*Run! 16 XP each puts Mario over/); assert.match(fight(6, { foes: [[14, 50, 50], [14, 50, 50]], raw: [[0xFA1E, [7]]] }), /No way out: reset!/);
  assert.match(fight(6, { bag: [143], foes: [[14, 50, 50], [14, 50, 50]], raw: [[0xFA1E, [7]]] }), /loud[^]*Can’t run\. Use the Lamb’s Lure until they’re gone! 16 XP each/, "a battle door in the Keep");
  assert.match(fight(6, { bag: [143], foes: [[14, 0, 50, 0xC0], [14, 0, 50, 0xC0], [14, 50, 50]], raw: [[0xFA1E, [7]]] }), /No way out: reset!/, "what's beaten already is too much, the Lure can't take that back");
  const shut = { battle: 1, levels: [3, 9, 8, 6, 4], exps: [71, 600, 470, 264, 95], ...won(6), bag: [143], locked: 4, foes: [[14, 50, 50], [14, 50, 50]], raw: [[0xFA1E, [7]]] };
  assert.match(l3(look(shut, look(shut, look({ ...shut, battle: 0, foes: [], raw: [] })))), /No way out: reset!/, "items are locked");
  assert.match(fight(6, { bag: [143], foes: [[139, 50, 50]], raw: [[0xFA1E, [7]], [0x1F80C, [35]]] }), /land a timed Lucky Hammer hit/, "Chester, whom the Lure can't move");
  assert.match(fight(6, { foes: [[208, 1200, 1200], [184, 30, 30, 0xC0]] }), /This one pays 0 XP/, "bombs that wait pay nothing either"); assert.match(fight(6, { foes: [[208, 1200, 1200], [25, 30, 30], [25, 30, 30]], raw: [[0xFA1E, [7]]] }), /This one pays 0 XP/, "his Bob-ombs would pay anywhere else, but this fight ends by itself"); assert.match(fight(6, { foes: [[25, 30, 30], [25, 30, 30]] }), /3 XP each/, "the same ones without him"); assert.match(fight(6, { foes: [[6, 16, 16], [160, 10, 10]] }), /Can’t read every enemy/);
  assert.match(fight(6, { foes: [[255, 4096, 4096]] }), /reset without saving/); assert.equal(fight(6, { foes: [[6, 0, 16, 0xC0]] }), "", "all beaten");
  // Bosses after Croco: Lucky first. The Jewel writes 10 at its first use and goes by one from there.
  const jewel = (c) => ({ bag: [148], raw: [[0x1F8C1, [c]]], foes: [[192, 700, 700], [193, 900, 900]] });
  assert.match(fight(6, jewel(0)), /Lucky Jewel \(10 left\)/); assert.match(fight(6, jewel(10)), /\(9 left\)/); assert.match(fight(6, jewel(2)), /\(1 left\)/); assert.match(fight(6, { foes: [[192, 700, 700]] }), /loud[^]*No Lucky Jewel or Lucky Hammer/);
  const hit = [0x1F80C, [35]], czar = { foes: [[220, 1400, 1400]] };   // two weapons are called Hammer; 35 is the lucky one
  assert.match(fight(6, { ...czar, raw: [hit] }), /timed Lucky Hammer/); assert.match(fight(6, { ...czar, raw: [hit, [0xFA1F, [1]]] }), /Lucky is on/);
  assert.match(fight(6, { ...czar, bag: [148] }), /Lucky Jewel \(10 left\)/, "the plain Hammer: the Jewel will do"); assert.match(fight(6, czar), /loud[^]*No Lucky Jewel or Lucky Hammer: reset/);
  // Part of a boss's fight with the boss himself out of sight: still his XP. All seen in real fights on 2026-12-29.
  const saw = (...ids) => fight(6, { bag: [148], foes: ids.map(i => [i, 200, 200]) }), lit = (...ids) => fight(6, { bag: [148], raw: [[0xFA1F, [1]]], foes: ids.map(i => [i, 200, 200]) });
  assert.match(saw(217, 209, 209), /use the Lucky Jewel/, "Calamari's tentacles"); assert.match(saw(56), /use the Lucky Jewel/, "Dodo against Bowser"); assert.match(saw(212), /use the Lucky Jewel/, "Magikoopa behind King Bomb"); assert.match(saw(47), /use the Lucky Jewel/); assert.match(saw(144), /use the Lucky Jewel/);
  assert.match(lit(209), /Lucky is on/); assert.match(lit(56), /Lucky is on/); assert.match(lit(212), /Lucky is on/); assert.match(lit(137), /Lucky is on/, "whoever is left");
  assert.match(fight(6, { exps: [84, 600, 470, 264, 95], foes: [[208, 1200, 1200]] }), /loud[^]*Mario over the limit/, "over is said before what the fight pays");
  assert.match(saw(137), /loud[^]*Run! 24 XP/, "the other Dodo isn't worth a use"); assert.doesNotMatch(saw(139, 47), /Lucky/, "Chester calls a Bahamutt too");
  assert.match(fight(6, { foes: [[160, 10, 10]] }), /Can’t read every enemy/, "nothing he can name");
});
// Reconstruct only counter readings from USA Snes9x, with a synthetic party and enemies.
await test("Level 3 Jump follows Spikey training, the one-frame carry, escape and a real reload", () => {
  let s;
  const html = () => S.view(s, { esc: String, l3: true });
  const field = (a, b, flags = [[0x7082, 0]]) => s = look({ flags, raw: [[0x1F8BD, [a, b]]] }, s);
  const fight = (a, b, c, d, round = 1) => s = look({ battle: 1, foes: [[1, 20, 20]], round, acc: 255,
  raw: [[0x1F8BD, [a, b]], [0xE010, [c, d]]] }, s);
  field(104, 1, []);
  assert.doesNotMatch(S.view(s, { esc: String }), /lv-training/, "off to start with");
  assert.match(html(), /Jump <b>209<\/b>\/250.*1 to 210, before Croco/);
  field(104, 1, WON.slice(0, 2)); assert.match(html(), /1 to 210<\/strong>/, "Croco is behind him"); field(104, 1, []);
  fight(104, 1, 0, 0, 0);
  assert.doesNotMatch(html(), /lv-training/, "no stale fight scratch at entry");
  fight(104, 1, 104, 1);
  assert.match(html(), /lv-training big/);
  fight(104, 1, 105, 0);
  assert.match(html(), /210<\/b>\/250.*210 done.*\+105/);
  fight(105, 0, 105, 0, 3);
  assert.equal(s.jumpCount, 210, "copy back before leaving never adds twice");
  field(105, 0, [[0x7055, 2]]);
  assert.match(html(), /40 to max/, "later progress also passes Mack");
  assert.doesNotMatch(html(), /lv-training big/);
  field(124, 1);
  fight(124, 1, 124, 1);
  fight(124, 1, 124, 1);
  assert.match(html(), /249<\/b>\/250.*1 to max/);
  fight(124, 1, 124, 0);
  assert.doesNotMatch(html(), /lv-training/, "half a carry");
  fight(124, 1, 125, 0);
  assert.match(html(), /250<\/b>\/250.*Maxed.*\+125/);
  fight(124, 1, 125, 1, 2);
  assert.equal(s.jumpCount, 250, "another cast toggles parity at cap");
  fight(125, 0, 125, 0, 3);
  field(125, 0);
  assert.equal(s.jumpCount, 250, "run saved the live count");
  for (let i = 0; i < 7; i++) field(125, i % 2);
  assert.doesNotMatch(html(), /lv-training/, "max notice retires");
  field(58, 0);
  fight(58, 0, 58, 0);
  fight(58, 0, 58, 1);
  assert.equal(s.jumpCount, 117);
  s = look({ battle: 11, music: 255, power: 58 }, s);
  assert.doesNotMatch(html(), /lv-training/);
  s = look({ battle: 53, music: 29 }, s);
  assert.equal(s, null);
  field(58, 0);
  assert.match(html(), /116<\/b>\/250.*134 to max/);
});
await test("Jump hides broken pairs and lost reads, stays small away from Spikey and ignores the Super Jump chain", () => {
  const view = s => S.view(s, { esc: String, l3: true });
  for (const pair of [[126, 0], [0, 2], [255, 255]]) assert.doesNotMatch(view(look({ raw: [[0x1F8BD, pair]] })), /lv-training/);
  const o = { battle: 1, foes: [[224, 480, 480]], power: 105 };
  const first = look(o, look({ power: 105 }));
  assert.ok(S.ranges(first).some(([a, n]) => a === 0xE010 && n === 2));
  assert.ok(!S.ranges(null).some(([a]) => a === 0xE010));
  const r = S.ranges(first), data = answer(memory(o), r);
  data.e010 = null;
  assert.doesNotMatch(view(S.decode(L.reader(r, data), first)), /lv-training/);
  for (const pair of [[127, 0], [105, 2], [104, 0]]) assert.doesNotMatch(view(look({ ...o, raw: [[0xE010, pair]] }, first)), /lv-training/);
  const second = look({ ...o, jumps: 1, raw: [[0xE010, [106, 0]]] }, first);
  const third = look({ ...o, jumps: 2, raw: [[0xE010, [106, 0]]] }, second);
  assert.equal(third.jumpCount, 212);
  assert.match(view(second), /lv-training"/);
  assert.doesNotMatch(view({ ...second, half: 1 }), /lv-training/);
  const win = look({ ...o, power: 106, foes: [[224, 0, 480, 192]], raw: [[0x1F8BE, [1]], [0xE010, [106, 1]]] }, third);
  assert.equal(win.jumpCount, 213);
  assert.equal(look({ raw: [[0x1F8BD, [106, 1]]] }, win).jumpCount, 213);
});
await test("FP goes down with each spell: a fight's own number, not the one saved as it ends", () => {
  const foe = [6, 9, 16], gone = [6, 0, 16, 0xC0], f = { battle: 1, fp: 40 };
  assert.equal(look({ fp: 40, fpNow: 4 }).fp, 40, "the last fight's number on the field");
  let s = look({ ...f, fpNow: 4, foes: [gone] }); assert.equal(s.fp, 40, "the last fight's number before this one is set up, or after a Star");
  s = look({ ...f, fpNow: 40, foes: [foe] }, s); assert.equal(s.fp, 40);
  s = look({ ...f, fpNow: 37, foes: [foe] }, s); assert.equal(s.fp, 37, "late");
  s = look({ ...f, fpNow: 34, foes: [gone] }, s); assert.equal(s.fp, 34, "back up when the last enemy falls");
  s = look({ ...f, fp: 34, fpNow: 34, foes: [gone] }, s); assert.equal(s.fp, 34);
  s = look({ fp: 34, fpNow: 34 }, s); assert.equal(s.fp, 34);
  assert.equal(look({ ...f, fpNow: 4, foes: [gone] }, s).fp, 40, "trusted from one fight to the next");
  s = look({ ...f, fpNow: 37, foes: [foe] }); assert.equal(look({ ...f, fp: 30, fpNow: 37, foes: [gone] }, s).fp, 30, "another fight with no look at the field between, or another state loaded");
  assert.equal(look({ ...f, fpNow: 99, foes: [foe] }).fp, 40, "more than he can have"); assert.equal(look({ ...f, fpNow: 4, fpNowMax: 70, foes: [foe] }).fp, 40, "a number from when his max was another");
});
await test("the strongest move: attack against defense, magic against magic defense, weakness, FP, and only what he knows", () => {
  // Mario hits for 20 and a Hammer's 10, his magic is 15 and 5 from the Jump Shoes: 45 with a Jump, 40 with a Fire Orb. A foe: [id, hp, max, flag, weak, blocks, defense, magic defense].
  const hit = (o, i = 0) => { const h = look({ battle: 1, spells: { 0: 0b11 }, ...o }).party[i].hit; return h && `${h.n} on ${h.on}`; }, foe = (o = {}) => [6, o.hp ?? 500, 500, o.flag ?? 0, o.weak ?? 0, o.blocks ?? 0, o.def ?? 0, o.mdef ?? 0], other = (o) => [255, ...foe(o).slice(1)];
  assert.equal(hit({ foes: [foe()] }), "Jump on Goomba", "45 against 30");
  assert.equal(hit({ foes: [foe({ mdef: 10 })] }), "Attack on Goomba", "35 against 30 isn't worth the FP");
  assert.equal(hit({ foes: [foe({ def: 20, mdef: 20 })] }), "Jump on Goomba", "a hard shell");
  assert.equal(hit({ foes: [foe({ weak: 0x40 })] }), "Fire Orb on Goomba"); assert.equal(hit({ foes: [foe({ weak: 0x40 })], fp: 4 }), "Jump on Goomba", "no FP for it");
  assert.equal(hit({ foes: [foe({ weak: 0x40 })], spells: {} }), "Attack on Goomba", "a special he hasn't learned");
  assert.equal(hit({ foes: [foe({ blocks: 0x80, mdef: 5 })], acc: 0xFF }), "Attack on Goomba"); assert.equal(hit({ foes: [foe({ blocks: 0x80 })] }), "Jump on Goomba", "Jump Shoes get past a block");
  assert.equal(hit({ foes: [foe({ weak: 0x40 })], fp: 3, acc: 79 }), "Fire Orb on Goomba", "half price"); assert.equal(hit({ foes: [foe()], slotHp: 0 }), null, "no HP, whatever the flag says"); assert.equal(hit({ foes: [foe({ hp: 25 })] }), "Attack on Goomba", "a plain attack is enough");
  assert.equal(hit({ foes: [foe({ def: 25 }), other({ weak: 0x40 })] }), "Fire Orb on Culex", "which of two"); assert.equal(hit({ foes: [foe({ flag: 0xC0, hp: 0 }), other()] }), "Jump on Culex", "a beaten one");
  assert.equal(hit({ foes: [0, 0, 0].map(() => foe({ def: 70, mdef: 15 })), spells: { 4: 1 << 21 }, party: [4, 0, 3] }, 4), "Thunderbolt on all");
  assert.equal(hit({ foes: [foe({ mdef: 10 })], power: 3 }), "Jump on Goomba", "a Jump that has grown"); assert.equal(hit({ foes: [foe({ mdef: 10 })], round: 6 }), "Attack on Goomba", "defending for six rounds does not train Jump"); assert.equal(hit({ foes: [foe({ hp: 200, max: 200, mdef: 10 })], power: 120, spells: { 0: 0b101 } }), "Jump on Goomba", "the bonus is Jump's alone: past it, Super Jump is the weaker one"); assert.equal(hit({ foes: [foe({ hp: 200, max: 200, mdef: 10 })], power: 0, spells: { 0: 0b101 } }), "Super Jump on Goomba");
  assert.equal(hit({ foes: [foe()], st: 1 }), "Attack on Goomba", "muted"); assert.equal(hit({ foes: [foe()], st: 2 }), null, "asleep"); assert.equal(hit({ foes: [foe({ mdef: 10 })], st: 64 }), "Jump on Goomba", "a scarecrow can't attack"); assert.equal(look({}).party[0].hit, undefined);
  // Bowyer shoots a button. The byte is asked for once the fight is on, and what's left there after it means nothing.
  const during = (o) => look({ battle: 1, spells: { 0: 0b11 }, ...o }, look({ battle: 1, foes: [foe()] })), locked = (o) => { const h = during(o).party[0].hit; return h && h.n; };
  assert.equal(locked({ foes: [foe()] }), "Jump"); assert.equal(locked({ foes: [foe()], locked: 2 }), "Attack", "specials are locked"); assert.equal(locked({ foes: [foe({ mdef: 10 })], locked: 1 }), "Jump", "attacks are locked"); assert.equal(locked({ foes: [foe()], locked: 4 }), "Jump", "only items are");
  assert.equal(locked({ foes: [foe()], locked: 3 }), null, "nothing left to pick"); assert.equal(locked({ foes: [foe()], locked: 1, st: 1 }), null, "muted, and attacks locked"); assert.equal(locked({ foes: [foe()], locked: 1, fp: 2 }), null, "no FP for the only thing left");
  assert.match(S.view(during({ foes: [foe()], locked: 4 }), { esc: String, foes: true }), /class="lv-heal off"/); assert.doesNotMatch(S.view(during({ foes: [foe()], locked: 3 }), { esc: String, foes: true }), /lv-heal off/); assert.equal(look({ locked: 7 }).locked, 0);
  const on = during({ foes: [foe()], locked: 2 }), r = S.ranges(on), lost = { ...answer(memory({ battle: 1, foes: [foe()], spells: { 0: 0b11 } }), r), 724: null }; assert.equal(S.decode(L.reader(r, lost), on).party[0].hit.n, "Attack", "one lost answer isn't an unlocked button");
  const s = look({ battle: 1, foes: [foe(), other()], spells: { 0: 1 } }), html = (foes) => S.view(s, { esc: x => x, foes });
  assert.match(html(true), /lv-hit"><b>Jump<\/b> on Goomba</); assert.ok(!/lv-hit/.test(html(false)), "given away while enemies are hidden");
});
await test("experience: what's left for the next level in words on the field, only the line in a fight, nothing at the top level", () => {
  const xp = (o) => { const html = S.view(look(o), { esc: x => x }).split("lv-party rest")[0].split("lv-stats")[0]; return [[...html.matchAll(/lv-xp">([^<]*)</g)].map(m => m[1]), [...html.matchAll(/class="bar xp"><i style="width:([\d.]+)%/g)].map(m => Math.round(m[1]))]; };
  const o = { joined: [0, 4, 3], levels: [17, 16, 14, 13, 1], exps: { 0: 2785, 3: 1500, 4: 8 } };   // Mario is between 2660 and 3060, Geno 1360 and 1640, Mallow 0 and 16
  assert.deepEqual(xp(o), [["275 XP to go", "140 XP to go", "8 XP to go"], [31, 50, 50]]);
  assert.deepEqual(xp({ ...o, battle: 1, foes: [[6, 9, 16]] }), [[], [31, 50, 50]], "words in a fight");
  assert.deepEqual(xp({ ...o, levels: [30, 16, 14, 13, 1], exps: { ...o.exps, 0: 9999 } }), [["140 XP to go", "8 XP to go"], [50, 50]], "a next level after the last");
  assert.deepEqual(xp({ ...o, exps: { ...o.exps, 0: 3100 } })[0][0], "0 XP to go", "a level he's about to get");
});
await test("who has joined: the game's own list, checked against experience and the menu", () => {   // each case seen in a whole recorded game, or in the emulator
  const NEW = [0, 600, 470, 234, 30], part = (tag, html) => [...new Set((html.split(tag)[1] || "").split("lv-purse")[0].split("lv-stats")[0].match(/Mario|Toadstool|Bowser|Geno|Mallow/g) || [])].join("+");
  // `with`: who has gained experience, which only happens to people who have joined.
  const names = ({ with: got = [1, 2, 3, 4], ...o }) => { const html = S.view(look({ exps: NEW.map((x, i) => x + (got.includes(i) ? 9 : 0)), ...o }), { esc: x => x }); return [part("lv-team", html), part("lv-party rest", html)].join(" / "); };
  assert.equal(names({ joined: [0, 4, 3], with: [4, 3] }), "Mario+Geno+Mallow / ", "the bench has people who haven't joined");
  assert.equal(names({ joined: [0, 4, 3, 2], with: [4, 3, 2] }), "Mario+Geno+Mallow / Bowser");
  assert.equal(names({ joined: [0, 4, 3, 2, 1], party: [0, 2, 1] }), "Mario+Toadstool+Bowser / Mallow+Geno", "a swap in the menu shows at once");
  assert.equal(names({ joined: [0, 2, 1, 4, 3], party: [0, 2, 1] }), "Mario+Toadstool+Bowser / Mallow+Geno", "the bench in the menu's order");
  assert.equal(names({ joined: [0, 4, 3], party: [0, 4, 2], with: [4, 3] }), "Mario+Bowser+Mallow / Geno", "Bowser just joined, and the list doesn't know yet");
  assert.equal(names({ joined: [0], party: [0], with: [4] }), "Mario+Mallow / ", "Mallow's first fight");
  assert.equal(names({ joined: [0, 4], party: [0, 3], with: [4] }), "Mario+Geno+Mallow / ", "someone in the party who hasn't fought yet");
  // Just loaded: the places are junk and the list is empty, so with more than three it can't tell who is active.
  assert.equal(names({ joined: [], party: [], with: [4, 3] }), "Mario+Geno+Mallow / "); assert.equal(names({ joined: [], party: [] }), "Mario / Toadstool+Bowser+Geno+Mallow");
  // The title screen's demo leaves Mario, Mallow and Geno behind, with 200 HP each.
  const demo = { joined: [0, 4, 3], party: [4, 0], max: 200 };
  assert.equal(names({ ...demo, maxes: { 0: 20, 4: 20 }, hp: 20, with: [] }), "Mario / ", "a new save after the demo");
  assert.equal(names({ ...demo, maxes: { 0: 210, 4: 210 }, with: [4, 3] }), "Mario+Geno+Mallow / ", "a strong save after the demo");
  assert.equal(names({ ...demo, maxes: { 0: 210, 4: 210 } }), "Mario / Toadstool+Bowser+Geno+Mallow", "the demo's three taken for his");
});
await test("the whole party from the first second after loading a save, and never another save's", () => {   // the order of things as followed in an emulator, with real saves
  const NEW = [0, 600, 470, 234, 30], ALL = { with: [1, 2, 3, 4], maxes: { 0: 180, 1: 180, 2: 180, 3: 180, 4: 180 } };
  const at = ({ with: got = [], ...o }, prev = null) => look({ joined: [], party: [], exps: NEW.map((x, i) => x + (got.includes(i) ? 9 : 0)), ...o }, prev);
  const who = (s) => [s.party.filter(p => p.in).map(p => p.n).join("+") || "Mario", s.bench.map(i => s.party[i].n).join("+")].join(" / "), CREW = [0, 3, 1, 4, 2], TEAM = "Mario+Toadstool+Geno / Mallow+Bowser";
  let s = at({ ...ALL, saved: CREW }); assert.equal(who(s), TEAM); assert.equal(who(at({ ...ALL, saved: CREW }, s)), TEAM);
  assert.match(S.view(s, { esc: x => x }), /lv-team n3">/, "three plates at once");
  assert.equal(who(at({ with: [4], saved: [0, 4, 3] })), "Mario+Geno+Mallow / ", "Geno joined just before the save and hasn't fought");
  assert.equal(who(at({ with: [1, 3, 4], saved: [0, 4, 3, 1, 2] })), "Mario+Geno+Mallow / Toadstool+Bowser", "nor has Bowser, on the bench");
  // Before the first fight he opens the menu, swaps, and saves.
  s = at({ ...ALL, saved: CREW, party: [0, 3, 1] }, s); assert.equal(who(s), TEAM);
  s = at({ ...ALL, saved: CREW, party: [0, 4, 1] }, s); assert.equal(who(s), "Mario+Toadstool+Mallow / Geno+Bowser", "a swap shows at once");
  s = at({ ...ALL, saved: CREW, party: [0, 4, 1] }, s); assert.equal(who(s), "Mario+Toadstool+Mallow / Geno+Bowser", "and stays");
  s = at({ ...ALL, saved: [0, 4, 1, 3, 2], party: [0, 4, 1] }, s); assert.equal(who(s), "Mario+Toadstool+Mallow / Geno+Bowser", "saved");
  s = at({ ...ALL, saved: [0, 4, 1, 3, 2], party: [0, 2, 1] }, s); assert.equal(who(s), "Mario+Toadstool+Bowser / Mallow+Geno", "swapped again");
  s = at({ ...ALL, saved: [0, 4, 1, 3, 2], party: [0, 2, 1], battle: 1, foes: [[6, 5, 16]] }, s); assert.match(who(s), /^Mario\+Toadstool\+Bowser/);
  assert.equal(who(at({ ...ALL, saved: [0, 4, 1, 3, 2], party: [0, 2, 1], joined: [0, 2, 1, 3, 4] }, s)), "Mario+Toadstool+Bowser / Geno+Mallow", "the game's own list, once a fight has written it");
  // After a reset the places still hold whoever played before. The title screen in between gives null.
  assert.equal(at({ ...ALL, saved: CREW, music: 0x1D }), null);
  assert.equal(who(at({ saved: [0], party: [0, 2, 1] })), "Mario / ", "a younger file after an older one");
  assert.equal(who(at({ with: [4], saved: [0, 4], party: [0, 2, 1] })), "Mario+Mallow / ");
  assert.equal(who(at({ ...ALL, saved: CREW, party: [0] })), TEAM, "an older file after a younger one");
  assert.equal(who(at({ ...ALL, saved: CREW, party: [0, 2, 4] })), TEAM, "the same file again, after a swap that wasn't saved");
  const fresh = at({ saved: [], party: [0, 2, 1] }); assert.equal(who(fresh), "Mario / ", "a new game after another file");
  assert.equal(who(at({ saved: [], party: [0] }, fresh)), "Mario / "); assert.equal(who(at({ saved: [], party: [0, 4], with: [4], joined: [0, 4] }, fresh)), "Mario+Mallow / ");
  assert.equal(who(at({ ...ALL, saved: CREW, party: [0, 4, 3], joined: [0, 4, 3], max: 200 })), TEAM, "after the title screen's demo");
  // A save state: straight from one game into another, with no title screen between.
  const late = at({ ...ALL, saved: CREW, joined: [0, 2, 1, 3, 4], party: [0, 2, 1] }); assert.equal(who(late), "Mario+Toadstool+Bowser / Geno+Mallow", "well into a game the saved party is old news");
  assert.equal(who(at({ with: [4], saved: [0, 4], party: [0, 2, 1] }, late)), "Mario+Mallow / ");
  assert.equal(who(at({ ...ALL, saved: CREW, party: [0, 4, 3] }, late)), TEAM, "the same save, from just after it was loaded");
  assert.equal(who(at({ with: [4], saved: [0, 4], party: [0, 2] }, s = at({ ...ALL, saved: CREW, party: [0, 3, 1] }))), "Mario+Mallow / ", "the places changed, but so did the save");
  // In doubt, only what the game says elsewhere.
  for (const [bad, why] of [[[1, 0, 2], "without Mario first"], [[0, 3, 3], "someone twice"], [[0, 7], "nobody's number"], [[0, 4], "without people who have fought"]]) assert.equal(who(at({ ...ALL, saved: bad })), "Mario / Toadstool+Bowser+Geno+Mallow", why);
  const ask = S.ranges(null), blind = answer(memory({ joined: [], party: [], saved: CREW }), ask); blind["1fbc2"] = null; const no = S.decode(L.reader(ask, blind), null); assert.equal(who(no), "Mario / Toadstool+Bowser+Geno+Mallow", "not shared");
  assert.equal(who(S.decode(L.reader(ask, blind), at({ ...ALL, saved: CREW }))), TEAM, "one lost answer");
});
await test("a new game's empty bag: the Waste Basket is a button, not an item", () => {   // seen on the Thor
  const s = look({ bag: [160] });
  assert.deepEqual(plain([s.bag, s.room]), [[], 29]);
  assert.deepEqual(plain(look({ bag: [172, 160] }).bag), [{ n: "Fireworks", x: 1 }]);
});
await test("a fight borrows the story's memory: warnings, boxes and what's too late stay as they were before it", () => {
  const field = look({ flags: [[0x7081, 3], [0x7066, 7]], boxes: 2, chests: [10, 11] }), said = (s) => plain([s.miss, s.opened, s.boxes, s.off, s.thump, s.tip, s.jump30, S.warn(s, null).map(w => w.a + w.level)]);
  const fight = look({ flags: [[0x7081, 3], [0x7066, 7]], boxes: 2, chests: [10, 11], battle: 1, foes: [[6, 5, 16]] }, field), later = look({ battle: 1, foes: [[6, 0, 16, 0xC0]] }, fight);
  assert.ok(field.miss.includes("gone") && field.opened.length === 2); assert.deepEqual(said(fight), said(field)); assert.deepEqual(said(later), said(field));
  assert.deepEqual(said(look({ flags: [[0x7081, 3], [0x7066, 7]], boxes: 2, chests: [10, 11] }, later)), said(field));
  const cold = look({ battle: 1, foes: [[6, 5, 16]] }); assert.equal(cold.miss, null, "opened in a fight: nothing is known yet"); assert.deepEqual(plain(S.warn(cold, null)), []); S.view(cold, { esc: String, boxes: true });
});
await test("the game's unnamed helpers aren't enemies, and a new cartridge isn't a save yet", () => {
  assert.deepEqual(plain(look({ battle: 1, foes: [[160, 10, 10], [244, 320, 320], [175, 5, 5]] }).foes.map(f => f.n)), ["Bowser", "Magidragon"]);
  assert.equal(look({ boxes: 255 }), null);
});
await test("a new save after the title demo's fight: Mario alone, not the demo's party", () => {   // seen on the Thor's double
  const names = (o) => plain(look(o).party.filter(p => p.in).map(p => p.n));
  assert.deepEqual(names({ levels: [1, 9, 8, 6, 2], hp: 20, max: 200, maxes: { 0: 20, 4: 20 }, party: [4, 0] }), []);
  assert.deepEqual(names({ max: 180, maxes: { 0: 185 }, party: [4, 0] }), ["Mario", "Mallow"], "a level gained since the last fight");
});
await test("a box just opened: only in its own room, and only when nothing else about the boxes changed", () => {
  const shop = [0x18, 24, 15, 37, 24], at = (chests, o = {}, prev = null) => look({ boxes: chests.length, chests, in: shop, ...o }, prev), one = at([1]);   // chest 1 is box 1, 10 and 11 are boxes 2 and 3 in the shop's basement
  assert.deepEqual(plain([S.found(null, one), S.found(one, null), S.found(one, at([1])), S.found(one, at([1, 10])), S.found(one, at([1, 10, 11]))]), [[], [], [], [2], [2, 3]]);
  assert.deepEqual(plain(S.found(one, at([1, 78]))), [], "box 4 is in Bandit's Way"); assert.deepEqual(plain(S.found(one, at([1, 10, 78]))), [], "another save"); assert.deepEqual(plain(S.found(at([1, 10]), one)), [], "an earlier state");
  assert.deepEqual(plain(S.found(at([1, 78]), at([1, 10]))), [], "one more and one less"); assert.deepEqual(plain(S.found(at([1], { in: null }), at([1, 10], { in: null }))), [], "a room it can't tell");
  // The mark and the game's count change a moment apart, and a fight in between keeps what was known.
  const half = at([1, 10], { boxes: 1 }, one); assert.deepEqual(plain(S.found(one, half)), []); assert.deepEqual(plain(S.found(half, at([1, 10], {}, half))), [2]);
  const fight = at([1], { battle: 1, foes: [[6, 5, 16]] }, one); assert.deepEqual(plain([S.found(one, fight), S.found(fight, at([1], {}, fight))]), [[], []]);
  assert.deepEqual(plain(S.found(at([1]), at([1, 10], { in: null }))), [], "a later save state, somewhere else");
});
await test("title screen, file select and junk are not a game", () => {
  for (const o of [{ music: 0x1D }, { music: 0x36 }, { lv: 0 }, { lv: 0x56 }, { hp: 500 }, { fp: 90 }, { fpMax: 200, fp: 1 }]) assert.equal(look(o), null, JSON.stringify(o));
  const r = S.ranges(null);
  assert.equal(S.decode(L.reader(r, {}), null), null, "nothing readable");
});
await test("half an answer in a fight changes nothing: without the battle flag it can't be read", () => {
  const field = look({ flags: [[0x7081, 3], [0x7066, 7]] }), o = { battle: 1, foes: [[6, 5, 16]] }, s = look(o, field), r = S.ranges(s), a = answer(memory(o), r); a["3021"] = null;
  let t = s; const half = () => { t = S.decode(L.reader(r, a), t); return t; };
  assert.deepEqual(plain({ ...half(), half: undefined }), plain(s)); for (let i = 0; i < 4; i++) assert.ok(half()); assert.equal(half(), null, "old numbers can't stay up for good"); assert.equal(half(), null);
  for (const k of ["1f800", "1d04", "fa00"]) { const b = answer(memory(o), r); b[k] = null; assert.equal(S.decode(L.reader(r, b), s).coins, 512, "one lost answer blanked the page"); }
});
await test("save flags out of reach: the rest still shows", () => {
  const r = S.ranges(null), a = answer(memory(), r); a["23020"] = null;
  const s = S.decode(L.reader(r, a), null);
  assert.deepEqual([s.coins, s.boxes, s.thump, s.tip], [512, null, null, null]);
  assert.ok(!S.goals(s, null).some(g => g.boxes));
});
await test("a battle: HP from the fight, status, and enemies only when asked", () => {
  const s = look({ battle: 1, slotHp: 30, foes: [[6, 5, 16], [255, 4096, 4096]] });
  assert.deepEqual(plain(s.party[0]), { n: "Mario", i: 0, lv: 20, hp: 30, max: 180, exp: 0, own: [20, 10, 15, 10, 25], cap: 180, gear: ["Hammer", null, "Jump Shoes"], in: true, down: false, st: ["Poison"], hit: { n: "Attack", on: "Culex" } });
  assert.deepEqual(plain(s.foes), [{ n: "Goomba", hp: 5, max: 16, down: false, weak: [], blocks: [] }, { n: "Culex", hp: 4096, max: 4096, down: false, weak: [], blocks: [] }]);
  const opts = { esc: String };
  assert.ok(!/Goomba|4096/.test(S.view(s, opts)), "enemy HP is off to start with");
  assert.match(S.view(s, { ...opts, foes: true }), /Goomba[\s\S]*5\/16/);
});
await test("enemies are listed as they stand on the game's screen, not as the game keeps them", () => {
  const at = (id, x, y, hp = 20) => [id, hp, 80, hp ? 0 : 0xC0, 0, 0, 0, 0, [x, y]], names = (...foes) => plain(look({ battle: 1, foes }).foes.map(f => f.n));
  assert.deepEqual(names(at(6, 167, 135), at(49, 167, 111), at(1, 215, 135)), ["Frogog", "Goomba", "Spikey"], "Bandit's Way, as Jonny saw it");
  assert.deepEqual(names(at(6, 167, 135), at(49, 167, 111, 0), at(1, 215, 135)), ["Frogog", "Goomba", "Spikey"], "a beaten one keeps its place");
  assert.deepEqual(names(at(1, 215, 119), at(6, 151, 143)), ["Goomba", "Spikey"], "left before high"); assert.deepEqual(names(at(6, 0, 0), at(49, 0, 0), at(1, 0, 0)), ["Goomba", "Frogog", "Spikey"], "nothing to go by");
  const html = S.view(look({ battle: 1, foes: [at(6, 215, 135, 11), at(49, 183, 111), at(6, 151, 119, 7)] }), { esc: String, foes: true }).split('class="lv-foes')[1];
  assert.match(html, /Goomba[\s\S]*Frogog/); assert.deepEqual([...html.matchAll(/<em>(\d+)<\/em><\/span>/g)].map(x => x[1]), ["7", "11"], "the bars of a shared row too");
});
await test("weaknesses: which bit is which element, and only when asked", () => {   // each bit seen doubling or stopping a real spell
  const s = look({ battle: 1, foes: [[6, 5, 16, 0, 0x50, 0x80], [6, 5, 16, 0, 0xA0], [6, 5, 16], [6, 0, 16, 0xC0, 0x10]] }), words = (x) => x.replace(/<[^>]+>/g, "");
  assert.deepEqual(plain(s.foes.map(f => [f.weak, f.blocks])), [[["Ice", "Fire"], ["Jump"]], [["Thunder", "Jump"], []], [[], []], [["Ice"], []]]);
  assert.ok(!/weak to/.test(S.view(s, { esc: String })), "given away without asking");
  assert.deepEqual([...S.view(s, { esc: String, foes: true }).matchAll(/<span class="lv-weak">(.*?)<\/span>/g)].map(x => words(x[1])), ["weak to Ice Fire · blocks Jump", "weak to Thunder Jump", "no weakness"]);   // a beaten one says nothing
});
await test("a fight: enemies that are the same share a row, and what's left to heal with shows by what it's for", () => {
  const v = (o) => S.view(look({ battle: 1, ...o }), { esc: String, foes: true }), words = (x) => x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), foes = (h) => words(h.split('class="lv-foes')[1].split('<p class="lv-heal"')[0]).replace(/^[^>]*>\s*/, "");
  assert.equal(foes(v({ foes: [[68, 150, 150, 0, 0x20], [114, 756, 1000], [68, 40, 150, 0, 0x20], [68, 0, 150, 0xC0, 0x20]] })), "Poundette ×3 weak to Thunder 150 each 150 40 0 Director no weakness 756/1000");
  assert.equal(foes(v({ foes: [[181, 0, 2000, 0xC0], [181, 7000, 8000]] })), "Smithy 0/2000 Smithy no weakness 7000/8000", "two forms are two enemies");
  assert.match(v({ foes: [[68, 0, 150, 0xC0], [68, 0, 150, 0xC0]] }), /foe down"/);
  const heal = (o) => words(v({ foes: [[6, 5, 16]], ...o }).split('<p class="lv-heal">')[1].split("</p>")[0]);
  assert.equal(heal({ bag: [98, 98, 101, 102, 103, 113, 96] }), "HP Max Mushroom ×2 Mushroom FP Royal Syrup Revive Pick Me Up Cure Able Juice", "bombs don't heal");
  assert.equal(heal({ bag: [118, 119, 120, 108] }), "HP Yoshi Candy Froggie Drink Muku Cookie HP + FP Kerokero Cola");
  assert.equal(heal({ bag: [] }), "No healing items in the bag.");   // Croco takes them all in Moleville
  assert.ok(!/Coins/.test(v({ foes: [[6, 5, 16]] })) && /Coins/.test(S.view(look(), { esc: String })));
});
await test("the story moves the guide on by itself: every step it names is the guide's, and a fight can't unsettle it", () => {
  const guide = JSON.parse(readFileSync(new URL("../hunts.json", import.meta.url), "utf8")).hunts.find(h => h.id === S.id), steps = guide.beat.parts.flatMap(p => p.a);
  assert.deepEqual(Object.keys(S.STORY).filter(n => !steps.some(a => a.n === n)), [], "a step the guide doesn't have");
  assert.deepEqual(plain(S.done(look())), []); assert.deepEqual(plain(S.done(null)), []);
  const s = look({ flags: [[0x7065, 1], [0x7052, 6], [0x704D, 3]] }), want = ["Opening castle", "Mushroom Way", "Chase the thief"];
  assert.deepEqual(plain(S.done(s)), want); assert.deepEqual(plain(S.done(look({ battle: 1, foes: [[6, 5, 16]] }, s))), want, "a fight borrows that memory");
  const v = (o, x) => S.view(look(o), { esc: String, next: "Beat the boss in the castle", ...x });
  assert.match(v(), /<dt>Next<\/dt><dd>Beat the boss in the castle<\/dd>/); assert.ok(!/lv-way/.test(S.view(look(), { esc: String })), "an empty panel");
  assert.ok(!/<dt>Next/.test(v({ battle: 1, foes: [[6, 5, 16]] })));
});
await test("what must never be sold is said out loud once he has it, and folded away until then", () => {
  const left = ["Right Is Always Right", "Nothing Can Stop Us Now!"].map(n => ({ n })), s = look(), loud = (held) => S.view({ ...s, held }, { esc: String, left }).split("<details")[0];
  for (const id of [31, 93, 96]) assert.ok(s.held.includes(id), `equipped, spare and in the bag all count: ${id}`); assert.ok(look({ key: 174 }).held.includes(174), "key items too");
  assert.ok(!/no deadline/.test(loud([]))); assert.ok(/Bright Card/.test(loud([174])) && !/Frying Pan/.test(loud([174])));
  assert.match(S.view({ ...s, held: [174] }, { esc: String }), /Bright Card/, "with the achievement list unknown too");
  assert.match(loud([33]), /Lazy Shell weapon/); assert.ok(!/Lazy Shell/.test(loud([70])), "the armor has the same name");
});
await test("the next box is the first one still shut that he can still get", () => {
  const box = (o, left) => (S.view(look(o), { esc: String, left }).match(/<dt>Box<\/dt><dd>(.*?)<\/dd>/) || [])[1];
  assert.match(box({ flags: [], boxes: 0, chests: [] }), /^Mushroom Kingdom: Castle hall/);
  assert.match(box({ flags: [[0x7081, 3]], boxes: 0, chests: [] }), /^Mushroom Kingdom: Item shop basement, left/, "box 1 is gone");
  assert.equal(box({ flags: [], boxes: 0, chests: [] }, []), undefined, "he has it already");
});
await test("enemies that haven't joined the fight yet aren't given away; beaten ones stay", () => {   // Yaridovich, seen on the Thor
  const s = look({ battle: 1, foes: [[165, 557, 800], [146, 180, 180, 0xC0], [146, 0, 180, 0xC0]] });
  assert.deepEqual(plain(s.foes), [{ n: "Yaridovich", hp: 557, max: 800, down: false, weak: [], blocks: [] }, { n: "Drill Bit", hp: 0, max: 180, down: true, weak: [], blocks: [] }]);
});
await test("the Super Jump count climbs from 0 with each try and says at once when one is missed", () => {   // $22CEB: followed through whole tries on Beast and in his own
  let s = null; const step = (o) => { s = look({ battle: 1, ...o }, s); return s.jumps; };
  assert.deepEqual([96, 96, 0, 1, 2, 4, 5, 5].map(j => step({ jumps: j })), [null, null, null, null, 2, 4, 5, 5], "whatever was there first, then a try");
  const lost = () => { const a = answer(memory({ battle: 1, jumps: 5 }), S.ranges(s)); a["22ceb"] = null; s = S.decode(L.reader(S.ranges(s), a), s); };
  for (let i = 0; i < 5; i++) lost(); assert.deepEqual([s.jumps, s.ended], [5, 0], "lost answers");
  assert.deepEqual([step({ jumps: 6 }), step({ jumps: 255 }), s.ended, step({ jumps: 255 }), s.ended], [6, 6, 1, 6, 2], "missed");
  for (let i = 0; i < 12; i++) step({ jumps: 255 }); assert.match(S.view(s, { esc: String, coach: { v: "late", f: 2, n: 6, lean: 0 } }), /<b>6<\/b><span>Super Jumps this try, best 42. Too late by 2 frames/);
  assert.deepEqual([step({ jumps: 0 }), step({ jumps: 255 })], [null, null], "the next try starts over"); assert.equal(step({ jumps: 60 }), null, "a state was loaded");
  assert.equal(step({ battle: 0, jumps: 61 }), null); assert.equal(step({ jumps: 62 }), null, "the next fight");
});
await test("the coach's answer reaches the page only when it can be one", async () => {
  const say = (x) => { ctx.fetch = async () => ({ json: async () => x }); return L.coach(); }, good = { n: 16, v: "early", f: 1, off: 35, lean: 14, age: 300 };
  assert.deepEqual(plain(await say(good)), { v: "early", n: 16, f: 1, lean: 14 });
  for (const bad of [null, {}, { ...good, f: "<img src=x>" }, { ...good, n: 101 }, { ...good, v: "constructor" }, { ...good, age: 9000 }, { ...good, lean: null }]) assert.equal(await say(bad), null, JSON.stringify(bad));
});
await test("a running chain fills the screen, a miss says what the coach saw, and then the fight comes back", () => {
  let s = null; const text = (coach = null) => S.view(s, { esc: String, coach }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), step = (jumps, coach) => { s = look({ battle: 1, best: 15, jumps }, s); return text(coach); }, big = () => /lv-chain/.test(S.view(s, { esc: String }));
  step(0); step(1); assert.ok(!big(), "one jump is not a chain yet");
  for (const j of [2, 3, 4]) step(j); assert.match(step(5), /^5 14 30 100 best 15 Tighter each jump until 14 11 to a new best$/);
  for (let j = 6; j < 14; j++) step(j); assert.match(step(14), /Tightest now, same beat to 100 2 to a new best/); step(15);
  assert.match(step(16), /best 15 .*New best! 14 to 30/); for (let i = 0; i < 20; i++) step(16); assert.ok(big(), "between two jumps, or paused"); assert.equal(s.ended, 0);
  assert.match(step(255), /^16 14 30 100 best 15 Missed New best!$/, "no coach running");
  assert.match(text({ v: "early", f: 1, n: 17, lean: 14 }), /^17 Too early by 1 frame 14 30 100 best 15 Your good ones run early too. Let the whole beat come later. New best!$/, "the coach's count is the exact one");
  assert.match(text({ v: "early", f: 2, n: 16, lean: 3 }), /Too early by 2 frames .* Wait a hair longer/); assert.match(text({ v: "twice", f: 0, n: 16, lean: 0 }), /Pressed twice .* One per jump/); assert.match(text({ v: "none", f: 0, n: 16, lean: 0 }), /No press /);
  for (let i = 0; i < 11; i++) step(255); assert.ok(!big(), "the fight comes back"); assert.match(text(), /16 Super Jumps this try, best 16/);
  step(0); step(1); assert.match(step(2), /best 16 .* 15 to a new best/, "the last try's best counts before the game saves it");
  for (let i = 3; i <= 99; i++) step(i); assert.match(step(100), /All 100!$/); step(255); assert.match(text({ v: "none", n: 100 }), /All 100!$/);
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
// Level-up screens. The amounts are ones seen on real level-up screens.
await test("each level favours one of the three picks, in turn", () => {
  const p = (i, lv) => S.picks(i, lv).map(x => `${x.n}${x.best ? "*" : ""} ${x.gain.map(g => g[1]).join("/")}`).join(", ");
  assert.equal(p(0, 3), "POW* 2/1, HP 3, S 1/1"); assert.equal(p(0, 4), "POW 1/1, HP* 4, S 1/1"); assert.equal(p(0, 5), "POW 1/1, HP 3, S* 3/1");
  assert.equal(p(2, 9), "POW* 2/1, HP 1, S 1/1"); assert.equal(p(4, 3), "POW* 3/1, HP 4, S 1/1"); assert.equal(p(4, 5), "POW 1/1, HP 4, S* 2/1");
  assert.equal(p(3, 7), "POW 1/1, HP* 6, S 1/1"); assert.equal(p(1, 10), "POW 1/1, HP* 9, S 1/1");
  for (let i = 0; i < 5; i++) for (let lv = 2; lv <= 30; lv++) { const x = S.picks(i, lv), b = x.filter(y => y.best); assert.equal(b.length, 1); assert.ok(b[0].gain[0][1] > b[0].usual, `${i} at ${lv}`); }
});
await test("a level-up follows the game from member to member", () => {
  const won = { battle: 1, party: [4, 2, 0], foes: [[6, 0, 16, 0xC0]] }, up = (s) => s.up && s.up.todo.map(x => `${x.i}:${x.lv}${x.done ? "!" : x.grown ? "*" : ""}`).join(" ");
  const before = [2, 9, 8, 6, 3], after = [4, 10, 9, 6, 3], own = (d) => [20 + d, 10 + d, 15 + d, 10 + d, 25];
  let s = look({ ...won, foes: [[6, 5, 16]], levels: before }); const next = (over) => { s = look({ ...won, levels: after, ...over }, s); return up(s); };
  assert.equal(up(s), null); assert.equal(next({ levels: before }), null);
  assert.equal(next({}), "0:3 0:4 2:9 1:10"); assert.match(S.view(s, { esc: String }), /class="g0 best new"/);   // Mario, who fought, the bench
  assert.equal(next({ own: { 0: own(2) } }), "0:3* 0:4 2:9 1:10");
  assert.match(S.view(s, { esc: String }), /class="g0 best"><i class="u0">POW<\/i>/);
  assert.equal(next({ own: { 0: own(2) }, maxes: { 0: 183 } }), "0:4 2:9 1:10");   // picked HP
  // Two screens between looks: his pick and the growth after it land together.
  assert.equal(next({ own: { 0: own(5) }, maxes: { 0: 190 } }), "0:4* 2:9 1:10");
  const m = { 0: 190 }, mid = s, bench = [24, 14, 18, 13, 25];                          // the bench came before Bowser, which we couldn't know
  assert.equal(next({ own: { 0: own(5), 1: bench }, maxes: m }), "1:10* 2:9");
  assert.equal(next({ own: { 0: own(5), 1: [25, 15, 18, 13, 25] }, maxes: m }), "2:9");
  const last = { own: { 0: own(5), 1: [25, 15, 18, 13, 25], 2: [29, 19, 24, 17, 25] }, maxes: m };
  const row = () => [...S.view(s, { esc: String }).matchAll(/<div class="g\d( on)?"><dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(x => x[2] + " " + x[3].replace(/<[^>]+>/g, "") + (x[1] ? "!" : "")).join(", ");
  assert.equal(next(last), "2:9*"); assert.equal(row(), "Attack 29+2!, Defense 19+1!, Max HP 180+1, Mg.Attack 24+1, Mg.Defense 17+1", "every pick's change, on the right stat");
  assert.equal(next({ ...last, maxes: { ...m, 2: 200 } }), "2:9!"); assert.equal(row(), "Attack 29, Defense 19, Max HP 200, Mg.Attack 24, Mg.Defense 17", "still adds a bonus after the pick");   // the last stays up
  assert.equal(next({ ...last, battle: 0 }), null);
  // Fast forward: two members grow between looks, so the first of them is done.
  s = mid; assert.equal(next({ own: { 0: own(5), 1: bench, 2: own(9) }, maxes: m }), "1:10*");
  // Back to an earlier saved state on these screens: nothing left over from before.
  s = mid; assert.equal(next({ levels: before }), null); s = mid; assert.equal(next({}), null);
  // The game's own list gives the order when it has the three who fought up front; if not, only the bench's.
  const line = (joined, party) => { const o = { battle: 1, party, joined }; return up(look({ ...o, foes: [[6, 0, 16, 0xC0]], levels: [3, 10, 9, 7, 4] }, look({ ...o, foes: [[6, 5, 16]], levels: [2, 9, 8, 6, 3] }))); };
  assert.equal(line([0, 2, 1, 4, 3], [1, 2, 0]), "0:3 2:9 1:10 4:4 3:7"); assert.equal(line([0, 4, 3, 2, 1], [3, 4, 0]), "0:3 4:4 3:7 2:9 1:10");
  assert.equal(line([0, 4, 3, 2, 1], [1, 2, 0]), "0:3 2:9 1:10 4:4 3:7");
  // A saved state loaded in the middle of another fight isn't a level-up, not even once that fight is won.
  assert.equal(up(look({ battle: 1, party: [4, 2, 0], foes: [[6, 5, 16]], levels: after }, look({ battle: 1, party: [4, 2, 0], foes: [[6, 5, 16]], levels: before }))), null);
  s = look({ ...won, foes: [[6, 5, 16]], levels: before }); assert.equal(next({ foes: [[6, 5, 16]] }), null); assert.equal(next({}), null);
  s = look({ ...won, foes: [], battle: 0, levels: before }); assert.equal(next({ foes: [[6, 5, 16]] }), null); assert.equal(next({}), null, "or loaded from the map into a fight");
});
await test("a fight says which goal its enemies are for, only while the goal is open", () => {
  const says = (foes, left, over = {}) => { const h = S.view(look({ battle: 1, foes, ...over }), { esc: String, left: left && left.map(n => ({ n })) }), x = /<dl class="lv-way">(.*?)<\/dl>/s.exec(h); return x ? x[1].replace(/<dt>/g, "|").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : ""; };
  const wig = [31, 40, 40], sho = [42, 40, 40], muk = [177, 40, 40], RED = "When Are You Turning Red?", SEN = "Shogun Sensei", COOK = "From One Cookie to Another";
  assert.equal(says([wig, wig], [RED]), "|Goal On the map, jump on a Wiggler until it gives a Frog Coin."); assert.equal(says([[31, 0, 40, 0xC0]], [RED]), says([wig], [RED]), "beaten, and there are more on the map");
  assert.match(says([sho], [SEN]), /On the map, jump on a Shogun/); assert.equal(says([sho], [RED, COOK]), "", "another enemy's goal"); assert.equal(says([wig, sho, muk], []), "", "all earned"); assert.match(says([wig], null), /Wiggler/, "locked: every goal shows");
  assert.equal(says([muk], [COOK], { bag: [96, 109, 109] }), "|Goal here! Use a Yoshi Cookie on the Mukumuku to make a Muku Cookie. You have 2."); assert.equal(says([muk], [COOK], { bag: [96] }), "|Goal Use a Yoshi Cookie on the Mukumuku to make a Muku Cookie. None in your bag.");
  assert.equal(says([[177, 0, 40, 0xC0], [6, 5, 16]], [COOK], { bag: [109] }), "", "nobody left to feed"); assert.equal(says([[6, 5, 16]], null), "");
});
await test("levels won with a star get their cards when the game shows them", () => {
  const up = (s) => s.up && s.up.todo.map(x => `${x.i}:${x.lv}${x.done ? "!" : x.grown ? "*" : ""}`).join(" "), own = [22, 12, 17, 12, 25], was = [2, 9, 8, 6, 3], now = [3, 9, 8, 6, 5];
  let s = look({ party: [0, 4], levels: was }); const next = (over) => { s = look({ party: [0, 4], levels: now, ...over }, s); return up(s); };
  assert.equal(next({}), null); assert.equal(next({}), null);
  const mid = s; assert.equal(next({ battle: 1, foes: [[6, 5, 16]] }), null, "a real fight before the star's screens"); assert.equal(next({ battle: 1, foes: [[6, 0, 16, 0xC0]] }), null, "their turn is over by then");
  s = mid; assert.equal(next({ battle: 1 }), "0:3 4:4 4:5"); assert.ok(!/data-live="foes"/.test(S.view({ ...s, up: null }, { esc: String })), "offers enemies when there are none");
  assert.equal(next({ battle: 1, own: { 0: own } }), "0:3* 4:4 4:5"); assert.equal(next({ battle: 1, own: { 0: [24, 13, 17, 12, 25] } }), "4:4 4:5");
  assert.equal(next({ own: { 0: [24, 13, 17, 12, 25] } }), null);
  // The page was opened once they were already on; and another save, further on, was loaded on the map.
  s = look({ battle: 1, party: [0, 4], levels: now }); assert.equal(up(s), null); assert.equal(next({ battle: 1, own: { 0: own } }), "0:3*");
  s = look({ party: [0, 4], levels: was }); next({ own: { 0: own, 4: own } }); assert.equal(next({ battle: 1, own: { 0: own, 4: own } }), null);
});
await test("stats: everyone's own numbers, and the pick to take next", () => {
  const html = S.view(look({ levels: [2, 9, 8, 6, 30], exps: { 0: 20, 1: 601, 2: 471, 3: 235 } }), { esc: String }), row = (n) => html.split(/<\/?tr>/).find(r => r.includes(`</i>${n}</th>`)).replace(/<[^>]+>/g, " ").trim().split(/\s+/).join(" ");
  assert.equal(row("Mario"), "Mario 20 10 15 10 25 28 XP POW"); assert.equal(row("Bowser"), "Bowser 22 10 15 10 25 67 XP POW"); assert.equal(row("Geno"), "Geno 23 10 15 10 25 55 XP HP"); assert.match(row("Toadstool"), / 99 XP HP$/); assert.match(row("Mallow"), / 25 Max$/);   // at 600 the game's Status page says 100 for her
  const left = (lv, exp) => /([\d]+) XP/.exec(S.view(look({ levels: [lv, 1, 1, 1, 1], exps: { 0: exp } }), { esc: String }))[1];
  assert.deepEqual([left(29, 9998), left(29, 9999), left(1, 0), left(20, 3950)], ["1", "0", "16", "490"]);
  assert.ok(!S.view(look({ party: [0], exps: { 1: 600, 2: 470, 3: 234, 4: 30 } }), { esc: String }).includes("</i>Geno</th>"), "someone who hasn't joined yet");
});

// The story in order, one flag at a time, and every warning that should be up after it.
const HTH = "Hidden Treasure Hunter", RF = "Returning Funds", CS = "Curtain Sneak", LL = "Locomotive Loser", WHH = "Win Her Heart", EA = "ENOUGH ALREADY", UN = "The Unmentionable", UF = "Unfair Fighting", TT = "Tickle Torture", TB = "It's Best to Turn Back Now", SH = "Sleepy Hero II", PP = "Polishing Pecks", GE = "GENOcide";
const STORY = [
  ["a new game", [], { [HTH]: "soon" }], ["first steps into the castle", [0x7081, 1], { [HTH]: "now" }], ["the throne room", [0x7081, 3], {}], ["Croco on the run", [0x7081, 5], { [RF]: "soon" }],
  ["Croco beaten, wallet in the bag", [0x704D, 3], { [RF]: "now" }, { key: 129 }], ["wallet given back", [0x7083, 2], {}],
  ["Booster Pass opens", [0x7066, 7], { [CS]: "soon", [LL]: "soon" }], ["inside Booster Tower", [0x7053, 6], { [CS]: "now", [LL]: "now" }], ["caught, and Booster beaten", [0x7053, 4], { [WHH]: "soon" }],
  ["Marrymore", [0x704D, 7], { [WHH]: "now", [EA]: "soon", [UN]: "soon" }], ["the cake beaten", [0x704C, 6], { [EA]: "now", [UN]: "soon" }], ["back in the castle", [0x705D, 1], { [UN]: "now" }], ["Toadstool rejoins", [0x705D, 5], {}],
  ["Seaside Town", [0x7067, 3], { [TB]: "soon" }], ["the Sunken Ship", [0x7067, 5], { [TB]: "soon", [UF]: "soon" }], ["the crew's rooms", [0x7058, 1], { [TB]: "soon", [UF]: "now", [TT]: "soon" }], ["Johnny beaten", [0x7058, 7], { [TB]: "soon", [TT]: "now" }],
  ["Yaridovich beaten", [0x7086, 0], { [TB]: "soon", [TT]: "now", [SH]: "soon" }], ["the shed emptied", [0x7086, 6], { [TB]: "soon", [SH]: "soon" }], ["Land's End", [0x7067, 6], { [TB]: "now", [SH]: "soon" }], ["the barrel", [0x704E, 6], { [SH]: "soon" }],
  ["Bean Valley", [0x7068, 0], { [SH]: "now", [PP]: "soon" }], ["Nimbus Land on the map", [0x7068, 1], { [SH]: "now", [PP]: "now" }], ["in Nimbus Land", [0x705E, 7], { [PP]: "now" }], ["Nimbus Land freed", [0x705F, 4], {}],
  ["the bus to Bowser's Keep", [0x7070, 2], { [GE]: "soon" }], ["Magikoopa beaten", [0x7093, 6], { [GE]: "now" }], ["Exor beaten", [0x7093, 7], {}],
];
const levels = (s, left = null) => Object.fromEntries(S.warn(s, left).map(w => [w.a, w.level]));
const at = (n, over = {}) => look({ boxes: 0, chests: [], flags: STORY.slice(0, n + 1).map(x => x[1]).filter(f => f.length), ...STORY[n][3], ...over });
await test("missables: the right warnings at every step of the story, always one before the last chance", () => {
  const seen = {};
  STORY.forEach(([name, , want], n) => {
    const got = levels(at(n)); assert.deepEqual(got, want, name);
    for (const [a, l] of Object.entries(got)) { if (l === "now") assert.ok(seen[a], `${a} went straight to its last chance`); seen[a] = l; }
  });
  assert.deepEqual(Object.keys(seen).sort(), [...S.MISS].map(x => x.a).sort(), "one never warned");
  for (const x of S.MISS) assert.equal(seen[x.a], "now", x.a + " never reached its last chance");
});
await test("missables: last chances come first, only what he still needs, and every card says what to do", () => {
  const s = at(9), w = plain(S.warn(s, null));
  assert.deepEqual(w.map(x => x.level), ["now", "soon", "soon"]);
  for (let n = 0; n < STORY.length; n++) for (const x of S.warn(at(n), null)) { assert.match(x.before, /^Before /); assert.ok(x.how.length > 20 && x.t); }
  assert.deepEqual(levels(at(7), [{ n: CS }]), { [CS]: "now" });
  assert.deepEqual(levels(at(7), []), {});
  assert.match(S.warn(at(7), null).find(x => x.a === CS).how, /Locomotive Loser, not both/);
  assert.ok(!/not both/.test(S.warn(at(7), [{ n: CS }])[0].how));
});
await test("missables: done or dodged ones stop warning, and lost ones are named", () => {
  const story = (flags, over) => look({ boxes: 0, chests: [], flags: [[0x7081, 3], ...flags], ...over }), view = (s, left) => S.view(s, { esc: String, left: left.map(n => ({ n })) });
  assert.equal(levels(look({ boxes: 1, chests: [1], flags: [[0x7081, 1]] }))[HTH], undefined, "box 1 is open");
  assert.equal(levels(look({ boxes: 5, chests: [1], flags: [[0x7081, 1]] }))[HTH], "now", "marks that don't add up can't silence it");
  assert.ok(!/Too late/.test(view(look({ boxes: 5, chests: [1], flags: [[0x7081, 3]] }), [HTH])), "or call it lost when its own mark says open");
  assert.match(view(story([]), [HTH]), /Too late in this save:<\/b> Hidden Treasure Hunter/);
  assert.match(view(story([[0x704D, 3]]), [RF]), /Too late in this save:<\/b> Returning Funds/, "sold before talking to him");
  assert.equal(levels(story([[0x7081, 6]]))[RF], "soon", "went quiet on the way through Bandit's Way");   // the game takes 7081:5 back when he sets off
  assert.equal(levels(story([[0x704D, 3], [0x7083, 3]], { key: 129 }))[RF], undefined, "once he's said no, selling it counts too");
  assert.equal(levels(story([[0x7066, 7], [0x7053, 6], [0x7053, 5]]))[CS], undefined);
  assert.match(view(story([[0x7053, 5], [0x7058, 7]]), [CS, LL, UF]), /Too late in this save:<\/b> Locomotive Loser, Unfair Fighting/);
  assert.equal(levels(story([[0x7068, 1], [0x7092, 6]]))[PP], undefined, "Dodo found him out");
  // Won the statue game (7092:5), then walked out to the guards (7090:1): the Feather is off the floor for good.
  assert.equal(levels(story([[0x7068, 1], [0x705E, 7], [0x7092, 5]]))[PP], "now", "won, Feather still there");
  assert.match(S.warn(story([[0x7068, 1], [0x705E, 7], [0x7092, 5]]), null).find(x => x.a === PP).before, /leave the statue hall/);
  const left = story([[0x7068, 1], [0x705E, 7], [0x7092, 5], [0x7090, 1]]);
  assert.equal(levels(left)[PP], undefined, "left the hall without the Feather");
  assert.match(view(left, [PP]), /Too late in this save:<\/b> Polishing Pecks\./);
  assert.ok(!/Too late/.test(view(story([[0x7068, 1], [0x705E, 7], [0x7092, 5], [0x7093, 1], [0x7090, 1]]), [PP])), "Feather in hand first: not lost");
  assert.match(view(story([]), [TT]), /Missable later:<\/b> Tickle Torture/);
  assert.match(view(story([]), ["Right Is Always Right"]), /has no deadline\. Just never sell or throw away the Bright Card/);
  const both = view(story([]), ["Right Is Always Right", "Nothing Can Stop Us Now!"]); assert.match(both, /the Bright Card/); assert.match(both, /Lazy Shell weapon, Frying Pan, Star Gun, Sonic Cymbal and Drill Claw/);
  assert.ok(!/never sell/.test(view(story([]), [TT])), "only while he still needs them");
  assert.match(S.MISS.find(x => x.a === CS).how, /reload that save/);
});
await test("a last chance speaks up in the one fight that decides it", () => {
  const field = look({ boxes: 0, chests: [], flags: [[0x7081, 3], [0x7053, 6], [0x7058, 1], [0x7093, 6]] }), inside = (id, down) => plain(S.warn(look({ battle: 1, foes: [[id, down ? 0 : 800, 800, down ? 0xC0 : 0]] }, field), null).filter(w => w.fight).map(w => [w.a, w.before]));
  assert.ok(!S.warn(field, null).some(w => w.fight));
  const missed = look({ battle: 1, foes: [[249, 820, 820]] }, look({ boxes: 0, chests: [], flags: [[0x7081, 3], [0x7067, 5]] })); assert.equal(S.warn(missed, null).find(w => w.a === UF).level, "now", "the page slept through the way there");
  const cold = look({ battle: 1, foes: [[249, 820, 820]] }); assert.deepEqual(plain(S.warn(cold, null).map(w => [w.a, w.level])), [[UF, "now"]], "the page was opened in the middle of it"); assert.deepEqual(plain(S.warn(cold, []).map(w => w.a)), [UF], "Jonny wants Johnny's card even though he has it");
  const ship = look({ boxes: 0, chests: [], flags: [[0x7066, 7], [0x7058, 1]] }); assert.deepEqual(plain(S.warn(ship, [{ n: CS }]).map(w => [w.a, w.level])), [[CS, "soon"], [UF, "now"]], "one he has goes before one he needs");
  const early = look({ boxes: 0, chests: [], flags: [] }), ahead = (left) => (/Missables: (\d+) still ahead/.exec(S.view(early, { esc: String, left })) || [])[1]; assert.equal(ahead([{ n: CS }]), "1", "one he has is counted as still ahead"); assert.equal(ahead([{ n: CS }, { n: UF }]), "2");
  assert.deepEqual([inside(6), inside(249), inside(233)], [[], [[UF, "In this fight"]], [[GE, "In this fight"]]]); assert.deepEqual(inside(233, true), [], "he's beaten");
  assert.ok(!/in your party first/.test(S.warn(look({ battle: 1, foes: [[233, 1800, 1800]] }, field), null).find(w => w.a === GE).how), "too late to swap by then");
});
await test("the map leads with the party, then what's still to get", () => {
  const html = S.view(look(), { esc: String }), at = ["lv-team", "lv-goals", "lv-party rest", "lv-stats"].map(c => html.indexOf(c)); assert.deepEqual(at, [...at].sort((a, b) => a - b)); assert.ok(at[0] >= 0);
});
await test("the Feather, Exor's shield and the Pipe Vault boxes say what the game really does", () => {
  const how = (a) => S.MISS.find(x => x.a === a).how;
  assert.match(how(PP), /Feather before you leave/);
  assert.match(how(GE), /Beat one of Exor’s eyes/);
  assert.deepEqual(plain(S.BOXES.filter(b => b[0] === "Pipe Vault").map(b => b[1].split(",")[0])), ["Third room", "Third room"]);
});
await test("missables: flags out of reach means no warnings and saying so, never a wrong all-clear", () => {
  const r = S.ranges(null), a = answer(memory(), r); a["23020"] = null;
  const s = S.decode(L.reader(r, a), null);
  assert.equal(s.miss, null); assert.deepEqual(plain(S.warn(s, null)), []);
  assert.match(S.view(s, { esc: String }), /no missable warnings right now/);
});
await test("boxes tick themselves only while the marks add up to the game's own count", () => {
  const open = { chests: [1, 10, 78, 120], flags: [[0x7081, 3], [0x708D, 0]] };   // 120 isn't one of the 39
  const s = look({ ...open, boxes: 4 });
  assert.deepEqual(plain(s.opened), [1, 2, 4, 7]);
  const html = S.view(s, { esc: String, boxes: true });
  assert.match(html, /<b>35<\/b> left, <b>4<\/b> opened/); assert.ok(!/checkbox/.test(html));
  assert.equal(look({ ...open, boxes: 9 }).opened, null);
  // Opening one: the count and the mark land a moment apart, then a mismatch that stays is a mismatch.
  let t = look({ ...open, boxes: 5 }, s); assert.deepEqual(plain(t.opened), [1, 2, 4, 7]);
  for (let i = 0; i < 5; i++) t = look({ ...open, boxes: 5 }, t);
  assert.equal(t.opened, null);
  assert.match(S.view(t, { esc: String, boxes: true }), /don’t add up/);
  const marks = S.BOXES.flatMap(([, , ...f]) => f.map(x => x.slice(0, 2).join(".")));
  assert.equal(new Set(marks).size, marks.length, "two boxes share a mark");
});
await test("Tadpole Pond: the song he can play next, with its notes only where he plays it", () => {
  const bay = [0x14, 1, 0, 44, 33], pond = [0x41, 0, 0, 63, 37], MET = [0x7051, 1], ONE = [0x7051, 4], MINE = [0x7057, 4], TWO = [0x7054, 5], STAR = [0x7089, 0], THREE = [0x7054, 6], SUNG = [0x7052, 1];
  const see = (room, ...flags) => { const h = S.view(look({ flags, in: room }), { esc: String }); return [(h.match(/lv-song"><p><b>(.*?)<\/b><span>(.*?)</) || []).slice(1).join(", "), [...h.matchAll(/<li style="--n:(\d)"><span>(\w+)/g)].map(x => x[2]).join(" "), (h.match(/<dt>Song<\/dt><dd>(.*?)<\/dd>/) || [])[1] || ""]; };
  assert.deepEqual(see(bay), ["", "", ""], "before Frogfucius"); assert.deepEqual(see(bay, MET), ["Frogfucius’ Suite No. 18, wins the Alto Card", "So La Mi Re Do Re Do Re", ""]);
  assert.deepEqual(see(pond, MET), ["", "", "Toadofsky is ready for Frogfucius’ Suite No. 18"]); assert.deepEqual(see(bay, MET, ONE), ["", "", "Come back after the Moleville mine cart ride"]);
  assert.deepEqual(see(bay, MET, ONE, MINE, SUNG), ["", "", "Step out and back in for Moleville Blues"]); assert.deepEqual(see(bay, MET, ONE, MINE), ["Moleville Blues, wins the Tenor Card", "Mi Do So Do Re La Ti Do", ""]);
  assert.deepEqual(see(bay, MET, ONE, MINE, TWO), ["", "", "Hear it from the star in Monstro Town first"]); assert.deepEqual(see(bay, MET, ONE, MINE, TWO, STAR), ["Monstro Town star’s song, wins the Soprano Card", "La Ti Do Re So Do Re Mi", ""]);
  assert.deepEqual(see(bay, MET, ONE, MINE, TWO, STAR, THREE), ["", "", ""], "all three done"); assert.deepEqual(see([0x58, 24, 1, 39, 14], MET), ["", "", ""], "somewhere else");
  assert.equal(look({ battle: 1, flags: [MET], in: bay }).song, null); assert.deepEqual(plain(look({ flags: [MET], in: bay }).den.boxes), []);
});
await test("a hidden box in the room lights its line up, and goes out when it's opened or he leaves", () => {
  const lit = (s, opts = {}) => (S.view(s, { esc: String, ...opts }).match(/<div class="(here[^"]*)"><dt>(.*?)<\/dt><dd>(.*?)<\/dd>/) || []).slice(1).join("|"), at = { flags: [], boxes: 0, chests: [] };
  const inn = [0x58, 24, 1, 39, 14], maze = [0x30, 1, 29, 24, 48, 0x96A], pass = [0x55, 0, 0, 45, 25];
  let s = look({ ...at, in: [0x58, 0, 0, 20, 20] }); assert.equal(lit(s), "", "another room of the same place"); assert.match(S.view(s, { esc: String, next: "Go on" }), /<dt>Next<\/dt>.*<dt>Box<\/dt>/);
  s = look({ ...at, in: inn }, s); assert.equal(lit(s), "here new|Box here!|Inn, the regular room"); assert.match(S.view(s, { esc: String, next: "Go on" }), /Box here!.*<dt>Next<\/dt>/, "it comes first"); assert.doesNotMatch(S.view(s, { esc: String }), /<dt>Box<\/dt>/);
  s = look({ ...at, in: inn }, s); assert.equal(lit(s), "here|Box here!|Inn, the regular room", "it arrives once");
  assert.match(S.view(s, { esc: String, boxes: true }), /Inn, the regular room <b class="lv-near">In this room/); assert.match(lit(s, { left: [] }), /Inn/, "earned already, and the box is still worth having");
  // A fight keeps quiet about it and doesn't ask; the menu borrows the edges for a moment.
  let f = look({ ...at, battle: 1, foes: [[6, 5, 16]] }, s); assert.equal(lit(f), ""); assert.doesNotMatch(S.view(f, { esc: String, boxes: true }), /In this room/); assert.ok(!S.ranges(f).some(([a]) => a === 0x64)); f = look({ ...at, in: inn }, f); assert.equal(lit(f), "here|Box here!|Inn, the regular room", "back from it, no second entrance");
  const menu = [0x58, 9, 9, 2, 2]; let g = s; for (const want of [true, true, false]) { g = look({ ...at, in: menu }, g); assert.equal(!!lit(g), want); }
  assert.equal(lit(look({ ...at, in: [0x58, 0, 0, 20, 20] }, s)), "", "next door goes out at once"); assert.equal(lit(look({ ...at, in: [0x57, 9, 9, 2, 2] }, s)), "", "so does another map");
  assert.equal(lit(look({ ...at, boxes: 1, chests: [0], in: inn }, s)), "", "opened");
  // One cave under every stump: only the box of the stump he came in by is in it, and most stumps have none.
  const cave = (stump, open = []) => lit(look({ ...at, boxes: open.length, flags: [...stump ? [[0x7046, stump]] : [], ...open.map(b => [0x7046, b])], in: maze }));
  assert.equal(cave(5), "here new|Box here!|The lit spot left of the springboard"); assert.match(cave(6), /^here new\|Box here!\|By the wall above the springboard/); assert.equal(cave(7, [3, 2]), "here new|Box here!|Far upper left, behind the sleeping Wiggler");
  assert.equal(cave(0), "", "a stump with no box"); assert.equal(cave(5, [3]), "", "his photo: the east one opened, and the two others aren't here"); assert.match(S.view(look({ ...at, boxes: 1, flags: [[0x7046, 5], [0x7046, 3]], in: maze }), { esc: String, boxes: true }).replace(/In this room/, "!"), /^[^!]*$/);
  const inCave = { ...at, flags: [[0x7046, 7]], in: maze }, before = look(inCave), between = look({ ...inCave, flags: [[0x7046, 4]] }, before); assert.deepEqual(plain(S.found(before, between)), []); assert.deepEqual(plain(S.found(between, look({ ...inCave, boxes: 1, flags: [[0x7046, 4]] }, between))), [11], "its mark goes as the Wiggler wakes, a moment before the count moves");
  assert.equal(lit(look({ ...at, in: [...maze.slice(0, 5), 0x96C] })), "", "its twin, the room full of chests"); assert.match(lit(look({ ...at, in: pass })), /^here new\|2 boxes here!/);
  assert.equal(lit(look({ ...at, in: [0x5F, 0, 0, 63, 63, 0x61C, 11] })), ""); assert.match(lit(look({ ...at, in: [0x5F, 0, 0, 63, 63, 0x61C, 4] })), /top of the lift/);
  const hall = [0x05, 1, 0, 22, 19]; assert.match(lit(look({ ...at, flags: [[0x7081, 1]], in: hall })), /Toad’s head/); assert.equal(lit(look({ ...at, flags: [[0x7081, 3]], in: hall })), "", "too late for box 1");
  s = look({ ...at, flags: [[0x7081, 1]], in: hall }); assert.match(S.view(s, { esc: String, boxes: true }), /In this room<\/b> <b class="miss">Only before the throne room/); assert.equal(lit({ ...s, miss: null, opened: null }), "", "can't tell whether box 1 is still there");
  // The marks don't add up: his own ticks decide.
  const odd = look({ boxes: 5, chests: [], flags: [], in: inn }); assert.equal(odd.opened, null); assert.match(lit(odd), /Inn/); assert.equal(lit(odd, { ticked: [22] }), "");
  // Nothing to tell the room by: no cue, and everything else still there.
  const r = S.ranges(null), blind = answer(memory({ ...at, in: inn }), r); for (const k of ["64", "3c0", "222da"]) blind[k] = null; const b = S.decode(L.reader(r, blind), null); assert.equal(lit(b), ""); assert.equal(b.party.length, 5);
});
await test("every hidden box has one room, and no two rooms look the same", () => {
  assert.deepEqual(plain(S.BOX_ROOMS.flatMap(([n]) => n)).sort((a, b) => a - b), Array.from({ length: S.BOXES.length }, (_, i) => i + 1));
  assert.equal(new Set(S.BOX_ROOMS.map(([, ...r]) => r.slice(0, 5).join())).size, S.BOX_ROOMS.length);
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
  // Without a live answer the daily list says the same thing, and a softcore unlock since then changes nothing.
  const daily = { games: { 56: { src: "ra", ref: 471, at: "2026-12-22", n: [85, 99], left: [{ n: "A", pct: 1 }], soft: [{ n: "B", pct: 9, soft: 1 }] } } }, own = { ...view, g: { id: 56 } };
  assert.deepEqual(plain([C.listFor(own, null, daily, []).n, C.listFor(own, null, daily, []).left.length]), [[84, 99], 2]);
  assert.deepEqual([undefined, { hardcore: false }].map(o => C.listFor(own, null, daily, [{ id: 56, name: "A", ts: 1, hc: false }], o).left.length), [2, 0]);
  assert.equal(C.listFor(own, null, daily, [{ id: 56, name: "A", ts: 1, hc: true }]).left.length, 1);
  assert.deepEqual(plain([C.listFor(own, null, daily, [], { hardcore: false }).n, C.listFor(own, null, daily, [], { hardcore: false }).left.length]), [[85, 99], 1]);
});
await test("reading: what lies close together goes in one piece, and in its own when that doesn't work", async () => {
  const j = (r) => plain(L.joined(r).map(b => [b.at, b.n, b.of.length]));
  assert.deepEqual(j([[0x700, 16], [0x12, 4], [0x100, 1]]), [[0x12, 0x700 + 16 - 0x12, 3]], "in any order");
  assert.deepEqual(j([[0, 1], [2047, 1]]), [[0, 2048, 2]]); assert.deepEqual(j([[0, 1], [2048, 1]]), [[0, 1, 1], [2048, 1, 1]], "no more than the bridge gives at once");
  assert.deepEqual(j([[0x1FF0, 8], [0x2000, 8]]), [[0x1FF0, 8, 1], [0x2000, 8, 1]], "never across 8 KB, where other memory can start"); assert.deepEqual(j([[16, 64], [20, 4]]), [[16, 64, 2]], "one inside the other");
  assert.ok(j(S.ranges(null)).length < S.ranges(null).length);
  const mem = new Uint8Array(0x24000).map((_, i) => i * 7 & 255), asked = []; let dead = (a, n) => false;
  ctx.fetch = async (u) => { const r = u.split("r=")[1].split(",").map(x => x.split(":")).map(([a, n]) => [parseInt(a, 16), +n]); asked.push(r); const m = answer(mem, r); for (const [a, n] of r) if (dead(a, n)) m[a.toString(16)] = null; return { ok: true, json: async () => ({ v: 1, mem: m }) }; };
  const want = [[0x10, 4], [0x300, 2], [0x4000, 8], [0x4100, 8]], same = (m, skip = []) => { for (const [a, n] of want) for (let k = 0; k < n; k++) assert.equal(m.u8(a + k), skip.includes(a) ? null : mem[a + k]); };
  same(await L.read(want)); assert.deepEqual(plain(asked), [[[0x10, 0x2F2], [0x4000, 0x108]]]);
  asked.length = 0; dead = () => true; same(await L.read(want), want.map(r => r[0])); assert.equal(asked.length, 2, "nothing came at all: one more go, by its parts");
  asked.length = 0; dead = (a, n) => a <= 0x4080 && a + n > 0x4080; same(await L.read(want)); assert.deepEqual(plain(asked[1]), [[0x4000, 8], [0x4100, 8]], "a gap in the middle");
  asked.length = 0; for (let k = 0; k < 5; k++) same(await L.read(want)); assert.equal(asked.length, 7, "known after the third time; once can be a lost answer"); assert.equal(asked[6].length, 3);
  const all = ctx.fetch; ctx.fetch = async () => ({ ok: true, json: async () => ({ v: 1, ra: { state: "PLAYING", game: "Another" } }) }); await L.status(); ctx.fetch = all; asked.length = 0; dead = () => false; same(await L.read(want)); assert.equal(asked[0].length, 2, "another game starts over");
  for (let k = 0; k < 5; k++) { dead = (a, n) => a === 0x4000 && n > 8; await L.read(want); dead = () => false; asked.length = 0; await L.read(want); assert.equal(asked[0].length, 2, "a lost answer now and then changes nothing"); }
  let go = 0; dead = (a, n) => a === 0x4000 && n > 8; ctx.fetch = async (u) => { if (go++) throw new Error("gone"); return all(u); }; same(await L.read(want), [0x4000, 0x4100]); ctx.fetch = all;
  delete ctx.fetch;
});
// The timed games. The numbers are the game's own as they were seen in an emulator; what's around them is made up.
const u2 = (v) => [v & 255, v >> 8 & 255], coin = (n, more = []) => [[0x2302A, [n]], [0x230B3, [65]], ...more];
const fall = (y, group, coins, frogs = 0xF0) => ({ raw: coin(coins, [[0x3C0, [0x77]], [0x222DA, [5, 7]], [0x23043, [[2, 6, 14, 30][group]]], [0x23079, [frogs]], [0xC2, u2(Math.round(y * 16 + 10 + 3225) & 0xFFF)]]) });
const barrel = (at, coins = 36) => ({ raw: coin(coins, [[0x3C0, [0x3B]], [0x23044, [8]], [0xC2, u2(at + 121)]]) });
const cart = (part, t, x, y, stock = 0, speed = 64, timer = speed > 74 ? 60 : 0, active = 1) => ({ music: 0x23, raw: [[0xA00, [0, part]], [0xA09, u2(t)], [0xA14, [stock, timer]], [0xA18, [speed, active]], ...part % 2 ? [[0xA0F, u2(x)], [0xA12, u2(y)]] : [[0xA5D, u2(x)]]] });
const thump = (n, left, on = 0x40) => ({ raw: [[0x3C0, [0x30]], [0x64, [1, 0, 0x35, 0, 0x13, 0, 0x3F, 0]], [0x23044, [on]], [0x23024, [n]], [0x23026, [left]]] });
const run = (looks) => looks.reduce((s, o) => look(o, s), look()), show = (s) => S.view(s, { esc: String });
await test("a timed game takes over by itself, asks for little while it runs, and gives the page back after", () => {
  assert.equal(look().mini, null); assert.equal(look().quick, false);
  const s = run([barrel(0)]); assert.deepEqual([s.mini.k, s.quick, s.party.length, s.coins], ["barrels", true, 5, 512]);
  const r = S.ranges(s); assert.ok(r.length < 6 && !r.some(([a]) => a === 0x1F800)); for (const [a, n] of r) assert.ok(n <= 2048 && (a + n <= 0x20000 || a >= 0x20000 && a + n <= 0x24000));
  const over = look({}, s); assert.deepEqual([over.mini, over.quick], [null, false]); assert.ok(S.ranges(over).some(([a]) => a === 0x1F800));
  const back = look({ coins: 600 }, over); assert.deepEqual([back.coins, back.mini], [600, null]); assert.match(show(back), /lv-party/);
  let lost = s; for (let i = 0; i < 3; i++) { lost = S.decode(L.reader(S.ranges(lost), {}), lost); assert.equal(lost.mini.k, "barrels", "a lost answer"); }
  assert.equal(S.decode(L.reader(S.ranges(lost), {}), lost).mini, null, "nothing for a second");
  assert.equal(look(cart(1, 916, 312, 212)).mini.k, "cart", "the page opened in the middle of a ride"); assert.equal(plain(S.warn(s, null)).length, 0);
});
const swimmer = (group, n, x, y, taken, frogs = 0xF0) => {
  const o = fall((y - 10) / 16, group, n, frogs);
  o.raw.push([0x22000, [...u2(x * 16), ...u2(y * 16)]]);
  const order = group === 1 ? [10, 11, 12, 14, 13, 15, 16, 17, 18] : Array.from({ length: 9 }, (_, i) => group * 9 + i + 1);
  order.forEach((id, i) => {
    const a = 0x223C0 + 96 * i, [cx, cy] = S.MINI.COINS[id - 1];
    o.raw.push([a, [128, cx, 128, cy]], [a + 17, [taken.includes(id) ? 2 : 1]]);
  });
  return o;
};
const headline = s => show(s).match(/<p><b>(.*?)<\/b>/)[1];
await test("Midas River follows the swimmer, including the first left turn and the cuts above and below holes", () => {
  assert.equal(headline(run([fall(7.25, 0, 0)])), "B + left · 1");
  const start = fall(7.25, 0, 0, 0x30);
  const s = run([start, swimmer(0, 1, 253, 138, [1], 0x30)]);
  assert.deepEqual([s.mini.x, s.mini.y, plain(s.mini.open), s.mini.gone], [253, 8, [22, 31], 0]);
  assert.equal(headline(s), "B + right · 2");
  assert.match(show(s), /3 left · 4 right/);
  assert.match(show(s), /Green 22, 31 .*98 at most/);
  assert.equal(headline(run([start, swimmer(0, 1, 290, 138, [1])])), "B + left · 2", "already past its column");
  const lead = run([start, swimmer(0, 4, 291, 202, [1,2,3,4])]);
  assert.match(show(lead), /touch 6, then right at once/);
  assert.match(show(lead), /6 down · 7 right/);
  const wet = S.ranges(lead);
  assert.equal(wet.length, 5);
  assert.ok(wet.some(([a, n]) => a === 0x22000 && n >= 0x6D2 && n <= 2048));
  assert.equal((show(lead).match(/class="coin[^"]* frog/g) || []).length, 2);
  const at = (n, x, y) => {
    const g = Math.floor(n / 9);
    return run([fall(8, 0, 1), swimmer(g, n, x, y, Array.from({ length: n % 9 }, (_, i) => g * 9 + i + 1))]);
  };
  for (const [n, x, y, dir] of [[7, 296, 282, "left"], [16, 184, 490, "right"], [23, 152, 656, "left"]]) {
    assert.equal(headline(at(n, x, y)), "Drop clear · " + (n + 1));
    assert.equal(headline(at(n, x, y + 26)), "B + " + dir + " · " + (n + 1));
    const up = at(n, x, y + 26), climbed = { ...up, mini: { ...up.mini, y: (y - 14) / 16 } };
    assert.equal(headline(climbed), "Drop clear · " + (n + 1), "climbed back above the hole, the camera still below");
  }
  const dip = [fall(8, 0, 1), swimmer(0, 8, 262, 340, [1,2,3,4,5,6,7,8]), swimmer(0, 8, 270, 312, [1,2,3,4,5,6,7,8])];
  assert.equal(headline(run(dip)), "B + right · 9", "back above it after a dip: still his to take");
  assert.match(show(at(7, 296, 282)), /Touch 8, then right/, "the turn after a coin is said before he has it");
  assert.equal(headline(at(11, 297, 381)), "B + left · 12", "the far left one first");
  assert.equal(headline(at(12, 216, 392)), "B + right · 13");
  assert.equal(headline(at(13, 312, 408)), "B + left · 14");
  assert.equal(headline(at(29, 74, 808)), "B + right · 30");
  assert.equal(headline(at(35, 191, 923)), "B + right · 36");
  assert.equal(headline(run([fall(60.1, 3, 36)])), "Barrels next");
  assert.equal(run([fall(19, 0, 9), ...Array(4).fill(fall(100, 0, 9))]).mini, null);
  assert.equal(headline(S.decode(L.reader(S.ranges(s), {}), s)), "Watch Mario");
});
await test("Midas River keeps every pickup and mark, even when the total or the camera lags", () => {
  let s = run([fall(7.25, 0, 0)]);
  for (let i = 0; i < 36; i++) {
    const [x, y] = S.MINI.COINS[i], group = Math.floor(i / 9);
    const have = Array.from({ length: i % 9 }, (_, j) => group * 9 + j + 1);
    s = look(swimmer(group, i, x * 16 + 8, y * 16 + 10, have), s);
    assert.equal(s.mini.next, i);
    assert.equal(headline(s), "Drop · " + (i + 1), "aligned at coin " + (i + 1));
    for (const side of [-1, 1]) {
      const offset = look(swimmer(group, i, x * 16 + 8 + side * 12, y * 16 + 10, have), s);
      assert.equal(headline(offset), (side > 0 ? "B + left · " : "B + right · ") + (i + 1));
    }
    assert.equal(s.mini.gone, 0);
    const say = show(s).match(/<p class="lv-say">(.*?)<\/p>/)[1];
    assert.ok(say.length <= 45, "one line on the Thor: " + say);
    assert.match(show(s), new RegExp('class="coin[^"]* next"[^]*?>' + (i + 1) + '</text>'));
    s = look(swimmer(group, i + 1, x * 16 + 8, y * 16 + 10, [...have, i + 1]), s);
    assert.equal(s.mini.next, i < 35 ? i + 1 : -1);
  }
  const html = show(s);
  for (const [mark, n] of [["hole", 5], ["coin", 36], ["path class=\"edge\"", 4]]) {
    assert.equal(html.split(mark === "coin" ? 'class="coin' : mark === "hole" ? 'class="hole"' : mark).length - 1, n);
  }
  for (const i of [6,7,8,9,12,13,14,17,20,24,30,36]) assert.ok(S.MINI.HARD.includes(i));
  const before = fall(7.25, 0, 0);
  const other = swimmer(0, 1, 280, 154, [2]);
  assert.equal(headline(run([before, other])), "B + left · 1", "within one row, go back");
  assert.doesNotMatch(show(run([before, other])), /missed for good|2 right/);
  const reload = swimmer(2, 18, 181, 547, [19,20,21,22]);
  assert.equal(run([fall(33, 1, 18), reload]).mini.next, 18, "old flags at new positions");
  const late = run([fall(24, 1, 8), swimmer(1, 8, 270, 390, [])]);
  assert.doesNotMatch(show(late), /missed for good|at most/, "Frog 4 may have been green");
  const picked = swimmer(0, 3, 291, 202, [1,2,3]);
  picked.raw.push([0x223C0 + 96 * 3, [0,0,0,255]]); // coin 4 was green and has gone
  assert.equal(run([fall(12, 0, 3), picked]).mini.next, 4, "late join after green 4 still points at 5");
  const frog = run([fall(8, 0, 0, 0x30), fall(19.4, 1, 9, 0x30), fall(33.4, 2, 18, 0x30), fall(39, 2, 20, 0x70)]);
  assert.match(show(frog), /98 at most/);
  assert.equal(run([fall(39, 2, 20, 0x70)]).mini.open.length, 1);
  const past7 = (x) => show(at7(x)).match(/<p class="lv-say">(.*?)<\/p>/)[1], at7 = (x) => run([before, swimmer(0, 6, x, 268, [1,2,3,4,5,6])]);
  assert.deepEqual([270, 296, 306].map(x => [headline(at7(x)), past7(x)]), [["B + right · 7", "Right + 3 taps a second. Not faster."], ["Drop · 7", "Drop right of the hole, then left."], ["B + left · 7", "Drop right of the hole, then left."]], "the two lines never point two ways");
  const early = [fall(7.25, 0, 0, 0xD0), fall(19.4, 1, 9, 0xD0), swimmer(1, 12, 216, 392, [10,11,12], 0xF0)];
  assert.match(show(run(early)), /<span>15 left · 16 left<\/span>/, "green 14 is in hand already: not in the preview");
  const partial = swimmer(1, 9, 280, 350, []); partial.raw = partial.raw.filter(([a]) => a < 0x223C0 || a > 0x223C0 + 96 * 4 + 17);
  assert.doesNotMatch(show(run([before, fall(19, 0, 8), swimmer(1, 8, 280, 340, []), partial])), /missed for good/, "half an answer confirms nothing");
  let gap = run([before, swimmer(0, 8, 262, 300, [1,2,3,4,5,6,7,8])]); gap = S.decode(L.reader(S.ranges(gap), {}), gap); assert.ok(gap.mini.lost);
  for (const o of [swimmer(1, 8, 262, 350, []), swimmer(1, 9, 262, 352, [10]), swimmer(1, 9, 262, 354, [10])]) gap = look(o, gap);
  assert.match(show(gap), /1 missed for good. 99 at most/, "a lost reading as the row changes doesn't hide the miss");
  const lag = [before, fall(19, 0, 8), swimmer(1, 8, 291, 319, [])];
  assert.doesNotMatch(show(run(lag)), /missed for good/);
  assert.equal(run([...lag, swimmer(1, 9, 280, 330, [])]).mini.gone, 0);
  assert.match(show(run([...lag, swimmer(1, 9, 248, 346, [10])])), /1 missed for good. 99 at most/);
  const last = swimmer(3, 35, 184, 975, []);
  last.raw.push([0x23043, [31]]);
  assert.match(show(run([before, fall(19.4, 1, 9), fall(33.4, 2, 18), fall(47.4, 3, 27), last])), /1 missed for good. 99 at most/);
});
await test("Midas barrels preview each short combination a full poll and reaction before the press", () => {
  const say = at => headline(run([barrel(at)]));
  for (let lap = 0; lap < 4; lap++) {
    const base = lap * 1020;
    for (const [at, text] of [[24, "One + four"], [270, "Switch + three"], [493, "Switch + three"], ...lap < 3 ? [[732, "Four"]] : []]) {
      for (const ahead of [50, 39, 0]) assert.equal(say(base + at - ahead), text);
    }
    const html = show(run([barrel(base + 200)]));
    assert.equal((html.match(/class="tap swap/g) || []).length, 2);
    assert.equal((html.match(/class="hold/g) || []).length, lap === 3 ? 3 : 4);
    assert.match(html, /Tap B for one and switch\. R2 for 3 and 4\./);
    if (lap === 1 || lap === 2) {
      assert.match(show(run([barrel(base + 790)])), /Then Jump fish/);
      assert.equal(say(base + 840), "Jump fish");
    } else assert.doesNotMatch(html, />Fish</);
  }
  assert.deepEqual([40, 280, 510, 840, 3660].map(say), ["Four", "Three", "Three", "One + four", "Finish"]);
  const wrong = (at, lane) => { const b = barrel(at); b.raw.push([0x23026, [lane]]); return b; };
  const blink = barrel(640); blink.raw.push([0x23044, [0x41]]);
  assert.equal(headline(run([barrel(625), blink])), "Four", "the ride's flag is off for one look");
  assert.equal(run([barrel(625), blink, blink]).mini, null);
  assert.equal(run([blink]).mini, null);
  const missed = barrel(314); missed.raw.push([0x23026, [22]]);
  assert.equal(headline(run([missed])), "Watch coins");
  for (const at of [480, 505]) assert.equal(headline(run([wrong(at, 22)])), "Watch coins", "never switched: the next switch would take him the wrong way");
  assert.equal(headline(run([wrong(505, 21)])), "Three");
  assert.equal(headline(run([barrel(790, 52), barrel(810, 47), barrel(825, 47), barrel(860, 47)])), "Watch coins", "for a second after a hit");
  assert.notEqual(headline(run([barrel(790, 52), barrel(810, 47), barrel(880, 47)])), "Watch coins");
  assert.equal(headline(run([wrong(900, 21), wrong(1020 + 250, 21)])), "Watch coins", "a missed second switch is still wrong on the next lap");
  assert.equal(headline(run([wrong(1020 + 310, 21)])), "Three", "and right again once the lanes agree");
  assert.deepEqual([run([barrel(1120)]).mini.lap, run([barrel(1120)]).mini.at, run([barrel(-5)]).mini.lap], [2, 100, 1]);
  assert.equal(run([{ raw: barrel(0).raw.filter(([a]) => a !== 0x23044) }]).mini, null);
  const css = readFileSync(new URL("../companion-looks.css", import.meta.url), "utf8");
  assert.match(css, /\.lv-mini:is\(\.fall,\.barrels\) \.lv-line p b\{font-size:clamp\(1\.55rem/);
  assert.match(css, /\.lv-mini:is\(\.fall,\.barrels\) \.lv-n\{font-size:1\.25rem/);
  assert.match(css, /\.lv-road\{display:flex/);
  assert.doesNotMatch(css, /(?:\.lv-road|\.lv-line p b)[^{]*\{[^}]*(?:display:none|visibility:hidden|opacity:0[;}])/);
});
await test("river cues take priority over the box list and expire even during a slow read", () => {
  const html = readFileSync(new URL("../companion.html", import.meta.url), "utf8");
  const code = html.slice(html.indexOf("  const mini = rt.state?.mini, left"), html.indexOf("  rtTimer = setTimeout(bridgeTick, wait);"));
  assert.match(html, /!boxesOpen \|\| rt\.state\.mini\?\.river/);
  for (const state of [run([fall(7.25, 0, 0)]), run([barrel(240)])]) {
    const panel = s => S.view(s, { esc: String, boxes: true });
    assert.match(panel(state), /class="lv-mini (fall|barrels)"/);
    let callback, painted = false;
    const rt = { state };
    const run1 = (took) => vm.runInNewContext(code, { rt, asked: 0, Date: { now: () => took }, paintLive: () => { painted = true; }, setTimeout: (fn, ms) => { assert.ok(ms <= 600 && took + ms <= 900); callback = fn; } });
    run1(700); run1(1000); assert.ok(painted && rt.state.mini.lost, "an answer that took a second is old already");
    rt.state = state; painted = false; run1(80);
    rt.state = run([barrel(500)]); callback();
    assert.equal(painted, false, "an older timeout leaves a fresh look alone");
    rt.state = state; callback();
    assert.ok(painted);
    assert.match(panel(rt.state), /<p><b>Watch (Mario|coins)<\/b>/);
    assert.doesNotMatch(panel(rt.state), /class="[^"]* (current|next)"/);
  }
});
await test("the mine cart: where he is on the track, against the achievement's 2:16, and the clock at the end", () => {
  const s = run([cart(1, 916, 312, 212, 1)]); assert.ok(Math.abs(s.mini.at - 916) < 3, s.mini.at); assert.match(show(s), /0:15\.2/); assert.match(show(s), /class="good">0.2 s ahead of 2:16 pace/, 'the 2:11 ride is five seconds ahead at the end, next to nothing here');
  const late = run([cart(1, 916 + 120, 312, 212)]); assert.match(show(late), /class="bad">1.7 s behind 2:16 pace/); assert.match(show(run([cart(1, 916 + 360, 312, 212)])), /class="bad">5.7 s behind/);
  assert.match(show(run([cart(1, 820, 312, 116 + 0)])), /lv-side/); assert.match(show(run([cart(4, 7000, 1500, 0, 2)])), /Boost now/); assert.doesNotMatch(show(run([cart(4, 7000, 1500, 0, 2, 128)])), /Boost now/);
  const pts = S.MINI.WAY[3].pts, t3 = S.MINI.WAY[3].t; pts.slice(1, -1).forEach(([x, y], i) => { const m = run([cart(3, t3 + (i + 1) * 30 + 120, x, y)]).mini; assert.ok(Math.abs(m.at - t3 - (i + 1) * 30) < 60, `opened at ${(i + 1) / 2} s: ${m.at - t3}`); });   // first look anywhere on it, two seconds behind
  assert.match(show(run([cart(1, 916 + 15, 312, 212)])), /Right on 2:16 pace/);
  assert.equal(run([{ ...cart(1, 916, 312, 212), music: 0x10 }]).mini, null, "the same bytes anywhere else"); assert.equal(run([cart(5, 7874, 848, 307)]).mini, null, "an old ride's clock");
  const end = run([cart(4, 7850, 9500, 0), cart(5, 7874, 848, 307)]); assert.match(show(end), /2:11\.2[^]*Under 2:16/); assert.match(show(run([cart(4, 8300, 9500, 0), cart(5, 8400, 848, 307)])), /2:20\.0[^]*4 s over/);
  assert.match(show(run([cart(4, 8100, 9500, 0), cart(5, 8160, 848, 307)])), /Exactly 2:16/, "2:16 itself isn't under it");
});
await test("mine cart: X stays first for as long as he can use it", () => {
  const call = (...args) => show(run([cart(...args)])).match(/<strong class="([^"]*)">([^<]+)/)?.[2];
  for (const t of [100, 300, 1500]) {
    assert.equal(call(1, t, 8, 840, 1), "Boost now");
    assert.equal(call(1, t, 8, 840, 0), "No stock");
    assert.equal(call(1, t, 8, 840, 1, 66, 119), "Boosting");
    assert.equal(call(1, t, 8, 840, 1, 128, 0), "Boost now", "the flash ended before the coast");
  }
  for (const part of [2, 4]) {
    for (const x of [821, 910, 1128, 1388, 2650, 3462, 4886, 5173]) {
      assert.equal(call(part, 3000, x, 0, 4), "Boost now");
      assert.ok(["Boosting", "Jump"].includes(call(part, 3000, x, 0, 4, 64, 1)), "side speed stays 64");
    }
    assert.equal(call(part, 3000, 821, 0, 1, 64, 0, 0), "Wait");
  }
  assert.equal(call(3, 4900, 440, 176, 4), "Boost now", "the old jump and brake calls cannot hide X");
  assert.equal(call(3, 5300, 408, 130, 4), "Jump");
  assert.equal(call(3, 5300, 408, 212, 4), "Brake");
  assert.equal(call(1, 400, 8, 250, 1, 128), "Brake");
  assert.equal(call(1, 400, 8, 250, 1), "Save X");
  assert.equal(call(1, 2400, 712, 500, 1), "Jump");
  assert.equal(call(3, 5300, 200, 300, 4), "Wait");
  assert.equal(call(3, 5400, 544, 360, 2), "Brake", "both ends of the short link need care");
  assert.equal(call(3, 3800, 328, 880, 1), "Save X");
  assert.equal(call(3, 3800, 328, 880, 2), "Boost now");
  assert.equal(call(1, 800, 280, 620, 2), "Save X");
  assert.equal(call(1, 2300, 712, 620, 1), "Save X");
  assert.equal(call(2, 3500, 6401, 0, 2), "Save X");
  assert.equal(call(4, 7400, 6401, 0, 2), "Boost now");
  assert.equal(call(1, 320, 8, 280, 1, 101, 0), "Save X", "coasting down before an ordinary turn");
  const air = cart(1, 100, 8, 840, 1);
  air.raw.push([0xA3A, [1]]);
  assert.match(show(run([air])), /X on landing/);
  let riding = run([air]);
  for (let i = 1; i <= 10; i++) {
    riding = look(cart(1, 100 + i * 16, 8, 840 - i * 32, 1), riding);
    assert.match(show(riding), /<strong class="boost">Boost now<\/strong>/);
  }
  assert.doesNotMatch(show(S.decode(L.reader(S.ranges(riding), {}), riding)), /Boost now/);
  const warning = show(run([cart(1, 700, 280, 566, 2)]));
  assert.match(warning, /Tight turn ahead/);
  assert.deepEqual([...warning.matchAll(/<circle class="(\w+)( past)?"/g)].map(m => m[1] + (m[2] || "")).sort(), ["brake", "me", "mush", "mush", "mush past", "mush past"], "the cart, the next danger and the mushrooms, faded once he's by");
});
await test("mine cart: a mushroom worth a jump is called before he gets there, and never over a brake or a gap", () => {
  const said = (...args) => { const m = show(run([cart(...args)])).match(/<strong class="[^"]*">([^<]+)<\/strong><p>([^<]*)/); return [m[1], m[2]]; };
  assert.deepEqual(said(1, 60, 8, 930, 0), ["Jump", "B for the mushroom"]); assert.deepEqual(said(1, 40, 8, 980, 0), ["No stock", "Mushroom ahead"]); assert.equal(said(1, 100, 8, 840, 0)[0], "No stock", "it's behind him");
  assert.deepEqual(said(3, 3700, 328, 958, 4), ["Boost now", "Press X"], "level with it: too late to jump"); assert.deepEqual(said(3, 3700, 290, 968, 4), ["Jump", "B for the mushroom"], "round the corner counts");
  assert.deepEqual(said(1, 2180, 712, 480, 1), ["Jump", "B over the gap"], "the gap's own jump takes the one behind it"); assert.equal(said(3, 6400, 680, 760, 0, 128)[0], "Brake");
  assert.deepEqual(said(3, 6200, 840, 232, 0), ["Jump", "B for the mushroom"], "a gap further on doesn't hide the mushroom before it");
  const fast = (push) => { const c = cart(4, 7200, 2360, 0, 0); c.raw.push([0xA16, [push]]); return show(run([c])).match(/<strong class="[^"]*">([^<]+)/)[1]; }; assert.deepEqual([fast(0), fast(62)], ["Jump", "Jump"]); const far = (push) => { const c = cart(4, 7200, 2240, 0, 0); c.raw.push([0xA16, [push]]); return show(run([c])).match(/<strong class="[^"]*">([^<]+)/)[1]; }; assert.deepEqual([far(0), far(62)], ["No stock", "Jump"], "at full push he gets there twice as fast");
  assert.equal(said(1, 200, 8, 420, 0, 128)[0], "Boosting"); const brakes = (timer) => show(run([cart(1, 300, 8, 340, 0, 128, timer)])).match(/<strong class="[^"]*">([^<]+)/)[1]; assert.deepEqual([brakes(60), brakes(5)], ["Brake", "Boosting"], "a boost about to end coasts through");
  assert.deepEqual(said(2, 2700, 800, 0, 0), ["Jump", "B, stay on the top rail"]); assert.equal(said(2, 2700, 800, 0, 2)[0], "Boost now", "X works in the air there"); assert.match(said(2, 2700, 800, 0, 2)[1], /top rail/);
});
await test("mine cart warns for boost speed as soon as X takes effect", () => {
  for (const [x, y, cue] of [[712, 406, "B over the gap"], [8, 1000, "B for the mushroom"]]) {
    const ride = timer => show(run([cart(1, 100, x, y, 0, 64, timer)]));
    assert.doesNotMatch(ride(0), new RegExp(cue));
    assert.match(ride(60), new RegExp(cue));
  }
});
await test("orange ends at the last usable X position", () => {
  const end = S.MINI.zones(1)[0][1];
  assert.deepEqual(plain(end), [8, 184 + 235]);
  const here = y => show(run([cart(1, 300, 8, y, 1)]));
  assert.match(here(end[1]), /Boost now/);
  assert.doesNotMatch(here(end[1] - 1), /Boost now/);
});
await test("side views omit the empty map column", () => {
  for (const part of [2, 4]) {
    const html = S.MINI.view(run([cart(part, 3000, 1200, 0)]).mini);
    assert.match(html, /lv-side/);
    assert.doesNotMatch(html, /<div>\s*<\/div>/);
  }
});
await test("mine cart: the orange stretches are the places the call says X", () => {
  const { RAIL, zones, place } = S.MINI; let on = 0;
  for (const part of [1, 3]) { const z = zones(part); assert.ok(z.length >= 6, `part ${part}: ${z.length}`);
    for (const [[ax, ay], [bx, by]] of z) for (const f of [.2, .5, .8]) { const x = Math.round(ax + (bx - ax) * f), y = Math.round(ay + (by - ay) * f), h = show(run([cart(part, part === 1 ? 1500 : 5000, x, y, 4)])); on++; assert.match(h, /X/, `${part}: ${x},${y}`); assert.match(h.match(/<strong[^]*?<\/p>/)[0], /Boost now|then X|B for the mushroom/, `${part}: ${x},${y}`); } }
  assert.ok(on >= 36, on); const has = (n) => zones(3, n).some(([[x, y]]) => x === 328 && y === 968); assert.deepEqual([has(1), has(2)], [false, true], "orange agrees with the call when he has only one");
  const card = JSON.stringify(JSON.parse(readFileSync(new URL("../hunts.json", import.meta.url), "utf8"))); for (const t of S.MINI.SPLITS.slice(1, 4)) { const c = `${Math.floor(t / 3600)}:${String(t / 60 % 60).padStart(2, "0")}`; assert.match(card, new RegExp(`To make 2:16, be out of part 1[^"]*${c}`), `the pace line and the guide say ${c}`); }
});
await test("Goomba Thumping: the count, 20 before the clock shows 10, then 35", () => {
  const at = (n, left) => show(run([thump(n, left)])); assert.match(at(8, 22), /<b>8<\/b>[^]*12 more before the clock shows 10[^]*clock 22/);
  assert.match(at(21, 14), /20 in time/); assert.match(at(24, 6), /11 to go/); assert.match(at(35, 3), /That’s 35!/); assert.match(at(255, 28), /<b>-1<\/b>/, "a Spikey first"); assert.match(at(8, 22), /target 24/);
  assert.match(show(run([{ ...thump(8, 22), thump: 37 }])), /Prize target 37/);
  assert.equal(run([thump(8, 22, 0)]).mini, null, "in the room, not playing");
});
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
