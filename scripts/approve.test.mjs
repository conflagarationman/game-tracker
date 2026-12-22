// approve.js: what a "save this?" link may ask for, what the page shows, and what it sends.
//   node scripts/approve.test.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import { validateGameFields, validateNewGame } from "../worker/index.mjs";
const { parse, plan, PLATFORM, STATUS } = createRequire(import.meta.url)("../approve.js");

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name}`); } };
const NOW = Date.UTC(2026, 11, 22, 22);
const link = (o) => "#" + Buffer.from(typeof o === "string" ? o : JSON.stringify({ v: 1, at: NOW / 1000 - 60, n: "abcdef123456", ...o })).toString("base64url");
const games = [
  { id: 5, t: "Hades", p: "steam", s: "playing", r: 0, cy: null, cm: null, note: null },
  { id: 7, t: "Ghost of Yōtei", p: "ps5", s: "done", r: 9, cy: 2026, cm: 0, note: "old" },
];
const ask = (o) => parse(link(o), NOW).ask;

const finish = ask({ id: 5, set: { s: "done", r: 10, cy: 2026, cm: 11, note: "Ōkami <b>next</b>" } });
const p = plan(finish, games);
t("an edit shows every field before and after", JSON.stringify(p.rows) === JSON.stringify([
  ["Status", "Playing", "Done"], ["Finished", "not set", "Dec 2026"], ["Rating", "unrated", "10/10"], ["Note", "not set", "Ōkami <b>next</b>"]]));
t("it sends the id and exactly the asked fields", p.path === "/games/edit" && JSON.stringify(p.body) === JSON.stringify({ id: 5, ...finish.set }));
t("the Worker accepts what it sends", validateGameFields(p.body) === null);
t("a game that's gone is an error", /isn't in your tracker/.test(plan(ask({ id: 99, set: { r: 1 } }), games).error));
t("nothing to change is an error", /already says that/.test(plan(ask({ id: 7, set: { s: "done", r: 9 } }), games).error));
t("a rating can be cleared", plan(ask({ id: 7, set: { r: 0 } }), games).rows[0].join() === "Rating,9/10,unrated");

const add = plan(ask({ set: { t: "Balatro", p: "ayn", s: "queue", queued: "2026-12-22" } }), games);
t("an add shows what will be saved", add.adding && add.title === "Balatro" && JSON.stringify(add.rows) === JSON.stringify([["Platform", null, "AYN Thor"], ["Status", null, "Up Next"], ["Queued", null, "2026-12-22"]]));
t("the Worker accepts the add, with every key a record needs", add.path === "/games/add" && validateNewGame(add.body) === null && "g" in add.body && "y" in add.body);
t("a title already tracked isn't added again", /already in your tracker/.test(plan(ask({ set: { t: " hades ", p: "ayn", s: "soon" } }), games).error));
t("unless a second copy is meant", !plan(ask({ copy: true, set: { t: "Hades", p: "ayn", s: "soon" } }), games).error);

for (const [name, o] of [
  ["an unknown field", { id: 5, set: { s: "done", achPct: 100 } }], ["a renamed game", { id: 5, set: { t: "Hacked" } }],
  ["a finish month without its year", { id: 5, set: { cm: 3 } }], ["an object where a value goes", { id: 5, set: { note: { a: 1 } } }],
  ["an empty change", { id: 5, set: {} }], ["a list", { id: 5, set: [1] }], ["an id that isn't a number", { id: "5", set: { r: 1 } }],
  ["an id of null", { id: null, set: { r: 1 } }], ["an add without a platform", { set: { t: "X", s: "soon" } }],
  ["an add with an inherited name as platform", { set: { t: "X", p: "constructor", s: "soon" } }],
  ["another version", { v: 2, id: 5, set: { r: 1 } }], ["no nonce", { n: "", id: 5, set: { r: 1 } }],
]) t(`refuses ${name}`, !!parse(link(o), NOW).error);
for (const bad of ["", "#", "#invite=abc", "#%%%", link("null"), link("[]"), link("{")]) t(`refuses the link ${JSON.stringify(bad)}`, !!parse(bad, NOW).error);
t("works for a day, then expires", !parse(link({ at: NOW / 1000 - 86000, id: 5, set: { r: 1 } }), NOW).error && /expired/.test(parse(link({ at: NOW / 1000 - 86500, id: 5, set: { r: 1 } }), NOW).error));

const worker = fs.readFileSync(new URL("../worker/index.mjs", import.meta.url), "utf8");
const values = (name) => JSON.parse(worker.match(new RegExp(`${name} = new Set\\((\\[.*?\\])\\)`))[1]).sort().join();
t("platforms and statuses match the Worker's", values("VALID_PLATFORMS") === Object.keys(PLATFORM).sort().join() && values("VALID_STATUSES") === Object.keys(STATUS).sort().join());

console.log(`\n${pass}/${pass + fail} passing`);
if (fail) process.exit(1);
