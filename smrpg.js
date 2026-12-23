// Super Mario RPG (SNES, 1996, USA) on the second screen: party, bag, battle, and live progress on
// the achievements the game itself counts. Loads after live-games.js. DOM-free: view() returns HTML.
//
// Where the addresses come from (nothing here was copied from a GPL project):
//   $7FF8xx, $7E3021, $7EFAxx/FCxx   SMRPG_apworld Rom.py (MIT), Yoshifanatic1's RAM map, silasary/mappers;
//                                    DSnes (zhelon) checked the same ones on a Thor
//   0x23000 + the game's own $70xx   event variables, named in smrpgpatchbuilder's variable_names (MIT);
//                                    the prize and boss flags agree with SMRPG_apworld's
//   $7FF8C0, $7EE010                 Super Jump record and running count: forum finds, NOT yet seen
//                                    working. See `jumps` below and the roadmap.
// Item and enemy names by id: smrpg_web_randomizer (MIT).
(function (root) {
  const ITEMS = {
    5:'Hammer',6:'Froggie Stick',7:'Nok Nok Shell',8:'Punch Glove',9:'Finger Shot',10:'Cymbals',11:'Chomp',12:'Masher',
    13:'Chomp Shell',14:'Super Hammer',15:'Hand Gun',16:'Whomp Glove',17:'Slap Glove',18:'Troopa Shell',19:'Parasol',20:'Hurly Gloves',
    21:'Double Punch',22:'Ribbit Stick',23:'Spiked Link',24:'Mega Glove',25:'War Fan',26:'Hand Cannon',27:'Sticky Glove',28:'Ultra Hammer',
    29:'Super Slap',30:'Drill Claw',31:'Star Gun',32:'Sonic Cymbal',33:'Lazy Shell',34:'Frying Pan',35:'Lucky Hammer',37:'Shirt',
    38:'Pants',39:'Thick Shirt',40:'Thick Pants',41:'Mega Shirt',42:'Mega Pants',43:'Work Pants',44:'Mega Cape',45:'Happy Shirt',
    46:'Happy Pants',47:'Happy Cape',48:'Happy Shell',49:'Polka Dress',50:'Sailor Shirt',51:'Sailor Pants',52:'Sailor Cape',53:'Nautica Dress',
    54:'Courage Shell',55:'Fuzzy Shirt',56:'Fuzzy Pants',57:'Fuzzy Cape',58:'Fuzzy Dress',59:'Fire Shirt',60:'Fire Pants',61:'Fire Cape',
    62:'Fire Shell',63:'Fire Dress',64:'Hero Shirt',65:'Prince Pants',66:'Star Cape',67:'Heal Shell',68:'Royal Dress',69:'Super Suit',
    70:'Lazy Shell',74:'Zoom Shoes',75:'Safety Badge',76:'Jump Shoes',77:'Safety Ring',78:'Amulet',79:'Scrooge Ring',80:'Exp. Booster',
    81:'Attack Scarf',82:'Rare Scarf',83:'B’tub Ring',84:'Antidote Pin',85:'Wake Up Pin',86:'Fearless Pin',87:'Trueform Pin',88:'Coin Trick',
    89:'Ghost Medal',90:'Jinx Belt',91:'Feather',92:'Troopa Pin',93:'Signal Ring',94:'Quartz Charm',96:'Mushroom',97:'Mid Mushroom',
    98:'Max Mushroom',99:'Honey Syrup',100:'Maple Syrup',101:'Royal Syrup',102:'Pick Me Up',103:'Able Juice',104:'Bracer',105:'Energizer',
    106:'Yoshi-Ade',107:'Red Essence',108:'Kerokero Cola',109:'Yoshi Cookie',110:'Pure Water',111:'Sleepy Bomb',112:'Bad Mushroom',113:'Fire Bomb',
    114:'Ice Bomb',115:'Flower Tab',116:'Flower Jar',117:'Flower Box',118:'Yoshi Candy',119:'Froggie Drink',120:'Muku Cookie',121:'Elixir',
    122:'Megalixir',123:'See Ya',124:'Temple Key',125:'Goodie Bag',126:'Earlier Times',127:'Freshen Up',128:'Rare Frog Coin',129:'Wallet',
    130:'Cricket Pie',131:'Rock Candy',132:'Castle Key 1',134:'Castle Key 2',135:'Bambino Bomb',136:'Sheep Attack',137:'Carbo Cookie',138:'Shiny Stone',
    140:'Room Key',141:'Elder Key',142:'Shed Key',143:'Lamb’s Lure',144:'Fright Bomb',145:'Mystery Egg',146:'Beetle Box',147:'Beetle Box',
    148:'Lucky Jewel',150:'Soprano Card',151:'Alto Card',152:'Tenor Card',153:'Crystalline',154:'Power Blast',155:'Wilt Shroom',156:'Rotten Mush',
    157:'Moldy Mush',158:'Seed',159:'Fertilizer',161:'Big Boo Flag',162:'Dry Bones Flag',163:'Greaper Flag',166:'Cricket Jam',174:'Bright Card',
    175:'Mushroom',176:'Star Egg'
  };
  const FOES = {
    0:'Terrapin',1:'Spikey',2:'Skytroopa',3:'Mad Mallet',4:'Shaman',5:'Crook',6:'Goomba',7:'Piranha Plant',
    8:'Amanita',9:'Goby',10:'Bloober',11:'Bandana Red',12:'Lakitu',13:'Birdy',14:'Pinwheel',15:'Rat Funk',
    16:'K9',17:'Magmite',18:'Big Boo',19:'Dry Bones',20:'Greaper',21:'Sparky',22:'Chomp',23:'Pandorite',
    24:'Shy Ranger',25:'Bob-omb',26:'Spookum',27:'Hammer Bro',28:'Buzzer',29:'Ameboid',30:'Gecko',31:'Wiggler',
    32:'Crusty',33:'Magikoopa',34:'Leuko',35:'Jawful',36:'Enigma',37:'Blaster',38:'Guerrilla',39:'Babayaga',
    40:'Hobgoblin',41:'Reacher',42:'Shogun',43:'Orbuser',44:'Heavy Troopa',45:'Shadow',46:'Cluster',47:'Bahamutt',
    48:'Octolot',49:'Frogog',50:'Clerk',51:'Gunyolk',52:'Boomer',53:'Remocon',54:'Snapdragon',55:'Stumpet',
    56:'Dodo',57:'Jester',58:'Artichoker',59:'Arachne',60:'Carriboscis',61:'Hippopo',62:'Mastadoom',63:'Corkpedite',
    64:'Terracotta',65:'Spikester',66:'Malakoopa',67:'Pounder',68:'Poundette',69:'Sackit',70:'Gu Goomba',71:'Chewy',
    72:'Fireball',73:'Mr. Kipper',74:'Factory Chief',75:'Bandana Blue',76:'Manager',77:'Bluebird',79:'Alley Rat',80:'Chow',
    81:'Magmus',82:'Lil’ Boo',83:'Vomer',84:'Glum Reaper',85:'Pyrosphere',86:'Chomp Chomp',87:'Hidon',88:'Sling Shy',
    89:'Robomb',90:'Shy Guy',91:'Ninja',92:'Stinger',93:'Goombette',94:'Geckit',95:'Jabit',96:'Starcruster',
    97:'Merlin',98:'Muckle',99:'Forkies',100:'Gorgon',101:'Big Bertha',102:'Chained Kong',103:'Fautso',104:'Strawhead',
    105:'Juju',106:'Armored Ant',107:'Orbison',108:'Tubo Troopa',109:'Doppel',110:'Pulsar',112:'Octovader',113:'Ribbite',
    114:'Director',117:'Puppox',118:'Fink Flower',119:'Lumbler',120:'Springer',121:'Harlequin',122:'Kriffid',123:'Spinthra',
    124:'Radish',125:'Crippo',126:'Masta Blasta',127:'Piledriver',128:'Apprentice',134:'Box Boy',135:'Shelly',136:'Superspike',
    137:'Dodo',138:'Oerlikon',139:'Chester',140:'Corkpedite',142:'Torte',143:'Shy Away',144:'Jinx Clone',145:'Shyster',
    146:'Drill Bit',147:'Formless',148:'Mokura',149:'Fire Crystal',150:'Water Crystal',151:'Earth Crystal',152:'Wind Crystal',153:'Mario Clone',
    154:'Toadstool Clone',155:'Bowser Clone',156:'Geno Clone',157:'Mallow Clone',158:'Shyster',159:'Kinklink',161:'Hangin’ Shy',162:'Smelter',
    163:'Mack',164:'Bowyer',165:'Yaridovich',166:'Axem Pink',167:'Axem Black',168:'Axem Red',169:'Axem Yellow',170:'Axem Green',
    176:'Starslap',177:'Mukumuku',178:'Zeostar',179:'Jagger',180:'Chompweed',181:'Smithy',182:'Smithy',184:'Microbomb',
    186:'Grit',187:'Neosquid',188:'Yaridovich Mirage',189:'Helio',190:'Right Eye',191:'Left Eye',192:'Knife Guy',193:'Grate Guy',
    194:'Bundt',195:'Jinx',196:'Jinx',197:'Count Down',198:'Ding-A-Ling',199:'Belome',200:'Belome',202:'Smilax',
    203:'Thrax',204:'Megasmilax',205:'Birdo',206:'Eggbert',207:'Axem Yellow',208:'Punchinello',209:'Tentacles Right',210:'Axem Red',
    211:'Axem Green',212:'King Bomb',213:'Mezzo Bomb',215:'Raspberry',216:'King Calamari',217:'Tentacles Left',218:'Jinx',219:'Zombone',
    220:'Czar Dragon',221:'Cloaker',222:'Domino',223:'Mad Adder',224:'Mack',225:'Bodyguard',226:'Yaridovich',227:'Drill Bit',
    228:'Axem Pink',229:'Axem Black',230:'Bowyer',231:'Aero',233:'Exor',234:'Smithy',235:'Shyper',236:'Smithy',
    237:'Smithy',238:'Smithy',239:'Smithy',240:'Croco',241:'Croco',243:'Earthlink',244:'Bowser',245:'Axem Rangers',
    246:'Booster',247:'Booster',248:'Snifit',249:'Johnny',250:'Johnny',251:'Valentina',252:'Cloaker',253:'Domino',
    254:'Candle',255:'Culex'
  };
  // The 39 hidden boxes, in story order. `first` = gone for good after the early game on SNES.
  const BOXES = [
    ['Mushroom Kingdom', 'Castle entrance, above the door: ride a Toad’s head', 1], ['Mushroom Kingdom', 'Item shop basement, left'], ['Mushroom Kingdom', 'Item shop basement, right corner'],
    ['Bandit’s Way', 'Second screen, up off the spinning flower'], ['Rose Town', 'Item shop, back corner'], ['Rose Town', 'Northern house, over the bed'],
    ['Forest Maze', 'Near the entrance'], ['Forest Maze', 'Second outdoor area, by the stump'], ['Forest Maze', 'Seven stumps: first on the right'], ['Forest Maze', 'Seven stumps: second on the left'], ['Forest Maze', 'Seven stumps: the last, by the sleeping Wiggler'], ['Forest Maze', 'Past the twisting woods, near the save point'],
    ['Pipe Vault', 'First room, upper level, hidden platform'], ['Pipe Vault', 'Same ledge, the second box'], ['Yo’ster Isle', 'By the save block'],
    ['Booster Pass', 'First screen, left, over a cactus'], ['Booster Pass', 'First screen, right corner'],
    ['Booster Tower', 'Room with the endless Snifits'], ['Booster Tower', 'Corner after the Thwomp seesaw'], ['Booster Tower', 'Corner before the curtain room'], ['Booster Tower', 'Same room, on top of a box in the other corner'],
    ['Marrymore', 'Inn, the regular room'], ['Sunken Ship', 'Mario clone room, lower right'],
    ['Land’s End', 'First screen, jump north from the top of the lift'], ['Land’s End', 'Second screen, hidden platform by the hole'], ['Land’s End', 'Near the spinning flowers'], ['Land’s End', 'Cave, northernmost corner'],
    ['Belome Temple', 'Room after the fortunes, first of two'], ['Belome Temple', 'Same room, second of two'], ['Monstro Town', 'Room with a note on its door'],
    ['Bean Valley', 'First pipe on the right, second screen'], ['Bean Valley', 'Five pipes: east pipe, corner'], ['Bean Valley', 'Five pipes: southeast pipe, corner'],
    ['Nimbus Land', 'Item shop, on the crates'], ['Nimbus Castle', 'Left door, hidden path'], ['Nimbus Castle', 'Left door, right beside that one'], ['Nimbus Castle', 'Birdo’s room, on top of another box'], ['Nimbus Castle', 'By the left door, once Valentina is beaten'],
    ['Smithy’s Factory', 'Outside the factory, near the save point'],
  ];
  const WHO = ['Mario', 'Toadstool', 'Bowser', 'Geno', 'Mallow'];   // the order the game stores them in
  const STATUS = ['Mute', 'Sleep', 'Poison', 'Fear', 'Berserk', 'Mushroom', 'Scarecrow', 'Invincible'];
  const TITLE_MUSIC = [0x1D, 0x36];     // file select and title screen: what's in memory isn't a game yet
  const CHAR = 0x1F800, STEP = 20, GEAR = 0x1F864, BAG = 0x1F882, KEYS = 0x1F8A0;
  const COINS = 0x1F8AF, FP = 0x1F8B1, FP_MAX = 0x1F8B2, FROG = 0x1F8B3, JUMP_POWER = 0x1F8BD, JUMP_BEST = 0x1F8C0;
  const MUSIC = 0x1D04, BATTLE = 0x3021, JUMPS = 0xE010, SLOTS = 0xFA00, SLOT = 0x80;
  const VAR = (v) => 0x23000 + (v - 0x7000);   // the game's own names for its saved variables

  const item = (id) => id == null || id === 0xFF ? null : ITEMS[id] || `Item ${id}`;
  // An inventory as [{n, x}]: names once each, with how many, in the order the game keeps them.
  function bag(ids) {
    const out = [];
    for (const n of ids.map(item).filter(Boolean)) { const hit = out.find(x => x.n === n); if (hit) hit.x++; else out.push({ n, x: 1 }); }
    return out;
  }

  const ranges = () => [[CHAR, 0xC4], [MUSIC, 1], [BATTLE, 1], [JUMPS, 2], [SLOTS, 0x600], [VAR(0x7040), 0xC0]];

  // Null unless a save is really being played: before that this memory is junk or the title demo.
  function decode(m, prev) {
    const lv = m.u8(CHAR), fp = m.u8(FP), fpMax = m.u8(FP_MAX), music = m.u8(MUSIC);
    if (lv == null || lv < 1 || lv > 30 || music == null || TITLE_MUSIC.includes(music) || fp > fpMax || fpMax > 99) return null;
    const party = WHO.map((n, i) => { const a = CHAR + i * STEP; return { n, i, lv: m.u8(a), hp: m.u16(a + 1), max: m.u16(a + 3), exp: m.u16(a + 10), gear: [12, 13, 14].map(o => item(m.u8(a + o))) }; });
    if (party[0].hp > party[0].max || party[0].max < 1 || party[0].max > 999) return null;

    const battle = m.u8(BATTLE) === 1;
    // The three battle places ($7EFA80, FB00, FB80; enemies from FC00), filled at the first fight and kept after it: who is in the active party.
    const slot = (k) => { const a = SLOTS + k * SLOT, s = m.u8(a); return s == null || s & 0x80 && s !== 0xC0 ? null : { id: m.u8(a + 1), down: s === 0xC0, hp: m.u16(a + 0x11), max: m.u16(a + 0x13), st: STATUS.filter((_, b) => m.bit(a + 0x40, b)) }; };
    const active = [1, 2, 3].map(slot).filter(s => s && s.id < 5 && s.max > 0 && s.max <= 999 && s.hp <= s.max);
    for (const s of active) { const p = party[s.id]; p.in = true; if (battle) Object.assign(p, { hp: s.hp, max: s.max, down: s.down, st: s.st }); }
    const foes = battle ? Array.from({ length: 8 }, (_, k) => slot(4 + k)).filter(s => s && s.max > 0 && s.hp <= s.max).map(s => ({ n: FOES[s.id] || 'Unknown', hp: s.hp, max: s.max, down: s.down || s.hp === 0 })) : [];

    // The running Super Jump count shares its memory with other moves, so it's only believed while
    // it climbs a jump or two at a time. It stays up until the battle ends.
    const raw = m.u8(JUMPS) == null ? null : m.u8(JUMPS) * 2 + m.u8(JUMPS + 1), was = prev && prev.battle ? prev : null;
    const climbing = battle && was && was.raw != null && raw > was.raw && raw - was.raw <= 3 && raw <= 250;
    const run = !battle ? 0 : climbing ? (was.run && raw > was.run ? was.run : 0) + 1 : (was && was.run) || 0;
    const jumps = !battle ? null : climbing && run >= 3 ? raw : (was && was.jumps) || null;

    const chests = m.u8(VAR(0x70C8)), best = m.u8(JUMP_BEST);
    return { battle, party, foes, raw, run, jumps, coins: m.u16(COINS), frog: m.u16(FROG), fp, fpMax, power: m.u8(JUMP_POWER),
      best: best != null && best <= 250 ? best : null, boxes: chests != null && chests <= BOXES.length ? chests : null,
      bag: bag(m.list(BAG, 29)), room: 29 - m.list(BAG, 29).filter(x => x !== 0xFF && x != null).length, spare: bag(m.list(GEAR, 30)), keys: bag(m.list(KEYS, 15)),
      jump30: m.bit(VAR(0x7092), 0), jump100: m.bit(VAR(0x7092), 2), tip: m.bit(VAR(0x7063), 0), thump: m.u8(VAR(0x70EC)) };
  }

  // The achievements the game keeps a number for, by their exact name on the site.
  const GOALS = [
    { a: 'Hidden Treasure Hunter', n: 'Hidden boxes', of: BOXES.length, get: (s) => s.boxes, boxes: true },
    { a: 'Where\'s My Super Suit', n: 'Super Jumps', of: 100, get: (s) => Math.max(s.best || 0, s.jumps || 0, s.jump100 ? 100 : s.jump30 ? 30 : 0) || s.best },
    { a: 'Flower Power Wizard', n: 'Max FP', of: 99, get: (s) => s.fpMax },
    { a: 'Frog Coin Collector', n: 'Frog Coins', of: 100, get: (s) => s.frog },
  ];
  // Still wanted ones first, nearest to done first. `left` is null when the list isn't known.
  function goals(state, left) {
    const names = left && new Set(left.map(a => a.n));
    return GOALS.map(g => ({ ...g, at: g.get(state) })).filter(g => g.at != null)
      .map(g => ({ ...g, at: Math.min(g.at, g.of), earned: names ? !names.has(g.a) : false }))
      .sort((a, b) => a.earned - b.earned || b.at / b.of - a.at / a.of);
  }

  // opts: { esc, left, foes: show enemies, boxes: show the box list, ticked: [box numbers] }
  function view(s, { esc, left = null, foes = false, boxes = false, ticked = [] }) {
    const bar = (at, of, cls = '') => `<div class="bar ${cls}"><i style="width:${of ? Math.max(0, Math.min(100, at / of * 100)) : 0}%"></i></div>`;
    const who = (p) => `<div class="lv-p${p.down || p.hp === 0 ? ' down' : ''}"><p><b>${esc(p.n)}</b> <span>Lv ${p.lv}</span><em>${p.hp}/${p.max}</em></p>${bar(p.hp, p.max, p.hp * 4 <= p.max ? 'low' : '')}${
      p.st && p.st.length ? `<p class="lv-st">${p.st.map(esc).join(', ')}</p>` : !s.battle && p.gear.some(Boolean) ? `<p class="lv-gear">${p.gear.filter(Boolean).map(esc).join(' · ')}</p>` : ''}</div>`;
    const inParty = s.party.filter(p => p.in), show = inParty.length ? inParty : s.party.slice(0, 1), rest = s.party.filter(p => !show.includes(p) && p.lv > 0 && inParty.length === 3);
    const purse = `<p class="lv-purse"><span>FP <b>${s.fp}/${s.fpMax}</b></span><span>Coins <b>${s.coins}</b></span><span>Frog Coins <b>${s.frog}</b></span></p>`;
    if (boxes) return `<div class="lv-head"><button type="button" class="ib" data-live="boxes">← Back</button><p>The game counts <b>${s.boxes == null ? '?' : s.boxes}</b> of ${BOXES.length}. You’ve ticked <b>${ticked.length}</b>.</p></div>
      <p class="lv-note">The game keeps a count, not which ones, so tick them as you go. Ticks stay on this device.</p>
      ${BOXES.map(([area, where, first], i) => `${i && BOXES[i - 1][0] === area ? '' : `<h3 class="lv-area">${esc(area)}</h3>`}<label class="lv-box"><input type="checkbox" data-box="${i + 1}"${ticked.includes(i + 1) ? ' checked' : ''}><span>${esc(where)}${first ? ' <b class="miss">Early only on SNES</b>' : ''}</span></label>`).join('')}`;
    if (s.battle) return `${s.jumps ? `<div class="lv-jumps"><b>${s.jumps}</b><span>Super Jumps this try${s.best ? `, best ${s.best}` : ''}</span></div>` : ''}
      <div class="lv-party">${show.map(who).join('')}</div>${purse}
      ${foes ? `<div class="lv-foes">${s.foes.map(f => `<div class="lv-p foe${f.down ? ' down' : ''}"><p><b>${esc(f.n)}</b><em>${f.hp}/${f.max}</em></p>${bar(f.hp, f.max, 'foe')}</div>`).join('')}</div>` : ''}
      <button type="button" class="ib lv-wide" data-live="foes" aria-pressed="${foes}">${foes ? 'Hide enemy HP' : 'Show enemy HP'}</button>
      ${foes ? '' : '<p class="lv-note">Off to start with: the game hides it, and RetroAchievements has no written rule either way.</p>'}`;
    const G = goals(s, left), open = G.filter(g => !g.earned);
    const goal = (g) => { const [tag, end, more] = g.boxes ? ['button type="button" data-live="boxes"', 'button', ' ›'] : ['div', 'div', ''];
      return `<${tag} class="lv-g"><p>${esc(g.n)}${more}<em><b>${g.at}</b>/${g.of}</em></p>${bar(g.at, g.of)}</${end}>`; };
    const wants = (n) => !left || left.some(a => a.n === n), tips = [];
    if (wants('Goomba Thumper') && s.thump != null && s.thump >= 20 && s.thump < 100) tips.push(`Goomba Thumping: ${s.thump} is the score to beat, 35 earns it.`);
    if (wants('Always Tip the Bellhops') && s.tip === false) tips.push('Bellhop tip: not earned yet in this save.');
    const list = (name, xs, extra = '') => xs.length ? `<h3 class="lv-area">${name}${extra}</h3><p class="lv-items">${xs.map(x => `<span>${esc(x.n)}${x.x > 1 ? ` <b>×${x.x}</b>` : ''}</span>`).join('')}</p>` : '';
    return `${open.length ? `<div class="lv-goals">${open.map(goal).join('')}</div>` : ''}${tips.length ? `<p class="lv-note">${tips.map(esc).join('<br>')}</p>` : ''}
      <div class="lv-party">${show.map(who).join('')}</div>${purse}${rest.length ? `<div class="lv-party rest">${rest.map(who).join('')}</div>` : ''}
      ${list('Items', s.bag, `<small>${s.room} free</small>`)}${list('Spare gear', s.spare)}${list('Key items', s.keys)}`;
  }

  root.GTSmrpg = { ref: 471, id: 56, title: 'Super Mario RPG', crc: ['1b8a0625'], file: /super ?mario ?rpg/i, BOXES, ranges, decode, goals, view };
  root.GTLive.register(root.GTSmrpg);
})(typeof globalThis !== 'undefined' ? globalThis : this);
