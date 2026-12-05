#!/usr/bin/env node
// Steam's sale calendar (steam-sales.json), once a week from steam-sales.yml (no Claude involved).
//
// Source: Valve's own "Upcoming Events" page for developers, which lists the four seasonal sales,
// the themed Fests and Next Fest with dates. (SteamDB's sale history blocks automated requests.)
// The tracker shows a countdown to the next seasonal sale and switches the Deals and radar rows
// into sale mode while one is on; the Home Hub pushes the day before and the day it starts.
//
// Fail-safe: a page that fails or no longer parses leaves steam-sales.json as it was and exits 1,
// so GitHub emails about the failed run; the hub's watcher also alerts when the file goes stale.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const URL_ = "https://partner.steamgames.com/doc/marketing/upcoming_events";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
const decode = s => s.replace(/&(#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(+e.slice(1)) : (ENT[e.toLowerCase()] ?? m));
const text = s => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

// "December 17, 2026" / "Jan 14" (+ a fallback year) -> "2026-12-17", or null.
export function isoDate(s, year) {
  const m = String(s).trim().match(/^([A-Za-z]+)\.? (\d{1,2})(?:, (\d{4}))?$/);
  if (!m) return null;
  const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const y = m[3] ? +m[3] : year;
  if (mo < 0 || !y) return null;
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(+m[2]).padStart(2, "0")}`;
}
// An end before its start runs into the next year (Winter Sale, a Fest over New Year).
const fixEnd = (start, end) => (end && start && end < start ? `${+end.slice(0, 4) + 1}${end.slice(4)}` : end);

export function parse(html) {
  const events = [];
  // Seasonal sales: <strong>Winter Sale 2026</strong> | December 17, 2026 - January 4, 2027
  for (const m of html.matchAll(/<strong>([^<]*Sale \d{4})<\/strong>\s*\|\s*([^<]+)<\/h2>/g)) {
    const name = text(m[1]), when = text(m[2]);
    const r = when.match(/^(.+?\d{4})\s*-\s*(.+?\d{4})/);
    const start = r ? isoDate(r[1]) : null, end = r ? fixEnd(start, isoDate(r[2])) : null;
    events.push({ name: "Steam " + name, kind: "sale", start, end });   // TBD -> null dates
  }
  // Themed Fests: a "<year> Fests" heading, then rows of <td>Jan 14<br>Jan 18</td><td>Name</td>
  for (const sec of html.matchAll(/<strong>(\d{4}) Fests<\/strong>[\s\S]*?<\/table>/g)) {
    const year = +sec[1];
    for (const r of sec[0].matchAll(/<tr><td>([^<]+)<br>([^<]+)<\/td><td>([^<]+)<\/td>/g)) {
      const start = isoDate(r[1], year);
      if (start) events.push({ name: "Steam " + text(r[3]), kind: "fest", start, end: fixEnd(start, isoDate(r[2], year)) });
    }
  }
  // Next Fest | June 14 - 21, 2027 (| CANCELLED)
  for (const m of html.matchAll(/>Next Fest \| ([^<|]+?)(?: \| ([A-Z]+))?<\/h2>/g)) {
    if (m[2] && /CANCEL/.test(m[2])) continue;
    const r = text(m[1]).match(/^([A-Za-z]+) (\d{1,2})\s*-\s*(?:([A-Za-z]+) )?(\d{1,2}), (\d{4})$/);
    if (!r) continue;
    const start = isoDate(`${r[1]} ${r[2]}`, +r[5]);
    events.push({ name: "Steam Next Fest", kind: "fest", start, end: fixEnd(start, isoDate(`${r[3] || r[1]} ${r[4]}`, +r[5])) });
  }
  return events.sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
}

// The current or next seasonal sale on `today` (YYYY-MM-DD): {name, start, end, on, days}.
export function nextSale(events, today) {
  const s = events.filter(e => e.kind === "sale" && e.start && e.end && e.end >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
  if (!s) return null;
  const days = Math.round((Date.parse(s.start) - Date.parse(today)) / 86400000);
  return { ...s, on: s.start <= today, days: Math.max(0, days) };
}

async function main() {
  const res = await fetch(URL_, { headers: { "User-Agent": "game-tracker-watch/1.0 (+https://github.com/conflagarationman/game-tracker)", Accept: "text/html" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const events = parse(await res.text());
  const sales = events.filter(e => e.kind === "sale" && e.start);
  if (!sales.length) throw new Error("no seasonal sale dates found (page layout changed?)");
  const out = { updatedAt: new Date().toISOString(), source: URL_, events };
  await fs.writeFile("steam-sales.json", JSON.stringify(out, null, 1) + "\n");
  const n = nextSale(events, out.updatedAt.slice(0, 10));
  console.log(`steam-sales: ${events.length} events; next sale ${n ? `${n.name} ${n.start} to ${n.end}` : "none dated"}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(e => { console.error("steam-sales failed:", e.message); process.exit(1); });
