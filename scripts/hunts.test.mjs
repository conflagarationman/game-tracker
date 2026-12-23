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
// ── Two routes ──
const two = { id: 7, made: "2026-12-22", sources: ["A", { n: "B", u: "https://b.example/x" }],
  rate: { skill: 6, grind: 4, beat: "7 hours", full: "12 hours", why: { skill: "s", grind: "g" }, from: [{ k: "guide", s: "3/10", u: "https://b.example/x" }, { k: "players", s: "17%" }] },
  beat: { parts: [{ t: "Start", d: "", a: [card("Go north"), { ...card("Second boss"), ach: "The Corruption" }] }, { t: "End", d: "", a: [card("Last door")] }], grab: ["Jackpot!"] },
  parts: hunt.parts };
test("beat it is the default; going for 100%, or having it, is the other route", () => {
  assert.deepEqual([null, "in-progress", "100pct", "platinum"].map(mastery => H.goalOf(two, { mastery })), ["beat", "full", "full", "full"]);
  assert.equal(H.goalOf(hunt, { mastery: null }), "full", "a guide with one route shows it");
  assert.equal(H.goalOf({ ...two, parts: undefined }, { mastery: "in-progress" }), "beat", "a game with no achievements has only one");
});
test("a synced boss ticks its step and every step before it", () => {
  const p = H.beatProgress(two, { s: "playing" }, [u("the corruption")]);
  assert.deepEqual(p.parts.flatMap(x => x.cards.map(c => c.state)), ["done", "done", "open"]);
  assert.deepEqual([p.earned, p.total, p.left, p.next.n], [2, 3, 1, "Last door"]);
});
test("a step ticked by hand is counted apart, and a finished game has nothing left", () => {
  const p = H.beatProgress(two, { s: "playing" }, [], { "7:beat:gonorth": 1 });
  assert.deepEqual([p.mine, p.left, p.next.n], [1, 2, "Second boss"]);
  assert.deepEqual(H.beatProgress(two, { s: "playing" }, [], { "7:beat:secondboss": 1 }).parts[0].cards.map(c => c.state), ["mine", "mine"], "a later step means the earlier ones are behind him");
  assert.equal(H.beatProgress(two, { s: "done" }, []).left, 0);
});
test("arcs you can play in any order don't tick each other, but the finale ticks them all", () => {
  const step = (n, ach) => ({ ...card(n), ach });
  const h = { id: 7, beat: { parts: [{ t: "Start", a: [card("a")] }, { t: "Arc 1", any: true, a: [card("b"), step("c", "One")] }, { t: "Arc 2", any: true, a: [card("d"), step("e", "Two"), card("f")] }, { t: "End", a: [step("g", "Fin")] }] } };
  const at = (...names) => H.beatProgress(h, { s: "playing" }, names.map(n => u(n))).parts.flatMap(p => p.cards.map(c => c.state === "done" ? 1 : 0)).join("");
  assert.equal(at("Two"), "1001100");
  assert.equal(at("One"), "1110000");
  assert.equal(at("Fin"), "1111111");
});
test("a step he can skip isn't counted, isn't next, and isn't ticked by a later one", () => {
  const h = { id: 7, beat: { parts: [{ t: "One", a: [card("a"), { ...card("lesson"), opt: true }, { ...card("boss"), ach: "Boss" }, card("end")] }] } };
  const p = H.beatProgress(h, { s: "playing" }, [u("Boss")]);
  assert.deepEqual(p.parts[0].cards.map(c => c.state), ["done", "open", "done", "open"]);
  assert.deepEqual([p.earned, p.total, p.next.n], [2, 3, "end"]);
  assert.equal(H.beatProgress(h, { s: "playing" }, [], { "7:beat:lesson": 1 }).parts[0].cards[1].state, "mine");
});
test("the easy grabs are the real cards, with their real state", () => {
  assert.deepEqual(H.beatProgress(two, null, [u("Jackpot!")]).grab.map(c => [c.a.n, c.state]), [["Jackpot!", "done"]]);
});
test("a game he's playing comes before one he finished", () => {
  const x = (left, s) => ({ g: { s }, pr: { left } });
  assert.deepEqual(H.order([x(2, "done"), x(9, "playing"), x(0, "playing")]).map(y => y.pr.left), [9, 2, 0]);
});
test("a step he can skip proves nothing, and finishing the game doesn't tick it", () => {
  const h = { id: 7, beat: { parts: [{ t: "One", d: "", a: [card("Start"), { ...card("Lesson"), opt: true, ach: "Learned" }, card("End")] }] } };
  const states = (g, log, ticks) => H.beatProgress(h, g, log, ticks).parts[0].cards.map(c => c.state).join(" ");
  assert.equal(states({}, [u("Learned")]), "open done open");
  assert.equal(states({}, [], { "7:beat:lesson": 1 }), "open mine open");
  assert.equal(states({ s: "done" }, []), "done open done");
});
test("taking back a step takes back the later ticks that vouched for it, and only those", () => {
  const h = { id: 7, beat: { parts: [{ t: "One", d: "", a: [card("A"), card("B")] }, { t: "Two", d: "", any: true, a: [card("C")] }, { t: "Three", d: "", any: true, a: [card("D"), { ...card("E"), opt: true }] }, { t: "Four", d: "", a: [card("F")] }] } };
  const k = (...ns) => ns.map(n => `7:beat:${n}`);
  assert.deepEqual(H.untick(h, "7:beat:b"), k("b", "c", "d", "f"));
  assert.deepEqual(H.untick(h, "7:beat:c"), k("c", "f"));
  assert.deepEqual(H.untick(h, "7:beat:e"), k("e"));
  assert.deepEqual(H.untick(h, "7:jackpot"), ["7:jackpot"]);
});
test("problems() wants the easy grabs as a list", () => {
  for (const grab of ["", "Jackpot!", {}]) assert.match(H.problems({ hunts: [{ ...two, beat: { ...two.beat, grab } }] }, [{ id: 7 }]).join(), /"grab" isn't a list/);
});
test("problems() accepts a two-route guide, and a beat-only one", () => {
  assert.deepEqual(H.problems({ hunts: [two] }, [{ id: 7 }]), []);
  const { parts, ...rest } = two;
  assert.deepEqual(H.problems({ hunts: [{ ...rest, beat: { parts: two.beat.parts }, rate: { beat: "40 hours", from: [{ k: "time", s: "40 hours" }] } }] }, [{ id: 7 }]), []);
});
test("problems() catches bad ratings, links, trips and checklists", () => {
  const bad = { ...two, sources: [{ n: "B", u: "javascript:alert(1)" }], rate: { ...two.rate, skill: 11, from: [{ k: "rumour", s: "x" }] },
    beat: { ...two.beat, grab: ["Nope"] },
    parts: [{ t: "One", d: "", a: [{ ...card("A"), with: ["Gone"], src: [4], of: 1, list: ["x", "y"] }] }] };
  const p = H.problems({ hunts: [bad] }, [{ id: 7 }]).join("\n");
  const sly = H.problems({ hunts: [{ id: 7, made: "2026-12-22", sources: ["A"], beat: two.beat && { parts: two.beat.parts }, rate: { beat: "1 hour", skill: "<b>9</b>", from: [{ k: "time", s: "x" }] } }] }, [{ id: 7 }]).join("\n");
  assert.match(sly, /score from 1 to 10/, "a beat-only guide's rating is checked too");
  assert.match(H.problems({ hunts: [{ ...two, parts: [{ t: "One", d: "", a: [{ ...card("Jackpot!"), list: ["In a bush", "in a bush"] }] }] }] }, [{ id: 7 }]).join(), /same thing twice/);
  for (const m of [/no https link/, /sources aren't right/, /score from 1 to 10/, /"Nope" is to grab/, /shares a trip with "Gone"/, /source 4/, /more than there are/]) assert.match(p, m);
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
test("every step that ticks itself names a real achievement", () => {
  const { hunts } = read("hunts.json"), { unlocks } = read("achievements-log.json"), locked = read("ach-locked.json").games;
  for (const h of hunts.filter(x => x.beat)) {
    const known = new Set([...(h.parts || []).flatMap(p => p.a), ...((locked[h.id] || {}).left || [])].map(a => H.norm(a.n)).concat(Object.keys(H.unlockedBy(h.id, unlocks))));
    for (const a of h.beat.parts.flatMap(p => p.a)) if (a.ach) assert.ok(known.has(H.norm(a.ach)), `${h.id}: ${a.n} -> ${a.ach}`);
  }
});
test("the Mario RPG guide keeps what the SNES game's scripts settled", () => {
  const cards = read("hunts.json").hunts.find(h => h.id === 56).parts.flatMap(p => p.a), full = (n) => cards.find(a => a.n === n).full.join(" ");
  assert.match(full("Always Tip the Bellhops"), /once per save/); assert.match(full("Flower Power Wizard"), /once per save/);
  assert.match(full("Yoshi Juiced"), /stay under 20/); assert.ok(!/21 to 49/.test(full("Yoshi Juiced")));
  assert.match(full("Minecart Top Dog"), /costs 10 coins/); assert.match(full("Frog Coin Collector"), /not a lifetime total/);
  assert.match(full("Flower Power Wizard"), /4% chance/); assert.match(full("Everything I Touch"), /30 coins on SNES/);
  assert.match(full("Goomba Thumper"), /gold Goomba is worth \+3/); assert.match(full("Curtain Sneak"), /Unconfirmed: whether being spotted once or twice still counts/);
});
test("the Mario RPG guide's sources are the right pages, and its new-game route warns about both one-time chances", () => {
  const h = read("hunts.json").hunts.find(x => x.id === 56), cards = h.parts.flatMap(p => p.a), steps = h.beat.parts.flatMap(p => p.a);
  const urls = (a) => a.src.map(i => h.sources[i].u).join(" ");
  // A rewrite that reorders the sources has to renumber the cards too (PR #171 didn't).
  for (const [n, page] of [["Yoshi Juiced", "Baby_Fat"], ["Goomba Thumper", "Goomba_Thumping"], ["Everything I Touch", "Midas_River"], ["That Was Great!", "Sky_Bridge"], ["Always Tip the Bellhops", "Marrymore"], ["Gold to Green", "Beetles_Are_Us"], ["Minecart Top Dog", "Moleville_Mountain"], ["Hidden Treasure Hunter", "Hidden_Treasure"]])
    assert.ok(urls(cards.find(a => a.n === n)).includes(page), `${n} cites the wrong page`);
  const at = (n) => steps.findIndex(a => a.n === n);
  assert.match(steps[at("First walk into the castle")].flag, /Missable/); assert.ok(at("First walk into the castle") < at("Chase the thief"));
  assert.equal(steps[at("First walk into the castle")].opt, true, "a later step must not tick it");
  const curtains = steps[at("Booster Tower curtains")]; assert.match(curtains.flag, /Missable/); assert.equal(curtains.ach, "Curtain Sneak"); assert.equal(curtains.opt, true);
  assert.ok(at("Booster Tower curtains") < at("Top of the tower")); assert.match(steps[at("Bean Valley")].hint, /weak to ice/);
  assert.deepEqual([...h.beat.grab], ["Hidden Treasure Hunter", "Curtain Sneak"]);
});
test("One Sitting never brings up an achievement that costs the save", () => {
  for (const a of read("hunts.json").hunts.flatMap(h => (h.parts || []).flatMap(p => p.a))) if (/(delet|eras)\w* your save/i.test(a.flag || "")) assert.ok(a.long, a.n);
});
test("the unlocks already in the log tick their cards in the real guides", () => {
  const { hunts } = read("hunts.json"), { unlocks } = read("achievements-log.json");
  const done = (id) => H.progress(hunts.find(h => h.id === id), null, unlocks).parts.flatMap(p => p.cards).filter(c => c.state === "done").map(c => c.a.n);
  for (const n of ["Efficiency Expert", "Category Complete", "Master Sorter", "Egg-cellent Timing", "Maxed Out", "Boooooooooom!!!", "Nice Choice", "Ohhhh, Maaaan", "Send Help"]) assert.ok(done(566).includes(n), n);
  for (const n of ["The Snake", "Fireside Performance", "Naming a Friend", "Inheritance", "Purely Decorative"]) assert.ok(done(556).includes(n), n);
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
