// approve.js: what a "save this?" link may ask for, what the page shows, and what it sends.
//   node scripts/approve.test.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { validateGames, KEYS } from "./validate-games.mjs";
import { validateGameFields, validateNewGame } from "../worker/index.mjs";
const { parse, expired, plan, PLATFORM, STATUS, MASTERY } = createRequire(import.meta.url)("../approve.js");

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name}`); } };
const NOW = Date.UTC(2026, 11, 22, 22);
const rec = (o) => ({ ...Object.fromEntries(KEYS.map(k => [k, null])), r: 0, casual: false, gotmFlair: false, ...o });
const games = [
  rec({ id: 5, t: "Hades", p: "steam", s: "playing" }),
  rec({ id: 7, t: "Ghost of Yōtei", p: "ps5", s: "done", r: 9, cy: 2026, cm: 0, note: "old" }),
];
// A link as the hub makes one: `was` is read from the tracker, `copies` counted there. `o` can override either.
const link = (o) => {
  if (typeof o === "string") return "#" + Buffer.from(o).toString("base64url");
  const old = games.find(g => g.id === o.id), set = o.set || {};
  const extra = "id" in o ? { was: Object.fromEntries(Object.keys(set).map(k => [k, old ? old[k] ?? null : null])) } : { copies: 0 };
  return "#" + Buffer.from(JSON.stringify({ v: 1, at: NOW / 1000 - 60, n: "abcdef123456", ...extra, ...o })).toString("base64url");
};
const ask = (o) => parse(link(o), NOW).ask;

const finish = ask({ id: 5, set: { s: "done", r: 10, cy: 2026, cm: 11, note: "Ōkami <b>next</b>" } });
const p = plan(finish, games);
t("an edit shows every field before and after", JSON.stringify(p.rows) === JSON.stringify([
  ["Status", "Playing", "Done"], ["Finished", "not set", "Dec 2026"], ["Rating", "unrated", "10/10"], ["Note", "not set", "Ōkami <b>next</b>"]]));
t("it sends the id and exactly the asked fields", p.path === "/games/edit" && isDeepStrictEqual(p.body, { id: 5, ...finish.set }));
t("the Worker accepts what it sends", validateGameFields(p.body) === null);
t("a game that's gone is an error", /isn't in your tracker/.test(plan(ask({ id: 99, set: { r: 1 } }), games).error));
t("nothing to change is an error", /already says that/.test(plan(ask({ id: 7, set: { s: "done", r: 9 } }), games).error));
t("a rating can be cleared", plan(ask({ id: 7, set: { r: 0 } }), games).rows[0].join() === "Rating,9/10,unrated");

const add = plan(ask({ set: { t: "Balatro", p: "ayn", s: "queue", queued: "2026-12-22" } }), games);
t("an add shows what will be saved", add.adding && add.title === "Balatro" && JSON.stringify(add.rows) === JSON.stringify([["Platform", null, "AYN Thor"], ["Status", null, "Up Next"], ["Queued", null, "2026-12-22"]]));
t("the Worker accepts the add, with every key a record needs", add.path === "/games/add" && validateNewGame(add.body) === null && "g" in add.body && "y" in add.body);
t("a title already tracked isn't added again", /already in your tracker/.test(plan(ask({ set: { t: " hades ", p: "ayn", s: "soon" } }), games).error));
t("unless a second copy is meant", !plan(ask({ copies: 1, set: { t: "Hades", p: "ayn", s: "soon" } }), games).error);

for (const [name, o] of [
  ["an unknown field", { id: 5, set: { s: "done", achPct: 100 } }], ["a renamed game", { id: 5, set: { t: "Hacked" } }],
  ["a finish month without its year", { id: 5, set: { cm: 3 } }], ["an object where a value goes", { id: 5, set: { note: { a: 1 } } }],
  ["an empty change", { id: 5, set: {} }], ["a list", { id: 5, set: [1] }], ["an id that isn't a number", { id: "5", set: { r: 1 } }],
  ["an id of null", { id: null, set: { r: 1 } }], ["an add without a platform", { set: { t: "X", s: "soon" } }],
  ["an add with an inherited name as platform", { set: { t: "X", p: "constructor", s: "soon" } }],
  ["a rename of every object's own kind", { id: 5, set: { constructor: "x" } }],
  ["an add that doesn't say how many copies there are", { copies: undefined, set: { t: "X", p: "ps5", s: "soon" } }],
  ["a change that doesn't say what it was", { id: 5, was: undefined, set: { r: 1 } }], ["one that says only part of it", { id: 5, was: { r: 0 }, set: { r: 1, casual: true } }],
  ["another version", { v: 2, id: 5, set: { r: 1 } }], ["no nonce", { n: "", id: 5, set: { r: 1 } }],
]) t(`refuses ${name}`, !!parse(link(o), NOW).error);
for (const bad of ["", "#", "#invite=abc", "#%%%", link("null"), link("[]"), link("{")]) t(`refuses the link ${JSON.stringify(bad)}`, !!parse(bad, NOW).error);
t("works for a day, then expires", !parse(link({ at: NOW / 1000 - 86000, id: 5, set: { r: 1 } }), NOW).error && /expired/.test(parse(link({ at: NOW / 1000 - 86500, id: 5, set: { r: 1 } }), NOW).error));

t("refuses a link dated in the future, allowing for a clock that's a little off", /future/.test(parse(link({ at: NOW / 1000 + 3600, id: 5, set: { r: 1 } }), NOW).error) && !parse(link({ at: NOW / 1000 + 60, id: 5, set: { r: 1 } }), NOW).error);
t("a link opened in time can still expire before it's approved", expired(finish, NOW) === null && /expired/.test(expired(finish, NOW + 86400e3)));

// Every field takes only what games.json may hold: whatever the page lets through, validate-games.mjs accepts.
const junk = [null, true, false, 0, 1, -1, 1.5, 5, 6, 11, 12, 1969, 2026, 2101, 1e400, "", " ", "no", "false", "done", "ps5", "mastered", "2026-12-22", "2026-02-30", "2026-13-01", "x".repeat(601), [], ["ps5"], {}];
const odd = [];
for (const key of ["s", "r", "cy", "cm", "mastery", "start", "queued", "release", "diff", "casual", "gotmFlair", "note"]) {
  let let_in = 0;
  for (const v of junk) {
    const set = key === "cy" ? { cy: v, cm: null } : key === "cm" ? { cy: 2026, cm: v } : { [key]: v };
    const a = ask({ id: 5, set });
    if (!a) continue;
    let_in++;
    const p = plan(a, games);
    if (!p.error && validateGames(games, games.map(g => g.id === 5 ? { ...g, ...p.body } : g)).errors.length) odd.push([key, v]);
  }
  if (!let_in || let_in > 13) odd.push([key, `let in ${let_in}`]);
}
t(`only values the tracker can hold get through ${odd.length ? JSON.stringify(odd) : ""}`, !odd.length);
t('casual: "no" is refused, not saved as yes', !!parse(link({ id: 5, set: { r: 10, casual: "no" } }), NOW).error);
t("a platform in a list isn't taken for its name", !!parse(link({ set: { t: "X", p: ["ps5"], s: "soon" } }), NOW).error);

// What it sends is what it showed, and a link is good for one save.
const drift = plan(ask({ id: 7, set: { r: 10, note: "old" } }), games);
t("a field with no row isn't sent", JSON.stringify(drift.rows) === JSON.stringify([["Rating", "9/10", "10/10"]]) && JSON.stringify(drift.body) === JSON.stringify({ id: 7, r: 10 }));
const later = (o) => games.map(g => g.id === 5 ? { ...g, ...o } : g);
t("a game that changed since he asked is refused", /has changed/.test(plan(finish, later({ r: 7 })).error));
t("a change somewhere else on the game doesn't matter", JSON.stringify(plan(finish, later({ h: "20h" })).body) === JSON.stringify(p.body));
t("the same change again has nothing to save", /already says that/.test(plan(finish, later(finish.set)).error));
t("and can't undo a later edit", /has changed/.test(plan(finish, later({ ...finish.set, r: 8 })).error));
const second = ask({ copies: 1, set: { t: "Hades", p: "ayn", s: "soon" } });
t("an approved second copy can't be added twice", /added since you asked/.test(plan(second, [...games, rec({ id: 9, t: "hades", p: "ayn", s: "soon" })]).error));

const worker = fs.readFileSync(new URL("../worker/index.mjs", import.meta.url), "utf8");
const values = (name) => JSON.parse(worker.match(new RegExp(`${name} = new Set\\((\\[.*?\\])\\)`))[1]).sort().join();
t("platforms and statuses match the Worker's", values("VALID_PLATFORMS") === Object.keys(PLATFORM).sort().join() && values("VALID_STATUSES") === Object.keys(STATUS).sort().join());
t("mastery matches the Worker's", values("VALID_MASTERY") === [...MASTERY].sort().join());

console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
