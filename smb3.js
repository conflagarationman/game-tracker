// Super Mario Bros. 3 (NES, USA) on the second screen: a map of the level with what's hidden in it, and of the world
// with what's left to clear. Read from RetroArch's memory through the bridge app (live-games.js). Read only.
//
// Addresses are RetroAchievements ones, which for the NES are the console's own: 0-7FF inside it, 6000-7FFF on the
// cartridge. Everything on the maps comes out of the running game: it keeps the whole level it's playing, tile by tile,
// and a block's tile says what's in it. Only the names of the spots on the eight world maps are written down here (SPOTS).
// Checked in the FCEUmm core on 2026-12-24 with the USA Rev 1 cartridge.
(function (root) {
  const FAST = 0x12, KEYS = 0xE4, BOXES = 0x3EB, VERT = 0x3EF, BONUS = 0x442, PSWITCH = 0x567, CLOCK = 0x5EE, TILESET = 0x70A, WORLD = 0x727;   // FAST: zero page, where he is and how wide the level is
  const TILES = 0x6000, MAPVARS = 0x7956, BAG = 0x7D80, CARDS = 0x7E82, OBJECTS = 0x7EEB, SCORES = 0x7F46;
  const SCREEN = 0x1B0, FOUR = 1728, PARTS = [1728, 1728, 1728, 1296];   // a screen is 16 by 27 tiles; the bridge reads up to 2048 bytes in one piece, so four screens at a time

  // Every spot on the world maps: column (two digits past z), row, and what it is. 1 to 9 and T (10) are levels, A B C
  // fortresses, w the tower, d the desert with the angry sun, p the pyramid, t a hand trap, k the castle with the
  // airship, b Bowser's castle, h a mushroom house, s a spade panel, - and | a rock a hammer breaks.
  const SPOTS = [
    '401 485 64A 66h 802 84s 886 a03 a24 c2h c6k',
    '40s 441 66h 802 84A c23 d6- e0h e8s g2d g65 i04 i4k k6p l0- o0h',
    '20h 422 461 58- 64s 68s 78- 803 84A a0h c24 c65 f6- g06 g28 i49 k07 k2s m2B q3s q5h s3h s5s y0h 156k',
    '84k a2h a6s c26 c65 e4A k2B k64 k8h m3| m4s o23 o6h p6- q4h s22 s61',
    '221 402 44A 60h 66s 803 c2w i8k k6s m89 o6B o88 q44 s67 s8h u0h u25 u4s u86',
    '641 84s a22 a4A c0h c63 d2- e6s g64 k46 k6h k85 o4B p6- q8s s48 s67 w29 y4C 106T 184k',
    '231 372 93h a54 c5s e73 f1A g55 h1s i7h j16 m17 m3s o59 o7k q38 s3h s5B',
    'm5t o5t q5t y72 1051 145A 1o5b',
  ].map(s => s.split(' ').map(t => ({ c: parseInt(t.slice(0, -2), 36), r: Number(t[t.length - 2]), l: t[t.length - 1] })));
  const LANDS = ['Grass Land', 'Desert Land', 'Water Land', 'Giant Land', 'Sky Land', 'Ice Land', 'Pipe Land', 'Dark Land'];
  const GRADE = { A: 0x67, B: 0x67, C: 0x67, h: 0x50, s: 0xE8, w: 0x5F, d: 0x68, p: 0x69, t: 0xE6, k: 0xC9, b: 0xCC, '-': 0x51, '|': 0x52, T: 0x0C };   // each spot's tile while it's still there
  const ALSO = { 0xEB: 0x67, 0xE0: 0x50 }, CLEARED = new Set([0x00, 0x01, 0x40, 0x41, 0x60, 0x80, 0x81, 0xC0, 0xC1, 0xE3]);
  const isLevel = (l) => /[1-9TABCwdptb]/.test(l), isRock = (l) => l === '-' || l === '|';
  const nameOf = (w, l) => l === 'b' ? 'Bowser’s Castle' : l === 'k' ? 'Castle' : l === 'h' ? 'Mushroom House' : l === 's' ? 'Spade Panel' : `${w + 1}-${{ T: '10', w: 'Tower', d: 'Desert', p: 'Pyramid', t: 'Hand Trap' }[l] || (/[ABC]/.test(l) ? SPOTS[w].some(s => s.l === 'B') ? `Fortress ${l}` : 'Fortress' : l)}`;
  // What walks about on a world map, by the game's numbers.
  const WALKERS = { 2: 'Airship', 3: 'Hammer Bro', 4: 'Boomerang Bro', 5: 'Sledge Bro', 6: 'Fire Bro', 7: 'Piranha Plant', 9: 'N-Spade', 10: 'White Mushroom House', 11: 'Treasure Ship', 13: 'Navy', 14: 'Tanks', 15: 'Airship' };
  const ITEMS = [null, 'Mushroom', 'Fire Flower', 'Super Leaf', 'Frog Suit', 'Tanooki Suit', 'Hammer Suit', 'Lakitu’s Cloud', 'P-Wing', 'Starman', 'Anchor', 'Hammer', 'Warp Whistle', 'Music Box'], WHISTLE = 12;
  // What a Mushroom House's boxes can hold, by the number the game sets on the way in. It's drawn when one is opened, so it doesn't matter which.
  const BOX = [null, [12], [8], [4], [5], [6], [4, 5, 6], [1, 2, 3], [4, 2, 3], [5, 2, 3], [10]];
  const FACES = ['Mushroom', 'Flower', 'Star', '1-Up', '10 coins', '20 coins'];

  // Achievements that belong to one spot, by RetroAchievements' names. What each asks comes with the live list.
  const HERE = {
    0: { 1: ['Right, Then (Again)...'], 2: ['Goomba Massacre'], 3: ['Breaking Open the Noteblock'], 4: ['White Mushroom 1', 'They See Me Scrollin\', They Breakin\''], 5: ['Under Where to Over There'], 6: ['Minimizing Jumps, Maximizing Movers'], '*': ['Warp Zone', 'Mini Mario VS the Grass'] },
    1: { 1: ['Micro Goomba Jamboree'], 2: ['White Mushroom 2'], 4: ['Treasure of the Oasis'], A: ['Dry-bones Dance-off!'], d: ['Eternal Winter'], '*': ['Little Dude, Big Dunes'] },
    2: { 2: ['Keeping Dry'], 3: ['Hurry, He\'s Hungry'], 7: ['Hidden Clouds in the Hidden Clouds'], 8: ['White Mushroom 3'], '*': ['Small Fry'] },
    3: { 2: ['White Mushroom 4'], 5: ['The Big Bucks'], '*': ['Scenic Route', 'Little Dude, Big Dudes'] },
    4: { 3: ['Getting the Most Out of It'], 4: ['Sounds About Right...'], 5: ['White Mushroom 5'], A: ['Tight Flying'], w: ['WHY Are Those Back There???'], '*': ['Cruising Altitude of Three Feet'] },
    5: { 1: ['Ptooie Boogie'], 4: ['Even Colder Up Here'], 7: ['White Mushroom 6'], T: ['Icy Finances'], '*': ['A Little Chilly'] },
    6: { 1: ['Underground Ace'], 2: ['White Mushroom 7', 'Nopeblocks'], 8: ['Noteblocks > Pipes'], 9: ['Amazing Performance'], '*': ['Pipe Down, Little Rulebreaker'] },
    7: { 1: ['Looting Bowser\'s Hidden Stash'], A: ['Fancy Mushroom Picker\'s Trial'], '*': ['Headaches for Sprained Ankles', 'Mini Mario VS the Koopa King'] },
  };
  // A Warp Whistle isn't in the level's tiles, so these three are told in words.
  const WHISTLES = {
    '03': 'Near the end, duck on the white block for five seconds. You drop behind the scenery: run right, past the end, to a Mushroom House.',
    '0A': 'With a Super Leaf, fly up at the start of the second room, over the wall, and walk right along the top. Press Up when he stops.',
    '1*': 'A hammer breaks the rock at the top right. The Fire Bros behind it have one.',
  };
  const TOOTS = ['Ready to Toot', 'Back In Time For Dinner', 'Warp Zone'];
  const MUSHROOMS = [1, 2, 3, 4, 5, 6, 7].map(n => `White Mushroom ${n}`);
  const COINS = { 14: ['Treasure of the Oasis', 114] }, SWITCHED = { 35: ['The Big Bucks', 31], '5T': ['Icy Finances', 55], 71: ['Looting Bowser\'s Hidden Stash', 100] };   // world (from 0) and spot
  const RUSH = { 23: ['Hurry, He\'s Hungry', 280, 'at the pipe'], 51: ['Ptooie Boogie', 280, 'at the end'], 69: ['Amazing Performance', 265, 'at the pipe'] };

  // What a tile of a level is. `hid`: nothing on the top screen says so.
  const T = (k, hid, how) => ({ k, hid, how });
  const inBrick = (what) => `${what} inside a brick.`, inBlock = (what) => `${what} in the ? Block.`, inNote = (what) => `${what} in the note block.`, inWood = (what) => `${what} in the wood block: hit it from the side.`;
  const THINGS = {
    0x40: T('coin'), 0x05: T('pcoin', true), 0x63: T('q'), 0x64: T('q'), 0x65: T('q'),
    0x44: T('icoin', true, 'A coin in an empty-looking spot: jump into it.'), 0x6B: T('bcoin', true), 0x6C: T('bcoin', true), 0x6D: T('ten', true, 'Ten coins in one brick: keep hitting it.'),
    0x60: T('flower', false, inBlock('A Fire Flower')), 0x61: T('leaf', false, inBlock('A Super Leaf')), 0x62: T('star', false, inBlock('A Starman')),
    0x68: T('flower', true, inBrick('A Fire Flower')), 0x69: T('leaf', true, inBrick('A Super Leaf')), 0x6A: T('star', true, inBrick('A Starman')),
    0x2F: T('flower', true, inNote('A Fire Flower')), 0x30: T('leaf', true, inNote('A Super Leaf')), 0x31: T('star', true, inNote('A Starman')),
    0x73: T('flower', true, inWood('A Fire Flower')), 0x74: T('leaf', true, inWood('A Super Leaf')), 0x75: T('star', true, inWood('A Starman')),
    0x45: T('one', true, 'A 1-Up in an empty-looking spot: jump into it from below.'), 0x6E: T('one', true, inBrick('A 1-Up')),
    0x6F: T('vine', true, 'A vine inside a brick: it grows up to something.'), 0x70: T('switch', true, inBrick('A P-Switch')), 0xF2: T('switch'),
    0x46: T('sky', true, 'Coin heaven: jump into the empty-looking spot, then off the note block that appears.'), 0x71: T('sky', false, 'Coin heaven: jump off the pink note block.'), 0x03: T('note', true, 'A note block in an empty-looking spot: jump into it.'),
  };
  const WORTH = { coin: 1, q: 1, icoin: 1, bcoin: 1, ten: 10 }, FIRST = ['one', 'sky', 'big', 'switch', 'star', 'leaf', 'flower', 'vine', 'way', 'note', 'ten', 'icoin'];
  // The pipes and doors he can go in, the way the game itself tells them apart. Two tile sets have a few of their own.
  const way = (v, ts, up) => v === 0xAF ? 'big' : v === 0xAD || v === 0xB5 || v === 0x43 || !up && v === 0xB3 || v === 0x42 && ts === 2 || v === 0xBD && [3, 8, 11, 13, 14].includes(ts) || v === 0xBF && [8, 9, 11, 13].includes(ts) || up && (v === 0x91 || v === 0x9E) ? 'way' : null;
  const HOW = { way: 'You can go in this pipe.', big: 'This pipe goes to a giant ? Block.' };

  const n2 = (a, b) => a << 8 | b;
  const ranges = (prev) => {
    const out = [[FAST, KEYS], [BOXES, 5], [BONUS, 1], [PSWITCH, 1], [CLOCK, 3], [TILESET, 0x30], [MAPVARS, 0x30], [BAG, 0x47], [CARDS, 0x3C], [OBJECTS, 0x38], [SCORES, 13]];
    const a = prev && prev.area;
    // Just in, all of it, a few looks in a row while the game is still laying it out; then what's around him and one more part by turns.
    if (!a || a.looks < 4) for (let k = 0; k < 4; k++) out.push([TILES + k * FOUR, PARTS[k]]);
    else { const at = a.up ? prev.y * 16 : (prev.x >> 4) * SCREEN, near = [at - 2 * SCREEN, at, at + 2 * SCREEN].map(n => Math.floor(n / FOUR)); for (const k of new Set([...near, a.looks % 4])) if (k >= 0 && k < 4) out.push([TILES + k * FOUR, PARTS[k]]); }
    return out;
  };

  const digit = (v) => v != null && v < 10 ? v : 0;
  // Half an answer: what was known stays up, but not for more than a few looks in a row.
  const hold = (prev) => prev && (prev.miss || 0) < 8 ? { ...prev, miss: (prev.miss || 0) + 1 } : null;
  function decode(m, prev) {
    const w = m.u8(WORLD), ts = m.u8(TILESET), me = (m.u8(WORLD - 1) || 0) & 1;
    if (w == null || ts == null) return hold(prev);
    if (w > 8 || ts > 18) return null;
    if (m.u8(MAPVARS) == null || m.u8(CARDS) == null || m.u8(BAG) == null || m.u8(OBJECTS) == null || m.u8(0x75) == null || m.u8(BOXES) == null) return hold(prev);
    const score = m.u8(0x715) << 16 | n2(m.u8(0x716), m.u8(0x717)), next = m.u8(0x7968) << 16 | n2(m.u8(0x7969), m.u8(0x796A));   // both leave the last zero out
    const objs = Array.from({ length: 14 }, (_, i) => ({ id: m.u8(0x7F15 + i), item: i < 13 ? m.u8(MAPVARS + i) : 0, c: m.u8(0x7F07 + i) * 16 + (m.u8(0x7EF9 + i) >> 4), r: (m.u8(OBJECTS + i) >> 4) - 2 })).filter(o => o.id && o.id < 17 && o.r >= 0 && o.r < 9);
    const s = { world: w, score, nspade: next, lives: m.u8(0x736 + me), coins: m.u8(BAG + 0x22 + me * 0x23), objs, bag: m.list(BAG + me * 0x23, 28).filter(v => v && v < ITEMS.length), ship: !!m.u8(0x7972), house: !!m.u8(0x7971), battle: false, board: prev && prev.board && prev.world === w ? prev.board : null };
    if (ts === 0) return worldMap(m, s, me, prev);
    // The spot he went in at, so the level keeps its name in every room.
    const c = m.u8(0x7978 + me) * 16 + (m.u8(0x797A + me) >> 4), r = (m.u8(0x7976 + me) >> 4) - 2, spot = (SPOTS[w] || []).find(p => p.c === c && p.r === r), who = objs.find(o => WALKERS[o.id] && o.c === c && o.r === r);
    s.who = who ? who.id : 0; s.has = who ? who.item : 0; s.at = spot ? spot.l : ''; s.name = who ? WALKERS[who.id] : ts === 10 ? 'Airship' : spot ? nameOf(w, spot.l) : `World ${w + 1}`;
    if (ts === 17 || ts === 15 && m.u8(BONUS) === 2) { const cards = m.list(CARDS, 18); return { ...s, c, r, kind: 'cards', cards: ts === 17 && cards.some(v => v) && cards.every(v => (v & 127) < 6) ? cards : null }; }   // 15 is the talk before it
    if (ts === 7 || ts >= 15) return { ...s, c, r, kind: ts === 7 ? 'house' : 'spade', box: ts === 7 && BOX[m.u8(BOXES)] || null };
    const wide = m.u8(0x22); if (wide > 14) return hold(prev);   // the game has room for 15 screens
    s.kind = 'level'; s.quick = true; s.time = m.list(CLOCK, 3).reduce((n, d) => n * 10 + digit(d), 0);
    s.got = m.u8(0x7967); s.need = m.u8(0x7965) === 1 ? m.u8(0x7966) : 0; s.on = m.u8(PSWITCH) > 0;
    const up = !!m.u8(VERT), key = [w, c, r, ts, wide, up, ...m.list(0x7EB9, 4)].join(), same = prev && prev.kind === 'level' && prev.area && prev.key === key, stay = prev && prev.kind === 'level' && prev.world === w && prev.at === s.at && prev.who === s.who;
    s.key = key; s.x = n2(m.u8(0x75), m.u8(0x90)) / 16; s.y = n2(m.u8(0x87), m.u8(0xA2)) / 16; s.small = m.u8(0xED) === 0;
    // Coins taken while a P-Switch is on, this one or the last: counted from the look before it was hit.
    s.run = !stay ? null : s.on ? { from: prev.on && prev.run ? prev.run.from : prev.got, n: 0 } : prev.run; if (s.on && s.run) s.run = { from: s.run.from, n: s.got - s.run.from & 255 };
    const a = same ? { ...prev.area, looks: prev.area.looks + 1 } : { up, wide, ts, looks: 1, tiles: null, top: null };
    const tiles = a.tiles ? a.tiles.slice() : new Uint8Array(6480); let all = true;
    for (let k = 0; k < 4; k++) if (m.u8(TILES + k * FOUR) != null) tiles.set(m.list(TILES + k * FOUR, PARTS[k]), k * FOUR); else all = false;
    if (!a.tiles && !all) { a.looks = 0; s.area = a; return s; }   // nothing drawn until every part of it is in
    a.tiles = tiles; Object.assign(a, chart(tiles, m.list(0x7E94, 8), a)); if (a.looks <= 4 || a.top == null) a.top = a.high; s.area = a;
    return s;
  }

  // The level out of its tiles: ground, ledges and bricks as drawings, a tile a unit, and everything worth going for.
  function chart(tiles, attr, { up, wide, ts }) {
    const W = up ? 16 : (wide + 1) * 16, H = up ? (wide + 1) * 15 : 27, at = up ? (x, y) => tiles[y * 16 + x] : (x, y) => tiles[(x >> 4) * SCREEN + y * 16 + (x & 15)];
    const d = { ground: '', ledge: '', brick: '', pipe: '' }, marks = []; let high = H;
    const kind = (x, y) => { const v = at(x, y), q = v >> 6; if (v === 0x67 || THINGS[v] && THINGS[v].hid && v >= 0x68 && v <= 0x70) return 'brick'; if (THINGS[v]) return ''; if (v >= 0xAD && v <= 0xBB || (v === 0xBD || v === 0xBE) && way(0xBD, ts)) return 'pipe'; return v >= attr[q + 4] ? 'ground' : v >= attr[q] ? 'ledge' : ''; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = at(x, y), t = THINGS[v], go = way(v, ts, up);
      if (t) marks.push({ ...t, x, y }); else if (go && !((v === 0x42 || v === 0x43) && y && at(x, y - 1) === v)) marks.push({ k: go, hid: v !== 0x42 && v !== 0x43, how: v === 0x42 || v === 0x43 ? 'A door: press Up.' : HOW[go], x: v === 0x42 || v === 0x43 || v === 0xB5 || v === 0xBF || v === 0x9E ? x : x + .5, y });
      if (t || kind(x, y) && y < H - 2) high = Math.min(high, y);
      const k = kind(x, y); if (!k) continue;
      if (x && kind(x - 1, y) === k) continue;
      let e = x + 1; while (e < W && kind(e, y) === k) e++;
      d[k] += `M${x} ${y}h${e - x}v${k === 'ledge' ? '.4' : 1}h-${e - x}z`;
    }
    return { W, H, d, marks, high };
  }

  function worldMap(m, s, me, prev) {
    if (s.world > 7) return { ...s, kind: 'warp' };
    const t = Array.from({ length: 9 }, (_, r) => Array.from({ length: 64 }, (_, c) => m.u8(TILES + (c >> 4) * SCREEN + 0x110 + r * 16 + (c & 15))));
    if (t[0].includes(null)) return prev && prev.kind === 'map' && prev.world === s.world ? hold(prev) : null;
    const spots = SPOTS[s.world].map(p => { const v = t[p.r][p.c], base = GRADE[p.l] || Number(p.l) + 2; return { ...p, done: isRock(p.l) ? v === 0x45 || v === 0x46 : CLEARED.has(v), fits: (ALSO[v] || v) === base }; });
    s.c = m.u8(0x77 + me) * 16 + (m.u8(0x79 + me) >> 4); s.r = (m.u8(0x75 + me) >> 4) - 2;
    if (s.r < 0 || s.r > 8 || s.c > 63 || !t.some(row => row.some(v => ACROSS.has(v))) || spots.filter(p => p.fits || p.done).length < spots.length * .8) return null;   // the title screen, or the map isn't laid out yet
    s.board = { t, spots };
    return { ...s, kind: 'map' };
  }

  // Counters behind achievements that are still to do.
  function goals(s, left) {
    if (!s || !s.kind) return [];
    const wants = (n) => !left || left.some(a => a.n === n), out = [], id = `${s.world}${s.at || ''}`;
    const add = (a, n, at, of) => { if (wants(a)) out.push({ a, n, at: Math.min(at, of), of, earned: false }); };
    if (s.kind === 'level') {
      if (s.need && !s.house) add(MUSHROOMS[s.world], 'White Mushroom House', s.got, s.need);
      if (COINS[id]) add(COINS[id][0], 'Coins', s.got, COINS[id][1]);
      if (SWITCHED[id]) add(SWITCHED[id][0], 'P-Switch coins', s.run ? s.run.n : 0, SWITCHED[id][1]);
    }
    const spots = s.board ? s.board.spots : [], clear = spots.filter(p => !isRock(p.l) && p.l !== 'k'), rocks = spots.filter(p => isRock(p.l) && p.done).length;
    if (spots.length && s.kind !== 'level') {
      if (s.world === 2) { add('Dominated Water Land', 'Everything in World 3', clear.filter(p => p.done).length, clear.length); add('Wet Rubble', 'Rocks broken in World 3', rocks, 2); }
      if (s.world === 3) add('Dominated Giant Land', 'Everything in World 4', clear.filter(p => p.done).length, clear.length);
      if (s.world === 5) add('Iced Rubble', 'Rocks broken in World 6', rocks, 2);
    }
    if (s.kind === 'map' || s.kind === 'warp') add('Ready to Toot', 'Warp Whistles held', s.bag.filter(v => v === WHISTLE).length, 3);
    return out;
  }

  // The treasure ship comes after a level when both digits of the coins are the same, the score's tens digit is that
  // digit too, and a Hammer Bro is on the map. A second on the clock pays 50, so an odd number left moves the tens by five;
  // a brick pays 10.
  function treasure(s) {
    if (s.ship || !s.objs.some(o => o.id === 3) || s.coins == null || s.coins > 99 || !s.coins && !s.got) return null;
    const c = s.coins, d = Math.floor(c / 10);
    if (c % 11) return { more: 11 - c % 11, to: String(c + 11 - c % 11) };
    const even = (d - s.score % 10 + 10) % 10, odd = (even + 5) % 10;
    return { more: 0, bricks: Math.min(even, odd), end: even < odd ? 'even' : 'odd' };
  }

  // ─── The page ─────────────────────────────────────────────
  // Pictures in a box two units wide around 0,0, drawn here.
  const cap = (fill) => `<path class="${fill}" d="M-.8.1a.8.8 0 0 1 1.6 0q0 .25-.3.25h-1q-.3 0-.3-.25z"/><circle class="w" cx="0" cy="-.35" r=".22"/><circle class="w" cx="-.52" cy="-.02" r=".16"/><circle class="w" cx=".52" cy="-.02" r=".16"/><path class="skin" d="M-.38.35h.76v.25q0 .2-.2.2h-.36q-.2 0-.2-.2z"/>`;
  const PIC = {
    one: cap('green'), mushroom: cap('red'),
    flower: '<path class="green" d="M-.1.2h.2v.65h-.2z"/><path class="green" d="M0 .75q-.5 0-.55-.4.5-.05.55.4zq.5 0 .55-.4-.5-.05-.55.4z"/><ellipse class="red" cy="-.25" rx=".78" ry=".56"/><ellipse class="gold" cy="-.25" rx=".52" ry=".34"/><ellipse class="w" cy="-.25" rx=".26" ry=".17"/>',
    leaf: '<path class="leaf" d="M-.75.65Q-.9-.35.05-.8.95-.5.75.2.35.75-.4.55z"/><path class="line" d="M-.75.75L.35-.35M-.25.2l-.15-.5M.05-.05l.45.15"/>',
    star: '<path class="gold" d="M0-.85l.26.55.6.07-.45.42.12.6L0 .5l-.53.29.12-.6-.45-.42.6-.07z"/><path class="line" d="M-.16-.12v.25M.16-.12v.25"/>',
    vine: '<path class="vine" d="M0 .85Q-.5.4 0 0T0-.85"/><path class="green" d="M-.1.35q-.65.1-.65-.35.5-.1.65.35zM.1-.25q.65.1.65-.35-.5-.1-.65.35z"/>',
    switch: '<path class="blue" d="M-.75.45q0-1.1.75-1.1t.75 1.1z"/><path class="w" d="M-.85.45h1.7v.3h-1.7z"/><path class="w" d="M-.24.32v-.7h.3a.23.23 0 0 1 0 .46h-.1v.24z"/>',
    sky: '<path class="w" d="M-.6.2a.35.35 0 0 1 .1-.68.5.5 0 0 1 .9-.1.4.4 0 0 1 .3.78z"/><path class="gold" d="M-.13.35h.26v.2h.25L0 .9-.38.55h.25z" transform="matrix(1 0 0 -1 0 1.25)"/>',
    note: '<path class="ink" d="M-.35.5V-.6l.8-.2v1.1h-.2v-.75l-.4.1V.5z"/><circle class="ink" cx="-.45" cy=".5" r=".22"/><circle class="ink" cx=".25" cy=".32" r=".22"/>',
    ten: '<ellipse class="gold" cx="-.32" rx=".42" ry=".62"/><ellipse class="gold edge" cx=".28" rx=".42" ry=".62"/>',
    icoin: '<ellipse class="gold" rx=".5" ry=".7"/><ellipse class="edge" rx=".18" ry=".42"/>',
    way: '<path class="w" d="M-.3-.75h.6v.7h.5L0 .8-.8-.05h.5z"/>',
    big: '<rect class="gold" x="-.8" y="-.8" width="1.6" height="1.6" rx=".2"/><path class="ink" d="M-.45-.3q0-.4.45-.4t.45.4q0 .25-.3.38v.17h-.3v-.35q.25-.1.25-.2 0-.12-.1-.12t-.13.14zM-.15.42h.3v.28h-.3z"/>',
    whistle: '<path class="gold" d="M-.8.15L.55-.7l.25.4L-.5.6q-.3.1-.3-.45z"/><circle class="ink" cx="-.05" cy="-.13" r=".1"/><circle class="ink" cx=".28" cy="-.35" r=".1"/>',
    hammer: '<path class="wood" d="M-.1-.2h.25V.85h-.25z"/><path class="grey" d="M-.65-.75h1.2l.2.55h-1.4z"/>',
    house: `<g transform="translate(0 -.05)">${cap('red')}</g>`,
    spade: '<path class="ink" d="M0-.8Q.75-.1.75.25A.38.38 0 0 1 .12.42L.3.8h-.6l.18-.38A.38.38 0 0 1-.75.25Q-.75-.1 0-.8z"/>',
    fort: '<path class="stone" d="M-.8.8v-1.3h.35v.25h.27V-.5h.36v.25h.27V-.5h.35V.8z"/><path class="ink" d="M-.2.8V.3a.2.2 0 0 1 .4 0v.5z"/>',
    castle: '<path class="stone" d="M-.85.8V-.3h.3v.2h.2v-.75h.7v.75h.2v-.2h.3V.8z"/><path class="ink" d="M-.2.8V.3a.2.2 0 0 1 .4 0v.5z"/><path class="red" d="M0-.85V-1.2l.4.15z"/>',
    tower: '<path class="stone" d="M-.75.8l.1-.5h1.3l.1.5zM-.5.25l.1-.45h.8l.1.45zM-.28-.25l.08-.5h.4l.08.5z"/>',
    pyramid: '<path class="sand" d="M0-.7L.85.7h-1.7z"/><path class="sand2" d="M0-.7L.85.7H.1z"/>',
    sun: '<circle class="gold" r=".5"/><path class="line" d="M0-.65v-.2M0 .65v.2M-.65 0h-.2M.65 0h.2M-.46-.46l-.14-.14M.46-.46l.14-.14M-.46.46l-.14.14M.46.46l.14.14M-.25-.15l.15.1M.25-.15l-.15.1"/>',
    hand: '<path class="skin" d="M-.5.8V0q0-.15.12-.15T-.25 0v-.55q0-.13.12-.13T0-.55v-.12q0-.13.12-.13t.13.13v.17q0-.12.12-.12t.13.13V.8z"/>',
    rock: '<path class="rock" d="M-.8.65Q-.95-.1-.35-.3-.1-.8.4-.5q.45.3.4 1.15z"/>',
    lock: '<path class="stone" d="M-.55.8V-.1a.55.55 0 0 1 1.1 0v.9z"/><path class="ink" d="M0-.12a.2.2 0 0 1 .1.37l.06.3h-.32l.06-.3A.2.2 0 0 1 0-.12z"/>',
    bro: '<path class="green" d="M-.65.8V.1q0-.45.65-.45t.65.45v.7z"/><circle class="sand" cy="-.25" r=".42"/><path class="stone" d="M-.5-.25a.5.5 0 0 1 1 0z"/>',
    ship: '<path class="wood" d="M-.85.15h1.7L.55.75h-1.1z"/><path class="w" d="M-.08-.8q.75.1.6.8h-.6z"/><path class="line" d="M-.1-.85v1"/>',
    plant: `<circle class="red" cy="-.3" r=".5"/><path class="w" d="M-.45-.45L0-.2l.45-.25-.1-.2L0-.45l-.35-.2z"/><path class="green" d="M-.4.25h.8v.55h-.8z"/>`,
    tank: '<path class="wood" d="M-.85.1h1.7v.4h-1.7zM-.3-.35h.6v.45h-.6zM.3-.25h.55v.18H.3z"/><circle class="ink" cx="-.5" cy=".6" r=".22"/><circle class="ink" cy=".6" r=".22"/><circle class="ink" cx=".5" cy=".6" r=".22"/>',
  };
  const svg = (k, cls = '') => `<svg class="s3-i ${cls}" viewBox="-1 -1 2 2" aria-hidden="true">${PIC[k] || ''}</svg>`;
  const put = (k, x, y, size, cls = '') => `<g class="${cls}" transform="translate(${x} ${y}) scale(${size})">${PIC[k] || ''}</g>`;
  // His spot on both maps: a red cap.
  const ME = '<circle class="halo" r="1"/><path class="red" d="M-.72.2Q-.7-.62.08-.62.62-.6.66-.12H.95q.12.32-.3.32z"/><circle class="w" cx=".2" cy="-.24" r=".2"/>';
  const PICK = { 0x01: 'mushroom', 0x02: 'flower', 0x03: 'leaf', 0x09: 'star', 0x0B: 'hammer', 0x0C: 'whistle' };
  const SPOT = { A: 'fort', B: 'fort', C: 'fort', h: 'house', s: 'spade', w: 'tower', d: 'sun', p: 'pyramid', t: 'hand', k: 'castle', b: 'castle', '-': 'rock', '|': 'rock' };
  const WALK = { 2: 'ship', 3: 'bro', 4: 'bro', 5: 'bro', 6: 'bro', 7: 'plant', 9: 'spade', 10: 'house', 11: 'ship', 13: 'ship', 14: 'tank', 15: 'ship' };
  const FACE = ['mushroom', 'flower', 'star', 'one', 'icoin', 'ten'];
  const WIDE = 48, HIGH = 19, FULL = 27;   // tiles in the window: three of the game's screens wide; and how high a level gets

  // One thing on the level's map. Coins stay small; the rest sit on a disc, ringed when it's hidden on the top screen.
  function mark(p, on) {
    const x = p.x + .5, y = p.y + .5;
    if (p.k === 'coin') return `<ellipse class="c" cx="${x}" cy="${y}" rx=".34" ry=".46"/>`;
    if (p.k === 'pcoin') return `<ellipse class="${on ? 'c' : 'pc'}" cx="${x}" cy="${y}" rx=".32" ry=".44"/>`;
    if (p.k === 'q') return `<rect class="q" x="${p.x + .06}" y="${p.y + .06}" width=".88" height=".88" rx=".15"/>`;
    if (p.k === 'bcoin') return `<ellipse class="c" cx="${x}" cy="${y}" rx=".3" ry=".4"/>`;
    return `<g class="t ${p.k}${p.hid ? ' hid' : ''}" transform="translate(${x} ${y})"><circle r="1.25"/>${PIC[p.k]}</g>`;
  }
  function levelMap(s, esc) {
    const a = s.area, top = a.up ? 0 : Math.max(0, Math.min(a.top - 1, FULL - HIGH)), tall = (a.up ? a.H : FULL) - top;
    const fit = (at, size, all, share) => all <= size ? (all - size) / 2 : Math.max(0, Math.min(all - size, Math.round((at - size * share) / 4) * 4));   // it moves in steps, so the picture isn't always sliding
    // A shaft is one screen wide: the part around him on the left, all of it in small on the right.
    const x = a.up ? 0 : fit(s.x, WIDE, a.W, .4), y = top + fit(s.y - top, HIGH, tall, .55), inside = (p) => p.x >= x - 1 && p.x < x + WIDE && p.y >= y - 1 && p.y < y + HIGH;
    const small = (p) => /coin$|^q$/.test(p.k), seen = a.marks.filter(p => !(p.k === 'q' || p.k === 'coin') || inside(p)), near = seen.filter(inside), me = `translate(${(s.x + .5).toFixed(1)} ${(s.y + (s.small ? 1.5 : 1)).toFixed(1)})`;
    const land = `<path class="ground" d="${a.d.ground}"/><path class="ledge" d="${a.d.ledge}"/><path class="pipe" d="${a.d.pipe}"/><path class="brick" d="${a.d.brick}"/>`;
    const k = HIGH / a.H, dot = (c, px, py, d) => `<circle class="dot ${c}" cx="${(px * .75).toFixed(2)}" cy="${(py * k).toFixed(2)}" r="${d}"/>`;
    const shaft = a.up && a.H > HIGH ? `<svg class="shaft" x="29" y="0" width="12" height="${HIGH}"><g transform="scale(.75 ${k})"><rect class="air" width="16" height="${a.H}"/>${land}</g><rect class="frame" x=".15" y="${(y * k + .15).toFixed(2)}" width="11.7" height="${(HIGH * k - .3).toFixed(2)}"/>${a.marks.filter(p => !small(p) && p.k !== 'way').map(p => dot(`${p.k}${p.hid ? ' hid' : ''}`, p.x + .5, p.y + .5, .5)).join('')}${dot('me', s.x + .5, s.y + 1, .65)}</svg>` : '';
    const big = a.up ? `<svg class="s3-near up" viewBox="0 0 ${WIDE} ${HIGH}" role="img" aria-label="Map of the shaft around Mario"><svg x="8" y="0" width="16" height="${HIGH}" viewBox="0 ${y} 16 ${HIGH}"><rect class="air" y="${y}" width="16" height="${HIGH}"/>${land}${near.filter(small).map(p => mark(p, s.on)).join('')}${near.filter(p => !small(p)).map(p => mark(p, s.on)).join('')}<g class="me" transform="${me} scale(1.25)">${ME}</g></svg>${shaft}</svg>` : `<svg class="s3-near" viewBox="${x} ${y} ${WIDE} ${HIGH}" role="img" aria-label="Map of the level around Mario">${land}${near.filter(small).map(p => mark(p, s.on)).join('')}${near.filter(p => !small(p)).map(p => mark(p, s.on)).join('')}<g class="me" transform="${me} scale(1.25)">${ME}</g></svg>`;
    // All of it in small, with the window marked on it.
    const whole = !a.up && a.W > WIDE + 8 ? `<svg class="s3-all" viewBox="0 ${top} ${a.W} ${tall}" aria-hidden="true"><path class="ground" d="${a.d.ground}"/><path class="ledge" d="${a.d.ledge}"/><path class="pipe" d="${a.d.pipe}"/><rect class="frame" x="${x}" y="${y}" width="${WIDE}" height="${HIGH}" rx="2"/>${a.marks.filter(p => !small(p)).map(p => `<circle class="${p.k}${p.hid ? ' hid' : ''}" cx="${p.x + .5}" cy="${p.y + .5}" r="2"/>`).join('')}<circle class="me" cx="${(s.x + .5).toFixed(1)}" cy="${(s.y + 1).toFixed(1)}" r="2.6"/></svg>` : '';
    const n = (f) => a.marks.reduce((t, p) => t + f(p), 0), coins = n(p => WORTH[p.k] || 0), more = n(p => p.k === 'pcoin'), ups = n(p => p.k === 'one'), hid = n(p => p.hid && !small(p) && !/^(one|way|big)$/.test(p.k) ? 1 : 0);
    const has = (k, v, say) => `<span${v ? '' : ' class="none"'} aria-label="${say}">${svg(k)}<b>${v}</b></span>`;
    const foot = `<div class="s3-foot${whole ? ' two' : ''}"><p class="s3-left">${has('icoin', coins, `${coins} coins left here`)}${has('one', ups, `${ups} 1-Ups left here`)}<span${hid ? '' : ' class="none"'}><i>Hidden</i><b>${hid}</b></span>${more ? `<span><i>P-Switch coins</i><b>${more}</b></span>` : ''}</p>${whole}</div>`;
    // The nearest thing worth a word, better ones first when they're about as close.
    const tip = a.marks.filter(p => p.how).map(p => ({ p, far: Math.hypot(p.x - s.x, p.y - s.y) + FIRST.indexOf(p.k) * 1.5 })).filter(o => o.far < 34).sort((o, b) => o.far - b.far)[0];
    return `<div class="s3-map">${big}</div>${foot}${tip ? `<p class="s3-tip">${svg(tip.p.k)}<span>${esc(tip.p.how)}</span></p>` : ''}`;
  }

  const ACROSS = new Set([0x45, 0xB2, 0xB3, 0xAC, 0xB7, 0xB8, 0xB9, 0xDA, 0xE6, 0x51, 0x56]), DOWN = new Set([0x46, 0xB1, 0xAA, 0xAB, 0xB0, 0xBA, 0xDB, 0x52, 0x54, 0xE4]), LOCKS = new Set([0x54, 0x56, 0xE4]);
  function board(s) {
    const { t, spots } = s.board, last = Math.max(...spots.map(p => p.c)) + 2, wide = Math.min(32, Math.max(16, last)), dark = s.world === 7;
    const x = dark ? (s.c >> 4) * 16 : Math.max(0, Math.min(last - wide, Math.round((s.c - wide / 2) / 4) * 4)), w = dark ? 16 : wide;
    let road = '', locks = '', pipes = '';
    for (let r = 0; r < 9; r++) for (let c = x; c < x + w; c++) { const v = t[r][c]; if (ACROSS.has(v)) road += `M${c - .5} ${r + .5}h2`; if (DOWN.has(v)) road += `M${c + .5} ${r - .5}v2`; if (LOCKS.has(v)) locks += put('lock', c + .5, r + .5, .48); if (v === 0xBC) pipes += `<path class="pipe" d="M${c + .1} ${r + .15}h.8v.3h-.8zM${c + .2} ${r + .45}h.6v.45h-.6z"/>`; }
    const inside = (p) => p.c >= x && p.c < x + w, at = (p) => [p.c + .5, p.r + .5];
    const spot = (p) => { const [a, b] = at(p); if (p.done) return isRock(p.l) ? '' : `<circle class="done" cx="${a}" cy="${b}" r=".3"/>`; const k = SPOT[p.l]; return k ? put(k, a, b, isRock(p.l) ? .5 : .56, `spot ${k}`) : `<rect class="lvl" x="${a - .5}" y="${b - .5}" width="1" height="1" rx=".14"/><text x="${a}" y="${b + .29}">${p.l === 'T' ? '10' : p.l}</text>`; };
    const walk = s.objs.filter(o => WALK[o.id] && inside(o)).map(o => put(WALK[o.id], o.c + .5, o.r + .5, .56, `walk${o.id === 10 || o.id === 11 ? ' white' : ''}`)).join('');
    const off = spots.filter(p => !p.done && !isRock(p.l) && !inside(p)), l = off.filter(p => p.c < x).length, r = off.length - l;
    return `<div class="s3-map world"><svg class="s3-near" viewBox="${x} -.2 ${w} 9.4" role="img" aria-label="Map of World ${s.world + 1}"><path class="road" d="${road}"/><path class="road in" d="${road}"/>${pipes}${locks}${spots.filter(inside).map(spot).join('')}${walk}<g class="me" transform="translate(${s.c + .5} ${s.r + .5}) scale(.62)">${ME}</g></svg>${l ? `<span class="s3-edge left"><i></i>${l}</span>` : ''}${r ? `<span class="s3-edge right"><i></i>${r}</span>` : ''}</div>`;
  }

  const thousands = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  // opts: { esc, left }
  function view(s, { esc, left = null }) {
    const bar = (at, of) => `<div class="bar"><i style="width:${of ? Math.max(0, Math.min(100, at / of * 100)) : 0}%"></i></div>`;
    const G = goals(s, left), goal = (g) => `<div class="lv-g${g.at >= g.of ? ' full' : ''}"><p>${esc(g.n)}<em><b>${g.at}</b>/${g.of}</em></p>${bar(g.at, g.of)}</div>`, bars = G.length ? `<div class="lv-goals">${G.map(goal).join('')}</div>` : '';
    const wants = (n) => !left || left.some(a => a.n === n), find = (n) => (left || []).find(a => a.n === n), here = HERE[s.world] || {};
    const top = (name, right = '') => `<div class="s3-top"><p><b>${esc(name)}</b></p>${right}</div>`;
    const ship = () => { const t = wants('Coin Ship') && treasure(s); return t ? `<p class="s3-ship${t.more ? '' : ' near'}">${svg('ship')}<span><b>Treasure Ship</b> ${t.more ? `${t.more} more coin${t.more > 1 ? 's' : ''} for ${t.to}, then the score.` : `Coins ${s.coins < 10 ? '00' : s.coins} fit. ${t.bricks ? `Break ${t.bricks} brick${t.bricks > 1 ? 's' : ''}, then finish` : 'Now finish'} on an ${t.end} second.`}</span></p>` : ''; };
    const toot = (id) => WHISTLES[id] && TOOTS.some(wants) ? `<p class="s3-tip">${svg('whistle')}<span><b>Warp Whistle</b> ${WHISTLES[id]}</span></p>` : '';
    if (s.kind === 'level') {
      const id = `${s.world}${s.at}`, rush = RUSH[id], hurry = rush && wants(rush[0]) ? `<span class="s3-chip${s.time < rush[1] ? ' off' : ' ok'}">${s.time < rush[1] ? 'Too late' : `${s.time - rush[1]}s spare`}<small>${rush[1]} ${rush[2]}</small></span>` : '';
      const chase = G.map(g => `<span class="s3-chip${g.at >= g.of ? ' ok' : ''}">${esc(g.n)} <b>${g.at}/${g.of}</b></span>`).join('');
      const extra = s.who ? [] : (here[s.at] || []).map(find).filter(Boolean).map(a => `<dt>Goal here</dt><dd><b>${esc(a.n)}</b> ${esc(a.d || '')}</dd>`).join('');
      return `<div class="s3">${top(s.name, `${chase}${hurry}${s.on && !chase ? '<span class="s3-chip on">P-Switch on</span>' : ''}${ITEMS[s.has] ? `<span class="s3-chip">Has a ${ITEMS[s.has]}</span>` : ''}`)}${s.area && s.area.tiles ? levelMap(s, esc) : ''}${s.who ? '' : toot(id)}${ship()}${extra ? `<dl class="lv-way">${extra}</dl>` : ''}</div>`;
    }
    if (s.kind === 'cards') return `<div class="s3">${top('N-Spade')}${s.cards ? `<details class="s3-cards"><summary>Show me the cards</summary><ol>${s.cards.map(v => `<li class="${v & 128 ? 'gone' : ''}" aria-label="${FACES[v & 127] || ''}">${svg(FACE[v & 127])}${(v & 127) > 2 ? `<small>${['1UP', 10, 20][(v & 127) - 3]}</small>` : ''}</li>`).join('')}</ol></details>` : ''}${s.board ? board(s) : ''}</div>`;
    const open = s.board ? s.board.spots.filter(p => !p.done) : [], count = (f) => { const all = s.board ? s.board.spots.filter(p => f(p.l)) : []; return `<b>${all.filter(p => p.done).length}</b>/${all.length}`; };
    const name = s.world > 7 ? 'Warp Zone' : `World ${s.world + 1}`, tally = s.board ? `<p class="s3-count"><span>Levels ${count(isLevel)}</span><span>Spades ${count(l => l === 's')}</span><span>Houses ${count(l => l === 'h')}</span></p>` : '';
    const bros = s.objs.filter(o => o.id >= 3 && o.id <= 7 && ITEMS[o.item]).map(o => `<span>${svg(WALK[o.id])}${WALKERS[o.id]}: <b>${ITEMS[o.item]}</b></span>`).join('');
    const bag = [...new Set(s.bag)].sort((a, b) => b - a).map(v => { const n = s.bag.filter(x => x === v).length; return `<span>${PICK[v] ? svg(PICK[v]) : ''}${ITEMS[v]}${n > 1 ? ` <b>×${n}</b>` : ''}</span>`; }).join('');
    const spade = s.world < 7 && s.nspade ? `<p class="s3-tip">${svg('spade', 'dark')}<span><b>Next N-Spade</b> at ${thousands(s.nspade * 10)} points${s.nspade > s.score ? `, ${thousands((s.nspade - s.score) * 10)} to go` : ': after the next level'}.</span></p>` : '';
    // Only what can still be done this time: a cleared level can't be played again.
    const todo = [...open.flatMap(p => (here[p.l] || []).map(n => [nameOf(s.world, p.l), find(n)])), ...(here['*'] || []).map(n => [name, find(n)])].filter(([, a]) => a);
    return `<div class="s3">${top(s.kind === 'house' ? s.who === 10 ? WALKERS[10] : 'Mushroom House' : s.kind === 'spade' ? 'Spade Panel' : name, s.kind === 'map' && LANDS[s.world] ? `<span class="s3-land">${LANDS[s.world]}</span>` : '')}${s.box ? `<p class="s3-tip">${svg(PICK[s.box[0]] || 'house')}<span><b>In every box</b> ${s.box.length > 1 ? `${s.box.slice(0, -1).map(v => ITEMS[v]).join(', ')} or ${ITEMS[s.box[s.box.length - 1]]}, by luck. It doesn’t matter which you open.` : `${ITEMS[s.box[0]]}.`}</span></p>` : ''}${s.board && s.c != null && s.kind !== 'warp' ? board(s) + tally : ''}${bros ? `<p class="s3-row"><i>On the map</i>${bros}</p>` : ''}${bag ? `<p class="s3-row"><i>In the bag</i>${bag}</p>` : ''}${s.kind === 'map' ? toot(`${s.world}*`) + spade : ''}${bars}${s.kind === 'map' && todo.length ? `<dl class="lv-way">${todo.map(([at, a]) => `<dt>${esc(at)}</dt><dd><b>${esc(a.n)}</b> ${esc(a.d || '')}</dd>`).join('')}</dl>` : ''}</div>`;
  }

  root.GTSmb3 = { ref: 1995, id: 0, title: 'Super Mario Bros. 3', shows: 'level map, what’s hidden and what’s left in the world', look: 'smb3', plain: true, crc: ['0b742b33', '2e6301ed'], file: /(super mario bros\.? ?3|smb ?3)\b/i, not: /europe|japan|\bjpn?\b|\bpal\b|[([][je][\])]|hack|mix|random|translat|kaizo|advance|all.?stars|\[[tbh]/i, SPOTS, HERE, ranges, decode, goals, treasure, view };
  root.GTLive.register(root.GTSmb3);
})(typeof globalThis !== 'undefined' ? globalThis : this);
