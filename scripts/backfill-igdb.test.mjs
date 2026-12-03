// IGDB game details (backfill-igdb.mjs): which result counts as the game, what igdb.json keeps,
// that only blanks are filled, and when a game is looked up again. No network: IGDB is stubbed with
// responses shaped like the real v4 API (games with expanded genres/platforms/cover/game_type,
// game_time_to_beats in seconds).
import { pickMatch, detailsOf, fillBlanks, needsLookup, run, summary, shortGenre, bestGenre, RETRY_DAYS, MATCHER_V } from "./backfill-igdb.mjs";
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL " + name); } };

const ts = y => Date.UTC(y, 5, 1) / 1000;
const G = (id, name, y, plats = [], type = "Main Game", extra = {}) => ({
  id, name, slug: name.toLowerCase().replace(/\W+/g, "-"), first_release_date: ts(y),
  genres: [{ name: "Role-playing (RPG)" }], platforms: plats.map(name => ({ name })), game_type: { type }, ...extra,
});
const rec = over => ({ id: 1, t: "Hades", p: "steam", s: "queue", g: null, y: null, h: null, ...over });

// pickMatch
t("an exact title is the match", pickMatch([G(1, "Hades", 2020), G(2, "Hades II", 2025)], rec()).match?.id === 1);
t("case, punctuation and accents don't matter", pickMatch([G(5, "Pokémon Legends: Z-A", 2025)], rec({ t: "Pokemon Legends Z-A" })).match?.id === 5);
t("no exact title is no match, with candidates listed", (() => { const r = pickMatch([G(2, "Hades II", 2025)], rec()); return !r.match && /no exact/.test(r.reason) && r.candidates.length === 1; })());
t("DLC is never the match", !pickMatch([G(3, "Hades", 2021, [], "DLC")], rec()).match);
t("an edition (version_parent) is dropped", pickMatch([G(1, "Hades", 2020), G(9, "Hades", 2021, [], "Main Game", { version_parent: 1 })], rec()).match?.id === 1);
t("platform narrows two same-named games", pickMatch([G(10, "Ninja Gaiden 2", 2008, ["Xbox 360"]), G(11, "Ninja Gaiden 2", 2025, ["PC (Microsoft Windows)"])], rec({ t: "Ninja Gaiden 2" })).match?.id === 11);
t("the record's year narrows next", pickMatch([G(20, "Tetris", 1984), G(21, "Tetris", 1989)], rec({ t: "Tetris", p: "retro", y: 1989 })).match?.id === 21);
t("main game beats a remake of the same name", pickMatch([G(30, "Doom", 1993), G(31, "Doom", 1993, [], "Remake")], rec({ t: "Doom", p: "retro" })).match?.id === 30);
t("still ambiguous means no match, with a pin hint", (() => { const r = pickMatch([G(40, "Tetris", 1984), G(41, "Tetris", 1989)], rec({ t: "Tetris", p: "retro" })); return !r.match && /pin/.test(r.reason) && r.candidates.length === 2; })());
t("the Zelda alias finds the full name", pickMatch([G(50, "The Legend of Zelda: Wind Waker HD", 2013)], rec({ t: "Zelda: Wind Waker HD", p: "wiiu" })).match?.id === 50);
t("a result with no game_type is still allowed", pickMatch([{ id: 60, name: "Hades", first_release_date: ts(2020) }], rec()).match?.id === 60);

t("spacing doesn't matter: Nier: Automata finds NieR:Automata", pickMatch([G(80, "NieR:Automata", 2017)], rec({ t: "Nier: Automata" })).match?.id === 80);
t("a weak first genre gives way to a real one", bestGenre(["Music", "Role-playing (RPG)", "Indie"]) === "Role-playing (RPG)");
t("only weak genres: the first is kept", bestGenre(["Indie", "Music"]) === "Indie");

// detailsOf
const d = detailsOf({ ...G(1, "Hades", 2020, ["PC (Microsoft Windows)", "Nintendo Switch"]), summary: "Escape.", cover: { image_id: "co1abc" }, total_rating: 92.6, collections: [{ name: "Hades" }] },
  { game_id: 1, hastily: 54000, normally: 81000, completely: 216000 });
t("details keep year, date, genres, platforms, cover, rating", d.year === 2020 && d.released === "2020-06-01" && d.genres[0] === "Role-playing (RPG)" && d.platforms.length === 2 && d.cover === "co1abc" && d.rating === 93);
t("time to beat is in hours", d.ttb.normally === 22.5 && d.ttb.hastily === 15 && d.ttb.completely === 60);
t("series comes from the collection", d.series === "Hades");
t("a url is made from the slug when IGDB gives none", d.url === "https://www.igdb.com/games/hades");
t("no time to beat is null, not zeros", detailsOf(G(2, "X", 2020), undefined).ttb === null);

// fillBlanks
let g = rec();
t("blanks are filled: genre (short), year, hours", fillBlanks(g, d).join() === "g,y,h" && g.g === "RPG" && g.y === 2020 && g.h === "23h");
g = rec({ g: "Roguelike", y: 2018, h: "20h" });
t("typed values are never overwritten", fillBlanks(g, d).length === 0 && g.g === "Roguelike" && g.y === 2018 && g.h === "20h");
g = rec({ s: "ongoing" });
t("an ongoing game gets no hours (by design)", !fillBlanks(g, d).includes("h") && g.h === null);
t("genre names are shortened", shortGenre("Hack and slash/Beat 'em up") === "Hack and slash" && shortGenre("Puzzle") === "Puzzle");

// needsLookup
const NOW = new Date("2026-11-29T12:00:00Z");
const daysAgo = n => new Date(NOW - n * 86400000).toISOString();
t("a new game is looked up", needsLookup(rec(), {}, NOW));
t("a matched game is not looked up again", !needsLookup(rec(), { games: { 1: { id: 7 } } }, NOW));
t("igdb:false is never looked up", !needsLookup(rec({ igdb: false }), {}, NOW));
t("a new pin is looked up", needsLookup(rec({ igdb: 99 }), { games: { 1: { id: 7 } } }, NOW));
t("a pin already applied is not", !needsLookup(rec({ igdb: 7 }), { games: { 1: { id: 7 } } }, NOW));
t("an unmatched game waits RETRY_DAYS", !needsLookup(rec(), { unmatched: { 1: { title: "Hades", triedAt: daysAgo(RETRY_DAYS - 1), v: MATCHER_V } } }, NOW)
  && needsLookup(rec(), { unmatched: { 1: { title: "Hades", triedAt: daysAgo(RETRY_DAYS), v: MATCHER_V } } }, NOW));
t("a miss from older matching rules is retried at once", needsLookup(rec(), { unmatched: { 1: { title: "Hades", triedAt: daysAgo(0) } } }, NOW));
t("a retitled unmatched game is tried at once", needsLookup(rec({ t: "Hades II" }), { unmatched: { 1: { title: "Hades", triedAt: daysAgo(0) } } }, NOW));

// run, end to end with a stub client
const stub = (bank) => {
  const calls = [];
  return { calls,
    search: async q => { calls.push("search:" + q); return bank[q] || []; },
    byId: async id => { calls.push("id:" + id); return Object.values(bank).flat().find(r => r.id === id) || null; },
    timeToBeat: async ids => { calls.push("ttb:" + ids.join(",")); return new Map(ids.map(id => [id, { game_id: id, normally: 36000 }])); },
  };
};
const bank = { "Hades": [G(1, "Hades", 2020)], "Tetris": [G(40, "Tetris", 1984), G(41, "Tetris", 1989)], "Celeste": [G(70, "Celeste", 2018)] };
const games = [rec({ id: 1 }), rec({ id: 2, t: "Tetris", p: "retro" }), rec({ id: 3, t: "Celeste", g: "Platformer", igdb: false }), rec({ id: 4, t: "Mystery", igdb: 70 })];
const client = stub(bank);
const { out, fills } = await run(games, { games: { 99: { id: 5 } } }, client, NOW, () => {});
t("matched games land in igdb.json by tracker id", out.games[1]?.id === 1 && out.games[4]?.id === 70 && out.games[4].pinned === true);
t("ambiguous games land in unmatched with a reason", /share this title/.test(out.unmatched[2]?.reason || "") && out.unmatched[2].title === "Tetris");
t("igdb:false is skipped entirely", !out.games[3] && !out.unmatched[3] && !client.calls.includes("search:Celeste"));
t("a removed game's entry is dropped", !out.games[99]);
t("time to beat is fetched once for all matches", client.calls.filter(c => c.startsWith("ttb:")).length === 1);
t("blanks were filled on the matched records", games[0].g === "RPG" && games[0].y === 2020 && games[0].h === "10h" && fills.length === 2);
t("the pinned record keeps the title a person typed", games[3].t === "Mystery");
const again = stub(bank);
await run(games, out, again, NOW, () => {});
t("a second run looks nothing up that it already knows", !again.calls.some(c => c.startsWith("search:Hades") || c.startsWith("id:")));
const md = summary(out, fills, games);
t("the run summary lists the unmatched game and how to pin it", /Tetris/.test(md) && /"igdb": <id>/.test(md));

console.log(pass + "/" + (pass + fail) + " passing");
process.exit(fail ? 1 : 0);
