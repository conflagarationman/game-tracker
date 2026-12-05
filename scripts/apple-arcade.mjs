#!/usr/bin/env node
// Apple Arcade's catalog (apple-arcade.json), weekly from apple-arcade.yml (no Claude involved).
//
// Jonny (2026-12-05): "If something is on Apple Arcade I want that to show up before I rebuy."
// The page tags matching games (Deals, the Steam sale strip, radar cards, the game sheet) and
// add.html warns; the Home Hub's price pushes say so too.
//
// Source: the App Store's own Arcade page (apps.apple.com/us/iphone/arcade) for the app ids, then
// Apple's public iTunes lookup API for their names. The page shows what Apple features, so a run
// keeps every game seen in the last KEEP_DAYS rather than only this week's.
// Fail-safe: fewer than MIN_GAMES found leaves apple-arcade.json as it was and exits 1, so GitHub
// emails about the failed run; the hub's watcher also flags a stale file.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const PAGE = "https://apps.apple.com/us/iphone/arcade";
export const KEEP_DAYS = 60, MIN_GAMES = 50;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";

export function appIds(html) {
  return [...new Set([...html.matchAll(/\/app\/[a-z0-9-]+\/id(\d+)/g)].map(m => m[1]))];
}

// "Balatro+" / "NBA 2K27 Arcade Edition" / "Alto's Odyssey — Remastered" -> the name a store would use.
export function plainName(n) {
  return String(n || "").replace(/\s*\+$/, "").replace(/\s+Arcade Edition$/i, "").replace(/\s*[—–-]\s*Remastered$/i, "").trim();
}

// Merge this run into the previous file: refresh what was seen, keep the rest for KEEP_DAYS.
export function merge(prev, found, today) {
  const by = new Map(((prev && prev.items) || []).map(i => [i.id, i]));
  for (const f of found) by.set(f.id, { id: f.id, n: f.n, last: today });
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  return [...by.values()].filter(i => i.last >= cutoff).sort((a, b) => a.n.localeCompare(b.n));
}

async function lookup(ids, fetchImpl) {
  const out = [];
  for (let k = 0; k < ids.length; k += 150) {
    const res = await fetchImpl(`https://itunes.apple.com/lookup?country=us&id=${ids.slice(k, k + 150).join(",")}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`iTunes lookup: HTTP ${res.status}`);
    for (const r of (await res.json()).results || []) if (r.trackId && r.trackName) out.push({ id: String(r.trackId), n: plainName(r.trackName) });
  }
  return out;
}

export async function fetchCatalog(fetchImpl = fetch) {
  const res = await fetchImpl(PAGE, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Arcade page: HTTP ${res.status}`);
  const ids = appIds(await res.text());
  if (ids.length < MIN_GAMES) throw new Error(`only ${ids.length} games on the Arcade page (layout changed?)`);
  return lookup(ids, fetchImpl);
}

async function main() {
  let prev = null;
  try { prev = JSON.parse(await fs.readFile("apple-arcade.json", "utf8")); } catch {}
  const found = await fetchCatalog();
  if (found.length < MIN_GAMES) throw new Error(`only ${found.length} names came back`);
  const now = new Date(), items = merge(prev, found, now.toISOString().slice(0, 10));
  await fs.writeFile("apple-arcade.json", JSON.stringify({ updatedAt: now.toISOString(), source: PAGE, count: items.length, items }, null, 1) + "\n");
  console.log(`apple-arcade: ${found.length} on the page this week, ${items.length} kept`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(e => { console.error("apple-arcade failed:", e.message); process.exit(1); });
