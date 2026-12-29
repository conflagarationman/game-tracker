// Insights (insights.js): daily hours from the ledger, streaks, the 12-week grid, breakdowns.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const I = createRequire(import.meta.url)("../insights.js");
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL " + name); } };

const games = [
  { id: 1, t: "Real", p: "steam", s: "playing", g: "Action, RPG", h: "10h" },
  { id: 2, t: "Idler", p: "steam", s: "ongoing", g: "Idle" },
  { id: 3, t: "Queued", p: "switch", s: "queue", g: "Puzzle", h: "20h" },
  { id: 4, t: "Someday", p: "switch", s: "soon", g: "RPG", h: "15h" } ];
const ledger = { since: "2026-11-28", days: {
  "2026-11-28": { 1: 5, 2: 100 },          // baselines, not play
  "2026-11-29": { 1: 6, 2: 110 },          // 1h real; the idle game never counts
  "2026-11-30": { 1: 6.05, 2: 120 },       // 0.05h: a launcher, not a day played
  "2026-12-01": { 1: 8 },                  // 1.95h
  "2026-12-02": { 1: 7.5 },                // a dip is not play
  "2026-12-03": { 1: 9 },                  // 1h over the previous high (8)
  "2026-12-04": { 1: 10 } } };
const daily = I.dailyHours(ledger, games);
t("first snapshot is a baseline, idle games and under-0.1h days don't count", JSON.stringify(daily) === JSON.stringify({ "2026-11-29": 1, "2026-12-01": 2, "2026-12-03": 1, "2026-12-04": 1 }));
t("exactly 0.1h counts, though 12.4 - 12.3 is a hair under it", JSON.stringify(I.dailyHours({ days: { "2026-09-28": { 1: 12.3 }, "2026-09-29": { 1: 12.4 } } }, games)) === '{"2026-09-29":0.1}');
const s = I.streaks(daily, "2026-12-05");
t("current streak runs to yesterday (today isn't synced yet)", s.current === 2);
t("longest streak", s.longest.len === 2 && s.longest.to === "2026-12-04");
t("no play yesterday or today: streak 0", I.streaks(daily, "2026-12-07").current === 0);
const heat = I.heatmap(daily, "2026-12-05");
t("12 weeks of 7 days, Sunday first, ending this week", heat.length === 12 && heat.every(c => c.length === 7) && heat[11][6].d === "2026-12-05" && new Date(heat[0][0].d).getUTCDay() === 0);
t("future days of this week are marked", heat[11].filter(c => c.future).length === 0 && I.heatmap(daily, "2026-12-03")[11].filter(c => c.future).length === 2);
t("counts fold the tail into Other", JSON.stringify(I.counts([{ a: "x" }, { a: "x" }, { a: "y" }, { a: "z" }], g => g.a, 2)) === JSON.stringify([{ k: "x", n: 2 }, { k: "Other", n: 2, other: true }]));
const c = I.compute(games, ledger, "2026-12-05");
t("genres split on commas", c.byGenre.find(r => r.k === "RPG").n === 2);
t("status rows in tracker order, empty ones dropped", c.byStatus.map(r => r.k).join() === "playing,queue,soon,ongoing");
t("hours in the last 30 and 7 days", c.hours30 === 5 && c.hours7 === 5 && I.compute(games, ledger, "2026-12-08").hours7 === 2);
t("backlog: shortlist HowLongToBeat hours and weeks at the recent pace", c.backlog.games === 2 && c.backlog.hours === 35 && c.backlog.weeks === Math.round(35 / (5 / 30 * 7)));
t("no ledger: empty activity, no crash", Object.keys(I.compute(games, null, "2026-12-05").daily).length === 0);

// The real files: it runs on today's data without throwing.
const real = I.compute(JSON.parse(readFileSync(new URL("../games.json", import.meta.url))), JSON.parse(readFileSync(new URL("../ledger.json", import.meta.url))), "2026-12-05");
t("real data computes", real.heat.length === 12 && real.byStatus.length > 0);

console.log(pass + "/" + (pass + fail) + " passing");
process.exit(fail ? 1 : 0);
