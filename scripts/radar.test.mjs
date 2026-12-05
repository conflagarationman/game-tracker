// Release radar (radar.mjs): ranking, the tracked/owned marks, and the queries it sends. No network:
// IGDB is stubbed with rows shaped like the real v4 API.
import { rankHot, rankGems, shape, lookups, build, hotScore, normTitle, GEM_MAX_COUNT } from "./radar.mjs";
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL " + name); } };

const NOW = new Date("2026-12-05T12:00:00Z"), d = n => Math.floor(NOW / 1000) - n * 86400;
const R = (id, name, extra = {}) => ({ id, name, slug: name.toLowerCase().replace(/\W+/g, "-"), first_release_date: d(10),
  platforms: [{ name: "PC (Microsoft Windows)" }, { name: "Xbox Series X|S" }], genres: [{ name: "Indie" }, { name: "Platform" }],
  game_type: { type: "Main Game" }, ...extra });
const { tracked, owned } = lookups([{ id: 7, t: "The Legend of Zelda: Echoes", s: "soon" }], { steam: [{ appid: 1, name: "Hollow Knight: Silksong" }] });

// shape
const s = shape(R(1, "Hollow Knight: Silksong", { cover: { image_id: "abc" }, total_rating: 91.6, total_rating_count: 50 }), tracked, owned);
t("owned Steam game is marked owned", s.owned === true && s.tracked === null);
t("only platforms he plays are listed, PC adds as steam", s.platforms.join() === "PC" && s.add === "steam");
t("genre skips the weak 'Indie' and is shortened", s.genre === "Platformer");
t("rating is rounded, cover id kept, date is ISO", s.rating === 92 && s.cover === "abc" && s.released === "2026-11-25");
t("tracked game carries its id and status (Zelda alias)", shape(R(2, "Legend of Zelda: Echoes"), tracked, owned).tracked === null
  && shape(R(2, "The Legend of Zelda: Echoes"), tracked, owned).tracked?.id === 7);
t("switch 2 maps to switch2 for add.html", shape(R(3, "X", { platforms: [{ name: "Nintendo Switch 2" }] }), tracked, owned).add === "switch2");

// rankHot
const hot = rankHot([R(1, "A", { hypes: 10 }), R(2, "B", { hypes: 2, total_rating_count: 10 }), R(3, "C"),
  R(4, "D", { hypes: 99, game_type: { type: "DLC" } }), R(5, "E", { hypes: 50, version_parent: 1 })], tracked, owned);
t("hot ranks by hypes + 2x ratings", hot.map(h => h.name).join() === "B,A");
t("hot drops DLC, editions and games nobody noticed", hot.length === 2);
t("hotScore", hotScore({ hypes: 3, total_rating_count: 4 }) === 11);
t("hot keeps at most keep", rankHot(Array.from({ length: 20 }, (_, i) => R(i + 1, "G" + i, { hypes: i + 1 })), tracked, owned, 5).length === 5);

// rankGems
const gems = rankGems([R(1, "Big", { total_rating: 95, total_rating_count: 500 }), R(2, "Gem", { total_rating: 88, total_rating_count: 12 }),
  R(3, "Meh", { total_rating: 70, total_rating_count: 10 }), R(4, "Lonely", { total_rating: 99, total_rating_count: 1 }),
  R(5, "Gem2", { total_rating: 90, total_rating_count: 6 }), R(6, "Dup", { total_rating: 93, total_rating_count: 9 })], tracked, owned, 12, new Set([6]));
t("gems: well rated, few ratings, best first, hot ones excluded", gems.map(g => g.name).join() === "Gem2,Gem");
t("gem ceiling is a real number", GEM_MAX_COUNT > 3);

// build: queries and output
const sent = [];
const igdb = { async query(ep, body) { sent.push([ep, body]);
  if (ep === "platforms") return [{ id: 6, name: "PC (Microsoft Windows)" }, { id: 130, name: "Nintendo Switch" }];
  return body.includes("sort hypes") ? [R(1, "Hot One", { hypes: 40 })] : [R(2, "Quiet One", { total_rating: 90, total_rating_count: 8 })]; } };
const out = await build(igdb, [], {}, NOW);
t("build asks platforms by name first", sent[0][0] === "platforms" && sent[0][1].includes('"Nintendo Switch 2"'));
t("game queries use the looked-up ids and the 30/90 day windows", sent[1][1].includes("platforms = (6,130)")
  && sent[1][1].includes(`first_release_date >= ${d(30)}`) && sent[2][1].includes(`first_release_date >= ${d(90)}`));
t("build output", out.month === "2026-12" && out.hot[0].name === "Hot One" && out.gems[0].name === "Quiet One");
let threw = false; try { await build({ query: async () => [] }, [], {}, NOW); } catch { threw = true; }
t("no platforms found is an error, not an empty radar", threw);
t("normTitle matches pick.js", normTitle("The Legend of Zelda: Tears™") === "zelda tears");

console.log(`${pass}/${pass + fail} radar tests passed`);
if (fail) process.exit(1);
