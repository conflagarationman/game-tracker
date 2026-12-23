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
  const o = { lv: 20, hp: 150, max: 180, fp: 40, fpMax: 80, coins: 512, frog: 64, music: 0x10, battle: 0, boxes: 31, best: 42, party: [0, 4, 3], foes: [], jumps: 0, thump: 24, prize30: 1, key: 140,
    flags: [[0x7081, 3]], chests: null, ...over };   // flags: the story so far. chests: treasure boxes opened, by the game's own number
  const w16 = (a, v) => { m[a] = v & 255; m[a + 1] = v >> 8; };
  for (let i = 0; i < 5; i++) { const a = 0x1F800 + i * 20; m[a] = o.lv - i; w16(a + 1, o.hp - i); w16(a + 3, o.max); m[a + 12] = [5, 25, 13, 31, 32][i]; m[a + 13] = 0xFF; m[a + 14] = i ? 0xFF : 76; }
  m.fill(0xFF, 0x1F864, 0x1F8AF);
  [96, 96, 102].forEach((id, i) => { m[0x1F882 + i] = id; }); m[0x1F864] = 93; m[0x1F8A0] = o.key;
  w16(0x1F8AF, o.coins); m[0x1F8B1] = o.fp; m[0x1F8B2] = o.fpMax; w16(0x1F8B3, o.frog); m[0x1F8C0] = o.best;
  m[0x1D04] = o.music; m[0x3021] = o.battle; m[0xE010] = o.jumps >> 1; m[0xE011] = o.jumps & 1;
  for (let k = 0; k < 12; k++) m[0xFA00 + k * 128] = 0x80;
  const slot = (k, id, hp, max, st = 0, flag = 0) => { const a = 0xFA00 + k * 128; m[a] = flag; m[a + 1] = id; w16(a + 0x11, hp); w16(a + 0x13, max); m[a + 0x40] = st; };
  o.party.forEach((id, k) => slot(k + 1, id, o.slotHp ?? 90, o.max, k ? 0 : 4));
  o.foes.forEach(([id, hp, max, flag], k) => slot(4 + k, id, hp, max, 0, flag));
  if (o.bag) { m.fill(0xFF, 0x1F882, 0x1F8A0); o.bag.forEach((id, i) => { m[0x1F882 + i] = id; }); }
  m[0x230C8] = o.boxes; m[0x23092] = o.prize30; m[0x230EC] = o.thump;
  for (const [v, b] of o.flags) m[0x23000 + v - 0x7000] |= 1 << b;
  if (o.chests) { m.fill(0xFF, 0x23D80, 0x23D98); for (const n of o.chests) m[0x23D80 + (n >> 3)] &= ~(1 << (n & 7)); }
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
await test("a new game's empty bag: the Waste Basket is a button, not an item", () => {   // seen on the Thor
  const s = look({ bag: [160] });
  assert.deepEqual(plain([s.bag, s.room]), [[], 29]);
  assert.deepEqual(plain(look({ bag: [172, 160] }).bag), [{ n: "Fireworks", x: 1 }]);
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
await test("enemies that haven't joined the fight yet aren't given away; beaten ones stay", () => {   // Yaridovich, seen on the Thor
  const s = look({ battle: 1, foes: [[165, 557, 800], [146, 180, 180, 0xC0], [146, 0, 180, 0xC0]] });
  assert.deepEqual(plain(s.foes), [{ n: "Yaridovich", hp: 557, max: 800, down: false }, { n: "Drill Bit", hp: 0, max: 180, down: true }]);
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
await test("the Feather, Exor's shield and the Pipe Vault boxes say what the game really does", () => {
  const how = (a) => S.MISS.find(x => x.a === a).how;
  assert.match(how(PP), /Feather before you leave/);
  assert.match(how(GE), /Beat one of Exor’s eyes/);
  assert.deepEqual(plain(S.BOXES.filter(b => b[0] === "Pipe Vault").map(b => b[1].split(",")[0])), ["Third room", "Third room"]);
});
await test("missables: flags out of reach means no warnings and saying so, never a wrong all-clear", () => {
  const r = S.ranges(null), a = answer(memory(), r); a["23040"] = null;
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
console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
