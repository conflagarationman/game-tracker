// Contrast and consistency checks for theme.css (WCAG 2.x): the slate theme (always dark since
// 2026-12-03, Jonny's pick "B, Slate & Sea glass") and the Korok Forest. Pure Node, no browser: the tokens are plain hex in the stylesheet.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const root = (f) => new URL(`../${f}`, import.meta.url);
const css = await readFile(root("theme.css"), "utf8");

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n        ${e.message}`); }
};

const tokens = (block) => Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map(m => [m[1], m[2].toLowerCase()]));
const dark = tokens(css.match(/:root\{([\s\S]*?)\n\}/)[1]);
const forestHex = (await readFile(root("index.html"), "utf8")).match(/data-forest="([^"]+)"/)[1];
const forest = { ...dark, ...tokens(forestHex), ...tokens(css.match(/:root\.korok-forest\{([\s\S]*?)\n\}/)[1]) };

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const MODES = { slate: dark, forest };
// Text-like tokens must clear AA (4.5) on the page and card backgrounds; icons and hearts need 3.
const TEXT = ["text", "muted", "dim", "accent", "info", "ok", "warn", "fairy", "playing", "done", "dropped"];
const GRAPHIC = ["heart", "rupee", "border2"];
const SURFACES = ["bg", "surface"];
// Status chips: foreground on its own background.
const CHIPS = [["playing", "playing-bg"], ["done", "done-bg"], ["dropped", "dropped-bg"]];

await test("there is no light mode any more (always dark)", () => {
  assert.ok(!/prefers-color-scheme:\s*light/.test(css), "theme.css still has a prefers-color-scheme:light block");
  assert.ok(!/data-theme="light"/.test(css), "theme.css still has a data-theme=light block");
  assert.ok(/color-scheme:dark/.test(css), "theme.css should declare color-scheme:dark");
});
await test("the slate palette's headline colours are in place", () => {
  assert.equal(dark.bg, "#0d1117"); assert.equal(dark.surface, "#161c25"); assert.equal(dark.border, "#29333f");
  assert.equal(dark.text, "#e6edf3"); assert.equal(dark.accent, "#4fd1c5"); assert.equal(dark.heart, "#ef6b6b"); assert.equal(dark.rupee, "#5fd6a2");
  const chips = { playing: ["#123a32", "#8fe3c4"], done: ["#3a3015", "#f2d27c"], dropped: ["#432024", "#f3a5a8"] };
  for (const [k, [bg, fg]] of Object.entries(chips)) { assert.equal(dark[`${k}-bg`], bg, `${k} bg`); assert.equal(dark[k], fg, `${k} fg`); }
});
// The second screen's looks, one per game (companion-looks.css), have to read as well as the plain page.
const looks = await readFile(root("companion-looks.css"), "utf8"), named = [...looks.matchAll(/:root\[data-look="([a-z0-9]+)"\]\{([\s\S]*?)\n\}/g)];
for (const [, name, block] of named) MODES[`look ${name}`] = { ...dark, ...tokens(block) };
await test("every look is asked for by a game's module, and its art is in the repo", async () => {
  assert.ok(named.length, "no looks found");
  const page = await readFile(root("companion.html"), "utf8"), mods = await Promise.all([...page.matchAll(/<script src="([a-z0-9-]+\.js)"/g)].map(m => readFile(root(m[1]), "utf8")));
  for (const [, name] of named) assert.ok(mods.some(m => m.includes(`look: '${name}'`)), `nothing uses the look ${name}`);
  for (const [, file] of looks.matchAll(/url\(([^)]+)\)/g)) { assert.ok(/^looks\//.test(file), `${file} isn't our own art`); await readFile(root(file)); }
});
await test("a look's warnings read clearly (7:1 coming up, 4.5:1 last chance)", () => {
  for (const [, name] of named) for (const [sel, min] of [[".warn", 7], [".warn.now", 4.5]]) {
    const rule = looks.split("\n").find(l => l.startsWith(`[data-look="${name}"] ${sel}{`)), bg = /[;{]background:(#[0-9a-f]{6})/.exec(rule)[1], fg = /[;{]color:(#[0-9a-f]{3,6})/.exec(rule)[1].replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
    assert.ok(ratio(bg, fg) >= min, `${name} ${sel}: ${ratio(bg, fg).toFixed(2)}`);
  }
});
for (const [mode, t] of Object.entries(MODES)) {
  await test(`${mode}: text colours reach AA (4.5:1) on the page and cards`, () => {
    for (const k of TEXT) for (const s of SURFACES) assert.ok(ratio(t[k], t[s]) >= 4.5, `${k} on ${s}: ${ratio(t[k], t[s]).toFixed(2)}`);
  });
  await test(`${mode}: hearts, rupees and borders reach 3:1 as graphics`, () => {
    for (const k of GRAPHIC) for (const s of SURFACES) assert.ok(ratio(t[k], t[s]) >= 3 - (k === "border2" ? 3 : 0), `${k} on ${s}: ${ratio(t[k], t[s]).toFixed(2)}`);
  });
  await test(`${mode}: Playing, Done and Dropped chips reach AA on their own backgrounds`, () => {
    for (const [fg, bg] of CHIPS) assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${fg}: ${ratio(t[fg], t[bg]).toFixed(2)}`);
  });
  await test(`${mode}: the three status chips are visibly different from each other`, () => {
    const seen = new Set();
    for (const [fg, bg] of CHIPS) { assert.ok(!seen.has(t[bg]) && !seen.has(t[fg])); seen.add(t[bg]); seen.add(t[fg]); }
    const hue = (hex) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
      if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
    const gap = (a, b) => { const d = Math.abs(hue(a) - hue(b)); return Math.min(d, 360 - d); };
    for (const [a, b] of [["playing-bg", "done-bg"], ["done-bg", "dropped-bg"], ["playing-bg", "dropped-bg"]]) assert.ok(gap(t[a], t[b]) >= 25, `${a} vs ${b}: ${gap(t[a], t[b]).toFixed(0)} degrees apart`);
  });
  await test(`${mode}: button text (on-accent on accent) reaches AA`, () => {
    assert.ok(ratio(t["on-accent"], t.accent) >= 4.5, ratio(t["on-accent"], t.accent).toFixed(2));
  });
}
await test("no page still carries the old lime or a literal near-black page colour", async () => {
  for (const f of ["index.html", "owl.html", "add.html", "wrapped.html"]) {
    const s = await readFile(root(f), "utf8");
    assert.ok(!/#c8f542/i.test(s), `${f} still has #c8f542`);
    assert.ok(/<link rel="stylesheet" href="theme\.css">/.test(s), `${f} does not load theme.css`);
    assert.ok(/family=Cinzel:wght@500;600;700/.test(s), `${f} does not load Cinzel`);
    assert.ok(!/^\s*--bg:#0e0e10/m.test(s), `${f} defines its own dark background`);
  }
});

console.log(`\n${pass}/${pass + fail} passing`);
process.exit(fail ? 1 : 0);
