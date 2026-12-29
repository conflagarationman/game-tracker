// Super Mario RPG's three timed games on the second screen: Midas River (the fall and the barrels), the mine cart
// and Goomba Thumping. smrpg.js asks read() what he's in and shows view() by itself while it lasts. DOM-free.
//
// Where it all comes from: a private copy of the game played by a script in an emulator, watching its memory.
//   $7E03C0, $4022DA, $4030xx   the picture set, the first object and the game's own flags: which game he's in
//   $7E00C2                     how far down the river the screen is: his place in the fall, the beat of the barrels
//   $40302A                     coins this run     $403079 bits 4 to 7   Frog Coins of the fall he has had
//   $7E0A00..0A5F               the mine cart: part, clock, place, mushrooms, speed
//   $403024, $403026            Goomba Thumping's score and clock
//   $4030EC                     prize target, set to the winning score plus two (USA event at ROM $1E3F00)
// The pictures are drawn here from those numbers. Nothing of the game's own is in this file.
(function (root) {
  const MUSIC = 0x1D04, EDGES = 0x64, RIVER = 0xC2, MAP = 0x3C0, CART = 0xA00, FIRST = 0x222DA, VAR = (v) => 0x23000 + v - 0x7000;
  const RANGES = [[EDGES, 0x36F], [CART, 0x60], [MUSIC, 1], [FIRST, 26], [VAR(0x7020), 0xE0]];   // all a look needs while one runs: few pieces, so it's quick

  // The fall, in squares of 16 dots: the 36 coins in the order one swim can take them all, seen done.
  // Every group of nine goes once he's below its line, and falling in a hole skips coins.
  const COINS = [[15,8],[17,9],[16,11],[18,12],[16,14],[16,16],[18,17],[15,18],[18,19],[15,21],[18,23],[19,25],[13,24],[12,26],[13,28],[11,30],[13,31],[10,33],
    [13,34],[8,35],[10,36],[8,38],[9,40],[8,42],[9,45],[7,46],[5,47],[5,49],[4,50],[12,50],[12,53],[16,54],[13,55],[12,56],[11,57],[20,60]];
  const FROGS = [4, 14, 22, 31], HARD = [7, 9, 13, 30, 32], LINES = [20, 34, 48, 61], HOLES = [[17,17],[12,30],[18,30],[8,41],[27,58]], GROUPS = [0x02, 0x06, 0x0E, 0x1E];

  // The barrels, in frames of the river's own count: one lap is 1020 of them, four times over, the last one short.
  // [from, to, hops]: a hop is one press, `to` null; the holds are for a turbo button.
  const LAP = 1020, START = 121, LAST = 595, BEATS = [[32, null, 1], [61, 173, 4], [271, null, 0], [302, 374, 3], [494, null, 0], [525, 595, 3], [728, 836, 4], [870, null, 2]];
  const beatsOf = (lap) => BEATS.filter(([at, , kind]) => (kind !== 2 || lap === 2 || lap === 3) && (lap < 4 || at < LAST));

  // The best ride the script found, 2:11.2: where it was every half second, and when it did what. He's held against the
  // achievement's 2:16, so against this ride with its clock stretched to end right there. Parts 1 and 3 are seen
  // from behind and have a place on a map, 2 and 4 from the side and only a distance.
  const RIDE = { 1: [16, '8,995 8,940 8,880 8,816 8,716 8,596 8,476 8,356 8,262 8,196 56,184 116,184 136,224 136,284 136,344 164,376 184,416 184,476 184,536 184,596 184,656 236,664 280,648 280,588 280,528 280,468 280,408 280,348 281,296 312,272 312,212 328,227 328,332 328,452 328,572 328,675 402,680 456,672 456,612 456,552 456,492 464,440 524,440 584,440 600,396 600,336 600,276 600,216 588,168 528,168 468,168 408,168 392,124 392,64 396,8 456,8 516,8 576,8 636,8 696,8 756,8 816,8 873,8 870,24 810,24 750,24 712,46 712,106 712,166 712,226 712,286 712,346 712,406 712,466 712,526 712,586 712,646 712,706 712,766 712,826 712,886 712,946 750,968 810,968 870,968 904,952 944,936 968,900 968,840'], 2: [2690, '4 147 383 619 856 1089 1325 1561 1798 2001 2198 2434 2671 2907 3132 3313 3541 3777 4000 4181 4414 4650 4886 5120 5316 5547 5783 6019 6254 6450 6591 6711 6831'],
    3: [3690, '8,996 23,968 80,968 140,968 200,968 260,968 322,968 328,876 328,756 328,636 328,532 328,495 328,500 317,520 312,566 254,568 194,568 168,619 168,736 168,855 133,904 88,868 88,755 88,635 88,515 88,396 88,306 91,248 120,204 120,89 185,72 252,72 280,104 324,120 376,128 376,188 384,232 392,186 392,126 408,143 408,202 424,228 424,170 426,120 440,186 440,300 440,420 440,540 440,634 440,719 440,836 440,955 472,962 472,881 472,767 506,712 536,758 536,818 547,856 552,776 552,656 552,536 552,416 552,344 552,344 539,360 536,295 536,197 536,104 605,104 680,104 787,104 840,130 852,168 856,122 856,62 878,24 904,68 904,176 870,232 793,232 734,232 680,249 680,356 680,476 680,596 680,699 680,783 680,844 680,904 620,904 600,944 608,1000 712,1000 827,1000 922,1000 930,952 936,994 968,978 968,918'], 4: [6700, '70 189 309 429 549 669 789 909 1029 1154 1362 1598 1834 2067 2280 2516 2752 2988 3222 3458 3694 3930 4167 4403 4639 4875 5110 5336 5572 5808 6045 6278 6514 6750 6987 7223 7459 7695 7932 8162'] }, END = 7874;
  const MUSHROOMS = [91,575,2036,2244,2806,2845,2878,2972,3082,3160,3241,3350,3379,3503,3547,3560,3877,4877,5007,5209,6102,6325,6960,7099,7167,7239,7299,7364,7431,7497], BRAKES = [842,914,1058,1874,2546,2941,3221,3957,4253,4485,4557,4757,4829,4901,4965,5213,5309,5413,5709,5805,5861,6029,6501,6549], BOOSTS = [98,930,2693,2821,2973,3133,3253,3405,3669,3861,4173,4309,4501,4981,5141,5269,5429,5645,5773,5981,6133,6437,6962,7106,7234,7354,7490,7618,7738,7874];
  const TARGET = 136 * 60, STEP = 30, clock = (t) => `${Math.floor(t / 3600)}:${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}.${Math.floor(t % 60 / 6)}`;
  const WAY = Object.fromEntries(Object.entries(RIDE).map(([k, [t, s]]) => [k, { t, pts: s.split(' ').map(p => p.split(',').map(Number)) }]));
  const spot = (part, t) => { const { t: t0, pts } = WAY[part], i = Math.max(0, Math.min(pts.length - 1.001, (t - t0) / STEP)), a = pts[i | 0], b = pts[(i | 0) + 1]; return a.map((v, k) => v + (b[k] - v) * (i % 1)); };
  const within = (part, ts) => { const { t, pts } = WAY[part]; return ts.filter(x => x >= t && x < t + pts.length * STEP); };

  // How far along the script's ride he is, as its clock there. The track crosses itself, so where he was a look ago decides,
  // and with no look before, his clock breaks a near tie.
  function along(part, pos, was, now) {
    const { t, pts } = WAY[part];
    const near = (from, to) => { let best = null; for (let i = Math.max(0, from); i < Math.min(pts.length - 1, to); i++) {
      const a = pts[i], d = a.map((v, k) => pts[i + 1][k] - v), len = d.reduce((n, v) => n + v * v, 0), f = len ? Math.max(0, Math.min(1, d.reduce((n, v, k) => n + v * (pos[k] - a[k]), 0) / len)) : 0;
      const off = Math.hypot(...a.map((v, k) => v + d[k] * f - pos[k])), at = t + (i + f) * STEP, far = off + (was == null ? Math.abs(at - now) / 40 : 0); if (!best || far < best.far) best = { off, far, at }; } return best; };
    const i = was == null ? -1 : (was - t) / STEP | 0, close = i < 0 ? null : near(i - 1, i + 8), any = close && close.off < 90 ? close : near(0, pts.length);
    return any.off < 150 ? any.at : was ?? null;
  }

  // What he's in right now: { k: 'fall' | 'barrels' | 'cart' | 'thump', … } or null.
  function read(m, was) {
    const map = m.u8(MAP), set = m.u8(FIRST), flags = m.u8(VAR(0x7043)), more = m.u8(VAR(0x7044)), music = m.u8(MUSIC), same = (k) => was && was.k === k ? was : null, still = () => was && (was.lost || 0) < 3 ? { ...was, lost: (was.lost || 0) + 1 } : null;   // a lost answer: the last look stands for three more
    if ([map, set, flags, more, music, m.u8(CART), m.u16(RIVER)].some(v => v == null)) return still();
    const coins = m.u8(VAR(0x702A)), record = m.u8(VAR(0x70B3)), part = m.u8(CART + 1), t = m.u16(CART + 9);
    if (music === 0x23 && m.u8(CART) === 0 && part >= 1 && part <= 5 && t < 36000 && (part < 5 || same('cart'))) {
      const w = same('cart'), stock = m.u8(CART + 0x14), fast = m.u8(CART + 0x18) > 74;
      if (part === 5) return { ...w, part, t, over: true };
      const pos = part % 2 ? [m.u16(CART + 0x0F), m.u16(CART + 0x12)] : [m.u16(CART + 0x5D)], at = along(part, pos, w && w.part === part && t >= w.t ? w.at : null, t);
      const last = at != null && at >= WAY[part].t + (WAY[part].pts.length - 1) * STEP - 1;   // rolling out of a part: the clock stands still
      return { k: 'cart', part, t, pos, at, stock, fast, gap: at == null || last ? w ? w.gap : null : t - at * TARGET / END };
    }
    if (map === 0x77 && set === 5 && m.u8(FIRST + 1) === 7 && GROUPS.includes(flags)) {
      const w = same('fall'), group = GROUPS.indexOf(flags), y = ((m.u16(RIVER) - 3225 & 0xFFF) - 10) / 16, had = FROGS.map((_, i) => m.bit(VAR(0x7079), 4 + i));
      if (y > 70) return still();
      // A Frog Coin taken on this run still doesn't count on it, so which ones pay is settled as it starts.
      const open = w ? w.open : FROGS.filter((_, i) => !had[i]), pays = (n) => !open.includes(n);
      // The count can run behind while he falls, but the game brings it up to date before it moves on to the next group, and
      // that group's first coin is a second away: the look that sees the change knows what was missed. It never comes back.
      const due = COINS.filter((_, i) => i < group * 9 && pays(i + 1)).length, gone = w && w.group === group ? w.gone : Math.max(0, due - coins);
      // `late`: the page came in halfway, or didn't see a group change. Then more can be missed than it knows of.
      const late = w ? w.late || w.group !== group && (w.group !== group - 1 || !!w.lost) : group > 0 || y > 10;
      return { k: 'fall', y, group, coins, record, open, gone, late, behind: Math.max(0, due + COINS.filter(([, cy], i) => pays(i + 1) && i >= group * 9 && i < group * 9 + 9 && cy < y - 3).length - coins - gone) };
    }
    if (map === 0x3B && m.u8(EDGES) === 0 && more & 8) {
      const at = m.u16(RIVER) - START; if (at < -60 || at > 3 * LAP + LAST + 160) return null;
      const lap = Math.max(1, Math.floor(at / LAP) + 1); return { k: 'barrels', lap, at: at - (lap - 1) * LAP, coins, record };
    }
    if (map === 0x30 && m.u8(EDGES) === 1 && m.u8(EDGES + 2) === 0x35 && more & 0x40) { const n = m.u8(VAR(0x7024)), left = m.u8(VAR(0x7026)); return left > 30 ? null : { k: 'thump', n: n > 200 ? n - 256 : n, left, target: m.u8(VAR(0x70EC)) }; }
    return null;
  }

  // The coin to go for. His height says it for most, a little before the count does. Two of them stand no lower than the one
  // before (13 and 30), so those wait for the count, unless he's far below them.
  function nextOf(g) {
    let i = 0, got = g.coins + g.gone;
    for (; i < COINS.length && (got > 0 || i < g.group * 9); i++) if (!g.open.includes(i + 1)) got--;
    while (i < COINS.length && COINS[i][1] < g.y - (i && COINS[i][1] <= COINS[i - 1][1] ? 2.5 : .3)) i++;
    return i < COINS.length ? i : -1;
  }

  const s1 = (n) => +n.toFixed(1);
  function fall(g) {
    const next = nextOf(g), top = Math.max(5, Math.min(48, g.y - 3)), name = (i) => g.open.includes(i + 1) ? 'Frog Coin' : 'coin', most = 100 - g.open.length;
    const way = (i) => { const [x, y] = COINS[i], [px, py] = COINS[i - 1] || [15, 5], dx = x - px, dy = y - py; return [dx ? `${Math.abs(dx)} ${dx > 0 ? 'right' : 'left'}` : 'straight', dy > 0 ? `${dy} down` : dy < 0 ? `${-dy} up` : ''].filter(Boolean).join(', '); };
    const say = g.gone ? g.late ? `At least ${g.gone} missed for good.` : `${g.gone} missed for good. ${most - g.gone} is the most this run.` : g.behind ? `${g.behind} missed above you. Tap B to climb back.` : next < 0 ? 'That was the last one. Barrels next.' : HARD.includes(next + 1) ? 'Hard one. Tap B to hold still, then steer.' : 'Tap B 4 times a second to hold still.';
    return `<div class="lv-mini fall"><div class="lv-line"><b class="lv-n">${g.coins}<small>/36</small></b><p><b>${next < 0 ? 'Done' : `Next: ${name(next)} ${next + 1}`}</b><span>${next < 0 ? '' : way(next)}</span></p></div>
      <svg viewBox="2 ${s1(top)} 26 14.5" role="img" aria-label="The next coins"><polyline class="way" points="${COINS.map(([x, y]) => `${x + .5},${y + .5}`).join(' ')}"/>
        ${LINES.map(y => `<path class="edge" d="M2 ${y}H28"/><text class="edge" x="27.8" y="${y - .25}">last chance above</text>`).join('')}
        ${HOLES.map(([x, y]) => `<g class="hole"><circle cx="${x + .5}" cy="${y + .5}" r=".7"/><text x="${x + .5}" y="${y + 1.9}">hole</text></g>`).join('')}
        ${COINS.map(([x, y], i) => `<g class="coin${g.open.includes(i + 1) ? ' frog' : ''}${HARD.includes(i + 1) ? ' hard' : ''}${i === next ? ' next' : next < 0 || i < next ? ' past' : ''}"><circle cx="${x + .5}" cy="${y + .5}" r=".72"/><text x="${x + .5}" y="${y + .82}">${i + 1}</text></g>`).join('')}
        <path class="you" d="M2 ${s1(g.y + .5)}H28"/><path class="me" d="M2 ${s1(g.y - .1)}l1 .6l-1 .6z"/></svg>
      <p class="lv-say${g.gone || g.behind ? ' bad' : ''}">${say}</p>
      <p class="lv-foot"><span>${g.open.length ? `Green Frog Coin${g.open.length > 1 ? 's' : ''} ${g.open.join(' and ')}: not counted the first time${g.late ? '' : `, so ${most - g.gone} is the most now`}. Take ${g.open.length > 1 ? 'them' : 'it'} for next time.` : 'All 36 here, then 64 on the barrels.'}</span>${g.record == null ? '' : `<em>best ${g.record}</em>`}</p></div>`;
  }

  const WHAT = (b) => b[1] != null ? `Hold R2 for ${b[2]} hops` : b[2] === 0 ? 'Tap B to switch lanes' : b[2] === 2 ? 'Tap B over the fish' : 'Tap B once';
  function barrels(g) {
    const here = beatsOf(g.lap), all = [...here.map(b => [b, 0]), ...g.lap < 4 ? beatsOf(g.lap + 1).map(b => [b, LAP]) : []];
    const now = here.find(b => b[1] != null && g.at >= b[0] - 6 && g.at < b[1]), then = all.filter(([b, by]) => b[0] + by >= g.at && b !== now)[0];
    return `<div class="lv-mini barrels"><div class="lv-line"><b class="lv-n">${g.coins}<small>/100</small></b><p><b>${now ? WHAT(now) : then ? WHAT(then[0]) : 'Done!'}</b><span>${now ? then ? `then ${WHAT(then[0]).toLowerCase().replace('tap b', 'tap B').replace('r2', 'R2')}` : 'last one' : then ? `in ${s1(Math.max(0, then[0][0] + then[1] - g.at) / 60)} s` : ''}</span></p></div>
      <div class="lv-road"><i class="hit"></i><div class="run" style="--at:${Math.round(g.at)}">${all.map(([b, by]) => `<span class="${b[1] == null ? b[2] === 0 ? 'tap swap' : 'tap' : 'hold'}" style="--x:${b[0] + by}${b[1] == null ? '' : `;--w:${b[1] - b[0]}`}">${b[1] == null ? 'B' : `R2 ×${b[2]}`}</span>`).join('')}</div></div>
      <p class="lv-say">Press as it reaches the line. Trust the barrels over this.</p>
      <p class="lv-foot"><span>Lap ${g.lap} of 4. Same beat every lap${g.lap === 2 || g.lap === 3 ? ', with a fish at the end of this one' : g.lap === 4 ? ', but this one stops after the third hold' : ''}.</span>${g.record == null ? '' : `<em>best ${g.record}</em>`}</p></div>`;
  }

  function cart(g) {
    if (g.over) return `<div class="lv-mini cart over"><b class="lv-n">${clock(g.t)}</b><p class="lv-say${g.t < TARGET ? '' : ' bad'}">${g.t < TARGET ? 'Under 2:16. That’s the one!' : `${s1((g.t - TARGET) / 60)} s over 2:16`}</p></div>`;
    const { pts } = WAY[g.part], at = g.at ?? WAY[g.part].t, soon = (ts, by = 100) => within(g.part, ts).find(t => t > at + 4 && t < at + by), map = g.part % 2 === 1;
    const brake = map ? soon(BRAKES) : null, mush = soon(MUSHROOMS, 80);   // the one that comes first
    const call = brake && !(mush < brake) ? ['brake', 'Brake, a tap'] : mush ? ['mush', 'Mushroom: jump'] : g.stock && !g.fast && (soon(BOOSTS, 40) || g.part === 4) ? ['boost', 'Boost: X'] : g.fast ? ['fast', 'Boosting'] : ['', map ? 'No brake here' : 'Jump the gaps'];
    const mark = (cls, ts, r) => within(g.part, ts).map(t => { const [x, y] = spot(g.part, t); return map ? `<circle class="${cls}${t < at ? ' past' : ''}" cx="${s1(x)}" cy="${s1(y)}" r="${r}"/>` : `<circle class="${cls}" cx="${s1(x)}" cy="90" r="42"/>`; }).join('');
    const off = Math.floor(Math.abs(g.gap) / 6) / 10, line = (from, to) => pts.slice(from, to).map(p => p.join()).join(' '), T = WAY[g.part].t;
    const pic = map ? `<svg viewBox="-45 -45 1090 1090" role="img" aria-label="The track"><polyline class="track" points="${line(0)}"/>${within(g.part, BOOSTS).map(t => `<polyline class="fast" points="${line((t - T) / STEP | 0, ((t - T) / STEP | 0) + 6)}"/>`).join('')}${mark('brake', BRAKES, 20)}${mark('mush', MUSHROOMS, 26)}<circle class="me" cx="${g.pos[0]}" cy="${g.pos[1]}" r="34"/></svg>`
      : `<svg viewBox="${Math.round(g.pos[0] - 300)} 0 3000 180" role="img" aria-label="Mushrooms ahead"><path class="track" d="M0 140H${pts[pts.length - 1][0] + 200}"/>${mark('mush', MUSHROOMS)}<circle class="me" cx="${g.pos[0]}" cy="90" r="52"/></svg>`;
    return `<div class="lv-mini cart${map ? '' : ' flat'}">${pic}<div class="lv-side"><b class="lv-n">${clock(g.t)}</b>${g.gap == null ? '' : `<p class="${g.gap < 0 ? 'good' : 'bad'}">${off < .1 ? 'Right on 2:16 pace' : `${off} s ${g.gap < 0 ? 'ahead of' : 'behind'} 2:16 pace`}</p>`}
      <strong class="${call[0]}">${call[1]}</strong><p><b>${g.stock}</b> mushroom${g.stock === 1 ? '' : 's'}</p><p class="lv-foot"><span>Part ${g.part} of 4.${map ? ' Red: brake. Blue: mushroom. Orange: boost.' : ''}</span></p></div></div>`;
  }

  function thump(g) {
    const early = g.left > 10, aim = early ? 20 : 35, to = Math.max(0, aim - g.n);
    return `<div class="lv-chain lv-thump${g.n >= 35 ? ' tight' : ''}"><b>${g.n}</b><div class="lv-track"><i style="width:${Math.max(0, Math.min(100, g.n / 35 * 100))}%"></i><span${g.n >= 20 ? ' class="on"' : ''} style="left:57.1%">20</span><span${g.n >= 35 ? ' class="on"' : ''} style="left:100%">35</span>${g.target && g.target < 35 ? `<u style="left:${s1(g.target / 35 * 100)}%">target ${g.target}</u>` : ''}</div>
      <p><span>${g.n >= 35 ? 'That’s 35!' : early ? to ? `${to} more before the clock shows 10` : '20 in time: it speeds up at 10' : `${to} to go`}</span><em>clock ${g.left}</em></p><p><span>${g.target >= 35 ? `Prize target ${g.target}. ` : ''}Gold +3, Spikey −1. Look, then jump.</span></p></div>`;
  }

  const view = (g) => ({ fall, barrels, cart, thump })[g.k](g);
  root.GTSmrpgMini = { RANGES, read, view, COINS, WAY, BEATS };
})(typeof globalThis !== 'undefined' ? globalThis : window);
