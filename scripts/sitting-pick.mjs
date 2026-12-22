#!/usr/bin/env node
// Writes sitting-pick.json: One Sitting's suggestions, for Claude to read through the Home Hub
// connector ("I've got 45 minutes, what should I chase?", Jonny, 2026-12-22).
//
// Same reason as owl-pick.mjs: the hub is Python and must not re-implement the ranking, so the real
// sitting.js runs here in the daily sync and the hub reads plain data.
//
//   { generated: "YYYY-MM-DD",
//     offers: [{ id, t, p, left, n, d?, h?, miss?, pct, nudge?, flag? }],
//     times: { "45": [[offer index, fits, hit, of], ...best first] } }
//
// h: 1 = a hidden achievement whose description is a spoiler. A guide card adds its nudge and its
// warning, never the hint or the answer. hit/of are null when he has too few unlocks that rare to say.
// "Not this game" lives on the device that said it, so it isn't known here.

import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const FILE = "sitting-pick.json";
export const PER_GAME = 2;

export function sittingPick(S, games, locked, unlocks, hunts, today) {
  const offers = [], at = new Map(), times = {};
  for (const mins of Object.keys(S.TIMES)) {
    const seen = new Map();
    times[mins] = [];
    for (const o of S.rank(games, locked, unlocks, { mins: Number(mins), hunts, today })) {
      const n = (seen.get(o.g.id) || 0) + 1;
      if (n > PER_GAME) continue;
      seen.set(o.g.id, n);
      const key = `${o.g.id}|${o.a.n}|${o.a.pct}`;
      if (!at.has(key)) {
        at.set(key, offers.length);
        const { a, card } = o;
        offers.push({ id: o.g.id, t: o.g.t, p: o.g.p, left: o.left, n: a.n,
          ...(a.d ? { d: a.d } : card ? { d: card.r } : {}), ...(a.h ? { h: 1 } : {}), ...(a.miss ? { miss: 1 } : {}), pct: a.pct,
          ...(card?.nudge ? { nudge: card.nudge } : {}), ...(card?.flag ? { flag: card.flag } : {}) });
      }
      times[mins].push([at.get(key), o.fits ? 1 : 0, o.odds ? o.odds.hit : null, o.odds ? o.odds.of : null]);
    }
  }
  return { generated: today, offers, times };
}

// The day in Jonny's time, like the tracker's other dates: an evening run is still today, not tomorrow.
export const easternDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

// One offer per line, so a day's diff is readable.
export const format = (x) => `{\n"generated": ${JSON.stringify(x.generated)},\n"offers": [\n${x.offers.map(o => JSON.stringify(o)).join(",\n")}\n],\n"times": ${JSON.stringify(x.times)}\n}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const S = createRequire(import.meta.url)("../sitting.js");
  const json = async (f) => JSON.parse(await fs.readFile(f, "utf8"));
  const out = sittingPick(S, await json("games.json"), await json("ach-locked.json"), (await json("achievements-log.json")).unlocks || [],
    (await json("hunts.json")).hunts || [], easternDay());
  await fs.writeFile(FILE, format(out));
  console.log(`One Sitting: ${out.offers.length} suggestions saved for the hub`);
}
