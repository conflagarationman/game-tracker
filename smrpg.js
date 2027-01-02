// Super Mario RPG (SNES, 1996, USA) on the second screen: party, bag, battle, and live progress on
// the achievements the game itself counts. Loads after live-games.js. DOM-free: view() returns HTML.
//
// Where the addresses come from (nothing here was copied from a GPL project):
//   $7FF8xx, $7E3021, $7EFAxx/FCxx   SMRPG_apworld Rom.py (MIT), Yoshifanatic1's RAM map, silasary/mappers;
//                                    DSnes (zhelon) checked the same ones on a Thor
//   0x23000 + the game's own $70xx   event variables, named in smrpgpatchbuilder's variable_names (MIT);
//                                    the prize and boss flags agree with SMRPG_apworld's
//   $7FF8BD/BE and $7EE010/11       Jump bonus and odd cast. USA ROM 29130 copies to battle, 2926D back,
//                                    2BF8D reads power. Snes9x traces on Spikey, Mack and Smithy. $7EFA00
//                                    advanced on Defend alone. It counts rounds, not Jump casts.
//   $7FF8C0, $402CEB (0x22CEB)       Super Jump record and this try's count, followed through 100 in a row.
//   $7E0820, $7E0830                 who has joined, in the menu's order, and how many: followed through a
//                                    whole recorded playthrough, like the star's level-ups and `tale` below.
//   $7FFBC2                          the same as it was saved, how many first: see `savedParty`. Seen in an emulator with
//                                    real saves: one file after another, swaps, a new save, a new game and a reset.
//   $403D80 (0x23D80)                one bit per treasure box in the whole game, in room order, 1 until
//                                    it's opened. Counted out from the original room list and matched
//                                    against the 100+ box addresses SMRPG_apworld knows.
//   $402D20 (0x22D20)                one bit per person or thing in the whole game, in room order, 0 once it's gone for good.
//                                    The Rose Way Flower's (THERE), and the marks in HUNT: each picked up in Snes9x with its bit watched, but
//                                    for the hotel, the mine cart's and Midas River's, which are read out of the event scripts.
//   which story flag opens or ends a missable (MISS): read out of the original game's event scripts.
//   $7E0064, $7E03C0, $4022DA (0x222DA)   which room he's in, for the hidden boxes: see BOX_ROOMS.
//   $7E0A00                          the mine cart's own memory; the timed games are in smrpg-mini.js.
//   $7E0724                          the commands an enemy has locked: see LOCK. Followed through the recorded Bowyer fight.
//   Level 3 run, USA ROM offsets: starting records 0x3A002C, thresholds 0x3A1AFF, reward pointers
//   0x39142A by enemy ID. XP sharing 0x2BB09 and 0x2DC76, checked in Snes9x with the six early bosses.
//   $7EFA1E low bits: escape check 0x26AAD, checked with Terrapins and Mukumukus. $7EFA1F bit 0: the fight is Lucky.
//   $7FF8C1: the Lucky Jewel's uses left plus one, 0 before the first; ten uses watched in Snes9x.
//   $7056 bit 5: the second Croco fight is won, seen to flip as it ends in the recorded playthrough.
//   which mark each boss of the Level 3 route leaves (PASSED), and $7080, the reward chest at the end of each of
//   the six Keep doors: the same recording. Replayed from its save states with only Lamb's Lure, a battle door's fights still count and pay 0 XP.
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
    157:'Moldy Mush',158:'Seed',159:'Fertilizer',161:'Big Boo Flag',162:'Dry Bones Flag',163:'Greaper Flag',166:'Cricket Jam',172:'Fireworks',174:'Bright Card',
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
    56:'Dodo',57:'Jester',58:'Artichoker',59:'Arachne',60:'Carroboscis',61:'Hippopo',62:'Mastadoom',63:'Corkpedite',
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
    163:'Mack',164:'Bowyer',165:'Yaridovich',166:'Axem Pink',167:'Axem Black',168:'Axem Red',169:'Axem Yellow',170:'Axem Green',171:'Goomba',172:'Hammer Bro',173:'Birdo',174:'Bob-omb',175:'Magidragon',
    176:'Starslap',177:'Mukumuku',178:'Zeostar',179:'Jagger',180:'Chompweed',181:'Smithy',182:'Smithy',184:'Microbomb',
    186:'Grit',187:'Neosquid',188:'Yaridovich Mirage',189:'Helio',190:'Right Eye',191:'Left Eye',192:'Knife Guy',193:'Grate Guy',
    194:'Bundt',195:'Jinx',196:'Jinx',197:'Count Down',198:'Ding-A-Ling',199:'Belome',200:'Belome',202:'Smilax',
    203:'Thrax',204:'Megasmilax',205:'Birdo',206:'Eggbert',207:'Axem Yellow',208:'Punchinello',209:'Tentacles Right',210:'Axem Red',
    211:'Axem Green',212:'King Bomb',213:'Mezzo Bomb',215:'Raspberry',216:'King Calamari',217:'Tentacles Left',218:'Jinx',219:'Zombone',
    220:'Czar Dragon',221:'Cloaker',222:'Domino',223:'Mad Adder',224:'Mack',225:'Bodyguard',226:'Yaridovich',227:'Drill Bit',
    228:'Axem Pink',229:'Axem Black',230:'Bowyer',231:'Aero',233:'Exor',234:'Smithy',235:'Shyper',236:'Smithy’s Body',
    237:'Smithy',238:'Smithy',239:'Smithy',240:'Croco',241:'Croco',243:'Earthlink',244:'Bowser',245:'Axem Rangers',
    246:'Booster',247:'Booster',248:'Snifit',249:'Johnny',250:'Johnny',251:'Valentina',252:'Cloaker',253:'Domino',
    254:'Candle',255:'Culex'
  };
  const CHAR = 0x1F800, STEP = 20, ORDER = 0x820, JOINED = 0x830, SAVED = 0x1FBC2, GEAR = 0x1F864, BAG = 0x1F882, KEYS = 0x1F8A0;
  const COINS = 0x1F8AF, FP = 0x1F8B1, FP_MAX = 0x1F8B2, FROG = 0x1F8B3, JUMP_POWER = 0x1F8BD, BATTLE_POWER = 0xE010, JUMP_BEST = 0x1F8C0, JEWEL_USES = 0x1F8C1;
  const MUSIC = 0x1D04, BATTLE = 0x3021, JUMPS = 0x22CEB, SLOTS = 0xFA00, SLOT = 0x80, FP_NOW = 0xFA0C, CHESTS = 0x23D80;
  const VAR = (v) => 0x23000 + (v - 0x7000);   // the game's own names for its saved variables
  // A saved yes/no as [address, bit, the value that means yes].
  const flag = (v, b) => [VAR(v), b, true];
  const chest = (n) => [CHESTS + (n >> 3), n & 7, false];
  const THERE = 0x22D20, gone = (n) => [THERE + (n >> 3), n & 7, false], ROSE = 535;

  // The 39 hidden boxes, in story order: [area, where, how the game remembers it's open]. A box that
  // sits in several versions of its room has a mark for each, and any one of them counts.
  const BOXES = [
    ['Mushroom Kingdom', 'Castle hall, above the door: ride Toad’s head the first time he walks you in', chest(1), chest(116)], ['Mushroom Kingdom', 'Item shop basement, left', chest(10), chest(177), chest(179)], ['Mushroom Kingdom', 'Item shop basement, right corner', chest(11), chest(178), chest(180)],
    ['Bandit’s Way', 'Second screen, up off the spinning flower', chest(78)], ['Rose Town', 'Item shop, back corner', chest(25)], ['Rose Town', 'Northern house, over the bed', chest(34), chest(35)],
    ['Forest Maze', 'Near the entrance', flag(0x708D, 0)], ['Forest Maze', 'Second outdoor area, by the stump', flag(0x7091, 2)], ['Forest Maze', 'Under the east stump', flag(0x7046, 3)], ['Forest Maze', 'Under the west stump: it’s empty, but it counts', flag(0x7046, 2)], ['Forest Maze', 'Under the farthest stump, behind the sleeping Wiggler', flag(0x7046, 4)], ['Forest Maze', 'Past the twisting woods, near the save point', flag(0x708C, 6)],
    ['Pipe Vault', 'Third room, up on the bricks: one of two', chest(44)], ['Pipe Vault', 'Third room, up on the bricks: the other one', chest(45)], ['Yo’ster Isle', 'By the save block', chest(6)],
    ['Booster Pass', 'First screen, left, over a cactus', flag(0x7059, 2)], ['Booster Pass', 'First screen, right corner', flag(0x7059, 3)],
    ['Booster Tower', 'Room with the endless Snifits', flag(0x708D, 2)], ['Booster Tower', 'Corner after the Thwomp seesaw', flag(0x708D, 4)], ['Booster Tower', 'Corner before the curtain room', flag(0x7091, 5)], ['Booster Tower', 'Before the curtain room, other corner, on top of a box', flag(0x7048, 1)],
    ['Marrymore', 'Inn, the regular room', chest(0)], ['Sunken Ship', 'Mario clone room, lower right', chest(64)],
    ['Land’s End', 'First screen, jump north from the top of the lift', chest(53)], ['Land’s End', 'Second screen, hidden platform by the hole', chest(54)], ['Land’s End', 'Near the spinning flowers', chest(56)], ['Land’s End', 'Cave, northernmost corner', chest(103)],
    ['Belome Temple', 'Room after the fortunes: one of two', chest(149)], ['Belome Temple', 'Room after the fortunes: the other one', chest(150)], ['Monstro Town', 'By the exit, between the bush and the wall', flag(0x7093, 3)],
    ['Bean Valley', 'First pipe on the right, second screen', flag(0x708D, 5)], ['Bean Valley', 'Five pipes: east pipe, corner', flag(0x708C, 5)], ['Bean Valley', 'Five pipes: southeast pipe, corner', flag(0x708D, 6)],
    ['Nimbus Land', 'Item shop, on the crates', chest(122)], ['Nimbus Castle', 'Left door, hidden path: one of two', chest(140)], ['Nimbus Castle', 'Left door, hidden path: the other one', chest(141)], ['Nimbus Castle', 'Birdo’s room, on top of another box', chest(39), chest(182)], ['Nimbus Castle', 'By the left door, once Valentina is beaten', chest(183)],
    ['Smithy’s Factory', 'Outside the factory, near the save point', flag(0x708F, 4)],
  ];

  // The rooms those boxes are in: [box numbers, map, left, top, right, bottom, first object]. The game keeps the
  // room's own number in the cartridge's extra chip, which the Thor can't read, so a room is told by what is in
  // reach: the edges the camera stops at and the picture set its map is drawn with. Checked against the game's
  // whole room list, that names each of these alone, but for six with a twin that has no hidden box; there, the
  // script number of the room's first object settles it. Versions of a room with the same box count as one.
  const BOX_ROOMS = [
    [[1], 0x05, 1, 0, 22, 19], [[2, 3], 0x18, 24, 15, 37, 24], [[4], 0x2E, 0, 27, 57, 54], [[5], 0x26, 0, 26, 17, 39], [[6], 0x26, 22, 36, 37, 47],
    [[7], 0x10, 0, 1, 19, 14], [[8], 0x10, 1, 39, 28, 60], [[9, 10, 11], 0x30, 1, 29, 24, 48, 0x96A], [[12], 0x0D, 2, 2, 37, 25],
    [[13, 14], 0x3B, 0, 28, 21, 41], [[15], 0x2F, 0, 0, 19, 17, 0x050], [[16, 17], 0x55, 0, 0, 45, 25],
    [[18], 0x1B, 27, 20, 40, 39], [[19], 0x1A, 0, 0, 17, 30], [[20, 21], 0x1B, 44, 32, 63, 47], [[22], 0x58, 24, 1, 39, 14], [[23], 0x13, 25, 51, 42, 63],
    [[24], 0x5F, 0, 0, 63, 63, 0x61C, 4], [[25], 0x5F, 30, 0, 63, 27], [[26], 0x60, 0, 0, 37, 25], [[27], 0x64, 0, 23, 45, 56],
    [[28, 29], 0x4A, 30, 48, 57, 63, 0x714], [[30], 0x67, 14, 44, 25, 55], [[31], 0x61, 0, 26, 37, 63], [[32], 0x44, 1, 35, 30, 62], [[33], 0x44, 24, 13, 43, 30, 0x9BC],
    [[34], 0x42, 20, 0, 39, 15], [[35, 36], 0x37, 26, 34, 45, 51], [[37], 0x36, 18, 41, 35, 60], [[38], 0x36, 36, 44, 63, 63, 0xE29], [[39], 0x40, 23, 11, 34, 22],
  ];
  // Every stump in the Forest Maze leads into the same cave, and the game leaves only that stump's box in it. Which one he
  // came in by is a saved mark each; under the other four stumps there is no box. [the mark, where it is once he's inside]
  const CAVE = { 9: [flag(0x7046, 5), 'The lit spot left of the springboard'], 10: [flag(0x7046, 6), 'By the wall above the springboard: empty, but counts'], 11: [flag(0x7046, 7), 'Far upper left, behind the sleeping Wiggler'] };
  // The music at Tadpole Pond. Toadofsky takes three songs, in this order, each once the story has got to it: [its name, the
  // notes, what it wins, the mark that it's done, the mark that he's there for it, what to do until then]. Notes, order and marks are the
  // game's own checks, followed through a recording that plays all three. A note is its place on the staff, from Fa in the lowest space.
  const NOTES = ['Fa', 'So', 'La', 'Ti', 'Do', 'Re', 'Mi'];
  const SONGS = [
    ['Frogfucius’ Suite No. 18', [1, 2, 6, 5, 4, 5, 4, 5], 'Alto Card', flag(0x7051, 4), flag(0x7051, 1), ''],
    ['Moleville Blues', [6, 4, 1, 4, 5, 2, 3, 4], 'Tenor Card', flag(0x7054, 5), flag(0x7057, 4), 'Come back after the Moleville mine cart ride'],
    ['Monstro Town star’s song', [2, 3, 4, 5, 1, 4, 5, 6], 'Soprano Card', flag(0x7054, 6), flag(0x7089, 0), 'Hear it from the star in Monstro Town first'],
  ];
  const SUNG = flag(0x7052, 1);   // he leaves after a song, until Mario has been out of the room
  // The two rooms there, told the same way as the ones with a box: the music pond, and the way in.
  const POND = [[[], 0x14, 1, 0, 44, 33], [[], 0x41, 0, 0, 63, 37]], ROOMS = [...BOX_ROOMS, ...POND];
  const EDGES = 0x64, MAP = 0x3C0, CART = 0xA00, FIRST = 0x222DA;   // FIRST: the column the room's first object stands in; its script number is 0x18 on

  // What can be missed for good, by its exact name on RetroAchievements, and the story flags around it:
  //   soon: the place is next. now: he's there, or about to pass the point. gone: too late. got: done.
  // `soon: null` means from the start. Each is a flag, or a list where any one will do. An `item`
  // is `now` while it's in the bag, and `gone` once he's had it and it isn't.
  // `fight`: it's won or lost against this enemy, so its last chance shows in that fight too, with `there` in place of
  // `how` if it has one. Nothing else interrupts a fight.
  // `maybe` (none right now): the game's scripts don't settle it, so the page says "may". The other two achievements
  // the site marks missable (NO_END) have no deadline: RetroAchievements' own guide says they're lost only
  // by getting rid of a one-of-a-kind item, so the page names what to keep.
  // The retry on box 1 is mariowiki.com's (List of missable content); the rest is the scripts'.
  const TOWER_WON = [flag(0x7053, 4), flag(0x7053, 5)], MARRYMORE = [flag(0x704D, 7), flag(0x7067, 1)], WEDDING_OVER = flag(0x704C, 6), IN_NIMBUS = flag(0x705E, 7);
  const MISS = [
    { a: 'Hidden Treasure Hunter', t: 'Hidden box 1 of 39', soon: null, now: flag(0x7081, 1), gone: flag(0x7081, 3), box: 1,
      next: 'Before you go into Mushroom Kingdom’s castle', last: 'Before you follow Toad to the throne room', how: 'In the castle’s front hall, jump on Toad’s head and ride it up to the ledge over the door. Missed the jump? Leave by the front door and come back in to try again.' },
    // Once he's talked to the Toad, giving it back and selling it both earn it, so the risk is over.
    { a: 'Returning Funds', item: 'Wallet', soon: [flag(0x7081, 5), flag(0x7081, 6)], got: [flag(0x7083, 2), flag(0x7083, 3), flag(0x709C, 7)], gone: flag(0x704D, 3),
      next: 'Before you sell the Wallet Croco drops in Bandit’s Way', last: 'Before you sell the Wallet', how: 'It belongs to the Toad in Mushroom Kingdom who was robbed. Talk to him with it in your bag. Sell it first and this is gone.' },
    { a: 'Curtain Sneak', soon: flag(0x7066, 7), now: flag(0x7053, 6), gone: flag(0x7053, 4), got: flag(0x7053, 5), not: 'Locomotive Loser',
      next: 'Before you go into Booster Tower', last: 'Before the curtain room at the top of Booster Tower', how: 'Save first. Keep moving to a curtain they aren’t about to open. Caught three times means a fight. If it doesn’t unlock at the end, reload that save.' },
    { a: 'Locomotive Loser', soon: flag(0x7066, 7), now: flag(0x7053, 6), gone: flag(0x7053, 5), got: flag(0x7053, 4), not: 'Curtain Sneak',
      next: 'Before you go into Booster Tower', last: 'Before the curtain room at the top of Booster Tower', how: 'Let them catch you behind the curtains three times, then beat Booster.' },
    { a: 'Win Her Heart', soon: TOWER_WON, now: MARRYMORE, gone: WEDDING_OVER,
      next: 'Before Marrymore', last: 'Before you break up the wedding', how: 'Save first. In the chapel, collect Toadstool’s four things fast: the best ending needs at least 6 of the 8 candles still lit.' },
    { a: 'ENOUGH ALREADY', soon: MARRYMORE, now: WEDDING_OVER, gone: flag(0x705D, 1),
      next: 'Before you leave Marrymore', last: 'Before you take Toadstool back to the castle', how: 'When they ask to go back, say no to every one of them, until you hear “Enough, already!”' },
    { a: 'The Unmentionable', soon: MARRYMORE, now: flag(0x705D, 1), gone: flag(0x705D, 5), got: flag(0x7084, 4),
      next: 'Before you leave the castle after Marrymore', last: 'Before Toadstool rejoins you outside the castle', how: 'Search Toadstool’s room in the castle.' },
    { a: 'Unfair Fighting', fight: 'Johnny', always: true, soon: flag(0x7067, 5), now: [flag(0x7058, 1), flag(0x7058, 2)], gone: flag(0x7058, 7),
      next: 'Before you reach Johnny in the Sunken Ship', last: 'Before you fight Johnny', how: 'Beat Johnny without fighting him one on one.',
      // Both played on a real Thor, 2026-12-24. With Mario down he calls no duel either.
      ways: [[1, 'Crew fight', 'beat Johnny while any of his crew still stands.'], [0, 'Duel', 'once the crew is beaten and he’s under 400 HP.']] },
    { a: 'Tickle Torture', soon: [flag(0x7058, 1), flag(0x7058, 2)], now: flag(0x7058, 7), gone: flag(0x7086, 6),
      next: 'Before you take the star back to Seaside Town', last: 'Before you answer in Seaside Town', how: 'Hand over the star the first time they ask. Every no gets the townspeople tickled. Then let everyone out of the shed.' },
    { a: 'It\'s Best to Turn Back Now', soon: flag(0x7067, 3), now: flag(0x7067, 6), gone: flag(0x704E, 6),
      next: 'Before you explore Land’s End', last: 'Before you knock over the barrel in the Land’s End cave', how: 'Come into Land’s End from Kero Sewers first, while the barrel still stands.' },
    { a: 'Sleepy Hero II', soon: flag(0x7086, 0), now: [flag(0x7068, 0), flag(0x7068, 1)], gone: IN_NIMBUS,
      next: 'Before you go on to Nimbus Land', last: 'Before you walk into Nimbus Land', how: 'Samus is asleep in the castle guest room in Mushroom Kingdom. Go and talk to her.' },
    { a: 'Polishing Pecks', soon: flag(0x7068, 0), now: [flag(0x7068, 1), IN_NIMBUS], gone: [flag(0x7090, 1), flag(0x7092, 6), flag(0x705F, 4)], got: flag(0x7093, 1),
      next: 'Before Nimbus Land', last: 'Before you leave the statue hall in Nimbus Castle', how: 'Save first. Stand still, and jump only when he’s about to peck you. One slip is forgiven, not two. Pick up the Feather before you leave the hall.' },
    { a: 'GENOcide', fight: 'Exor', soon: flag(0x7070, 2), now: flag(0x7093, 6), gone: flag(0x7093, 7),
      next: 'Before the top of Bowser’s Keep', last: 'Before you fight Boomer: Exor comes straight after', how: 'Put Geno in your party first, there’s no chance to swap. Beat one of Exor’s eyes, he can’t be hurt until then. A well-timed Geno Whirl does 9,999.',
      there: 'Beat one of Exor’s eyes, he can’t be hurt until then. Then a well-timed Geno Whirl does 9,999.' },
  ];
  const NO_END = { 'Right Is Always Right': [[174], 'the Bright Card'], 'Nothing Can Stop Us Now!': [[33, 34, 31, 32, 30], 'the Lazy Shell weapon, Frying Pan, Star Gun, Sonic Cymbal and Drill Claw'] };   // [items, in words]: by number, the Lazy Shell armor has the same name
  // The story steps of this game's guide (hunts.json, by name) and the mark the game leaves as each one is done. Every
  // one was seen to flip in the recorded playthrough, right where the step ends, and to stay. The bosses' are
  // SMRPG_apworld's too, all but Gunyolk's (the factory); 0x7065 to 0x7068 are the points on the world map. A step without
  // a mark of its own is done once a later one is.
  const STORY = {
    'Opening castle': flag(0x7065, 1), 'Mushroom Way': flag(0x7052, 6), 'Chase the thief': flag(0x704D, 3), 'Free the castle': flag(0x7082, 0),
    'Kero Sewers': flag(0x7055, 2), 'Tadpole Pond and Rose Way': flag(0x7066, 3), 'Button-locking boss': flag(0x7083, 6),
    'Moleville mines': flag(0x7056, 3), 'Top of the tower': flag(0x7048, 6), 'Booster Hill and Marrymore': flag(0x705D, 5), 'Star Hill': flag(0x7067, 3),
    'Seaside Town': flag(0x7067, 5), 'Sunken Ship puzzles': flag(0x7058, 6), 'Sunken Ship bosses': flag(0x7058, 7), 'Back in Seaside Town': flag(0x7086, 0),
    'Land\'s End and Monstro Town': flag(0x7067, 7), 'Bean Valley': flag(0x708C, 3), 'Nimbus Land': flag(0x705F, 4), 'Barrel Volcano': flag(0x707E, 0), 'The five-colored team': flag(0x707D, 7),
    'Bowser\'s Keep doors': flag(0x7093, 6), 'The giant sword': flag(0x7093, 7), 'The weapon world': flag(0x7096, 0), 'The factory': flag(0x7091, 4),
  };
  const CROCO = flag(0x7056, 5);         // the second Croco fight is won: from here the Level 3 run lets nobody gain a level
  // What puts things right in a fight, by what the game says it's for: [label, class, items].
  const HEAL = [['HP', 'hp', ['Mushroom', 'Mid Mushroom', 'Max Mushroom', 'Yoshi Candy', 'Froggie Drink', 'Muku Cookie', 'Elixir', 'Megalixir']], ['FP', 'fp', ['Honey Syrup', 'Maple Syrup', 'Royal Syrup']],
    ['HP + FP', 'hp', ['Kerokero Cola']], ['Revive', 'revive', ['Pick Me Up']], ['Cure', 'cure', ['Able Juice', 'Freshen Up']]];
  const WHO = ['Mario', 'Toadstool', 'Bowser', 'Geno', 'Mallow'];   // the order the game stores them in
  const STATUS = ['Mute', 'Sleep', 'Poison', 'Fear', 'Berserk', 'Mushroom', 'Scarecrow', 'Invincible'];
  const ELEMENTS = ['Ice', 'Thunder', 'Fire', 'Jump'];
  // Total experience for levels 2 to 30, the same for everyone.
  const EXP = [16, 48, 84, 130, 200, 290, 402, 538, 700, 890, 1110, 1360, 1640, 1950, 2290, 2660, 3060, 3490, 3950, 4440, 4960, 5510, 6088, 6692, 7320, 7968, 8634, 9315, 9999];
  const TITLE_MUSIC = [0x1D, 0x36];     // file select and title screen: what's in memory isn't a game yet

  // What gear adds to a hit, by item: [attack, magic attack]. And the attacking specials: [number, name, FP, power, element, hits everyone].
  const FORCE = {5:[10,0],6:[20,0],7:[20,0],8:[30,0],9:[12,0],10:[30,0],11:[10,0],12:[50,0],13:[9,0],14:[40,0],15:[24,0],16:[40,0],17:[40,0],18:[50,0],19:[50,0],20:[20,0],21:[35,0],22:[50,0],23:[30,0],24:[60,0],25:[60,0],26:[45,0],27:[60,0],28:[70,0],29:[70,0],30:[40,0],31:[57,0],32:[70,0],33:[90,0],34:[90,0],43:[10,10],69:[50,50],70:[-50,-50],76:[0,5],78:[7,7],81:[30,30],90:[27,0]};
  const SPELLS = [[0, 'Jump', 3, 25, 'Jump', 0], [1, 'Fire Orb', 5, 20, 'Fire', 0], [2, 'Super Jump', 7, 45, 'Jump', 0], [3, 'Super Flame', 9, 40, 'Fire', 0], [4, 'Ultra Jump', 11, 65, 'Jump', 1], [5, 'Ultra Flame', 14, 60, 'Fire', 1], [11, 'Psych Bomb', 15, 60, '', 1], [14, 'Crusher', 12, 60, '', 0], [15, 'Bowser Crush', 16, 58, '', 1], [16, 'Geno Beam', 3, 40, '', 0], [18, 'Geno Whirl', 8, 45, '', 0], [19, 'Geno Blast', 12, 50, '', 1], [20, 'Geno Flash', 16, 60, '', 1], [21, 'Thunderbolt', 2, 15, 'Thunder', 1], [24, 'Shocker', 8, 60, 'Thunder', 0], [25, 'Snowy', 12, 40, 'Ice', 1], [26, 'Star Rain', 14, 55, '', 1]];
  const START = [0, 600, 470, 234, 30];  // the experience each of them has before joining
  // Normal XP by enemy ID, grouped by payout. All other known enemies pay zero.
  const REWARDS = new Map();
  for (const [xp, ids] of Object.entries({
    1:[1,2,6,128,143,154], 2:[15,16,18,90,176,248], 3:[8,9,27,45,49,88,158], 4:[21,25,28,40,54], 5:[7,17,43],
    6:[31,48,59,65,89,98], 8:[26,38,46,53,72,73,177], 9:[79], 10:[5,12,22,29,30,36,57,60,152,153,170,178,228],
    11:[227], 12:[10,19,37,58,86], 13:[20,92], 14:[71,77], 15:[70,80,110], 16:[13,240], 17:[4,85,104],
    18:[11,81,94,95,107], 19:[83], 20:[3,23,34,62,69,75,100,118,167,211], 22:[113,138], 23:[14,66], 24:[42,67,224],
    25:[32,64,169,194], 27:[35], 28:[68,82], 29:[120], 30:[33,41,106,112,117,123,140,150,166,190,191,198,199,207,241],
    32:[44,91,99], 35:[84,101,102,122], 36:[96], 40:[56,108,109,149,156,187,192,210,229],
    50:[50,63,87,97,151,168,193,215,219,245], 55:[52], 60:[24,76,157,205,221,222,230,246,252,253], 70:[55,114,137],
    80:[61,74,200], 90:[148,249], 100:[51,134,155,216,220,233], 120:[163,204,226,251], 140:[197], 150:[139,164],
    180:[165], 200:[223,243], 600:[255],
  })) for (const id of ids) REWARDS.set(id, Number(xp));

  // The Level 3 run (RetroAchievements subset 30062). The highest level each of them may have, in WHO's order, and nobody
  // may gain one after the second Croco fight. These six boss fights before that can't be skipped or won for nothing:
  // [what the story says once it's won, the boss, XP for each, who is along].
  const LIMIT = [3, 9, 8, 6, 4];
  const MUST = [['Mushroom Way', 27, 6, [0]], ['Chase the thief', 240, 8, [0, 4]], ['Free the castle', 224, 12, [0, 4]],
    ['Kero Sewers', 199, 15, [0, 4]], ['Button-locking boss', 230, 20, [0, 3, 4]], ['', 241, 10, [0, 3, 4]]];
  // After it a boss that pays has to end Lucky, for the chance to gamble its XP away: with the Lucky Jewel, which works
  // ten times, or a timed hit of the Lucky Hammer. This shares the ten out.
  // Also here: Calamari's tentacles, the Dodo who duels Bowser, and what Magikoopa calls up and hides behind. They pay
  // nothing or little themselves, but their boss pays.
  const JEWEL = [192, 193, 194, 215, 209, 217, 216, 249, 226, 251, 56, 33, 212, 144, 221, 222, 223, 243, 252, 253, 114, 74, 51];
  const HAMMER = [200, 202, 204, 135, 205, 219, 220, 207, 210, 211, 228, 229, 245, 52, 187, 190, 191, 233, 197, 198, 50, 76, 114];

  // The route through the Level 3 run, step by step. Its words come from a private file each device adds once, like an
  // art pack, so nothing of the guides behind it is in this public repo:
  //   { v: 1, ref: 471, route: { steps: [{ n, t, who, xp, lucky, bring, save, have, skip, do: [], fight: [] }], rules: [] } }
  // The steps are in the order to play them. n is the achievement's place in the subset, skip a step he needn't do, fight
  // what to do in the fight itself. Here is only what the game knows: the mark it leaves once a step is done, and which
  // enemy belongs to which step. Seen to flip once each, right after the fight, in the recorded playthrough.
  const PASSED = { 1: STORY['Mushroom Way'], 2: STORY['Chase the thief'], 3: STORY['Free the castle'], 4: STORY['Kero Sewers'], 5: STORY['Button-locking boss'], 7: CROCO,
    8: STORY['Moleville mines'], 11: STORY['Top of the tower'], 12: flag(0x704C, 6), 13: STORY['Sunken Ship puzzles'], 14: STORY['Sunken Ship bosses'], 15: STORY['Back in Seaside Town'],
    17: STORY['Land\'s End and Monstro Town'], 18: STORY['Bean Valley'], 20: flag(0x705F, 5), 21: STORY['Nimbus Land'], 22: STORY['Barrel Volcano'], 23: STORY['The five-colored team'],
    31: flag(0x708A, 5), 24: STORY['Bowser\'s Keep doors'], 27: STORY['The giant sword'], 28: flag(0x708F, 7), 29: STORY['The weapon world'], 30: STORY['The factory'] };
  const DOORS = [0, 1, 2, 3, 4, 5].map(b => flag(0x7080, b)), NO_MARK = [6, 19, 25, 26, 32, 33, 34];   // these he ticks himself
  const BOSS = Object.fromEntries(Object.entries({ 1: [27], 2: [240], 3: [224], 4: [199], 5: [230], 7: [241], 8: [208], 11: [192, 193], 12: [194, 215], 13: [209, 216, 217], 14: [249, 250], 15: [226], 17: [200],
    18: [202, 204], 20: [135, 205], 21: [56, 251], 22: [219, 220], 23: [207, 210, 211, 228, 229, 245], 31: [179, 195, 196, 218], 24: [33, 144, 212, 47], 25: [139], 26: [52], 27: [187, 190, 191, 233], 28: [197, 198],
    29: [221, 222, 223, 243, 252, 253], 30: [50, 51, 74, 76, 114], 32: [149, 150, 151, 152, 255], 33: [162, 234], 34: [181, 182, 236, 237, 238, 239] }).flatMap(([n, ids]) => ids.map(id => [id, Number(n)])));

  const STEPS = new Set([...Object.keys(PASSED).map(Number), ...NO_MARK, 9, 10, 16]);   // the ones this page can follow
  // The file, checked and with only what the page shows, or null. Every text is escaped where it's drawn.
  function route(file) {
    const text = (x, most = 400) => typeof x === 'string' ? x.slice(0, most) : '', lines = (xs) => Array.isArray(xs) ? xs.slice(0, 20).map(x => text(x)).filter(Boolean) : [];
    const steps = file && file.v === 1 && file.ref === 471 && file.route && Array.isArray(file.route.steps) ? file.route.steps : [];
    const good = steps.filter(x => x && STEPS.has(x.n) && text(x.t) && [x.have, x.skip].every(y => y == null || typeof y === 'boolean')).map(x => ({ n: x.n, t: text(x.t, 60), who: text(x.who, 80), xp: text(x.xp, 80), lucky: text(x.lucky, 20), bring: text(x.bring), save: text(x.save), have: !!x.have, skip: !!x.skip, do: lines(x.do), fight: lines(x.fight) }));
    return good.length && good.length === steps.length && new Set(good.map(x => x.n)).size === good.length ? { steps: good, rules: lines(file.route.rules) } : null;
  }
  // Where he is on it: { at: the step to do, done: [n], sure: those of them the save itself shows, open: the ones he has gone past without doing }, or null while
  // the story can't be read. Past is what the game's own marks say, so loading an older save takes him back.
  function along(s, steps, ticks = []) {
    if (!s.steps) return null;
    const own = [...s.steps, ...s.jewel != null ? [9] : [], ...s.power === 125 ? [10] : [], ...s.held.includes(35) ? [16] : [], ...s.held.includes(176) ? [19] : [], ...s.doors === 6 ? [25] : []];
    const last = steps.reduce((k, x, i) => s.steps.includes(x.n) ? i : k, -1);
    // A tick counts from the marked step before it on, so one from an earlier save doesn't put him ahead of this one.
    // It outlives a reset on purpose: Culex is won for the pop-up and then reset away.
    const due = (i) => steps.slice(0, i).reduce((k, x, j) => PASSED[x.n] ? j : k, -1) <= last, did = (x, i) => x.skip || own.includes(x.n) || NO_MARK.includes(x.n) && ticks.includes(x.n) && due(i);
    // The Jewel is gone once it's used up, and Boomer leaves nothing: past them is done.
    const gone = steps.filter((x, i) => i < last && !did(x, i) && (x.n === 9 || x.n === 26)).map(x => x.n), done = steps.filter((x, i) => did(x, i) || gone.includes(x.n)).map(x => x.n);
    const open = steps.filter((x, i) => i < last && !done.includes(x.n)), at = steps.find((x, i) => i > last && !done.includes(x.n));
    return { done, sure: steps.filter(x => x.skip || own.includes(x.n) || gone.includes(x.n)).map(x => x.n), open: at ? open : open.slice(1), at: at || open[0] || null };   // at the end, what he left open comes next
  }

  // The low bit can clear one frame before the bonus rises. Ignore that sample.
  // At full power the bit keeps toggling. A reload can genuinely lower the count.
  function jumpCount(m, battle, prev) {
    const pair = a => {
      const power = m.u8(a), odd = m.u8(a + 1);
      return power == null || power > 125 || odd == null || odd > 1 ? null : Math.min(250, 2 * power + odd);
    };
    const field = pair(JUMP_POWER);
    if (field == null || m.u8(MUSIC) === 255) return null;
    if (!battle) return m.u8(BATTLE) === 0 ? field : null;
    if (!prev?.battle || !m.u8(SLOTS)) return null;   // before the first round, scratch may belong to another fight
    const live = pair(BATTLE_POWER);
    return live == null || live < field || live < prev.jumpCount ? null : live;
  }

  function jumpMeter(s) {
    const n = s.jumpCount;
    if (s.half || !Number.isInteger(n) || n < 0 || n > 250 || s.maxLooks > 6) return '';
    const training = s.battle && s.foes.some(f => !f.down && f.n === 'Spikey');
    // The fight borrows the event bits, so this is the story as last read on the map.
    const passed = s.story && Object.keys(STORY).slice(3).some(k => s.story.includes(k)), shoes = training && s.party[0].gear.includes('Jump Shoes');
    const target = shoes ? 'Jump Shoes off first' : n === 250 ? 'Maxed' : passed ? `${250 - n} to max` :
      passed == null ? '' : n >= 210 ? '210 done' : `${210 - n} to 210${s.story.includes('Chase the thief') ? '' : ', before Croco'}`;
    return `<div class="lv-training${training ? ' big' : ''}${n === 250 ? ' full' : ''}${shoes ? ' bad' : ''}">
      <span>Jump <b>${n}</b>/250</span><strong>${target}</strong><span>+${n >> 1} power</span>
      ${training ? `<div class="bar"><i style="width:${n * 0.4}%"></i></div>` : ''}</div>`;
  }

  // The Level 3 run's own line: how much XP each of them has to spare, with what the bosses still to come will pay
  // already taken off, and in a fight what winning it does to that. `[text, loud]`, or null when there's nothing to say.
  function levelRun(s, members) {
    if (s.half || members.some(p => p.exp == null || !p.lv)) return ['Waiting for the party’s XP'];
    const r = s.battle ? s.reward : null, ids = r ? r.ids : [], names = (ps) => ps.map(p => p.n).join(' and ');
    if (s.battle && s.foes.length && s.foes.every(f => f.down)) return null;
    if (s.battle && !r) return null;
    if (ids.includes(255)) return ['Win, wait for the pop-up, then reset without saving'];
    if (!s.story || s.froze == null) return ['Can’t see the story yet. Check XP before you save'];
    // A boss is behind him once its own mark or a later one is set.
    const past = s.froze ? MUST.length : MUST.reduce((n, [k], i) => s.story.includes(k) ? i + 1 : n, 0);
    const now = MUST.findIndex(([, id], i) => i >= past && ids.includes(id));
    const owed = (p) => MUST.reduce((n, [, , xp, who], i) => n + (i >= past && i !== now && who.includes(p.i) ? xp : 0), 0);
    const cap = (p) => EXP[(s.froze ? Math.min(LIMIT[p.i], (s.kept || [])[p.i] || p.lv) : LIMIT[p.i]) - 1] - 1, room = (p) => cap(p) - p.exp - owed(p);
    const over = members.filter(p => p.exp > cap(p));
    if (over.length) return [`${names(over)} over the limit. Load an older save`, 1];
    if (!s.battle) {
      const short = members.filter(p => room(p) < 0);
      return short.length ? [`Too much XP for the bosses to come: ${short.map(p => `${p.n} ${-room(p)}`).join(', ')} over`, 1] : [members.map(p => [p.n, room(p)])];
    }
    if (ids.includes(208)) return ['This one pays 0 XP'];   // Punchinello: the fight ends by itself, so his bombs never pay
    if (s.froze && r.lucky) return ['Lucky is on. Offered XP: gamble it and lose. Offered coins: reset'];
    const chest = r.trapped && ids.includes(139);   // the Chester at the end of a battle door in the Keep: no way to run, and the Lure can't move him
    if (s.froze && (chest || ids.some(i => JEWEL.includes(i) || HAMMER.includes(i) || i === 47 && !ids.includes(139)))) {   // Bahamutt, but not Chester's
      const on = s.hammer && members.some(p => p.i === 0 && p.in), use = s.jewel == null ? '' : `use the Lucky Jewel (${s.jewel} left)`;
      if (on && (chest || ids.some(i => HAMMER.includes(i)))) return ['Before the last hit, land a timed Lucky Hammer hit'];
      if (use) return [`Before the last hit, ${use}`];
      return on ? ['No Lucky Jewel. Before the last hit, land a timed Lucky Hammer hit'] : ['No Lucky Jewel or Lucky Hammer: reset and come back with one', 1];
    }
    if (!r || r.pool == null) return ['Can’t read every enemy. Check XP before you save'];
    const part = (pool) => Math.ceil(pool / Math.min(3, members.length)), share = part(r.pool), gets = (p, pool = r.pool) => part(pool) * (p.gear[2] === ITEMS[80] ? 2 : 1), lose = members.filter(p => gets(p) > room(p));
    const each = `${share} XP each${members.some(p => gets(p) > share) ? ', double with the Booster' : ''}`;
    if (!share) return ['These pay 0 XP'];
    // Where he can't run, taking them away one by one pays nothing. The ones already beaten still pay.
    const stuck = lose.some(p => gets(p, r.beaten) > room(p)), lure = r.trapped && !stuck && !(s.locked & 4) && s.bag.map(x => x.n).find(n => n === ITEMS[143] || n === ITEMS[136]);
    if (lose.length) return [`${lure ? `Can’t run. Use the ${lure} until they’re gone` : r.trapped ? 'No way out: reset' : 'Run'}! ${each} puts ${names(lose)} over`, 1];
    if (now >= 0) return [`${each}, planned for. Win it`];
    const tight = members.reduce((a, b) => room(a) - gets(a) <= room(b) - gets(b) ? a : b);
    return [`${r.trapped ? 'Can’t run. ' : ''}${each}. A win leaves ${tight.n} ${room(tight) - gets(tight)} to spare`];
  }

  const BASKET = 160;                   // the Waste Basket sits in the item list like an item, but it's a button
  const item = (id) => id == null || id === 0xFF || id === BASKET ? null : ITEMS[id] || `Item ${id}`;
  // An inventory as [{n, x}]: names once each, with how many, in the order the game keeps them.
  function bag(ids) {
    const out = [];
    for (const n of ids.map(item).filter(Boolean)) { const hit = out.find(x => x.n === n); if (hit) hit.x++; else out.push({ n, x: 1 }); }
    return out;
  }

  // Is any of these marks set? null when the emulator didn't share them.
  const isSet = (m, f) => { const xs = !f ? [] : typeof f[0] === 'number' ? [f] : f, got = xs.map(([a, b, yes]) => { const v = m.bit(a, b); return v == null ? null : v === yes; }); return got.includes(true) || (got.includes(null) ? null : false); };
  // How each missable stands: got, gone, now, soon or later. null when the story flags can't be read.
  function standing(m, opened, has) {
    if (m.u8(VAR(0x7081)) == null) return null;
    return MISS.map(x => {
      // With the box marks in doubt it keeps warning, and trusts box 1's own mark only once it's too late to matter.
      if (x.box ? opened ? opened.includes(x.box) : isSet(m, x.gone) && isSet(m, BOXES[x.box - 1].slice(2)) : isSet(m, x.got)) return 'got';
      if (x.item) return has(x.item) ? 'now' : isSet(m, x.gone) ? 'gone' : isSet(m, x.soon) ? 'soon' : 'later';
      return isSet(m, x.gone) ? 'gone' : isSet(m, x.now) ? 'now' : x.soon === null || isSet(m, x.soon) ? 'soon' : 'later';
    });
  }

  // The bonus he picks at each level-up. One of the three is worth more than it usually is, and they take
  // turns: S at level 2, POW at 3, HP at 4, and round again, the same for all five. PICK holds what each is
  // worth, [usually, on its turn]: max HP to level 20, max HP after it, attack, magic attack. Defense and magic
  // defense always get 1 with theirs. Read out of the original game and checked against real level-ups.
  const PICK = [[[3, 4], [1, 2], [1, 2], [1, 3]], [[5, 9], [1, 2], [1, 3], [1, 3]], [[1, 3], [1, 3], [1, 2], [1, 3]], [[5, 6], [1, 2], [1, 3], [1, 3]], [[4, 6], [1, 2], [1, 3], [1, 2]]];
  const turn = (lv) => lv % 3;          // 0 POW, 1 HP, 2 S: the order they stand in on the game's screen
  function picks(i, lv) {
    const [hp, late, pow, s] = PICK[i], t = turn(lv), hpUp = i === 1 && lv === 21 ? 3 : (lv > 20 ? late : hp)[+(t === 1)];
    return [{ n: 'POW', gain: [['Attack', pow[+(t === 0)]], ['Defense', 1]] }, { n: 'HP', gain: [['Max HP', hpUp]] }, { n: 'S', gain: [['Mg.Attack', s[+(t === 2)]], ['Mg.Defense', 1]] }].map((x, k) => ({ ...x, best: k === t, usual: [pow[0], lv > 20 ? late[0] : hp[0], s[0]][k] }));
  }
  // `cap` is max HP as it's stored; in a battle `max` is the fight's own copy, which these screens leave behind.
  // Whose level-up screen it is: { todo: [{ i, lv, grown, done }] }, the first one being on now. When a fight is won
  // every level goes up at once, still inside the battle. Then the game takes one member and one level at a
  // time: the growth every level brings (defense and magic defense go up together), then the bonus he picks.
  // They come in the order of the game's own list; one made up to date too late has the two who fought beside Mario first,
  // from the right. A growth we didn't expect still moves up.
  // Levels won with a star come on the map, and their bonus screens (a fight without enemies) once it wears
  // off. Until then they're `owed`.
  function levelUps(party, battle, active, joined, foes, prev) {
    if (!prev) return { up: null, owed: [] };
    const was = (i) => prev.party[i], gains = party.map((p, i) => [...p.own, p.cap, p.lv].map((v, k) => v - [...was(i).own, was(i).cap, was(i).lv][k]));
    if (gains.flat().some(d => d < 0) || !battle && gains.some(g => g.slice(0, 6).some(d => d > 0))) return { up: null, owed: [] };   // another save, or an earlier state, was loaded
    const side = active.map(s => s.id), listed = joined && side.every(i => joined.slice(0, 3).includes(i));
    const order = [0, ...listed ? [] : side.reverse(), ...joined || [], 1, 2, 3, 4].filter((x, k, xs) => xs.indexOf(x) === k);
    const rise = order.flatMap(i => Array.from({ length: gains[i][6] }, (_, k) => ({ i, lv: was(i).lv + k + 1, grown: false })));
    if (battle && foes.some(f => !f.down)) return { up: null, owed: [] };   // levels don't go up while an enemy stands, and a star's screens come before the next real fight
    const owed = order.flatMap(i => [...prev.owed, ...rise].filter(x => x.i === i));
    if (!battle || !prev.battle && foes.length) return { up: null, owed };
    let todo = owed.length ? owed : prev.up ? prev.up.todo : [];
    if (!todo.length && !foes.length) todo = party.filter((p, i) => gains[i][1] > 0 && gains[i][3] > 0).map(p => ({ i: p.i, lv: p.lv, grown: false }));   // the page was opened too late to see the level come
    if (!todo.length) return { up: null, owed: [] };
    const now = todo.filter(x => !x.grown && gains[x.i][1] > 0 && gains[x.i][3] > 0), on = now.length ? now.find(x => x.i === now[now.length - 1].i) : null;
    if (on) {   // the game finishes one member before the next, so whoever else had begun is done
      const begun = [...now, ...todo.filter(x => x.grown)].map(x => x.i).filter(i => i !== on.i);
      todo = [{ ...on, grown: true }, ...todo.filter(x => x !== on && !x.grown && !begun.includes(x.i)).sort((a, b) => (b.i === on.i) - (a.i === on.i))];
    } else if (todo[0].grown && gains[todo[0].i].some(d => d > 0)) todo = todo.length > 1 ? todo.slice(1) : [{ ...todo[0], done: true }];   // the last one stays up until the game leaves the screen
    return { up: { todo }, owed: [] };
  }

  // Who had joined when the save he's playing was loaded or last written, in the party's order. It comes with the save,
  // so it's never another file's. [] in a new game nobody has saved yet, null when it can't be right.
  function savedParty(m, party) {
    const [n, ...ids] = m.list(SAVED, 6), who = ids.slice(0, n);
    if (n === 0xFF && ids.every(i => i === 0xFF)) return [];
    return n >= 1 && n <= 5 && who[0] === 0 && who.every((i, k) => i != null && i < 5 && who.indexOf(i) === k) && party.every(p => p.exp <= START[p.i] || who.includes(p.i)) ? who : null;
  }

  // The commands nobody can use right now, one bit each: Attack 1, Special 2, Item 4. The game clears it as a fight starts, and
  // Bowyer and a few others set it: he shoots the A, Y or X button. Only asked for in a fight.
  const LOCK = 0x724;
  // A fight stays in its room and the saved party in its save, so those aren't asked for until it's over.
  // The timed games (smrpg-mini.js) are looked for on the field, and while one runs only its own memory is asked for, so it's quick.
  const MINI = root.GTSmrpgMini;
  const ranges = (prev) => prev?.mini?.k === 'fall' ? MINI.FALL_RANGES : prev && prev.mini ? MINI.RANGES : [[CHAR, 0xC4], [MUSIC, 1], [BATTLE, 1], [JUMPS, THERE + (ROSE >> 3) - JUMPS + 1], [SLOTS, 0x600], [VAR(0x7020), 0xE0], [CHESTS, 24], [ORDER, 17], ...prev && prev.battle ? [[LOCK, 1], [BATTLE_POWER, 2]] : [[SAVED, 6], [EDGES, MAP + 19 - EDGES], [CART, 0x60], [FIRST, 26]]];

  // Null unless a save is really being played: before that this memory is junk or the title demo.
  function decode(m, prev) {
    // In a timed game everything else stands still, so the last look at it is kept. As one ends, the rest is asked for again.
    const mini = MINI && !(prev && prev.battle) ? MINI.read(m, prev && prev.mini) : null;
    if (prev && (mini || prev.mini && m.u8(CHAR) == null)) return { ...prev, mini, quick: !!mini };
    // Half an answer: without these the rest can't be read right. The last good look stands for a few more.
    if ([CHAR, MUSIC, BATTLE, SLOTS].some(a => m.u8(a) == null)) return prev && (prev.half || 0) < 5 ? { ...prev, half: (prev.half || 0) + 1 } : null;
    const lv = m.u8(CHAR), fp = m.u8(FP), fpMax = m.u8(FP_MAX), music = m.u8(MUSIC);
    if (lv == null || lv < 1 || lv > 30 || music == null || TITLE_MUSIC.includes(music) || fp > fpMax || fpMax > 99) return null;
    const party = WHO.map((n, i) => { const a = CHAR + i * STEP; return { n, i, lv: m.u8(a), hp: m.u16(a + 1), max: m.u16(a + 3), exp: m.u16(a + 10), own: [6, 7, 8, 9, 5].map(o => m.u8(a + o)), cap: m.u16(a + 3), gear: [12, 13, 14].map(o => item(m.u8(a + o))) }; });
    if (party[0].hp > party[0].max || party[0].max < 1 || party[0].max > 999) return null;

    const battle = m.u8(BATTLE) === 1, begun = m.u8(VAR(0x70C8));
    if (!battle && begun != null && begun > BOXES.length) return null;   // a new cartridge's saved variables, before the story sets them up
    // The three battle places ($7EFA80, FB00, FB80; enemies from FC00), filled at the first fight and kept after it: who is in the active party.
    // An enemy's elements sit at +0x4C (what it blocks) and +0x4D (what does double), seen in real damage.
    const elements = (a) => ELEMENTS.filter((_, b) => m.bit(a, 4 + b));
    const slot = (k) => { const a = SLOTS + k * SLOT, s = m.u8(a); return s == null || s & 0x80 && s !== 0xC0 ? null : { id: m.u8(a + 1), down: s === 0xC0, hp: m.u16(a + 0x11), max: m.u16(a + 0x13), st: STATUS.filter((_, b) => m.bit(a + 0x40, b)), weak: elements(a + 0x4D), blocks: elements(a + 0x4C), def: m.u8(a + 0x17), mdef: m.u8(a + 0x19), x: m.u8(a + 0x3B), y: m.u8(a + 0x3C) }; };
    // The title screen's demo fights leave their own party there, with 200 HP each: not ours.
    const slots = [1, 2, 3].map(slot).filter(s => s && s.id < 5 && s.max > 0 && s.max <= 999 && s.hp <= s.max), demo = !battle && slots.length > 0 && (slots.every(s => s.max === 200) || slots.some(s => s.max > party[s.id].cap)), ours = demo ? [] : slots;
    // Right after a save is loaded the places still hold whoever played before it, and the game's own list below is empty
    // (`young`). The saved party is right from the first second, so it stands in until the places change, in the
    // menu or a fight. Another state being loaded, or the game being saved, makes it the newest again.
    const places = slots.map(s => [s.id, s.hp, s.max]).join(), last = prev && prev.who, saved = m.u8(SAVED) == null ? last && last.saved : savedParty(m, party);
    const young = !battle && (m.u8(JOINED) === 0 || demo), told = !young || !!last && last.young && (last.told || places !== last.places) && String(last.saved) === String(saved), active = saved && !told ? [] : ours;
    // Who has joined, the active three first and the bench in the menu's order, as places in the records above. The game
    // writes it as each fight ends, so until the first one it's empty or the demo's. Two things tell: experience, which
    // moves only for people who have joined, and the places above, which the menu keeps up to date.
    const joined = Array.from({ length: Math.min(5, m.u8(JOINED) || 0) }, (_, k) => (m.u16(ORDER + 2 * k) ?? 1) / STEP), have = party.filter(p => p.i === 0 || p.exp > START[p.i] || active.some(s => s.id === p.i) || young && saved && saved.includes(p.i));
    const known = !demo && joined[0] === 0 && new Set(joined).size === joined.length && joined.every(i => have.includes(party[i])) && active.every(s => joined.includes(s.id)) ? joined : null, order = known || young && saved || [];
    if (!battle && active.length < Math.min(3, have.length) && (have.length <= 3 || order.length)) for (const p of have.length <= 3 ? have : order.slice(0, 3).map(i => party[i])) p.in = true;
    else for (const s of active) { const p = party[s.id]; p.in = true; if (battle) Object.assign(p, { hp: s.hp, max: s.max, down: s.down, st: s.st }); }
    const bench = [...order, 1, 2, 3, 4].filter((i, k, xs) => xs.indexOf(i) === k && have.includes(party[i]) && !party[i].in);
    // Down with HP left means it hasn't joined the fight yet (Yaridovich's Drill Bits): not listed. Nor are the
    // game's unnamed helpers, like the one that keeps time in the first Bowser fight. The game keeps them in an order of
    // its own, so they're put as they stand on its screen (+0x3B, +0x3C): left to right, the higher first.
    const enemies = battle ? Array.from({ length: 8 }, (_, k) => slot(4 + k)).filter(Boolean) : [];
    const there = enemies.filter(s => s.max > 0 && s.hp <= s.max && !(s.down && s.hp > 0) && FOES[s.id]).sort((a, b) => a.x - b.x || a.y - b.y);
    // What the fight pays: beaten ones count too. Not known while one of them can't be read, or one that pays waits to join.
    const sure = enemies.every(s => there.includes(s) || FOES[s.id] && !REWARDS.has(s.id)) && [4, 5, 6, 7, 8, 9, 10, 11].every(k => m.u8(SLOTS + k * SLOT) != null);
    const reward = enemies.length || !sure ? { ids: there.map(f => f.id), pool: sure ? there.reduce((sum, f) => sum + (REWARDS.get(f.id) || 0), 0) : null, beaten: there.reduce((sum, f) => sum + (f.down || !f.hp ? REWARDS.get(f.id) || 0 : 0), 0),
      trapped: (m.u8(SLOTS + 0x1E) & 3) === 3, lucky: !!m.bit(SLOTS + 0x1F, 0) } : null;
    const foes = there.map(s => ({ n: FOES[s.id], hp: s.hp, max: s.max, down: s.down || s.hp === 0, weak: s.weak, blocks: s.blocks }));

    // A fight spends FP in its own copy and writes it to the record above only as it ends, so the copy is what the game
    // shows. Until an enemy stands it still holds the last fight's number (after a Star none ever does), and once the record moves, that's the one to go by. Its own max has to agree too.
    const paid = battle && (foes.some(f => !f.down) || !!(prev && prev.battle && prev.paid && prev.saved === fp)), now = m.u8(FP_NOW), left = paid && now != null && now <= fpMax && m.u8(FP_NOW + 1) === fpMax ? now : fp;

    // How many Super Jumps this try has landed: 0 as it starts, one more with each, 255 the moment one is missed. Other
    // moves use the spot too, so it has to climb by one before it counts; between two looks it can climb by two.
    const was = prev && prev.battle ? prev : null, raw = battle ? m.u8(JUMPS) ?? (was && was.raw) : null, up1 = was && was.raw != null && raw > was.raw && raw - was.raw < 3 && raw <= 100;
    const jumps = !was || raw == null ? null : up1 && raw > 1 ? raw : raw === was.raw || (raw === 255 && was.raw <= 100) ? was.jumps : null;

    const locked = battle ? (m.u8(LOCK) ?? (prev && prev.battle && prev.locked) ?? 0) & 7 : 0;   // a lost answer: what it was
    const count = jumpCount(m, battle, prev);
    const maxLooks = count === 250 ? Math.min(7, (prev?.maxLooks || 0) + 1) : count == null ? prev?.maxLooks || 0 : 0;
    const bonus = count == null ? m.u8(JUMP_POWER) : count >> 1;
    if (battle) for (const p of party) if (p.in) p.hit = bestHit(m, p, there.filter(s => !s.down && s.hp > 0 && !s.st.includes('Invincible')), left, locked, bonus);

    const { up, owed } = levelUps(party, battle, active, known, foes, prev);
    const best = m.u8(JUMP_BEST), keys = bag(m.list(KEYS, 15)), items = bag(m.list(BAG, 29));
    // `ended` counts the looks since a miss; a paused game isn't one. `mark` is the best from before this try; the game's own record waits for the fight to end.
    // The Lucky Jewel's uses left: the game writes 10 at the first one and counts down from there.
    const used = m.u8(JEWEL_USES), jewel = items.some(x => x.n === 'Lucky Jewel') && used != null && used <= 10 ? used ? used - 1 : 10 : null;
    const ended = jumps != null && raw === 255 ? (was.ended || 0) + 1 : 0;
    const mark = jumps == null ? null : was.jumps == null ? Math.max((best ?? was.best) || 0, was.top || 0) : was.mark, top = battle ? Math.max(was && was.top || 0, jumps || 0) : 0;
    const at = den(m, prev, battle), story = tale(m, prev, battle, [...keys, ...items]);
    // The levels after the second Croco fight, the lowest seen: one gained since doesn't raise them, an older save does lower them.
    const kept = !story.froze ? null : party.map((p, i) => Math.min(p.lv, (prev && prev.kept || [])[i] ?? p.lv));
    // Everyone the game says has joined, those still at the experience they came with too.
    const crew = !demo && joined[0] === 0 && new Set(joined).size === joined.length && joined.every(i => party[i]) && have.every(p => p.exp <= START[p.i] || joined.includes(p.i)) && active.every(s => joined.includes(s.id)) ? joined : null;
    return { mini, quick: !!mini, ...story, kept, crew, hammer: m.u8(CHAR + 12) === 35, den: at, song: battle ? null : song(m, at), who: { saved, places, young, told }, battle, locked, party, bench, foes, reward, up, owed, raw, jumps, ended, mark, top, coins: m.u16(COINS), frog: m.u16(FROG), fp: left, paid, saved: fp, fpMax, power: m.u8(JUMP_POWER), jumpCount: count, maxLooks, jewel,
      best: best != null && best <= 250 ? best : null, bag: items, room: 29 - m.list(BAG, 29).filter(item).length, spare: bag(m.list(GEAR, 30)), keys,
      held: [...m.list(GEAR, 30), ...m.list(BAG, 29), ...m.list(KEYS, 15), ...WHO.flatMap((_, i) => [12, 13, 14].map(o => m.u8(CHAR + i * STEP + o)))] };
  }

  // Each member's strongest move right now: { n, on } with `on` the enemy's name or 'all', or null. A hit is attack and gear
  // less defense; a special is magic attack, gear and its power less magic defense, and double on a weakness. In a
  // recorded playthrough 32 of 53 first hits of a special were exactly that and 4 within two; boosts, like Geno's, aren't
  // counted. A well-timed plain attack does up to
  // twice as much and is free, so a special has to beat it by a quarter to be worth the FP. What's over an enemy's HP is wasted.
  function bestHit(m, p, open, fp, locked, bonus) {
    const st = p.st || [];
    if (p.down || p.hp === 0 || !open.length || st.some(x => /Sleep|Berserk|Mushroom/.test(x))) return null;
    const a = CHAR + p.i * STEP, add = (k) => [12, 13, 14].reduce((n, o) => n + (FORCE[m.u8(a + o)] || [0, 0])[k], 0), power = p.own[0] + add(0), magic = p.own[2] + add(1);
    const best = (n, all, dmg) => { const does = open.map(f => Math.min(f.hp, dmg(f))); return all && open.length > 1 ? { n, on: 'all', does: does.reduce((x, y) => x + y, 0) } : open.map((f, k) => ({ n, on: FOES[f.id], does: does[k], hp: f.hp })).sort((x, y) => y.does - x.does || x.hp - y.hp)[0]; };
    const plain = st.includes('Scarecrow') || locked & 1 ? null : best('Attack', false, f => Math.max(1, power - f.def));
    // Only ordinary Jump uses the growing power bonus.
    // Jump Shoes get past an enemy that blocks jumps, and a Scrooge Ring halves what a special costs.
    const has = (n) => p.gear.includes(n), price = (c) => has('Scrooge Ring') ? Math.ceil(c / 2) : c;
    const specials = st.includes('Mute') || locked & 2 ? [] : SPELLS.filter(([k, , cost]) => price(cost) <= fp && m.bit(a + 16 + (k >> 3), k & 7)).map(([, n, cost, pow, el, all]) => ({ cost,
      ...best(n, all, f => f.blocks.includes(el) && !(el === 'Jump' && has('Jump Shoes')) ? 0 : Math.max(1, magic + pow + (n === 'Jump' && bonus <= 125 ? bonus : 0) - f.mdef) * (f.weak.includes(el) ? 2 : 1)) })).sort((x, y) => y.does - x.does || x.cost - y.cost);
    const top = specials[0] && specials[0].does > (plain ? plain.does * 1.25 : 0) ? specials[0] : plain;
    return top && { n: top.n, on: top.on };
  }

  // Which of ROOMS he's in, or null: { k, boxes, map, lost, fresh }, `boxes` the ones that can be there and `fresh` on the first look after walking in. The
  // menu and some scenes borrow the bytes for the edges, so while they make no sense and the map is the same one,
  // the last answer stands for a couple of looks.
  function den(m, prev, battle) {
    const was = (prev && prev.den) || null; if (battle) return was && { ...was, fresh: false };
    const [l, t, r, b] = [0, 2, 4, 6].map(o => o < 4 ? m.u8(EDGES + o) : (m.u16(EDGES + o) ?? 0) - 1), map = m.list(MAP, 19).join();
    const k = ROOMS.findIndex(([, set, L, T, R, B, script, at]) => l === L && t === T && r === R && b === B && m.u8(MAP + 12) === set && (script == null || m.u16(FIRST + 0x18) === script) && (at == null || m.u8(FIRST) === at));
    if (k >= 0) return { k, boxes: ROOMS[k][0].filter(n => !CAVE[n] || isSet(m, [CAVE[n][0]])), map, lost: 0, fresh: !was || was.k !== k };
    const real = l < r && t < b && r < 64 && b < 64, blank = m.u8(MAP) == null;
    return was && was.lost < 2 && (blank || !real && map === was.map) ? { ...was, lost: was.lost + 1, fresh: false } : null;
  }

  // The song to play next, while he's in one of the two rooms: { k, bay, ready, sung } or null.
  function song(m, at) {
    const room = at ? at.k - BOX_ROOMS.length : -1, k = SONGS.findIndex(x => isSet(m, x[3]) === false);
    if (room < 0 || k < 0 || isSet(m, SONGS[0][4]) !== true) return null;   // before Frogfucius has seen him there's no music
    return { k, bay: room === 0, ready: isSet(m, SONGS[k][4]) === true, sung: isSet(m, SUNG) === true };
  }

  // What the saved variables say: the story so far and the boxes. A fight borrows that memory for its own
  // sums and puts it back before it ends, so until then this is what it was before the fight.
  function tale(m, prev, battle, has) {
    if (battle) { const { opened = null, off = 0, miss = null, boxes = null, jump30 = null, jump100 = null, tip = null, thump = null, story = null, froze = null, steps = null, doors = null, hunt = null } = prev || {}; return { opened, off, miss, boxes, jump30, jump100, tip, thump, story, froze, steps, doors, hunt }; }
    const n = m.u8(VAR(0x70C8)), chests = n != null && n <= BOXES.length ? n : null;
    // Which boxes are open. Only believed while the marks add up to the game's own count; opening one
    // changes the two a moment apart, so a short mismatch keeps the last good answer.
    const marks = BOXES.map(([, , ...f]) => isSet(m, f)), list = marks.includes(null) || chests == null ? null : marks.flatMap((x, i) => x ? [i + 1] : []);
    const agrees = !!list && list.length === chests, off = agrees ? 0 : ((prev && prev.off) || 0) + 1;
    const opened = agrees ? list : list && prev && prev.opened && off < 5 ? prev.opened : null;
    return { opened, off, hunt: agrees ? hunted(m) : opened ? prev.hunt || null : null, miss: standing(m, opened, (n) => has.some(x => x.n === n)), boxes: chests,
      jump30: m.bit(VAR(0x7092), 0), jump100: m.bit(VAR(0x7092), 2), tip: m.bit(VAR(0x7063), 0), thump: m.u8(VAR(0x70EC)),
      story: n == null ? null : Object.keys(STORY).filter(k => isSet(m, STORY[k])), froze: n == null ? null : isSet(m, CROCO),
      steps: n == null ? null : Object.keys(PASSED).map(Number).filter(k => isSet(m, PASSED[k])), doors: n == null ? null : DOORS.filter(f => isSet(m, f)).length };
  }

  // Achievements that take one kind of enemy, said when he meets it: [the enemy, what to do, the item it takes].
  // Without an item it's done out on the map, by jumping on the enemy before it starts a fight.
  const HERE = {
    'When Are You Turning Red?': ['Wiggler', 'On the map, jump on a Wiggler until it gives a Frog Coin.'],
    'Shogun Sensei': ['Shogun', 'On the map, jump on a Shogun until it gives a Frog Coin.'],
    'From One Cookie to Another': ['Mukumuku', 'Use a Yoshi Cookie on the Mukumuku to make a Muku Cookie.', 'Yoshi Cookie'],
  };

  // The hidden boxes opened since the last look: their numbers. Only when nothing else about the boxes changed and
  // he's standing in their room, so another save or state being loaded isn't taken for a find.
  function found(was, s) {
    if (!was || !s || !was.opened || !s.opened || !was.opened.every(n => s.opened.includes(n))) return [];
    const news = s.opened.filter(n => !was.opened.includes(n)), here = s.den ? ROOMS[s.den.k][0] : [];
    return news.every(n => here.includes(n)) ? news : [];
  }

  // The Flowers and Frog Coins that were left in a save near the end, from the end of the map back to the start:
  // { t: the place, marks: [[FP, Frog Coins, how the game remembers it], …], do: what to do, pics: names in the private file of pictures }.
  const stays = (n) => (m) => { const v = m.u8(VAR(0x70D7)); return v == null ? null : v >= n; };   // the suite, booked so many times
  const HUNT = [
    { t: 'Smithy’s Factory', marks: [[1, 0, chest(154)], [1, 0, chest(155)]], pics: ['factory'], do: ['In the falling Axem Reds room, drop into the pit to reach the side room with four boxes.', 'The two boxes on the left are the Flowers. The other two are mushrooms.'] },
    { t: 'Barrel Volcano', marks: [[1, 0, chest(123)], [1, 0, chest(124)]], pics: ['volcano-ledge', 'volcano-boxes'], do: ['Second room, the one with the lava pool.', 'Hop down, cross the lava, and jump up on the ledge in the lower right corner.', 'Walk off its lower right edge. It leads to a secret room with both boxes.'] },
    { t: 'Bean Valley, up the vines', marks: [[0, 1, chest(128)], [1, 0, chest(130)], [1, 0, chest(131)]], pics: ['bean-vine', 'bean-cloud', 'bean-cloud2'], do: ['On the second vine screen, climb the left vine.', 'Climb the blue vine, then the orange one above it. Stand on top of the orange vine and press B without touching the D-pad. A hidden yellow block appears.', 'Go up the red vine, jump left to the yellow block, then left again to the green vine. Climb it to the cloud.', 'Hit the left box for the Frog Coin. The box next to it has a Rare Scarf, so leave a bag slot free.', 'Then step into the upper hole. You land between two Flower boxes. The lower hole just takes you back.'] },
    { t: 'Bean Valley, five pipes', marks: [[0, 1, flag(0x708C, 2)], [0, 1, chest(97)]], pics: ['bean-coin', 'bean-spring', 'bean-box'], do: ['Go down the pipe on the right.', 'In the far corner, stand at the foot of the yellow steps and jump. An invisible Frog Coin.', 'Climb the steps, follow the top ledge to the left end, and jump on the springboard. You come up next to a box with the second one.'] },
    { t: 'Sunken Ship', marks: [[1, 0, flag(0x7058, 0)], [0, 1, chest(65)]], pics: ['ship-crates', 'ship-wall', 'ship-secret'], do: ['Flower: at the top of the long stairs with the running rats, climb the crates and hop off the back. You get it by landing there.', 'Frog Coin: past King Calamari, in the room with three Dry Bones and a wall of crates. Climb the small crate at the left end and press Up into the gap. The box is in the room behind.'] },
    { t: 'Marrymore hotel', marks: [[1, 0, stays(1)], [3, 0, stays(3)], [5, 0, flag(0x7063, 0)]], pics: [], do: ['Empty some bag slots first: these prizes are items you use from the menu.', 'Book the suite at the desk three times, 200 coins each. The 1st gives a Flower Tab (+1), the 3rd a Flower Jar (+3). The 5th, 10th and 15th pay 1, 2 and 3 Frog Coins.', 'Then sleep in the suite until the bill is more than you have. You work it off as a bellhop. The right guest has about a 1 in 5 chance of tipping a Flower Box (+5), which is also Always Tip the Bellhops.'] },
    { t: 'Booster Tower, 7th floor', marks: [[0, 1, flag(0x708C, 1)]], pics: ['booster'], do: ['The floor with the parachuting Spookums. Stand on the low block in the right corner, under the ledge by the door, and jump.'] },
    { t: 'Booster Pass', marks: [[0, 1, flag(0x708C, 7)]], pics: ['pass-bush'], do: ['Right by the entrance. Press A at the right-hand bush, facing it.'] },
    { t: 'Moleville Mines', marks: [[0, 1, flag(0x7057, 6)]], pics: ['mines-track', 'mines-coin'], do: ['In the long room with the track, walk along the rails to the right end.', 'A Shy Guy in a cart shoves you back a room. The Frog Coin is on the floor in front of you.'] },
    { t: 'Mushroom Kingdom, outside', marks: [[0, 1, flag(0x705D, 3)]], pics: ['toad'], do: ['Talk to the Toad whose wallet you returned, by the red-roofed houses.'] },
    { t: 'Midas River', marks: [[0, 1, flag(0x7079, 6)], [0, 1, flag(0x7079, 7)], [0, 1, flag(0x7078, 6)]], pics: ['midas'], do: ['Two loose ones: 22 and 31 on the river’s map here.', 'The third is in the cave between them: steer into the hole on the left, just above coin 24. You come back out in the same place.', 'For a 100-coin run, skip the cave.'] },
    { t: 'Kero Sewers, the box that bites', marks: [[3, 0, chest(14)]], pics: [], do: ['The ? box that turns into Pandorite. Beat it for a Flower Jar.', 'It only counts once you use it: open the menu, choose Item, use the Flower Jar.'] },
    { t: 'Kero Sewers', marks: [[1, 0, chest(13)]], pics: ['kero'], do: ['In the room with four rats, take the pipe on the right.', 'Walk up and left to the stairs. The box hangs over them.'] },
    { t: 'Rose Way', marks: [[1, 0, gone(ROSE)]], pics: ['rose-start', 'rose-end'], do: ['Walk in from the Mushroom Kingdom side of the map. From Rose Town the blocks are parked in the wrong places.', 'Ride block 1 to the first mushroom and hop on block 2 behind you.', 'Stay on until its second stop, then hop on block 3, to the right.', 'Stay on through one stop. At the next one, the Flower is beside you. Jump only when a block is yellow.'] },
  ];
  // What's had at each stop, as [[yes or no, …], …], or null while any of it can't be read.
  const hunted = (m) => { const got = HUNT.map(h => h.marks.map(([, , f]) => typeof f === 'function' ? f(m) : isSet(m, f))); return got.flat().includes(null) ? null : got; };
  const FLOWERS = { 'Flower Tab': 1, 'Flower Jar': 3, 'Flower Box': 5 };   // what using one adds to the most FP
  const some = (fp, coins) => [fp ? `<span class="fp">+${fp} FP</span>` : '', coins ? `<span class="fc">+${coins} Frog Coin${coins > 1 ? 's' : ''}</span>` : ''].join('');

  function huntPage(s, { esc, pics }) {
    const stops = HUNT.map((h, i) => { const got = s.hunt ? s.hunt[i] : h.marks.map(() => false), open = h.marks.filter((_, k) => !got[k]), sum = (k) => open.reduce((n, x) => n + x[k], 0); return { ...h, i, fp: sum(0), coins: sum(1), some: open.length && open.length < h.marks.length }; });
    const open = stops.filter(h => h.fp || h.coins), had = stops.filter(h => !open.includes(h)), sum = (k) => open.reduce((n, h) => n + h[k], 0), fp = sum('fp'), coins = sum('coins');
    const bag = s.fpMax < 99 ? s.bag.filter(x => FLOWERS[x.n]) : [], held = Math.min(99 - s.fpMax, bag.reduce((n, x) => n + FLOWERS[x.n] * (x.x || 1), 0)), spare = s.fpMax + held + fp - 99, known = !!s.hunt, short = known ? 100 - s.frog - coins : 0;   // not known: no telling how many are still to come
    const note = !known ? 'Can’t read which ones you have right now, so this is all of them.' : [
      fp && s.fpMax + held < 99 ? `${fp} FP left here${spare > 0 ? `, ${spare} more than you need` : spare < 0 ? `, ${-spare} short of 99` : ', just enough'}.` : '',
      s.frog < 100 ? coins ? `${coins} Frog Coin${coins > 1 ? 's' : ''} left here, which makes ${Math.min(100, s.frog + coins)}.` : 'No Frog Coins left here.' : ''].filter(Boolean).join(' ');
    const pic = (h, k) => pics && pics[k] ? `<img data-pic="${k}" alt="${esc(h.t)}: the marked spot" width="${pics[k][0]}" height="${pics[k][1]}">` : '';
    return `<div class="lv-head"><button type="button" class="ib" data-live="hunt">← Back</button><p>Max FP <b>${s.fpMax}</b>/99, Frog Coins <b>${s.frog}</b>/100</p></div>
      ${bag.length ? `<p class="lv-use"><b>Use the ${bag.map(x => esc(x.n)).join(' and the ')} in your bag.</b> It counts once it’s used: +${held} FP.</p>` : ''}<p class="lv-note">${note}</p>
      ${open.map(h => `<details class="lv-stop s${h.i}"><summary><b>${esc(h.t)}</b><span class="lv-gain">${some(h.fp, h.coins)}</span></summary>${h.some ? '<p class="lv-note">You have part of this one.</p>' : ''}<ol class="lv-do">${h.do.map(d => `<li>${esc(d)}</li>`).join('')}</ol>${h.pics.map(k => pic(h, k)).join('')}</details>`).join('')}
      ${had.length ? `<details class="lv-had"><summary>Done (${had.length})</summary>${had.map(h => `<p class="lv-box had">${esc(h.t)}</p>`).join('')}</details>` : ''}
      ${short > 0 ? `<h3 class="lv-area">The last ${short} Frog Coins</h3><ul class="lv-do"><li>Spend none: the achievement needs 100 at once.</li><li>Climb the Land’s End cliff in under 11 seconds. It pays 5 each time, as often as you like: ${short > 5 ? `${Math.ceil(short / 5)} climbs` : 'one climb'} would do it.</li><li>A 100-coin Midas River run pays 5 too.</li></ul>` : ''}
      ${s.fpMax + held < 99 ? '<h3 class="lv-area">Spare Flowers</h3><ul class="lv-do"><li>Bowser’s Keep: two of the action rooms hold a Flower each. The six doors are shuffled each time you enter from the map.</li><li>Seaside Town: give Mushrooms to the Mushroom Boy. About 1 in 25 gives a Flower Tab.</li></ul>' : ''}
      <p class="lv-note">It ticks itself from the save. These are the ones that were left near the end of a first playthrough, not every one in the game.</p>
      <button type="button" class="ib lv-wide" data-live="picsfile">${pics ? 'Change the pictures' : 'Add the pictures of the spots'}</button>`;
  }

  // The achievements the game keeps a number for, by their exact name on the site.
  const GOALS = [
    { a: 'Hidden Treasure Hunter', n: 'Hidden boxes', of: BOXES.length, get: (s) => s.boxes, open: 'boxes' },
    { a: 'Where\'s My Super Suit', n: 'Super Jumps', of: 100, get: (s) => Math.max(s.best || 0, s.jumps || 0, s.jump100 ? 100 : s.jump30 ? 30 : 0) || s.best },
    { a: 'Flower Power Wizard', n: 'Max FP', of: 99, get: (s) => s.fpMax, open: 'hunt' },
    { a: 'Frog Coin Collector', n: 'Frog Coins', of: 100, get: (s) => s.frog, open: 'hunt' },
  ];
  // Still wanted ones first, nearest to done first. `left` is null when the list isn't known.
  function goals(state, left) {
    const names = left && new Set(left.map(a => a.n));
    return GOALS.map(g => ({ ...g, at: g.get(state) })).filter(g => g.at != null)
      .map(g => ({ ...g, at: Math.min(g.at, g.of), earned: names ? !names.has(g.a) : false }))
      .sort((a, b) => a.earned - b.earned || b.at / b.of - a.at / a.of);
  }

  // The missables he still needs, most urgent first: { a, t: what to call it, level: now|soon, before, how, maybe }.
  // `left` null (list unknown) warns about all of them.
  // `extra` adds the ones he wants to be told about even once they're earned.
  function missables(s, left, extra) {
    const wants = (n) => !left || left.some(a => a.n === n) || !!extra && MISS.some(x => x.a === n && x.always);
    if (!s || !s.miss) return s && s.battle ? MISS.filter(x => here(s, x) && wants(x.a)).map(x => ({ ...x, level: 'now' })) : [];   // opened mid-fight: the enemy says enough
    return MISS.map((x, i) => ({ ...x, level: here(s, x) && /soon|later/.test(s.miss[i]) ? 'now' : s.miss[i] })).filter(x => x.level !== 'got' && wants(x.a));
  }
  const here = (s, x) => !!x.fight && s.battle && s.foes.some(f => f.n === x.fight && !f.down);
  const had = (x, left) => !!left && !left.some(a => a.n === x.a);   // earned already: after the ones he still needs
  const warn = (s, left) => s && s.mini ? [] : missables(s, left, true).filter(x => x.level === 'now' || x.level === 'soon').sort((a, b) => had(a, left) - had(b, left) || (a.level === 'soon') - (b.level === 'soon'))
    .map(x => ({ a: x.a, t: x.t || x.a, level: x.level, before: here(s, x) ? 'In this fight' : x.level === 'now' ? x.last : x.next, how: (here(s, x) && x.there || x.how) + (x.not && (!left || left.some(a => a.n === x.not)) ? ` One save gets this or ${x.not}, not both.` : ''), maybe: !!x.maybe, fight: here(s, x), ways: x.ways || null }));

  // The guide's steps the game itself says are done.
  const done = (s) => s && s.story || [];

  // One step of the Level 3 route, or the list of them, over the whole tab.
  function routePage(s, { esc, steps, rules, ticks, step }) {
    const w = along(s, steps, ticks), i = Math.max(0, steps.findIndex(x => x.n === step)), x = steps[i], done = w ? w.done : steps.filter(y => y.skip || ticks.includes(y.n)).map(y => y.n), own = NO_MARK.includes(x.n) && !(w ? w.sure : []).includes(x.n) && !x.skip, did = done.includes(x.n);
    const to = (y, label, cls = '') => y ? `<button type="button" class="ib ${cls}" data-live="route" data-n="${y.n}">${label}</button>` : '<span></span>';
    const facts = [['Party', x.who], ['Bring', x.bring], ['Save', x.save], ['XP after', x.xp], ['Lucky', x.lucky]].filter(([, v]) => v);
    return `<div class="lv-head"><button type="button" class="ib" data-live="route" data-n="0">← Back</button><p>${w && w.at === x ? 'You’re here. ' : ''}<b>${done.length}</b> of ${steps.length} done</p></div>
      <h2 class="lv-step-t"><b>${x.n}</b> ${esc(x.t)}${did ? ' <i>✓</i>' : ''}</h2>${x.have ? `<p class="lv-note">You have this achievement already.${x.skip ? ' Skip it.' : ' The run still needs it.'}</p>` : ''}
      ${x.n === 25 && s.doors ? `<p class="lv-note"><b>${s.doors}</b> of 6 door chests opened in this save.</p>` : ''}
      <ul class="lv-do">${x.do.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
      ${facts.length ? `<dl class="lv-way">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      ${own ? `<button type="button" class="ib lv-wide" data-live="routetick" data-n="${x.n}" aria-pressed="${ticks.includes(x.n)}">${ticks.includes(x.n) ? 'Not done after all' : 'Done, pop-up seen'}</button>` : ''}
      <div class="lv-turn">${to(steps[i - 1], '‹ Before')}${to(steps[i + 1], 'After ›')}</div>
      <details class="lv-had"><summary>All ${steps.length} steps</summary>${steps.map(y => to(y, `<b>${y.n}</b> ${esc(y.t)}${done.includes(y.n) ? ' <i>✓</i>' : ''}`, 'lv-row')).join('')}</details>
      ${rules.length ? `<details class="lv-small"><summary>Rules for the whole run</summary><ul class="lv-do">${rules.map(d => `<li>${esc(d)}</li>`).join('')}</ul></details>` : ''}
      <button type="button" class="ib lv-wide lv-tog" data-live="routefile">Change the route file</button>`;
  }

  // opts: { esc, left, foes: show enemies, boxes: show the box list, ticked: [box numbers], next: the guide's next story step,
  //   boxes can be 'hunt' for the Flowers and Frog Coins instead, pics: { name: [width, height] } of his own pictures of the spots,
  //   l3: the Level 3 run is on, route: its checked file, step: the step he opened, ticks: the steps he ticked }
  function view(s, { esc, left = null, foes = false, boxes = false, ticked = [], next = '', coach = null, l3 = false, route: plan = null, step = 0, ticks = [], pics = null }) {
    if (s.mini && (!boxes || s.mini.river)) return MINI.view(s.mini);
    if (boxes === 'hunt') return huntPage(s, { esc, pics });
    if (l3 && plan && step && !boxes) return routePage(s, { esc, ...plan, ticks, step });
    const bar = (at, of, cls = '') => `<div class="bar ${cls}"><i style="width:${of ? Math.max(0, Math.min(100, at / of * 100)) : 0}%"></i></div>`;
    // Experience: a thin line for how far along this level is, and what's still to go in words. In a fight only the line, to keep it calm.
    const xp = (p) => { const to = EXP[p.lv - 1], from = EXP[p.lv - 2] || 0; return to && p.exp != null ? { left: Math.max(0, to - p.exp), at: p.exp - from, of: to - from } : null; };
    // With different enemies about, a move needs its target's name, and the level makes room for it.
    const kinds = new Set(s.foes.filter(f => !f.down).map(f => f.n)).size, named = foes && kinds > 1 && s.party.some(p => p.in && p.hit && p.hit.on !== 'all');
    const who = (p) => { const x = xp(p); return `<div class="lv-p who${p.down || p.hp === 0 ? ' down' : ''}"><i class="px px${p.i}${s.battle && p.st ? p.st.map(x => ' st-' + x.toLowerCase()).join('') : ''}"></i><p><b>${esc(p.n)}</b> <span${named && p.in ? ' class="lv-room"' : ''}>Lv ${p.lv}</span>${x && !s.battle ? `<span class="lv-xp">${x.left} XP to go</span>` : ''}${foes && p.hit ? `<span class="lv-hit"><b>${p.hit.n}</b>${kinds > 1 || p.hit.on === 'all' ? ` on ${esc(p.hit.on)}` : ''}</span>` : ''}${p.st && p.st.length ? `<span class="lv-st">${p.st.map(esc).join(', ')}</span>` : ''}<em>${p.hp}/${p.max}</em></p>${bar(p.hp, p.max, p.hp * 4 <= p.max ? 'low' : '')}${
      !s.battle && p.gear.some(Boolean) ? `<p class="lv-gear">${p.gear.filter(Boolean).map(esc).join(' · ')}</p>` : ''}${x ? bar(x.at, x.of, 'xp') : ''}</div>`; };
    const inParty = s.party.filter(p => p.in), show = inParty.length ? inParty : s.party.slice(0, 1), rest = s.bench.map(i => s.party[i]).filter(p => !show.includes(p));
    const purse = `<p class="lv-purse"><span class="fp"><i class="px px7"></i>FP <b>${s.fp}/${s.fpMax}</b></span>${s.battle ? '' : `<span><i class="px px5"></i><u>Coins</u> <b>${s.coins}</b></span><span><i class="px px6"></i><u>Frog Coins</u> <b>${s.frog}</b></span>`}</p>`;
    // FP as a ring, a full circle being the most he has now. The look shows it on the Thor's screen only, and the purse's FP everywhere else.
    const share = s.fpMax ? Math.max(0, Math.min(100, s.fp / s.fpMax * 100)) : 0;
    const dial = `<div class="lv-fp${share <= 25 ? ' low' : ''}" role="img" aria-label="Flower Points: ${s.fp} of ${s.fpMax}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="rim" cx="50" cy="50" r="48"/><circle class="track" cx="50" cy="50" r="40"/><circle class="arc" cx="50" cy="50" r="40" pathLength="100" stroke-dasharray="${+share.toFixed(2)} 100" transform="rotate(-90 50 50)"/></svg><i class="px px7"></i><b>${s.fp}</b><span>/${s.fpMax}</span></div>`;
    const run = l3 && levelRun(s, s.crew ? s.crew.map(i => s.party[i]) : [...show, ...rest]), meter = l3 ? jumpMeter(s) : '';
    const level = run || meter ? `<div class="lv-l3${run && run[1] ? ' loud' : ''}">${run ? `<p><b>Level 3</b>${typeof run[0] === 'string' ? `<span>${esc(run[0])}</span>` : `<span>XP to spare</span>${run[0].map(([n, x]) => `<span>${esc(n)} <em>${x}</em></span>`).join('')}`}</p>` : ''}${meter}</div>` : '';
    // The route's step: on the map the one to do next, in a boss fight what to do in it.
    const steps = l3 && plan ? plan.steps : [], ids = s.battle && s.reward ? s.reward.ids : [], duel = steps.find(x => x.n === (ids.includes(139) ? 25 : ids.map(id => BOSS[id]).find(Boolean))), way3 = steps.length && !s.battle ? along(s, steps, ticks) : null;
    const tell = duel && duel.fight.length ? `<div class="lv-plan"><p><b>${duel.n}</b> ${esc(duel.t)}${duel.lucky ? `<em>${esc(duel.lucky)}</em>` : ''}</p><ul>${duel.fight.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : '';
    const here3 = !steps.length || s.battle ? '' : `<button type="button" class="lv-step" data-live="route" data-n="${way3 && way3.at ? way3.at.n : steps[0].n}">${!way3 ? '<p>The route ›</p>' : way3.at ? `<p><b>${way3.at.n}</b> ${esc(way3.at.t)} ›${way3.at.lucky ? `<em>${esc(way3.at.lucky)}</em>` : way3.at.n === 25 && s.doors ? `<em>${s.doors} of 6</em>` : ''}</p>${way3.at.save ? `<span>Save: ${esc(way3.at.save)}</span>` : ''}` : '<p>Every step is done ›</p>'}${way3 && way3.open.length ? `<span class="open">Still open: ${way3.open.map(x => `${x.n} ${esc(x.t)}`).join(', ')}</span>` : ''}</button>`;
    const team = `${s.battle ? level : ''}<div class="lv-team n${show.length}${s.battle ? ' fight' : ''}"><div><div class="lv-party">${show.map(who).join('')}</div>${purse}</div>${dial}</div>${s.battle ? tell : here3 + level}`;
    // The boxes still shut in the room he's in.
    const near = (s.den && !s.battle ? s.den.boxes : []).filter(n => !(s.opened || ticked).includes(n) && !(n === 1 && (!s.miss || s.miss[0] === 'gone')));   // box 1 only while the story says it's still there
    if (boxes) {
      const back = '<button type="button" class="ib" data-live="boxes">← Back</button>', gone = s.miss && s.miss[0] === 'gone', early = (i) => (near.includes(i + 1) ? ' <b class="lv-near">In this room</b>' : '') + (i === 0 && !(s.opened || ticked).includes(1) ? ` <b class="miss">${gone ? 'Gone in this save' : 'Only before the throne room'}</b>` : '');
      const rows = (keep, line) => { let area = ''; return BOXES.map(([a, where], i) => { if (!keep(i + 1)) return ''; const h = a === area ? '' : `<h3 class="lv-area">${esc(a)}</h3>`; area = a; return h + line(where, i); }).join(''); };
      if (s.opened) return `<div class="lv-head">${back}<p><b>${BOXES.length - s.opened.length}</b> left, <b>${s.opened.length}</b> opened. It ticks itself.</p></div>
        ${rows(n => !s.opened.includes(n), (w, i) => `<p class="lv-box">${esc(w)}${early(i)}</p>`)}
        ${s.opened.length ? `<details class="lv-had"><summary>Opened (${s.opened.length})</summary>${rows(n => s.opened.includes(n), (w) => `<p class="lv-box had">${esc(w)}</p>`)}</details>` : ''}`;
      return `<div class="lv-head">${back}<p>The game counts <b>${s.boxes == null ? '?' : s.boxes}</b> of ${BOXES.length}. You’ve ticked <b>${ticked.length}</b>.</p></div>
        <p class="lv-note">The game’s marks for each box don’t add up to its count here, so tick them as you go. Ticks stay on this device.</p>
        ${rows(() => true, (w, i) => `<label class="lv-box"><input type="checkbox" data-box="${i + 1}"${ticked.includes(i + 1) ? ' checked' : ''}><span>${esc(w)}${early(i)}</span></label>`)}`;
    }
    // Level-up: the three picks as they stand on the game's screen, the one on its turn picked out.
    if (s.up) {
      const [now, ...then] = s.up.todo, p = s.party[now.i], P = picks(now.i, now.lv);
      // His stats stand under the pick that raises them, each with what it would gain: he may not want the boosted one.
      // g0, g1 and g2 are the colors of POW, HP and S, the same wherever they show; the boosted one is told by its size.
      const own = { 'Max HP': p.cap, Attack: p.own[0], Defense: p.own[1], 'Mg.Attack': p.own[2], 'Mg.Defense': p.own[3] };
      return `<div class="lv-up"><div class="lv-rise"><i class="px px${now.i}"></i><p><b>${esc(p.n)}</b><span>reaches level <b>${now.lv}</b></span></p><i class="logo"></i></div>
        <div class="lv-picks">${P.map((x, k) => `<div class="g${k}${x.best ? ` best${now.grown ? '' : ' new'}` : ''}"><i class="u${k}">${x.n}</i><p>${x.gain.map(([n, v]) => `<span>${n} <b>+${v}</b></span>`).join('')}</p>${x.best ? `<em>Boosted from +${x.usual}</em>` : ''}</div>`).join('')}</div>
        <dl class="lv-own">${P.map((x, k) => x.gain.map(([n, v]) => `<div class="g${k}${x.best && !now.done ? ' on' : ''}"><dt>${n}</dt><dd>${own[n]}${now.done ? '' : `<b>+${v}</b>`}</dd></div>`).join('')).join('')}</dl>
        ${then.length ? `<p class="lv-then">Then ${then.map(x => `<span>${esc(s.party[x.i].n)} Lv ${x.lv} <b class="g${turn(x.lv)}">${picks(x.i, x.lv)[turn(x.lv)].n}</b></span>`).join('')}</p>` : ''}</div>`;
    }
    const wants = (n) => !left || left.some(a => a.n === n);
    const tags = (xs) => xs.map(x => `<b class="${x.toLowerCase()}">${x}</b>`).join(' ');
    const elems = (f) => [f.weak.length ? `weak to ${tags(f.weak)}` : 'no weakness', f.blocks.length ? `blocks ${f.blocks.join(', ')}` : ''].filter(Boolean).join(' · ');
    // While a Super Jump chain runs, the count is all there is: big enough to catch from the corner of his eye. The press
    // window gets shorter up to jump 14 and then stays at 3 frames, measured in the game. After a miss it stays a few
    // seconds, with what the coach saw: a helper on the Thor that times his presses (GTLive.coach), there only when it runs.
    const c = s.jumps && s.ended ? coach : null, call = c && { early: 'Too early', late: 'Too late', twice: 'Pressed twice', none: 'No press' }[c.v], by = c && c.f ? ` by ${c.f} frame${c.f > 1 ? 's' : ''}` : '';
    if (s.battle && s.jumps && s.ended < 12) {
      const n = Math.min(100, Math.max(s.jumps, c && c.n || 0)), mark = s.mark || 0, tight = n >= 14, next = [30, mark + 1, 100].filter(x => x > n && x <= 100).sort((a, b) => a - b)[0];
      const say = n >= 100 ? 'All 100!' : next === 100 ? `${100 - n} to go` : next === 30 ? `${30 - n} to 30` : `${next - n} to a new best`, over = s.ended && n < 100;
      const tip = !call ? '' : c.v === 'early' ? (c.lean > 10 ? 'Your good ones run early too. Let the whole beat come later.' : 'Wait a hair longer.') : c.v === 'late' ? (c.lean < -10 ? 'Your good ones run late too. Press before you see him land.' : 'Press a hair sooner, before you see him land.') : c.v === 'twice' ? 'Two quick presses cancel out. One per jump.' : 'Keep the beat going.';
      return `<div class="lv-chain${tight ? ' tight' : ''}${over ? ' over' : ''}"><b>${n}</b>${call && over ? `<strong>${call}<small>${by}</small></strong>` : ''}
        <div class="lv-track"><i style="width:${n}%"></i>${[14, 30, 100].map(x => `<span${n >= x ? ' class="on"' : ''} style="left:${x}%">${x}</span>`).join('')}${mark > 1 && mark < 100 ? `<u style="left:${Math.max(4, Math.min(94, mark))}%">best ${mark}</u>` : ''}</div>
        <p><span>${over ? tip || 'Missed' : tight ? 'Tightest now, same beat to 100' : 'Tighter each jump until 14'}</span><em>${mark && n > mark && n < 100 ? 'New best! ' : ''}${over && mark && n > mark ? '' : say}</em></p></div>`;
    }
    if (s.battle) {
      // Enemies that are the same in every way share a row, with a bar for each.
      const packs = []; for (const f of s.foes) { const k = [f.n, f.max, f.weak, f.blocks].join('|'), p = packs.find(x => x.k === k); if (p) p.all.push(f); else packs.push({ k, f, all: [f] }); }
      const foe = ({ f, all }) => { const over = all.every(x => x.down), many = all.length > 1;
        return `<div class="lv-p foe${over ? ' down' : ''}"><p><b>${esc(f.n)}</b>${many ? `<b class="lv-x">×${all.length}</b>` : ''}${over ? '' : `<span class="lv-weak">${elems(f)}</span>`}<em>${many ? `${f.max}<small>each</small>` : `${f.hp}/${f.max}`}</em></p>${
          many ? `<div class="lv-pack">${all.map(x => `<span${x.down ? ' class="out"' : ''}>${bar(x.hp, x.max, 'foe')}<em>${x.hp}</em></span>`).join('')}</div>` : bar(f.hp, f.max, 'foe')}</div>`; };
      const heal = HEAL.map(([k, c, names]) => [k, c, s.bag.filter(x => names.includes(x.n))]).filter(([, , xs]) => xs.length);
      // A cookie needs its Mukumuku standing. Without the item it's no use now, but he knows to bring one.
      const goal = Object.keys(HERE).filter(a => wants(a) && s.foes.some(f => f.n === HERE[a][0] && !(HERE[a][2] && f.down))).map(a => { const [, what, takes] = HERE[a], it = takes && s.bag.find(x => x.n === takes);
        const row = `<dt>${it ? 'Goal here!' : 'Goal'}</dt><dd>${esc(what)}${it ? ` You have ${it.x || 1}.` : takes ? ' None in your bag.' : ''}</dd>`;
        return it ? `<div class="here">${row}</div>` : row; }).join('');
      return `${s.jumps ? `<div class="lv-jumps"><b>${s.jumps}</b><span>Super Jumps this try${s.best ? `, best ${Math.max(s.best, s.top || 0)}` : ''}${call ? `. ${call}${by}` : ''}</span></div>` : ''}
      ${team}
      ${goal ? `<dl class="lv-way">${goal}</dl>` : ''}
      ${foes ? `<div class="lv-foes${packs.length < 4 ? ' few' : ''}">${packs.map(foe).join('')}</div>` : ''}
      <p class="lv-heal${s.locked & 4 ? ' off' : ''}">${heal.length ? heal.map(([k, c, xs]) => `<span><b class="${c}">${k}</b>${xs.map(x => `<span>${esc(x.n)}${x.x > 1 ? ` <b>×${x.x}</b>` : ''}</span>`).join('')}</span>`).join('') : 'No healing items in the bag.'}</p>
      ${s.foes.length ? `<button type="button" class="ib lv-wide lv-tog" data-live="foes" aria-pressed="${foes}">${foes ? 'Hide' : 'Show'} enemy HP and weaknesses</button>${foes ? '' : '<p class="lv-note">Off to start with: the game hides them, and RetroAchievements has no written rule either way.</p>'}` : ''}
      ${foes && s.foes.length || tell ? '' : `<div class="lv-cast">${show.map(p => `<i class="c${p.i}"></i>`).join('')}</div>`}`;
    }
    const G = goals(s, left), open = G.filter(g => !g.earned);
    // The achievement's own picture, linked from RetroAchievements like every badge on the page.
    const art = (g) => { const a = (left || []).find(x => x.n === g.a); return a && a.b ? `<img class="bdg" src="https://media.retroachievements.org/Badge/${esc(a.b)}.png" alt="" width="40" height="40" decoding="async" onerror="this.remove()">` : ''; };
    const goal = (g) => { const [tag, end, more] = g.open ? [`button type="button" data-live="${g.open}"`, 'button', ' ›'] : ['div', 'div', ''];
      return `<${tag} class="lv-g">${art(g)}<p>${esc(g.n)}${more}<em><b>${g.at}</b>/${g.of}</em></p>${bar(g.at, g.of)}</${end}>`; };
    const tips = [];
    if (wants('Goomba Thumper') && s.thump != null && s.thump >= 20 && s.thump < 100) tips.push(`Goomba Thumping: prize target ${s.thump}, 35 earns the achievement.`);
    if (wants('Always Tip the Bellhops') && s.tip === false) tips.push('Bellhop tip: not earned yet in this save.');
    const M = missables(s, left), gone = M.filter(x => x.level === 'gone'), later = M.filter(x => x.level === 'later');
    // The two that end only by selling something: said out loud while he has it, with the rest of the small print until then.
    const hold = Object.keys(NO_END).filter(wants).map(a => ({ a, on: NO_END[a][0].some(id => s.held.includes(id)), t: `<p class="lv-note"><b>${esc(a)}</b> has no deadline. Just never sell or throw away ${esc(NO_END[a][1])}: you only get one of each.</p>` }));
    const small = (gone.length ? `<p class="lv-note"><b>Too late in this save:</b> ${gone.map(x => esc(x.a) + (x.maybe ? ' (probably)' : '')).join(', ')}. ${gone.length > 1 ? 'They need' : 'It needs'} a new game, or an earlier save.</p>` : '')
      + (later.length ? `<p class="lv-note"><b>Missable later:</b> ${later.map(x => esc(x.a)).join(', ')}. You’ll get a warning first.</p>` : '') + (left ? hold.filter(x => !x.on) : []).map(x => x.t).join('');
    const missed = (!s.miss ? '<p class="lv-note">Can’t read how far the story is, so there are no missable warnings right now.</p>' : '') + hold.filter(x => x.on).map(x => x.t).join('')
      + (small ? `<details class="lv-small"><summary>Missables: ${[later.length ? `${later.length} still ahead` : '', gone.length ? `${gone.length} too late` : ''].filter(Boolean).join(', ') || 'what to keep'}</summary>${small}</details>` : '');
    // Where to go: the guide's next step, which the story moves on by itself, and the first box still shut.
    const shut = s.opened && wants('Hidden Treasure Hunter') ? BOXES.findIndex((_, i) => !s.opened.includes(i + 1) && !(i === 0 && s.miss && s.miss[0] === 'gone')) : -1;
    // In a room with one, that line comes first, lights up, and says where it is instead.
    const lit = `here${s.den && s.den.fresh ? ' new' : ''}`;
    const line = near.length ? near.length > 1 ? [`${near.length} boxes here!`, BOXES[near[0] - 1][1].replace(': one of two', ''), lit] : ['Box here!', CAVE[near[0]] ? CAVE[near[0]][1] : BOXES[near[0] - 1][1], lit] : shut >= 0 ? ['Box', BOXES[shut].slice(0, 2).join(': ')] : null;
    const ahead = [near.length ? line : null, next && !here3 ? ['Next', next] : null, near.length ? null : line].filter(Boolean);
    // At the pond the next song: its notes where he plays it, a line anywhere else or while it can't be played.
    const tune = s.song && SONGS[s.song.k], play = tune && s.song.bay && s.song.ready && !s.song.sung;
    if (tune && !play) ahead.unshift(['Song', !s.song.ready ? tune[5] : s.song.bay ? `Step out and back in for ${tune[0]}` : `Toadofsky is ready for ${tune[0]}`]);
    const staff = play ? `<div class="lv-song"><p><b>${esc(tune[0])}</b><span>wins the ${tune[2]}</span></p><ol>${tune[1].map(n => `<li style="--n:${n}"><span>${NOTES[n]}</span></li>`).join('')}</ol></div>` : '';
    const way = ahead.length ? `<dl class="lv-way">${ahead.map(([k, t, on]) => on ? `<div class="${on}"><dt>${k}</dt><dd>${esc(t)}</dd></div>` : `<dt>${k}</dt><dd>${esc(t)}</dd>`).join('')}</dl>` : '';
    const list = (name, xs, extra = '') => xs.length ? `<h3 class="lv-area">${name}${extra}</h3><p class="lv-items">${xs.map(x => `<span>${esc(x.n)}${x.x > 1 ? ` <b>×${x.x}</b>` : ''}</span>`).join('')}</p>` : '';
    // Each member's own numbers, the upper ones on the game's Status page, and what's next: the experience still to go and the pick to take.
    const stats = `<table class="lv-stats"><caption>Stats <small>without gear</small></caption><thead><tr><th></th>${['Atk', 'Def', 'Mg.Atk', 'Mg.Def', 'Speed', 'Next level'].map(n => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>${
      [...show, ...rest].map(p => `<tr><th scope="row"><i class="px px${p.i}"></i>${esc(p.n)}</th>${p.own.map(v => `<td>${v}</td>`).join('')}<td>${EXP[p.lv - 1] ? `<span>${Math.max(0, EXP[p.lv - 1] - p.exp)} XP</span> <i class="u${turn(p.lv + 1)}">${['POW', 'HP', 'S'][turn(p.lv + 1)]}</i>` : 'Max'}</td></tr>`).join('')}</tbody></table>`;
    // The party first: the game doesn't show anyone's HP on the map.
    return `${staff}${team}${way}${open.length ? `<div class="lv-goals">${open.map(goal).join('')}</div>` : ''}${tips.length ? `<p class="lv-note">${tips.map(esc).join('<br>')}</p>` : ''}${missed}
      ${rest.length ? `<div class="lv-party rest">${rest.map(who).join('')}</div>` : ''}${stats}
      ${list('Items', s.bag, `<small>${s.room} free</small>`)}${list('Spare gear', s.spare)}${list('Key items', s.keys)}
      <button type="button" class="ib lv-wide lv-tog" data-live="l3" aria-pressed="${l3}">${l3 ? 'Turn off the Level 3 run line' : 'Level 3 run: show XP to spare'}</button>${l3 && !plan ? '<button type="button" class="ib lv-wide" data-live="routefile">Add the Level 3 route file</button>' : ''}`;
  }

  root.GTSmrpg = { ref: 471, id: 56, title: 'Super Mario RPG', look: 'smrpg', crc: ['1b8a0625'], file: /super ?mario ?rpg/i, not: /japan|\bjpn?\b|[([]j[\])]|^(?!.*(usa|\(u\))).*europe|hack|random|translat|armageddon|revolution|\[[tbh]/i, MINI, BOXES, BOX_ROOMS, CAVE, SONGS, NOTES, MISS, STORY, PASSED, HUNT, shots: (k) => HUNT.some(h => h.pics.includes(k)), ranges, decode, found, goals, warn, picks, done, route, along, view };
  root.GTLive.register(root.GTSmrpg);
})(typeof globalThis !== 'undefined' ? globalThis : this);
