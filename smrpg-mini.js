// Super Mario RPG's three timed games on the second screen: Midas River (the fall and the barrels), the mine cart
// and Goomba Thumping. smrpg.js asks read() what he's in and shows view() by itself while it lasts. DOM-free.
//
// Where it all comes from: a private copy of the game played by a script in an emulator, watching its memory.
//   $7E03C0, $4022DA, $4030xx   the picture set, the first object and the game's own flags: which game he's in
//   $7E00C2                     how far down the river the screen is: his place in the fall, the beat of the barrels
//   $402000/2   swimmer X/Y in sixteenths. $4023C0 + 96 per yellow coin, X/Y at +0/+2, +17 goes 1 to 2 on pickup.
//   Verified all four sets on a 36 run and a 32 run with four green pickups. Slots reload over several frames.
//   $40302A                     coins this run     $403079 bits 4 to 7   Frog Coins of the fall he has had
//   $7E0A00..0A5F               the mine cart: part, clock, place, mushrooms, boost countdown ($15), side-view push ($16: 0 to 62, 4 + n/16 units a frame), speed ($18), on track ($19), jumping ($3A)
//   Checked from c0 through the USA ride. X sets $15 to 119 after one tick even in side view, where $18 stays at 64.
//   $403026   barrel lane marker, 22 then 21 then 22 on clean laps, still 22 after skipping switch one.
//   $403024, $403026            Goomba Thumping's score and clock
//   $4030EC                     prize target, set to the winning score plus two (USA event at ROM $1E3F00)
// The pictures are drawn here from those numbers. Nothing of the game's own is in this file.
(function (root) {
  const MUSIC = 0x1D04, EDGES = 0x64, RIVER = 0xC2, MAP = 0x3C0, CART = 0xA00, FIRST = 0x222DA, VAR = (v) => 0x23000 + v - 0x7000;
  const RANGES = [[EDGES, 0x36F], [CART, 0x60], [MUSIC, 1], [FIRST, 26], [VAR(0x7020), 0xE0]];   // all a look needs while one runs: few pieces, so it's quick

  const SWIM = 0x22000, FALL_RANGES = RANGES.map(r => r[0] === FIRST ? [SWIM, 0x6D2] : r);

  // The fall, in squares of 16 dots: the 36 coins in the order that went best over 50 tries with shaky hands.
  // 12 is the far left one: taking 13 first means climbing back a row, and lost it in a third of the tries.
  // Every group of nine goes once he's below its line, and falling in a hole skips coins.
  const COINS = [[15,8],[17,9],[16,11],[18,12],[16,14],[16,16],[18,17],[15,18],[18,19],[15,21],[18,23],[13,24],[19,25],[12,26],[13,28],[11,30],[13,31],[10,33],
    [13,34],[8,35],[10,36],[8,38],[9,40],[8,42],[9,45],[7,46],[5,47],[5,49],[4,50],[12,50],[12,53],[16,54],[13,55],[12,56],[11,57],[20,60]];
  const FROGS = [4, 14, 22, 31], HARD = [6, 7, 8, 9, 12, 13, 14, 17, 20, 24, 30, 36], LINES = [20, 34, 48, 61], HOLES = [[17,17],[12,30],[18,30],[8,41],[27,58]], GROUPS = [0x02, 0x06, 0x0E, 0x1E];

  // Bend the route around the holes, including the return from 7.
  const VIA = { 6: [[16.5, 16], [18.5, 16]], 7: [[18.5, 18.5]], 16: [[11.5, 31.5]], 23: [[9.5, 42.5]] };
  const PATH = COINS.flatMap(([x, y], i) => [...(VIA[i] || []), [x + .5, y + .5]]);

  // The barrels, in frames of the river's own count: one lap is 1020 of them, four times over, the last one short.
  // [from, to, hops]: a hop is one press, `to` null; runs are counted on landing. These are scroll marks, not a clock.
  const LAP = 1020, START = 121, LAST = 595, BEATS = [[24, null, 1], [63, 173, 4], [270, null, 0], [301, 374, 3], [493, null, 0], [524, 595, 3], [732, 836, 4], [868, null, 2]];
  const beatsOf = (lap) => BEATS.filter(([at, , kind]) => (kind !== 2 || lap === 2 || lap === 3) && (lap < 4 || at < LAST));

  // The best ride the script found, 2:11.2: where it was every half second, for pace only. He's held against the
  // achievement's 2:16: each part of this ride with its clock stretched to that part's own target (SPLITS). Parts 1 and 3 are seen
  // from behind and have a place on a map, 2 and 4 from the side and only a distance.
  const RIDE = { 1: [16, '8,995 8,940 8,880 8,816 8,716 8,596 8,476 8,356 8,262 8,196 56,184 116,184 136,224 136,284 136,344 164,376 184,416 184,476 184,536 184,596 184,656 236,664 280,648 280,588 280,528 280,468 280,408 280,348 281,296 312,272 312,212 328,227 328,332 328,452 328,572 328,675 402,680 456,672 456,612 456,552 456,492 464,440 524,440 584,440 600,396 600,336 600,276 600,216 588,168 528,168 468,168 408,168 392,124 392,64 396,8 456,8 516,8 576,8 636,8 696,8 756,8 816,8 873,8 870,24 810,24 750,24 712,46 712,106 712,166 712,226 712,286 712,346 712,406 712,466 712,526 712,586 712,646 712,706 712,766 712,826 712,886 712,946 750,968 810,968 870,968 904,952 944,936 968,900 968,840'], 2: [2690, '4 147 383 619 856 1089 1325 1561 1798 2001 2198 2434 2671 2907 3132 3313 3541 3777 4000 4181 4414 4650 4886 5120 5316 5547 5783 6019 6254 6450 6591 6711 6831'],
    3: [3690, '8,996 23,968 80,968 140,968 200,968 260,968 322,968 328,876 328,756 328,636 328,532 328,495 328,500 317,520 312,566 254,568 194,568 168,619 168,736 168,855 133,904 88,868 88,755 88,635 88,515 88,396 88,306 91,248 120,204 120,89 185,72 252,72 280,104 324,120 376,128 376,188 384,232 392,186 392,126 408,143 408,202 424,228 424,170 426,120 440,186 440,300 440,420 440,540 440,634 440,719 440,836 440,955 472,962 472,881 472,767 506,712 536,758 536,818 547,856 552,776 552,656 552,536 552,416 552,344 552,344 539,360 536,295 536,197 536,104 605,104 680,104 787,104 840,130 852,168 856,122 856,62 878,24 904,68 904,176 870,232 793,232 734,232 680,249 680,356 680,476 680,596 680,699 680,783 680,844 680,904 620,904 600,944 608,1000 712,1000 827,1000 922,1000 930,952 936,994 968,978 968,918'], 4: [6700, '70 189 309 429 549 669 789 909 1029 1154 1362 1598 1834 2067 2280 2516 2752 2988 3222 3458 3694 3930 4167 4403 4639 4875 5110 5336 5572 5808 6045 6278 6514 6750 6987 7223 7459 7695 7932 8162'] }, END = 7874;
  const TARGET = 136 * 60, STEP = 30, clock = (t) => `${Math.floor(t / 3600)}:${String(Math.floor(t % 3600 / 60)).padStart(2, '0')}.${Math.floor(t % 60 / 6)}`;
  const WAY = Object.fromEntries(Object.entries(RIDE).map(([k, [t, s]]) => [k, { t, pts: s.split(' ').map(p => p.split(',').map(Number)) }]));
  // When to be out of each part to make 2:16, worked back from the emulator's winning rides by a player who shakes a little.
  const SPLITS = [0, 45, 60, 116, 136].map(n => n * 60);
  const owed = (part, at) => { const { t, pts } = WAY[part], from = part === 1 ? 0 : t, a = SPLITS[part - 1]; return a + (at - from) / (t + (pts.length - 1) * STEP - from) * (SPLITS[part] - a); };
  // How far along the script's ride he is, as its clock there. The track crosses itself, so where he was a look ago decides,
  // and with no look before, his clock breaks a near tie.
  function along(part, pos, was, now) {
    const { t, pts } = WAY[part];
    const near = (from, to) => { let best = null; for (let i = Math.max(0, from); i < Math.min(pts.length - 1, to); i++) {
      const a = pts[i], d = a.map((v, k) => pts[i + 1][k] - v), len = d.reduce((n, v) => n + v * v, 0), f = len ? Math.max(0, Math.min(1, d.reduce((n, v, k) => n + v * (pos[k] - a[k]), 0) / len)) : 0;
      const off = Math.hypot(...a.map((v, k) => v + d[k] * f - pos[k])), at = t + (i + f) * STEP, far = off + (was == null ? Math.abs(at - now) / 40 : 0); if (!best || far < best.far) best = { off, far, at }; } return best; };
    const i = was == null ? -1 : (was - t) / STEP | 0, close = i < 0 ? null : near(i - 1, i + 8), any = close && close.off < 90 ? close : near(0, pts.length);
    return any.off < 150 ? any.at : null;
  }

  // What he's in right now: { k: 'fall' | 'barrels' | 'cart' | 'thump', … } or null.
  function read(m, was) {
    const map = m.u8(MAP), set = m.u8(FIRST), flags = m.u8(VAR(0x7043)), more = m.u8(VAR(0x7044)), music = m.u8(MUSIC), same = (k) => was && was.k === k ? was : null, still = () => was && (was.lost || 0) < 3 ? { ...was, lost: (was.lost || 0) + 1 } : null;   // a lost answer: the last look stands for three more
    if ([map, set, flags, more, music, m.u8(CART), m.u16(RIVER)].some(v => v == null)) return still();
    const coins = m.u8(VAR(0x702A)), record = m.u8(VAR(0x70B3)), part = m.u8(CART + 1), t = m.u16(CART + 9);
    if (music === 0x23 && m.u8(CART) === 0 && part >= 1 && part <= 5 && t < 36000 && (part < 5 || same('cart'))) {
      const w = same('cart'), stock = m.u8(CART + 0x14), speed = m.u8(CART + 0x18), timer = m.u8(CART + 0x15), push = m.u8(CART + 0x16), stopped = m.u8(CART + 0x19) === 0;
      if (part === 5) return { ...w, part, t, over: true };
      const pos = part % 2 ? [m.u16(CART + 0x0F), m.u16(CART + 0x12)] : [m.u16(CART + 0x5D)];
      if ([stock, speed, timer, push, ...pos].some(v => v == null)) return still();
      const airborne = part % 2 === 1 && m.u8(CART + 0x3A) === 1;
      const at = stopped ? null : along(part, pos, w && w.part === part && t >= w.t ? w.at : null, t);
      const last = at != null && at >= WAY[part].t + (WAY[part].pts.length - 1) * STEP - 1;   // rolling out of a part: the clock stands still
      return { k: 'cart', part, t, pos, at, stock, speed, fast: timer > 0, timer, pace: 4 + push / 16, airborne, stopped, gap: at == null || last ? w ? w.gap : null : t - owed(part, at) };
    }
    if (map === 0x77 && set === 5 && m.u8(FIRST + 1) === 7 && (GROUPS.includes(flags) || flags === 31 && same('fall'))) {
      const scroll = (m.u16(RIVER) - 3225) & 0xFFF;
      if (scroll > 1130 || coins == null || m.u8(VAR(0x7079)) == null) return still();
      return waterfall(m, same('fall'), flags, scroll, coins, record);
    }
    // The ride's own flag blinks off for a frame now and then: one look without it is still the ride.
    const blink = !(more & 8);
    if (map === 0x3B && m.u8(EDGES) === 0 && (!blink || same('barrels') && !was.blink)) {
      const at = m.u16(RIVER) - START; if (at < -60 || at > 3 * LAP + LAST + 160) return null;
      const lap = Math.max(1, Math.floor(at / LAP) + 1), tick = at - (lap - 1) * LAP;
      const lane = m.u8(VAR(0x7026)), prev = same('barrels');
      // The first switch of a lap takes him to 21, the second back to 22. He stays wrong, into the next lap too, until he's back.
      const off = lane === 22 ? tick >= 300 && tick < 515 : lane === 21 && (tick < 285 || tick >= 525);
      const hit = prev && coins < prev.coins ? at : prev ? prev.hit : null;   // where he lost coins last
      return { k: 'barrels', river: true, lap, at: tick, coins, record, off, blink, hit, hurt: hit != null && at >= hit && at - hit < 60 };
    }
    if (map === 0x30 && m.u8(EDGES) === 1 && m.u8(EDGES + 2) === 0x35 && more & 0x40) { const n = m.u8(VAR(0x7024)), left = m.u8(VAR(0x7026)); return left > 30 ? null : { k: 'thump', n: n > 200 ? n - 256 : n, left, target: m.u8(VAR(0x70EC)) }; }
    return null;
  }

  function waterfall(m, prev, flags, scroll, coins, record) {
    const end = flags === 31, group = end ? 3 : GROUPS.indexOf(flags), first = group * 9;
    const w = prev && prev.group <= group && prev.coins <= coins ? prev : null;
    const green = FROGS.filter((_, i) => !m.bit(VAR(0x7079), 4 + i));
    const open = w ? w.open : green; // a green pickup only pays on a later run
    const late = w ? w.late : group > 0 || scroll > 170;   // seen from the top: which Frogs were green then is known, whatever was missed since
    const rawX = m.u16(SWIM), rawY = m.u16(SWIM + 2);
    const x = rawX && rawY ? rawX / 16 : null, height = x == null ? scroll : rawY / 16;
    const y = (height - 10) / 16, depth = Math.max(scroll, height, w?.depth || 0);
    // Match by tile, not index: the game keeps them in its own order.
    const taken = [], visible = [];
    for (let a = SWIM + 0x3C0; x && a <= SWIM + 0x6C0; a += 96) {
      const i = COINS.findIndex(([cx, cy]) => cx === m.u8(a + 1) && cy === m.u8(a + 3));
      if (i < first || i >= first + 9) continue;
      visible.push(i);
      // Old pickup flags survive briefly at the new positions. Ignore them
      // below the deepest possible contact until the new row has loaded.
      if (m.u8(a + 17) === 2 && COINS[i][1] * 16 + 6 <= depth) taken.push(i);
    }
    // Joining after a green pickup can look like a yellow on the counter.
    // Its yellow slot is absent, even though the saved bit is already set.
    const frog = FROGS[group] - 1;
    if (late && visible.length === 8 && !visible.includes(frog) && !green.includes(frog + 1) &&
        depth >= COINS[frog][1] * 16) taken.push(frog);
    const pays = i => !open.includes(i + 1);
    const due = COINS.slice(0, end ? 36 : first).filter((_, i) => pays(i)).length;
    // If we joined late, already-set Frog bits cannot tell us which coins paid.
    // Subtract this group's pickups before comparing. A later look can clear a stale total.
    const complete = visible.length === COINS.slice(first, first + 9).filter((_, j) => pays(first + j)).length;
    const missing = Math.max(0, due - coins + (end ? 0 : taken.length));
    const keep = !end && !complete && w?.group === group;
    const gone = late ? 0 : keep ? w.gone : missing;
    // A slot and the total come in separate bridge answers. Confirm a deficit before calling it final.
    const confirmed = end || w?.group === group && w.gone === gone && (complete || w.confirmed);
    const pending = COINS.map((_, i) => i).filter(i => i >= first && !taken.includes(i) && (pays(i) || green.includes(i + 1)));
    // Where he is now, not the lowest he has been: a dip he climbs back out of must not cost the coin.
    // In a return test 20 pixels below the aim point worked, 22 failed. A tap bobs him a few pixels either way.
    const reachable = i => (x == null ? depth : height) <= COINS[i][1] * 16 + 10 + 24;
    let next = pending.find(reachable);
    if (!visible.length) {
      // The first field read has no swimmer slots. Don't infer a pickup from height.
      next = pending.slice(Math.max(0, coins + gone - due)).find(reachable);
    }
    if (end || coins === 36) next = undefined;
    const behind = complete ? pending.filter(i => i < first + 9 && !reachable(i)).length : 0;
    return { k: 'fall', river: true, group, coins, record, open, gone, confirmed, late, behind, x, y, scroll, depth, taken, todo: pending, next: next ?? -1 };
  }

  const s1 = (n) => +n.toFixed(1);
  function fall(g) {
    const { next, x, scroll } = g, top = Math.max(5, Math.min(48, g.y - 3));
    const most = 100 - g.open.length - g.gone;
    const label = i => (g.open.includes(i + 1) ? 'Frog ' : '') + (i + 1);
    const [cx, cy] = COINS[next] || [];
    // Cross above the first hole. For the other side, drop clear before cutting across.
    const past = { 7: 290, 16: 502, 23: 681 }[next], wait = past && (scroll < past || x != null && g.y * 16 + 10 < past - 5);   // the camera, and his own height for when he climbs back above the hole
    const aim = cx * 16 + 8 + (next === 5 ? 4 : 0);   // a hair right of 6 leaves the most time for the turn to 7
    const dx = aim - x;
    let move;
    if (wait) move = 'Drop clear';
    else if (x == null) move = next === 0 ? 'B + left' : 'Line up';
    else if (Math.abs(dx) <= 5) move = g.y > cy + .25 ? 'Tap B' : 'Drop';
    else move = dx > 0 ? 'B + right' : 'B + left';
    const cue = g.lost ? 'Watch Mario' : next < 0 ? 'Barrels next' : move + ' · ' + label(next);
    // Shown on the way to a coin, so the turn after it is known before he touches it.
    const tips = { 0: 'Go left first. Slow taps to cross.', 3: 'Line up early for 4.', 4: 'Next: touch 6, then right at once.',
      5: 'Touch 6, then right + 3 taps a second.', 6: 'Right + 3 taps a second. Not faster.',
      7: 'Under the hole. Touch 8, then right.', 8: 'Stay above the red line.', 10: 'Touch 11, then left at once.',
      11: 'Touch 12, then right at once.', 12: 'Touch 13, then left at once.', 13: 'Long way left. Slow taps keep you up.',
      15: 'Stay left of the hole. Cross below it.', 16: 'Go below the hole, then right.',
      17: 'Touch 18, then right at once.', 18: 'Touch 19, then left at once.', 19: 'Long way left. Slow taps keep you up.',
      22: 'Stay right of the hole, then left.', 23: 'Pass on the right, then cut left.',
      28: 'Touch 29, then right at once.', 29: 'Longest cross. Slow taps, same row.', 30: 'Touch 31, then right at once.',
      34: 'Touch 35, then right at once.', 35: 'Long way right. Slow taps keep you up.' };
    const WAYS = { 0: 'left', 6: 'right', 13: 'left', 19: 'left', 35: 'right' };   // tips that name the way he's crossing: not once he's there, or past it
    let from = cx;
    const preview = next < 0 ? '' : g.todo.filter(i => i > next).slice(0, 2).map(i => {
      const dx = COINS[i][0] - from;
      from = COINS[i][0];
      return label(i) + (dx ? dx > 0 ? ' right' : ' left' : ' down');
    }).join(' · ');
    const say = g.lost ? 'Waiting for a fresh reading.' : next < 0 ? 'One jump, then four.' :
      next in WAYS && !move.endsWith(WAYS[next]) ? (next === 6 ? 'Drop right of the hole, then left.' : 'Line up, then drop.') :
      tips[next] || 'Hold R2 to stop. Slow taps to cross.';
    const warning = g.lost ? '' : g.gone && g.confirmed ? g.gone + ' missed for good. ' + most + ' at most.' : g.behind ? 'Miss above. Keep going.' : '';
    return `<div class="lv-mini fall"><div class="lv-line"><b class="lv-n">${g.coins}<small>/36</small></b><p><b>${cue}</b><span>${next < 0 || g.lost ? '' : preview}</span></p></div>
      <p class="lv-say">${say}</p>
      <svg viewBox="2 ${s1(top)} 27 14.5" role="img" aria-label="The next coins"><polyline class="way" points="${PATH.map(p => p.join(',')).join(' ')}"/>
        ${LINES.map(y => `<path class="edge" d="M2 ${y}H28"/><text class="edge" x="27.8" y="${y - .25}">last chance above</text>`).join('')}
        ${HOLES.map(([x, y]) => `<g class="hole"><circle cx="${x + .5}" cy="${y + .5}" r=".48"/><text x="${x === 27 || x === 17 ? x - 1.4 : x + 2.2}" y="${y + .8}">hole</text></g>`).join('')}
        ${COINS.map(([x, y], i) => `<g class="coin${g.open.includes(i + 1) ? ' frog' : ''}${HARD.includes(i + 1) ? ' hard' : ''}${!g.lost && i === next ? ' next' : i < g.group * 9 || g.taken.includes(i) ? ' past' : ''}"><circle cx="${x + .5}" cy="${y + .5}" r=".72"/><text x="${x + .5}" y="${y + .82}">${i + 1}</text></g>`).join('')}
        <path class="you" d="M2 ${s1(g.y + .5)}H28"/><path class="me" d="M${s1(x ? x / 16 - .6 : 2)} ${s1(g.y - .7)}h1.2l-.6 1.1z"/></svg>
      <p class="lv-foot"><span>${warning ? `<strong class="bad">${warning}</strong> ` : ''}${g.open.length ? `Green ${g.open.join(', ')} only count on a later run.${g.late || g.gone ? '' : ' ' + most + ' at most.'}` : '36 here + 64 on barrels.'}</span>${g.record == null ? '' : `<em>best ${g.record}</em>`}</p></div>`;
  }

  // Give a whole phrase before its first tap. The scroll pauses on contact and
  // changes after a hit, so never ask for a reaction to a moving bottom-screen line.
  const beatName = ([, , n]) => ['Switch', 'One', 'Fish', '3', '4'][n];
  function barrels(g) {
    const beats = beatsOf(g.lap), fish = beats.length === 8;
    const phrases = [[1, 'One + four'], [3, 'Switch + three'], [5, 'Switch + three']];
    if (g.lap < 4) phrases.push([6, 'Four']);
    if (fish) phrases.push([7, 'Jump fish']);
    const i = phrases.findIndex(([j]) => g.at <= (beats[j][1] ?? beats[j][0] + 8));
    const next = g.lap < 4 ? 'One + four' : 'Finish';
    const reset = g.lost || g.hurt || g.off;
    const run = i >= 0 && i < 3 && g.at > beats[phrases[i][0] - 1][0] + (i ? 3 : 10);
    const cue = reset ? 'Watch coins' : run ? (i ? 'Three' : 'Four') : i < 0 ? next : phrases[i][1];
    const current = j => !reset && i >= 0 && j <= phrases[i][0] && j >= (run ? phrases[i][0] : (phrases[i - 1]?.[0] ?? -1) + 1);
    const then = i < 0 ? (g.lap < 4 ? 'Switch + three' : '') : phrases[i + 1]?.[1] || next;
    const advice = reset ? 'Follow the next coins.' :
      fish && i >= 3 ? 'After four, one tap over the fish.' :
      'Tap B for one and switch. R2 for 3 and 4.';
    return `<div class="lv-mini barrels"><div class="lv-line"><b class="lv-n">${g.coins}<small>/100</small></b><p><b>${cue}</b><span>${then && !reset ? 'Then ' + then : ''}</span></p></div>
      <div class="lv-road">${beats.map((b, j) => `<span class="${b[1] == null ? b[2] ? 'tap' : 'tap swap' : 'hold'}${current(j) ? ' current' : ''}">${beatName(b)}</span>`).join('')}</div>
      <p class="lv-say">${advice}</p>
      <p class="lv-foot"><span>Lap ${g.lap} of 4. ${fish ? 'Fish last.' : g.lap === 4 ? 'Stop after the second three.' : 'Fish on laps 2 and 3.'}</span>${g.record == null ? '' : `<em>best ${g.record}</em>`}</p></div>`;
  }

  // Measured on the rails, independent of the pace ride. Each point ends a straight.
  // A tight bend threw the cart off even at 64. The three breaks need a jump.
  const GAP = 'gap', TIGHT = 'tight', RAIL = {
    1: [
      [8,1016], [8,184], [136,184], [136,376], [184,376], [184,664],
      [280,664], [280,296,TIGHT], [312,296], [312,200,TIGHT], [328,200], [328,680],
      [456,680], [456,440], [600,440], [600,168], [392,168], [392,8],
      [888,8,TIGHT], [888,24], [712,24], [712,536,GAP], [712,968], [904,968,TIGHT],
      [904,936], [968,936], [968,776],
    ],
    3: [
      [8,1016], [8,968], [184,968,GAP], [328,968], [328,520,TIGHT], [312,520],
      [312,568], [168,568], [168,904], [88,904], [88,248,TIGHT], [120,248],
      [120,72], [280,72], [280,120], [376,120], [376,232,TIGHT], [392,232],
      [392,120,TIGHT], [408,120], [408,232,TIGHT], [424,232], [424,120,TIGHT], [440,120],
      [440,984], [472,984], [472,712], [536,712], [536,856,TIGHT], [552,856],
      [552,360,TIGHT], [536,360,TIGHT], [536,104], [840,104], [840,168,TIGHT], [856,168],
      [856,24], [904,24], [904,232], [680,232], [680,296,GAP], [680,904],
      [600,904], [600,1000], [920,1000], [920,952,TIGHT], [936,952], [936,1000],
      [968,1000], [968,888],
    ],
  };
  // The mushrooms worth a jump, tested over 250 rides in the emulator: missing an early one costs up to 13 seconds. Overhead: [the
  // straight it's on, how far along it]. From the side: the distances to press B at, which keep him on the top rail.
  const PICKS = { 1: [[1, 166], [5, 200], [21, 104], [22, 8]], 3: [[4, 14], [20, 56], [24, 56], [24, 790], [39, 136], [41, 536]] };
  const HOPS = { 2: [864, 1915, 2230, 2665, 3160, 3370, 3680, 4180, 5870, 6128], 4: [2500, 3020, 3530, 4050] };
  const size = (rail, i) => Math.abs(rail[i][0] - rail[i - 1][0]) + Math.abs(rail[i][1] - rail[i - 1][1]);
  const place = (rail, i, d) => rail[i - 1].slice(0, 2).map((v, k) => v + Math.sign(rail[i][k] - v) * Math.min(d, Math.abs(rail[i][k] - v)));

  function approach(part, [x, y]) {
    const rail = RAIL[part];
    // Prefer the outgoing straight at a shared endpoint. Ignore the cart while off the rails.
    for (let i = rail.length - 1; i > 0; i--) {
      const [a, b] = rail[i - 1], [c, d, kind] = rail[i];
      const left = Math.abs(x - c) + Math.abs(y - d);
      if (left + Math.abs(x - a) + Math.abs(y - b) === Math.abs(c - a) + Math.abs(d - b)) return { i, left, kind };
    }
    // The turn can overshoot its vertex by a couple of units for one tick.
    const corner = rail.findIndex(([a, b]) => Math.abs(x - a) + Math.abs(y - b) <= 2);
    if (corner >= 0 && corner < rail.length - 1) return approach(part, rail[corner]);
    return null;
  }

  // Leave room for the button press and the next brake. Save the last pickup
  // after the first gap for the cave. In part 3 keep a small stock for the
  // longer runs beyond the hairpins. The last short bends waste most of a boost.
  function roomForBoost(part, leg, stock, [x, y]) {
    if (!leg) return part === 4 || x <= 6400;
    if (leg.left < 235) return false;
    if (part === 1) return leg.i !== 7 && leg.i !== 22;
    if (leg.i === 4 || (leg.i === 24 && y > 480)) return stock >= 2;
    return leg.i !== 33 && leg.i !== 44;
  }

  // Show one hazard, even around a short bend. At normal speed the other
  // turns need nothing. At speed the next ordinary corner matters too.
  function danger(g, leg) {
    if (!leg) return null;
    const rail = RAIL[g.part];
    // On the coast speed falls one per tick. Skip an ordinary bend if
    // the cart will already be below the limit when it gets there.
    // A boost still running goes four units a tick at most, then coasts from full speed.
    const v = g.fast ? 128 : g.speed, coast = (g.fast ? g.timer * 4 : 0) + Math.max(0, v - 95) * (v + 95) / 64;
    let distance = leg.left;
    for (let i = leg.i; i < rail.length - 1; i++) {
      const [x, y, kind] = rail[i];
      const quick = distance <= coast;
      if (kind || quick) {
        const jump = kind === GAP, tight = kind === TIGHT;
        const warn = jump ? v * 1.25 : tight ? (quick ? 232 : 82) : 166;
        return { x, y, jump, tight, left: distance, due: distance <= warn, near: distance <= 300 };
      }
      distance += Math.abs(x - rail[i + 1][0]) + Math.abs(y - rail[i + 1][1]);
    }
    return null;
  }

  // The next mushroom that needs a jump. `due`: about a second away overhead, two thirds from the side.
  function pickup(g, leg) {
    if (HOPS[g.part]) { const d = HOPS[g.part].map(x => x - g.pos[0]).find(d => d > 0); return d == null ? null : { due: d <= 40 * g.pace, near: d <= 300 }; }
    if (!leg) return null;
    const rail = RAIL[g.part]; let distance = leg.left;
    for (let i = leg.i; i < rail.length; i++) {
      if (i > leg.i) distance += size(rail, i);
      for (const [on, d] of PICKS[g.part]) if (on === i) { const left = distance - size(rail, i) + d; if (left > 8) return { left, due: left <= (g.fast ? 128 : Math.max(64, g.speed)) * 1.5, near: left <= 300 }; }
    }
    return null;
  }

  function cartAdvice(g, leg, next, pick) {
    if (g.lost || g.stopped || (RAIL[g.part] && !leg)) return ['', 'Wait', g.lost ? 'Waiting for a reading' : 'Watch the track'];
    const open = roomForBoost(g.part, leg, g.stock, g.pos);
    // Overhead X and Y have no effect in the air. Side view accepts X.
    if (g.airborne) {
      if (next && next.due && !next.jump) return ['brake', 'Landing', 'Brake on landing'];
      return ['', 'Landing', open && g.stock && !g.fast ? 'X on landing' : 'Watch the track'];
    }
    const up = pick && pick.due && !(next && next.jump && pick.left > next.left && pick.left - next.left < 60), side = !leg, grab = side && g.part === 2 ? 'B, stay on the top rail' : 'B for the mushroom';
    if (next && next.due && !next.jump) return ['brake', 'Brake', up ? 'Y, then B for the mushroom' : next.tight ? 'Hold Y into the tight turn' : 'Y until you slow down'];
    // Overhead a jump blocks X, and the mushroom is worth more than the half second. From the side both work at once.
    if (up && !side) return ['mush', 'Jump', open && g.stock && !g.fast ? 'B for the mushroom, then X' : grab];
    if (up && !(open && g.stock && !g.fast)) return ['mush', 'Jump', grab];
    const hint = up ? grab : pick && pick.near && !(next && next.near) ? 'Mushroom ahead' : next && next.near ? next.jump ? 'Gap ahead. Get ready for B' : next.tight ? 'Tight turn ahead' : 'Brake before the bend' : '';
    if (open && g.stock && !g.fast) return ['boost', 'Boost now', up ? g.part === 2 ? 'X, and B to stay on the top rail' : 'X, and B for the mushroom' : hint ? 'X · ' + hint : 'Press X'];
    if (next && next.due) return ['mush', 'Jump', 'B over the gap'];
    if (g.fast) {
      const later = !g.stock ? 'Watch for mushrooms' : open ? 'X when the flash ends' : 'Save for part 3';
      return ['fast', 'Boosting', hint || (leg ? 'Watch the next bend' : later)];
    }
    if (g.stock) return ['', 'Save X', hint || (g.part === 2 ? 'Save for part 3' : 'Wait for open track')];
    return ['', 'No stock', hint || 'Watch for mushrooms'];
  }

  // Where X pays on the overhead tracks: the same rule the call uses, drawn.
  const zones = (part, stock = 9) => RAIL[part].slice(1).flatMap((end, k) => { const i = k + 1, rail = RAIL[part], len = size(rail, i), ok = (d) => roomForBoost(part, { i, left: len - d }, stock, place(rail, i, d));
    let to = 0; while (to < len && ok(to + 1)) to++; return to > 16 ? [[place(rail, i, 0), place(rail, i, to)]] : []; });

  function cart(g) {
    if (g.over) return `<div class="lv-mini cart over"><b class="lv-n">${clock(g.t)}</b><p class="lv-say${g.t < TARGET ? '' : ' bad'}">${g.t < TARGET ? 'Under 2:16!' : g.t === TARGET ? 'Exactly 2:16. Go faster.' : `${Math.ceil((g.t - TARGET) / 6) / 10} s over 2:16`}</p></div>`;
    const rail = RAIL[g.part], leg = rail && approach(g.part, g.pos);
    const next = !g.stopped && !g.lost && danger(g, leg);
    const pick = !g.stopped && !g.lost && pickup(g, leg), [cls, call, hint] = cartAdvice(g, leg, next, pick);
    const off = Math.floor(Math.abs(g.gap) / 6) / 10;
    const pic = rail ? `<svg viewBox="-55 -55 1120 1120" role="img" aria-label="Track and next danger">
      <polyline class="track" points="${rail.map(([x, y]) => x + ',' + y).join(' ')}"/>
      ${zones(g.part, Math.max(1, g.stock)).map(z => `<polyline class="fast" points="${z.map(p => p.join()).join(' ')}"/>`).join('')}
      ${PICKS[g.part].map(([i, d]) => { const [x, y] = place(rail, i, d), gone = leg && (i < leg.i || i === leg.i && d <= size(rail, i) - leg.left); return `<circle class="mush${gone ? ' past' : ''}" cx="${x}" cy="${y}" r="24"/>`; }).join('')}
      ${next ? `<circle class="${next.jump ? 'gap' : 'brake'}" cx="${next.x}" cy="${next.y}" r="44"/>` : ''}
      ${leg && !g.stopped && !g.lost ? `<circle class="me" cx="${g.pos[0]}" cy="${g.pos[1]}" r="32"/>` : ''}
    </svg>` : '', key = rail ? '<p class="lv-foot"><span>Orange: press X. Blue: mushroom. Red: brake. Yellow: gap.</span></p>' : '';
    return `<div class="lv-mini cart${rail ? '' : ' flat'}"><div class="lv-side">
      <strong class="${cls}">${call}</strong><p>${hint}</p>
      <p>Part ${g.part} of 4 · <b>${g.stock}</b> mushroom${g.stock === 1 ? '' : 's'}</p>
      <b class="lv-n">${clock(g.t)}</b>${g.gap == null ? '' : `<p class="${g.gap < 0 ? 'good' : 'bad'}">${off < .1 ? 'Right on 2:16 pace' : `${off} s ${g.gap < 0 ? 'ahead of' : 'behind'} 2:16 pace`}</p>`}
    </div>${rail ? `<div>${pic}${key}</div>` : ''}</div>`;
  }

  function thump(g) {
    const early = g.left > 10, aim = early ? 20 : 35, to = Math.max(0, aim - g.n);
    return `<div class="lv-chain lv-thump${g.n >= 35 ? ' tight' : ''}"><b>${g.n}</b><div class="lv-track"><i style="width:${Math.max(0, Math.min(100, g.n / 35 * 100))}%"></i><span${g.n >= 20 ? ' class="on"' : ''} style="left:57.1%">20</span><span${g.n >= 35 ? ' class="on"' : ''} style="left:100%">35</span>${g.target && g.target < 35 ? `<u style="left:${s1(g.target / 35 * 100)}%">target ${g.target}</u>` : ''}</div>
      <p><span>${g.n >= 35 ? 'That’s 35!' : early ? to ? `${to} more before the clock shows 10` : '20 in time: it speeds up at 10' : `${to} to go`}</span><em>clock ${g.left}</em></p><p><span>${g.target >= 35 ? `Prize target ${g.target}. ` : ''}Gold +3, Spikey −1. Look, then jump.</span></p></div>`;
  }

  const view = (g) => ({ fall, barrels, cart, thump })[g.k](g);
  root.GTSmrpgMini = { SPLITS, RAIL, PICKS, zones, place, RANGES, read, view, COINS, WAY, BEATS, beatsOf, beatName, PATH, HARD, HOLES, LINES, FROGS, FALL_RANGES };
})(typeof globalThis !== 'undefined' ? globalThis : window);
