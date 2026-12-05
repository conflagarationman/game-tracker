// Offline tests for steam-sales.mjs, on a trimmed copy of Valve's real page (2026-12-05).
import { parse, nextSale, isoDate } from "./steam-sales.mjs";
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : (fail++, console.log("FAIL", name)); };

const html = `<h2 class="bb_section"><a name="1"></a>Seasonal Sales</h2>Four times a year...<br><h2 class="bb_subsection"><a name="1"></a><strong>Winter Sale 2026</strong> | December 17, 2026 - January 4, 2027</h2> <h2 class="bb_subsection"><a name="1"></a><strong>Spring Sale 2027</strong> | March 18, 2027 - March 25, 2027</h2> <h2 class="bb_subsection"><a name="1"></a><strong>Summer Sale 2027</strong> | June 24, 2027 - July 8, 2027</h2> <h2 class="bb_subsection"><a name="1"></a><strong>Autumn Sale 2027</strong> | TBD</h2><h2 class="bb_section"><a name="2"></a>Black Friday 2026</h2>Just like in 2025...
<h2 class="bb_subsection"><a name="4"></a><strong>2027 Fests</strong></h2><table><tr><th>Event Dates</th><th>Theme</th><th>Registration</th></tr><tr><td>Jan 14<br>Jan 18</td><td>Desktop Companion Fest</td><td>x</td></tr><tr><td>Feb 8<br>Feb 15</td><td>Couch Co-Op Fest</td><td>x</td></tr></table>
<h2 class="bb_subsection"><a name="7"></a>Next Fest | February 22 - March 1, 2027 | CANCELLED</h2><strong>More Info</strong><h2 class="bb_subsection"><a name="8"></a>Next Fest | June 14 - 21, 2027</h2>`;
const ev = parse(html);
const by = n => ev.find(e => e.name === n);
t("dates parse", isoDate("December 17, 2026") === "2026-12-17" && isoDate("Jan 14", 2027) === "2027-01-14" && isoDate("TBD") === null);
t("winter sale spans the new year", by("Steam Winter Sale 2026")?.start === "2026-12-17" && by("Steam Winter Sale 2026")?.end === "2027-01-04");
t("summer sale", by("Steam Summer Sale 2027")?.end === "2027-07-08");
t("an undated sale is kept with null dates", by("Steam Autumn Sale 2027") && by("Steam Autumn Sale 2027").start === null);
t("fests get their table year", by("Steam Couch Co-Op Fest")?.start === "2027-02-08" && by("Steam Couch Co-Op Fest")?.kind === "fest");
t("a cancelled Next Fest is dropped, the live one kept", ev.filter(e => e.name === "Steam Next Fest").length === 1 && by("Steam Next Fest").start === "2027-06-14" && by("Steam Next Fest").end === "2027-06-21");
t("sorted by start, undated last", ev[0].name === "Steam Winter Sale 2026" && ev[ev.length - 1].start === null);
const before = nextSale(ev, "2026-12-05");
t("12 days before the Winter Sale", before.name === "Steam Winter Sale 2026" && before.days === 12 && !before.on);
const during = nextSale(ev, "2026-12-20");
t("during the sale it is on", during.on && during.days === 0);
t("after it, the Spring Sale is next", nextSale(ev, "2027-01-05").name === "Steam Spring Sale 2027");
t("fests never count as the next sale", nextSale(ev, "2027-02-09").name === "Steam Spring Sale 2027");
t("a page with nothing parses to nothing", parse("<html></html>").length === 0);

console.log(`${pass}/${pass + fail} steam-sales tests passed`);
if (fail) process.exit(1);
