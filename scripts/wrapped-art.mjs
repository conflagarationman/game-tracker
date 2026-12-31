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
const words = s => new Set(String(s).replace(/[™®©]/g, '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').split(/[^a-z0-9]+/).filter(w => w && !['the', 'and', 'of', 'a'].includes(w)));

export function appIds(covers) {
  const out = {};
  for (const [t, u] of Object.entries(covers)) { const m = /\/apps\/(\d+)\//.exec(u); if (m) out[t.toLowerCase()] = Number(m[1]); }
  return out;
}
// Same game: one title's words are all in the other's (Steam adds "Remastered", publishers and
// subtitles), and the numbers match, so a sequel's art never passes for the first game's. A collection
// that numbers itself differently is listed by hand.
const NUM = /^(\d+|i{1,3}|iv|vi{0,3}|ix|x)$/;
const SAME = { 'tomb raider i remastered': 'Tomb Raider I-III Remastered Starring Lara Croft' };
export const sameGame = (a, b) => {
  if (SAME[a] === b) return true;
  const x = words(a), y = words(b), sub = (p, q) => p.size > 0 && [...p].every(w => q.has(w));
  const nx = new Set([...x].filter(w => NUM.test(w))), ny = new Set([...y].filter(w => NUM.test(w)));
  return (sub(x, y) || sub(y, x)) && nx.size === ny.size && [...nx].every(w => ny.has(w));
};

// `prev` is the file as it was: a game Steam didn't answer for this time keeps the art it had.
const idIn = u => Number((/\/apps\/(\d+)\//.exec(u || '') || [])[1]);
export function artFrom(ids, items, prev = {}) {
  const keep = t => { if (prev[t] && idIn(prev[t][0]) === ids[t]) art[t] = prev[t]; }; // not after its id was corrected
  const byId = new Map(items.map(x => [x.appid ?? x.id, x])), art = {}, wrong = [], gone = [];
  for (const t of Object.keys(ids).sort()) {
    const x = byId.get(ids[t]), a = x && x.assets;
    if (!x || !x.name) { gone.push(`${t}: Steam ${ids[t]}`); keep(t); continue; }
    if (!sameGame(t, x.name)) { wrong.push(`${t}: Steam ${ids[t]} is "${x.name}"`); continue; }
    if (!a || !a.asset_url_format || !a.library_capsule) { keep(t); continue; }
    const url = f => BASE + a.asset_url_format.replace('${FILENAME}', f);
    art[t] = [url(a.library_capsule), url(a.library_capsule_2x || a.library_capsule)];
  }
  return { art, wrong, gone };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ids = appIds(JSON.parse(await readFile(new URL('covers.json', ROOT), 'utf8')));
  const q = { ids: [...new Set(Object.values(ids))].map(appid => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } };
  const r = await fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=' + encodeURIComponent(JSON.stringify(q)));
  if (!r.ok) throw new Error('Steam said ' + r.status);
  const items = (await r.json()).response?.store_items || [];
  if (!items.length) throw new Error('Steam sent no games back; wrapped-art.json left as it was');
  const prev = JSON.parse(await readFile(new URL('wrapped-art.json', ROOT), 'utf8').catch(() => '{}'));
  const { art, wrong, gone } = artFrom(ids, items, prev);
  await writeFile(new URL('wrapped-art.json', ROOT), JSON.stringify(art, null, 1) + '\n');
  console.log(`${Object.keys(art).length} of ${Object.keys(ids).length} Steam games have tall art`);
  if (gone.length) console.log('Steam has no page for (check the id):\n  ' + gone.join('\n  '));
  if (wrong.length) console.log('Wrong covers:\n  ' + wrong.join('\n  '));
}
