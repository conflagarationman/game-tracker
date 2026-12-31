// Tall box art for the year in review (wrapped.html). covers.json holds what the tracker's wide
// tiles need, so its Steam games are wide headers; this asks Steam's public store catalog (no key)
// for the same games' official 600x900 library art and writes wrapped-art.json:
//   { "<title, lowercase>": ["<small, 300x450>", "<full, 600x900>"] }
// Run by hand when new Steam games join covers.json:  node scripts/wrapped-art.mjs
// A game missing from the file is fine: the page falls back to its covers.json art. Titles whose
// Steam id is really a different game are printed, so a wrong cover gets noticed.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const words = s => new Set(String(s).replace(/[™®©]/g, '').toLowerCase().normalize('NFKD').replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(w => w && !['the', 'and', 'of', 'a'].includes(w)));

export function appIds(covers) {
  const out = {};
  for (const [t, u] of Object.entries(covers)) { const m = /\/apps\/(\d+)\//.exec(u); if (m) out[t.toLowerCase()] = Number(m[1]); }
  return out;
}
// Any shared word counts as the same game; none at all means the id is somebody else's.
export const sameGame = (a, b) => { const y = words(b); return [...words(a)].some(w => y.has(w)); };

export function artFrom(ids, items) {
  const byId = new Map(items.map(x => [x.appid ?? x.id, x])), art = {}, wrong = [];
  for (const t of Object.keys(ids).sort()) {
    const x = byId.get(ids[t]), a = x && x.assets;
    if (!x || !x.name) continue;
    if (!sameGame(t, x.name)) { wrong.push(`${t}: Steam ${ids[t]} is "${x.name}"`); continue; }
    if (!a || !a.asset_url_format || !a.library_capsule) continue;
    const url = f => BASE + a.asset_url_format.replace('${FILENAME}', f);
    art[t] = [url(a.library_capsule), url(a.library_capsule_2x || a.library_capsule)];
  }
  return { art, wrong };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ids = appIds(JSON.parse(await readFile(new URL('covers.json', ROOT), 'utf8')));
  const q = { ids: [...new Set(Object.values(ids))].map(appid => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } };
  const r = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=' + encodeURIComponent(JSON.stringify(q)));
  if (!r.ok) throw new Error('Steam said ' + r.status);
  const { art, wrong } = artFrom(ids, (await r.json()).response.store_items || []);
  await writeFile(new URL('wrapped-art.json', ROOT), JSON.stringify(art, null, 1) + '\n');
  console.log(`${Object.keys(art).length} of ${Object.keys(ids).length} Steam games have tall art`);
  if (wrong.length) console.log('Wrong covers:\n  ' + wrong.join('\n  '));
}
