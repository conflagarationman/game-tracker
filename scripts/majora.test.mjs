// majora.js and majora-data.js: the Termina Journal. The memory here is built by hand from the save layout in the module's
// header, turned round in 4-byte words the way the N64 core hands it over; nothing comes from the game itself.
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const store = new Map(), localStorage = { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
const ctx = vm.createContext({ AbortController, AbortSignal, setTimeout, clearTimeout, localStorage });
for (const f of ["pick.js", "hunts.js", "live-games.js", "majora-data.js", "majora.js", "companion.js"]) vm.runInContext(await readFile(new URL("../" + f, import.meta.url), "utf8"), ctx);
const L = ctx.GTLive, M = ctx.GTMajora, D = ctx.GTMajoraData, C = ctx.GTCompanion, mod = L.games[0], plain = (x) => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { store.clear(); M.load(); M.see(null); Object.assign(M.ui, { book: "open", region: "", bag: "masks", more: false, ask: "" }); await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); } };

export function majoraMemory(over = {}) {
  const S = 0x1EF670, o = { mode: 0, tag: "ZELDA3", day: 1, at: "10:00", form: 4, resets: 1, name: 10, hearts: 3, rupees: 42, items: [0], masks: [], quest: [12], pieces: 0, week: [], fairies: [0, 0, 0, 0], tokens: [0, 0], bank: 0, owls: 0, scene: 0x6F, slow: 0, file: 1, magic: 0, dungeon: [0, 0, 0, 0], ...over };
  const m = new Uint8Array(0x4000), w8 = (a, v) => { m[a] = v & 255; }, w16 = (a, v) => { w8(a, v >> 8); w8(a + 1, v); }, w32 = (a, v) => { w16(a, v >>> 16); w16(a + 2, v & 0xFFFF); };
  const [h, n] = o.at.split(":").map(Number);
  w32(0, o.scene << 9); w16(0x0C, Math.ceil((h * 60 + n) * 65536 / 1440)); w32(0x14, o.slow); w32(0x18, o.day); w8(0x20, o.form);
  [...o.tag].forEach((c, i) => w8(0x24 + i, c.charCodeAt(0))); w16(0x2A, o.resets); for (let i = 0; i < 8; i++) w8(0x2C + i, o.name + i);
  w16(0x34, o.hearts * 16); w16(0x36, o.hearts * 16); w16(0x3A, o.rupees); w8(0x40, o.magic ? 1 : 0); w8(0x41, o.magic > 1 ? 1 : 0); w16(0x46, o.owls); w16(0x6C, 0x11);
  m.fill(0xFF, 0x70, 0xA0); for (const i of o.items) w8(0x70 + i, i); for (const i of o.masks) w8(0x88 + i, 0x32 + i);
  w32(0xBC, (o.quest.reduce((a, b) => a | 1 << b, 0) | o.pieces << 28) >>> 0); o.dungeon.forEach((v, i) => w8(0xC0 + i, v)); o.fairies.forEach((v, i) => w8(0xD4 + i, v));
  [0, 1, 2, 3, 4, 5, 6, 7, 8 + o.file % 2, 0, 1, 2, 3, 0, 1 + o.file % 3, 1, 2, 3, 4, 5].forEach((v, i) => w8(0xFEC + i, v)); if (o.nofile) m.fill(0, 0xFEC, 0x1000); w16(0xEC0, o.tokens[0]); w16(0xEC2, o.tokens[1]); w16(0xEDE, o.bank); for (const [r, b] of o.week) m[0xEF8 + r] |= b; w32(0x3CA8, o.mode);
  const ram = new Uint8Array(0x1F4000); for (let i = 0; i < m.length; i++) ram[(S + i) ^ 3] = m[i];
  return ram;
}
const answer = (m, ranges) => Object.fromEntries(ranges.map(([a, n]) => [a.toString(16), [...m.slice(a, a + n)].map(b => b.toString(16).padStart(2, "0")).join("")]));
const look = (over, drop) => { const r = mod.ranges(), a = answer(majoraMemory(over), r); if (drop != null) a[r[drop][0].toString(16)] = null; return mod.decode(L.reader(r, a)); };
const E = M.event, is = (id) => M.status(E(id)).is, text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const clock = (day, h, m = 0) => { M.state().runs[M.state().on].clock = { day, min: h * 60 + m }; };

await test("only the USA game is his: by checksum, or by name when RetroArch sends none", () => {
  const st = (crc, game = "Legend of Zelda, The - Majora's Mask (USA)", state = "PLAYING") => L.forStatus({ state, game, crc });
  assert.equal(st("b428d8a7"), mod); assert.equal(st("deadbeef"), null); assert.equal(st(""), mod);
  for (const n of ["Majora's Mask (Europe)", "Majora's Mask (E) [!]", "Majora's Mask (Japan)", "Majora's Mask 3D (USA)", "Majora's Mask Redux", "Majora's Mask Randomizer", "Majora's Mask (USA) (Collector's Edition)", "Majora's Mask Master Quest", "Ocarina of Time (USA)"]) assert.equal(st("", n), null, n);
  assert.equal(L.forRef("ra", 10679), mod);
});
await test("a save is read right through the turned-round words", () => {
  const s = look({ day: 2, at: "18:30", form: 1, resets: 7, hearts: 9, rupees: 199, masks: [0, 14, 23], items: [0, 1, 15], quest: [0, 6, 12, 18], pieces: 3, fairies: [4, 0, 15, 1], tokens: [12, 30], bank: 4321, week: [[91, 4]], owls: 0x21, magic: 2, scene: 0x2D });
  assert.deepEqual([s.day, s.min, s.form, s.resets, s.cap, s.rupees, s.pieces, s.bank, s.magic, s.owls, s.scene], [2, 1110, 1, 7, 9, 199, 3, 4321, 2, 0x21, 0x2D]);
  assert.deepEqual(plain(s.masks.map((x, i) => x ? i : -1).filter(i => i >= 0)), [0, 14, 23]);
  assert.deepEqual(plain([s.fairies, s.tokens, s.quest & 1, s.week[91]]), [[4, 0, 15, 1], [12, 30], 1, 4]);
  assert.equal(look({ slow: -2 }).slow, true); assert.equal(s.slow, false);
});
await test("what isn't his save, or came in half, is nothing at all", () => {
  for (const o of [{ tag: "ZELDAZ" }, { mode: 1 }, { mode: 2 }, { mode: 3 }, { hearts: 0 }, { day: 9 }, { form: 9 }, { nofile: 1 }]) assert.equal(look(o), null, JSON.stringify(o));
  for (let i = 0; i < mod.ranges().length; i++) assert.equal(look({}, i), null, `range ${i}`);
});
await test("the bridge's limits: few pieces, none over 2048 bytes or across 8 KB", () => {
  for (const b of L.joined(mod.ranges())) assert.ok(b.n <= 2048 && b.at >> 13 === b.at + b.n - 1 >> 13, JSON.stringify(b));
  assert.ok(mod.ranges().length <= 24); for (const [a, n] of mod.ranges()) assert.ok(a % 4 === 0 && n % 4 === 0, "a word split in two would be turned round wrong");
});
await test("the clock: days turn at 6 in the morning, and windows run past midnight and past dawn", () => {
  assert.deepEqual([M.since(1, 360), M.since(1, 30), M.since(3, 359), M.since(2, 360)], [0, 1110, 4319, 1440]);
  assert.deepEqual(plain(M.span("1 23:30-9:30")), [1050, 1650]); assert.deepEqual(plain(M.span("3 0:00-5:59")), [3960, 4319]); assert.deepEqual(plain(M.span("1 6:00-6:00")), [0, 1440]);
  for (const e of D.EVENTS) for (const [a, b] of e.spans) assert.ok(a >= 0 && b > a && b <= 4320 && b - a <= 1440, e.id);
  assert.equal(M.words("from 0:30 to 13:05"), "from 12:30 AM to 1:05 PM");
});
await test("by hand, no game anywhere: all three days open and close what they should", () => {
  assert.equal(M.time().by, null); assert.equal(is("key"), "any"); assert.match(text(mod.view(null)), /What time is it/);
  clock(1, 6); assert.equal(is("key"), "later"); clock(1, 13, 45); assert.equal(is("key"), "now"); clock(1, 16); assert.equal(is("key"), "gone");
  clock(1, 23, 59); assert.equal(is("blast"), "later"); clock(1, 0); assert.equal(is("blast"), "now"); clock(1, 0, 30); assert.equal(is("blast"), "gone");
  clock(2, 12); assert.equal(is("count"), "later"); clock(2, 6); assert.equal(is("letter"), "shut");   // nothing before it was done
  M.act({ act: "tick", kind: "cyc", k: "epromise" }); M.act({ act: "tick", kind: "cyc", k: "emidnight" }); assert.equal(is("letter"), "now"); clock(2, 9, 30); assert.equal(is("letter"), "gone");
  clock(3, 5, 58); assert.equal(is("stay"), "now"); clock(3, 5, 59); assert.equal(is("stay"), "gone");
  assert.match(text(mod.view(null, { tab: "book" })), /Day 3 · 5:59 AM Moon falls in 1m/);
});
await test("setting the clock by hand stays inside the three days", () => {
  M.act({ act: "day", k: "2" }); assert.deepEqual(plain(M.state().runs.full.clock), { day: 2, min: 360 });
  M.act({ act: "hour", k: "-180" }); assert.deepEqual(plain(M.state().runs.full.clock), { day: 1, min: 180 });
  for (let i = 0; i < 40; i++) M.act({ act: "hour", k: "180" }); assert.deepEqual(plain(M.state().runs.full.clock), { day: 3, min: 359 });
  for (let i = 0; i < 40; i++) M.act({ act: "hour", k: "-180" }); assert.deepEqual(plain(M.state().runs.full.clock), { day: 1, min: 360 });
});
await test("next up: soonest deadline first, nothing gone, nothing whose first step is still open", () => {
  for (const [d, h] of [[1, 6], [1, 15], [1, 0], [2, 12], [2, 20], [3, 7], [3, 23]]) {
    clock(d, h); const up = M.upcoming(), short = up.filter(x => !x.e.long).map(x => x.s.until);
    assert.deepEqual(plain(short), plain([...short].sort((a, b) => a - b)), `day ${d} ${h}:00`);
    assert.ok(up.every(x => ["now", "later"].includes(x.s.is))); assert.ok(!up.some(x => x.e.id === "couple"), "the wedding before its steps");
  }
});
await test("Anju and Kafei: a letter has one ending, and saving the bag closes the hideout", () => {
  clock(3, 19); for (const id of ["promise", "midnight", "letter", "kafei", "mail"]) M.act({ act: "tick", kind: "cyc", k: "e" + id });
  assert.equal(is("hat"), "now"); assert.equal(is("chateau"), "now"); M.act({ act: "tick", kind: "cyc", k: "echateau" }); assert.equal(is("hat"), "shut");
  M.act({ act: "tick", kind: "cyc", k: "eblast" }); clock(3, 18, 30); assert.equal(is("sakon"), "shut"); assert.equal(is("couple"), "shut");
  M.ui.book = "kafei"; assert.match(text(mod.view(null, { tab: "book" })), /One letter, two endings.*Closed this cycle by “Stop the bag thief”/);
});
await test("live: the game's marks count, and what it says he lacks is said", () => {
  M.see(look({ day: 1, at: "14:00", week: [[75, 16]] })); assert.deepEqual(plain(M.did(E("key"))), { v: true, by: "live" }); assert.equal(is("promise"), "lack");
  M.see(look({ day: 1, at: "15:00", masks: [14] })); assert.equal(is("promise"), "now"); assert.equal(is("aroma"), "have");
  const page = text(mod.view(look({ day: 1, at: "15:00", masks: [14] }))); assert.match(page, /Day 1 · 3:00 PM/); assert.match(page, /Moon falls in 63h · about 48 real min Live/); assert.match(text(mod.view(look({ slow: -2, at: "15:00" }))), /about 143 real min/);
});
await test("the Song of Time: this cycle's ticks go, what's his stays; masks from the last look too", () => {
  M.see(look({ masks: [2], fairies: [5, 0, 0, 0] })); M.act({ act: "tick", kind: "cyc", k: "ehat" }); M.act({ act: "tick", kind: "got", k: "h3" }); M.act({ act: "num", k: "bot", of: "6", by: "1" });
  M.see(look({ resets: 2, at: "6:01" }));
  assert.deepEqual(plain([M.state().runs.full.cyc, M.state().runs.full.got, M.state().runs.full.n]), [{}, { h3: 1 }, { bot: 1 }]);
  M.see(look({ masks: [2], resets: 2 })); M.see(null); M.act({ act: "tick", kind: "cyc", k: "ehat" });
  M.act({ act: "song" }); assert.equal(Object.keys(M.state().runs.full.cyc).length, 1, "one tap was enough"); assert.match(text(mod.view(null)), /Start a new cycle\?/);
  M.act({ act: "song", k: "no" }); assert.equal(Object.keys(M.state().runs.full.cyc).length, 1); M.act({ act: "song" }); M.act({ act: "song", k: "yes" });
  assert.deepEqual(plain(M.state().runs.full.cyc), {}); assert.equal(M.time().by, "you"); assert.equal(M.time().t, 0);
  assert.equal(M.own("m2", s => s.masks[2]).v, true); assert.equal(M.did(E("blast")).v, null, "last cycle's marks are not this cycle's");
});
await test("the bridge goes quiet: last seen, never live, and never zero", () => {
  clock(1, 9); M.see(look({ day: 2, at: "12:00", masks: [5], fairies: [3, 0, 0, 0] })); M.see(null);
  assert.deepEqual([M.time().by, M.time().t], ["seen", 1800], "the time he set long ago came back"); assert.deepEqual(plain(M.own("m5", s => s.masks[5])), { v: true, by: "seen" });
  assert.match(text(mod.view(null)), /Last seen/); assert.ok(!/ Live /.test(text(mod.view(null))));
  store.clear(); M.load(); assert.deepEqual(plain(M.own("m5", s => s.masks[5])), { v: null, by: null }); M.ui.bag = "masks"; assert.match(text(mod.view(null, { tab: "bag" })), /not known yet, 24 in all/);
  M.ui.bag = "fairies"; assert.match(text(mod.view(null, { tab: "bag" })), /Swamp \? of 30/);
});
await test("it's all still there after a reload, and rubbish in storage is a fresh journal", () => {
  M.act({ act: "tick", kind: "got", k: "m9" }); M.act({ act: "fav", k: "grog" }); M.load(); assert.equal(M.own("m9", s => s.masks[9]).by, "you"); assert.ok(M.state().runs.full.fav.grog);
  for (const bad of ["", "{", "null", "[]", '{"v":9}', '{"v":1}']) { store.set("gt_majora", bad); M.load(); assert.ok(mod.view(null).length > 100, bad); }
});
await test("another save never writes in this journal until he says so", () => {
  M.see(look({ masks: [1], resets: 5 })); const other = look({ name: 60, file: 2, masks: [], resets: 1 }); const page = text(mod.view(other));
  assert.match(page, /another save/); assert.deepEqual([M.own("m1", s => s.masks[1]).by, M.state().runs.full.saw.s.resets], ["seen", 5]);
  mod.journal.act({ act: "preset", k: "three" }); mod.view(other); assert.equal(M.state().runs.three.saw.s.resets, 1); assert.equal(M.state().runs.full.saw.s.resets, 5);
});
await test("two saves with one name are still two saves, and the puzzle answers never leave the reader", () => {
  M.see(look({ masks: [1], resets: 1 })); mod.view(look({ masks: [], resets: 4, file: 2 })); assert.equal(M.state().runs.full.saw.s.resets, 1); assert.match(text(mod.view(look({ resets: 4, file: 2 }))), /another save/);
  const s = look({}); assert.match(s.file, /^[0-9a-z]{1,7}$/); assert.ok(!Object.values(s).some(v => JSON.stringify(v).includes("0,1,2,3,4,5")), "the codes are in the state");
});
await test("looking at the other route doesn't tie the running save to it, until he says so", () => {
  M.see(look({ masks: [1] })); mod.journal.act({ act: "preset", k: "three" }); assert.match(text(mod.view(look({ masks: [1] }))), /another save/); assert.equal(M.state().runs.three.saw, null);
  mod.journal.act({ act: "adopt" }); mod.view(look({ masks: [1] })); assert.ok(M.state().runs.three.saw); const odd = look({}); odd.file = null; M.see(odd); assert.equal(M.state().runs.three.saw.s.file !== null, true, "a save nobody can tell apart got in");
});
await test("a game for each of three days takes three ticks", () => {
  clock(1, 10); assert.equal(is("honey"), "now"); M.act({ act: "tick", kind: "cyc", k: "ehoney-1" }); assert.equal(is("honey"), "did"); clock(2, 10); assert.equal(is("honey"), "now"); clock(1, 11); assert.equal(is("honey"), "did");
});
await test("a device that can't keep the journal says so", () => {
  const real = localStorage.setItem; localStorage.setItem = () => { throw new Error("full"); }; M.act({ act: "fav", k: "grog" }); assert.match(text(mod.view(null)), /isn’t keeping the journal/);
  localStorage.setItem = real; M.act({ act: "fav", k: "grog" }); assert.ok(!/isn’t keeping/.test(text(mod.view(null))));
});
await test("hearts the game can't tell are never counted as missing", () => { M.ui.bag = "hearts"; assert.match(text(mod.view(look({}), { tab: "bag" })), /0 of 52 confirmed, \d+ not known/); });
await test("what the game says goes over a tick, and a new cycle he tapped himself isn't counted twice", () => {
  M.act({ act: "tick", kind: "cyc", k: "eblast" }); M.see(look({ day: 1, at: "22:00" })); assert.deepEqual(plain(M.did(E("blast"))), { v: false, by: "live" }); assert.equal(is("night"), "later");
  M.see(null); M.act({ act: "song", k: "yes" }); M.act({ act: "tick", kind: "cyc", k: "ehat" }); M.see(look({ resets: 2 })); assert.ok(M.state().runs.full.cyc.ehat, "ticks of the new cycle were cleared"); M.see(look({ resets: 3 })); assert.ok(!M.state().runs.full.cyc.ehat);
});
await test("just for fun: no achievement talk", () => { M.ui.book = "all"; assert.match(mod.view(null, { tab: "book" }), /★ [A-Z]/); assert.ok(!/★ [A-Z]/.test(mod.view(null, { tab: "book", casual: true }))); });
await test("the Three-Day Challenge: its own journal, and it says so when the save can't earn it", () => {
  M.act({ act: "tick", kind: "got", k: "m9" }); M.act({ act: "preset", k: "three" }); assert.equal(M.own("m9", s => s.masks[9]).v, null);
  assert.match(text(mod.view(look({ resets: 0, day: 0, at: "5:59" }))), /0 of 1 Song of Time used/); assert.match(text(mod.view(look({ resets: 1 }))), /1 of 1 Song of Time used/); assert.match(text(mod.view(look({ resets: 2 }))), /this file is past it.*RetroAchievements has the last word/);
  clock(3, 5, 45); M.state().runs.three.saw = null; M.see(null); assert.ok(text(mod.view(null)).includes(D.THREE.at(-1)[1]), "the last half hour sent him back to day 1"); M.see(look({ resets: 1 }));
  let was = -2; for (const [w] of D.THREE) { const at = w === "0" ? -1 : M.since(+w[0], Number(w.slice(2).split(":")[0]) * 60 + Number(w.split(":")[1])); assert.ok(at >= was, w); was = at; }
});
await test("achievements: 96 worth 749, none twice, and the two with one name kept apart", () => {
  assert.equal(D.ACHIEVEMENTS.length, 96); assert.equal(D.ACHIEVEMENTS.reduce((n, a) => n + a.p, 0), 749);
  const pair = D.ACHIEVEMENTS.filter(a => a.n === "A Curse Released"); assert.equal(pair.length, 2); assert.ok(!M.same(...pair)); assert.ok(M.same(pair[0], { ...pair[0] }));
  assert.equal(new Set(D.ACHIEVEMENTS.map(a => a.n + a.d)).size, 96);
  const all = D.ACHIEVEMENTS.map(({ n, d }) => ({ n, d })), one = all.filter(a => a.d !== pair[0].d), v = (left) => ({ from: "live", n: [96 - left.length, 96], left });
  assert.deepEqual(plain(C.justUnlocked(v(all), v(one))), ["A Curse Released"]);
});
await test("the RA tab: from the site, then from the last answer, then honestly unknown", () => {
  assert.match(text(mod.journal.plan(null)), /isn’t known until/);
  const left = D.ACHIEVEMENTS.slice(0, 5).map(({ n, d }) => ({ n, d })), list = { from: "live", n: [91, 96], left: [...left, { n: "Brand new one", d: "Not in the file" }] };
  const page = text(mod.journal.plan(list)); assert.match(page, /91 of 96 earned in hardcore/); assert.match(page, /New on the site 1/); assert.ok(!/All done|points left/.test(page), "a changed set was read as earned"); assert.match(text(mod.journal.plan({ ...list, n: [91, 96], left }, { now: Date.now() })), /All done/);
  assert.match(text(mod.journal.plan({ ...list, left }, { now: Date.now() - 3600000 })), /when last checked/); mod.journal.plan(list);
  M.load(); assert.match(text(mod.journal.plan({ from: null, n: null, left: [] })), /91 of 96 earned when last checked/);
  assert.match(text(mod.journal.plan({ ...list, n: [95, 96], left: left.slice(0, 1) }, { soft: true })), /95 of 96/); assert.equal(M.state().ra.n[0], 91, "softcore got kept");
  const day = (at) => ({ from: "sync", at, n: [93, 96], left: left.slice(0, 3) }); assert.match(text(mod.journal.plan(day("2099-01-01"))), /93 of 96/, "a newer daily list was passed over"); assert.match(text(mod.journal.plan(day("2020-01-01"))), /91 of 96/);
});
await test("the guide adds up, and every link in it goes somewhere", () => {
  const ids = new Set(D.EVENTS.map(e => e.id)), names = new Set(D.ACHIEVEMENTS.map(a => a.n.replace(/’/g, "'"))), known = (n) => names.has(n.replace(/’/g, "'"));
  assert.equal(ids.size, D.EVENTS.length); assert.deepEqual(plain(D.MASKS.map(m => m.i).sort((a, b) => a - b)), [...Array(24).keys()]); assert.equal(D.HEARTS.length, 52); assert.equal(new Set(D.HEARTS.map(h => h.i)).size, 52);
  for (const e of D.EVENTS) { for (const x of [...(e.after || []), ...(e.not || [])]) assert.ok(ids.has(x), `${e.id}: ${x}`); for (const n of e.a || []) assert.ok(known(n), `${e.id}: ${n}`); assert.ok(e.hint && e.how && e.who && e.at, e.id); }
  for (const m of D.MASKS) { if (m.ev) assert.ok(ids.has(m.ev), m.t); assert.ok(known(m.a), `${m.t}: ${m.a}`); }
  for (const d of D.DUNGEONS) { assert.equal(d.fairies.length, 15); for (const n of d.ach) assert.ok(known(n), n); }
  for (const c of D.CARDS) assert.ok(D.ACHIEVEMENTS.some(a => a.n === c.n && a.p === c.p), `${c.n} ${c.p}`);
  for (const g of M.goals(look({}), null)) assert.ok(known(g.a), g.a);
});
await test("every tab draws in every state, with no undefined, NaN or 24-hour time, and codes stay secret", () => {
  for (const s of [null, look({ day: 0, at: "5:59", resets: 0 }), look({ day: 3, at: "5:58" }), look({ day: 4, at: "6:00" }), look({ scene: 0x1B, day: 2 }), look({ scene: 0x67 })]) for (const on of ["full", "three"]) {
    M.load(); M.act({ act: "preset", k: on }); const seen = [mod.journal.plan(null)];
    seen.push(mod.view(s)); for (const b of ["open", "kafei", "gone", "done", "all"]) { M.ui.book = b; seen.push(mod.view(s, { tab: "book" })); } for (const b of ["masks", "hearts", "fairies", "items", "temples"]) { M.ui.bag = b; seen.push(mod.view(s, { tab: "bag" })); }
    for (const h of seen) { assert.ok(!/undefined|NaN|\[object|—/.test(h), (/.{60}(undefined|NaN|\[object|—).{40}/.exec(h) || [])[0]); assert.ok(!/\b(1[3-9]|2[0-3]|0):\d\d/.test(text(h)), (/.{40}\b(1[3-9]|2[0-3]|0):\d\d.{10}/.exec(text(h)) || [])[0]); }
  }
});
const warns = (o, left = null) => M.warn(look(o), left).map(w => `${w.level} ${w.t}`), SOC = "Secret Society of Justice", KEG = "Boom Goes The... Spring", CURSE = "A Curse Released", THREE = "The Three-Day Challenge";
await test("missables: nothing in the opening, then the Notebook and the one Song of Time", () => {
  assert.deepEqual(plain(M.warn(null, null)), []); assert.deepEqual(plain(warns({ resets: 0, scene: 0x26, masks: [11] })), []);
  assert.deepEqual(plain(warns({})), [`soon ${SOC}`, `soon ${THREE}`]);
  assert.deepEqual(plain(warns({ scene: 0x26 })), [`now ${SOC}`, `soon ${THREE}`]);
  assert.deepEqual(plain(warns({ day: 3 })), [`now ${THREE}`, `soon ${SOC}`]);
  assert.deepEqual(plain(warns({ resets: 2, scene: 0x26, quest: [12, 18] })), []);
  assert.deepEqual(plain(warns({}, [{ n: SOC }])), [`soon ${SOC}`]); assert.deepEqual(plain(warns({}, [])), []);
});
await test("missables: the first keg waits for spring, and it can't share a save with the Three-Day Challenge", () => {
  const o = { resets: 2, quest: [12, 18] };
  assert.deepEqual(plain(warns({ ...o, masks: [11] })), [`soon ${KEG}`]);
  for (const scene of [69, 74]) { assert.deepEqual(plain(warns({ ...o, masks: [11], scene })), [`now ${KEG}`]); assert.deepEqual(plain(warns({ ...o, masks: [11], scene, week: [[33, 0x80]] })), [`soon ${KEG}`]); }
  assert.deepEqual(plain(warns({ ...o, masks: [11], items: [0, 12] })), []);
  const k = (n, left) => M.warn(look({ masks: [11], resets: n }), left).find(w => w.t === KEG); assert.match(k(1, null).how, /its own save/); assert.ok(!/its own save/.test(k(2, null).how)); assert.ok(!/its own save/.test(k(1, [{ n: KEG }]).how)); assert.equal(k(1, null).maybe, true);
});
await test("missables: every boss warns by itself, and only the right Curse Released counts", () => {
  const o = { resets: 2, quest: [12, 18] }, ids = new Set();
  for (const [temple, lair, boss] of [[24, 28, "Odolwa"], [30, 65, "Goht"], [70, 92, "Gyorg"], [19, 51, "Twinmold"], [21, 51, "Twinmold"]]) {
    assert.ok(D.REGIONS[lair].startsWith(boss)); assert.match(D.REGIONS[temple], /Temple/); assert.deepEqual(plain(warns({ ...o, scene: temple })), [`soon ${CURSE}`]);
    const w = M.warn(look({ ...o, scene: lair }), null); assert.deepEqual([w.length, w[0].level, w[0].maybe], [1, "now", false]); assert.ok(w[0].before.includes(boss)); ids.add(w[0].id);
    assert.equal(M.warn(look({ ...o, scene: lair, hearts: 4 }), null)[0].maybe, true);
  }
  assert.equal(ids.size, 4);
  const [story, run] = D.ACHIEVEMENTS.filter(a => a.n === CURSE).sort((a, b) => a.p - b.p), at = { ...o, scene: 28 };
  assert.deepEqual(plain(warns(at, [{ n: story.n, d: story.d }])), []); assert.deepEqual(plain(warns(at, [{ n: run.n, d: run.d }])), [`now ${CURSE}`]);
  const g = { id: 313, t: "x" }, set = D.ACHIEVEMENTS.map(a => ({ n: a.n, d: a.d })), daily = (got) => C.listFor({ g, src: "ra", ref: "10679" }, null, { games: { 313: { at: "2026-12-29", n: [0, 96], left: set } } }, got.map(n => ({ id: 313, name: n, ts: 1, hc: true })));
  const l = daily([CURSE]); assert.equal(l.from, "sync"); assert.ok(l.left.every(a => a.n !== CURSE), "the fixture's unlock wasn't matched"); assert.deepEqual(plain(M.warn(look(at), l.left, true).map(w => w.t)), [CURSE]);   // one name, two achievements: which one he has isn't known
  assert.equal(M.warn(look(at), [], true).length, 1); assert.equal(M.warn(look(at), []).length, 0); assert.notEqual(M.warn(look({ ...o, scene: 24 }), null)[0].id, M.warn(look({ ...o, scene: 30 }), null)[0].id);
  const w = M.warn(look(at), null)[0]; assert.equal(w.is(run), true); assert.equal(w.is(story), false);
  assert.notEqual(M.warn(look({ file: 1 }), null)[0].id, M.warn(look({ file: 2 }), null)[0].id);   // another save warns again
  assert.equal(M.warn(look({ file: 1 }), null)[0].id, M.warn(look({ file: 1, day: 2, at: "9:00" }), null)[0].id);
});
await test("missables: the Now tab always says where the four stand", () => {
  const box = (o, opts) => text(mod.view(look(o), opts)).split("Missable on this save")[1] || "", at = (o) => plain(M.missable(look(o)).map(x => x[2]));
  assert.match(box({ resets: 0, day: 0, at: "5:59" }), /Nothing can be lost during the opening/); assert.deepEqual(at({}), ["open", "open", "open", "open"]);
  assert.deepEqual(at({ resets: 3, quest: [12, 18], items: [0, 12], hearts: 5 }), ["maybe", "maybe", "maybe", "gone"]);
  store.clear(); M.load(); M.see(look({})); M.see(null); assert.equal(M.missable(M.state().runs.full.saw.s)[3][2], "open"); M.newCycle(); assert.equal(M.missable(M.state().runs.full.saw.s)[3][2], "gone", "a cycle he tapped himself still counts");
  store.clear(); M.load(); M.see(look({ file: 1 })); assert.equal(box({ file: 2 }), "", "one save's standing over another's warnings"); assert.equal(M.warn(look({ file: 2 }), null).length, 2);
  store.clear(); M.load(); assert.equal(box({}, { casual: true }), ""); store.clear(); M.load(); M.see(null); assert.ok(!/Missable/.test(mod.view(null)));
  M.load(); M.sheet({ from: "live", n: [1, 96], left: D.ACHIEVEMENTS.filter(a => a.n !== SOC).map(a => ({ n: a.n, d: a.d })) }); assert.equal(at({ quest: [12, 18] })[0], "done");
});
await test("his own pictures: every piece the page draws is in the pack's sheet, and without a pack it's words", () => {
  assert.deepEqual(plain(mod.whole()), { ic: [512, 288], map: [216, 128], mask: [128, 112], logo: [144, 64] }); for (const k of Object.keys(mod.whole())) assert.ok(mod.pack.test(k), k);
  let drawn = 0; const bare = mod.view(null, { tab: "bag" }), book = mod.view(null, { tab: "book" });
  assert.ok(!/mj-tile/.test(bare) && !/mj-map/.test(book)); assert.match(bare, /Bunny Hood/);
  try {
    mod.wear({ ic: 1 }, () => drawn++); mod.wear({ ic: 1 }, () => drawn++); assert.equal(drawn, 1); assert.match(mod.view(null, { tab: "bag" }), /aria-label="Bunny Hood, not known"/);
    const masks = mod.view(look({}), { tab: "bag" }), now = mod.view(look({}), { tab: "book" });
    assert.equal(masks.match(/mj-tile/g).length >= 24, true); assert.equal((masks.match(/data-act="pick"/g) || []).length, 24); assert.match(now, /mj-map/);
    M.act({ act: "pick", k: "m23" }); assert.match(text(mod.view(look({}), { tab: "bag" })), /Fierce Deity/);
    assert.match(mod.view(look({ masks: [8] }), { tab: "bag" }), /aria-label="Bunny Hood, yours, live"/);
    for (const [tab, bag] of [["live"], ["book"], ["todo"], ...["masks", "hearts", "fairies", "items", "temples"].map(b => ["bag", b])]) for (const [, c, r] of (M.ui.bag = bag || "masks", tab === "todo" ? mod.journal.plan({ tab }) || "" : mod.view(look({}), { tab })).matchAll(/--c:(\d+);--r:(\d+)/g)) assert.ok(+c < 16 && +r < 9 && +r * 16 + +c < 132, `${tab} ${c},${r}`);
  } finally { mod.wear(null); }
});
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
