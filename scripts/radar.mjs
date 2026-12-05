#!/usr/bin/env node
// Monthly release radar (radar.json): what's new and worth a look, on the platforms Jonny plays.
//   - Hot: released in the last 30 days, ranked by how many people were waiting for it (IGDB
//     "hypes") plus how many have rated it since.
//   - Hidden gems: released in the last 90 days, rated well (>= GEM_MIN_RATING) by only a few
//     people (GEM_MIN_COUNT..GEM_MAX_COUNT ratings), so it hasn't been everywhere yet.
// Games already tracked are marked with their status, Steam games already owned are marked owned.
// The page shows both lists on the Pick tab with a "+ Someday" button.
//
// Runs once a month from radar.yml (no Claude involved). Same IGDB credentials as
// backfill-igdb.mjs (IGDB_CLIENT_ID / IGDB_CLIENT_SECRET). Without them it says so and exits 0,
// leaving radar.json alone; any IGDB error exits 1 so GitHub emails about the failed run.

import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { Igdb, bestGenre, shortGenre } from "./backfill-igdb.mjs";

export const HOT_DAYS = 30, GEM_DAYS = 90, KEEP = 12;
export const GEM_MIN_RATING = 80, GEM_MIN_COUNT = 3, GEM_MAX_COUNT = 40;
// IGDB platform name -> [short label, tracker platform for add.html]. Ids are looked up by name at
// run time so a renumbering on IGDB's side can't silently empty the radar.
export const PLATFORMS = {
  "PC (Microsoft Windows)": ["PC", "steam"],
  "Nintendo Switch 2": ["Switch 2", "switch2"],
  "Nintendo Switch": ["Switch", "switch"],
  "PlayStation 5": ["PS5", "ps5"],
};
const OK_TYPES = new Set(["Main Game", "Remake", "Remaster", "Expanded Game", "Standalone Expansion"]);
const FIELDS = "name,slug,url,first_release_date,platforms.name,genres.name,cover.image_id,hypes,total_rating,total_rating_count,game_type.type,version_parent,summary";

// The one title rule (pick.js normTitle), imported rather than copied so marks agree with the page.
// title-cases.json pins it; the Home Hub's nudges._title_key is tested against the same cases.
export const { normTitle } = createRequire(import.meta.url)("../pick.js");

const isGame = r => !r.version_parent && (!r.game_type || OK_TYPES.has(r.game_type.type)) && r.name;

// What the page needs for one game.
export function shape(r, tracked, owned) {
  const plats = (r.platforms || []).map(p => PLATFORMS[p.name]).filter(Boolean);
  const genres = (r.genres || []).map(g => g.name);
  const t = tracked.get(normTitle(r.name));
  return {
    id: r.id, name: r.name,
    url: r.url || (r.slug ? `https://www.igdb.com/games/${r.slug}` : null),
    released: r.first_release_date ? new Date(r.first_release_date * 1000).toISOString().slice(0, 10) : null,
    platforms: plats.map(p => p[0]), add: (plats[0] || [null, "steam"])[1],
    genre: genres.length ? shortGenre(bestGenre(genres)) : null,
    cover: r.cover?.image_id || null,
    rating: r.total_rating ? Math.round(r.total_rating) : null, ratings: r.total_rating_count || 0, hypes: r.hypes || 0,
    summary: r.summary ? r.summary.slice(0, 280) : null,
    tracked: t ? { id: t.id, s: t.s } : null,
    owned: owned.has(normTitle(r.name)),
  };
}

export const hotScore = r => (r.hypes || 0) + 2 * (r.total_rating_count || 0);

export function rankHot(rows, tracked, owned, keep = KEEP) {
  return rows.filter(isGame).filter(r => hotScore(r) > 0)
    .sort((a, b) => hotScore(b) - hotScore(a) || a.name.localeCompare(b.name))
    .slice(0, keep).map(r => shape(r, tracked, owned));
}

export function rankGems(rows, tracked, owned, keep = KEEP, exclude = new Set()) {
  return rows.filter(isGame).filter(r => !exclude.has(r.id)
      && (r.total_rating || 0) >= GEM_MIN_RATING
      && (r.total_rating_count || 0) >= GEM_MIN_COUNT && (r.total_rating_count || 0) <= GEM_MAX_COUNT)
    .sort((a, b) => (b.total_rating - a.total_rating) || (b.total_rating_count - a.total_rating_count))
    .slice(0, keep).map(r => shape(r, tracked, owned));
}

export function lookups(games, library) {
  const tracked = new Map(games.map(g => [normTitle(g.t), g]));
  const owned = new Set((library.steam || []).map(s => normTitle(s.name)));
  return { tracked, owned };
}

export async function build(igdb, games, library, now = new Date()) {
  const names = Object.keys(PLATFORMS);
  const plats = await igdb.query("platforms", `fields id,name; where name = (${names.map(n => JSON.stringify(n)).join(",")}); limit 20;`);
  const ids = plats.map(p => p.id);
  if (!ids.length) throw new Error("IGDB returned none of the platforms by name; check PLATFORMS");
  const nowS = Math.floor(now / 1000), day = 86400;
  const where = days => `first_release_date >= ${nowS - days * day} & first_release_date <= ${nowS} & platforms = (${ids.join(",")})`;
  const hotRows = await igdb.query("games", `fields ${FIELDS}; where ${where(HOT_DAYS)} & (hypes > 0 | total_rating_count > 0); sort hypes desc; limit 200;`);
  const gemRows = await igdb.query("games", `fields ${FIELDS}; where ${where(GEM_DAYS)} & total_rating >= ${GEM_MIN_RATING} & total_rating_count >= ${GEM_MIN_COUNT} & total_rating_count <= ${GEM_MAX_COUNT}; sort total_rating desc; limit 200;`);
  const { tracked, owned } = lookups(games, library);
  const hot = rankHot(hotRows, tracked, owned);
  const gems = rankGems(gemRows, tracked, owned, KEEP, new Set(hot.map(h => h.id)));
  return { updatedAt: now.toISOString(), month: now.toISOString().slice(0, 7), platforms: plats.map(p => p.name), hot, gems };
}

async function main() {
  const { IGDB_CLIENT_ID: id, IGDB_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) { console.log("radar: no IGDB credentials, radar.json left as is"); return; }
  const read = async (f, d) => { try { return JSON.parse(await fs.readFile(f, "utf8")); } catch { return d; } };
  const out = await build(new Igdb(id, secret), await read("games.json", []), await read("library.json", {}));
  await fs.writeFile("radar.json", JSON.stringify(out, null, 1) + "\n");
  console.log(`radar: ${out.hot.length} hot, ${out.gems.length} gems for ${out.month}`);
  for (const g of [...out.hot, ...out.gems]) console.log(`  ${g.name} (${g.released}, ${g.platforms.join("/")}) ${g.tracked ? "[tracked]" : g.owned ? "[owned]" : ""}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(e => { console.error("radar failed:", e.message); process.exit(1); });
