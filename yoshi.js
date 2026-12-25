// Super Mario World 2: Yoshi's Island (SNES, USA Rev 1) on the second screen: what the level being played still
// has out of its 100 points and where in the room it is, and on the island each level's best score.
// Read from RetroArch's memory through the bridge app (live-games.js), RetroAchievements' addresses. Read only.
//
// Everything on the map comes out of the running game: the room's shape is its own tile map, the exits are its own
// list, and each coin's state is the mark the game itself keeps. Only where the coins and flowers are is written down
// here (ROOMS), as plain numbers. Checked in the same Snes9x core on 2026-12-24: 620 pickups, each set the mark this
// file expects; the lists give 20 red coins and 5 flowers in every one of the 54 levels (3-Extra has one coin to
// spare, 5-7 one flower), and 6-8 gives them behind each of its four doors.
(function (root) {
  const MODE = 0x118, WORLD = 0x218, SCORES = 0x2B8, BAG = 0x357, LIVES = 0x379, HUE = 0x383, RED = 0x3B4, STARS = 0x3B6, FLOWERS = 0x3B8, PAGE = 0x3BE, MARKS = 0x3C0, CLOCK = 0x3A9;   // CLOCK: frames played, stands still while the game is paused
  const EXITS = 0x17E00, TILES = 0x18000;                                     // work RAM: the room's ways out, and its tiles
  const YOSHI = 0x2008C, SCREENS = 0x20CAA, ALIVE = 0x20F00, TYPE = 0x21360, NUMBER = 0x214A0, EGGS = 0x21DF6, ROOM = 0x22600, SPAWNED = 0x228CA;   // cartridge RAM
  const SLOTS = 24, BLOCK = 2048, AT_ONCE = 12;                                // the game's object slots; the most the bridge reads in one piece, and pieces per look

  const NAMES = [
    ['Make Eggs, Throw Eggs', 'Watch Out Below!', 'The Cave Of Chomp Rock', 'Burt The Bashful’s Fort', 'Hop! Hop! Donut Lifts', 'Shy-Guys On Stilts', 'Touch Fuzzy, Get Dizzy', 'Salvo The Slime’s Castle', 'Poochy Ain’t Stupid'],
    ['Visit Koopa And Para-Koopa', 'The Baseball Boys', 'What’s Gusty Taste Like?', 'Bigger Boo’s Fort', 'Watch Out For Lakitu', 'The Cave Of The Mystery Maze', 'Lakitu’s Wall', 'The Potted Ghost’s Castle', 'Hit That Switch!!'],
    ['Welcome To Monkey World!', 'Jungle Rhythm…', 'Nep-Enuts’ Domain', 'Prince Froggy’s Fort', 'Jammin’ Through The Trees', 'The Cave Of Harry Hedgehog', 'Monkeys’ Favorite Lake', 'Naval Piranha’s Castle', 'More Monkey Madness'],
    ['GO! GO! MARIO!!', 'The Cave Of The Lakitus', 'Don’t Look Back!', 'Marching Milde’s Fort', 'Chomp Rock Zone', 'Lake Shore Paradise', 'Ride Like The Wind', 'Hookbill The Koopa’s Castle', 'The Impossible? Maze'],
    ['BLIZZARD!!!', 'Ride The Ski Lifts', 'Danger - Icy Conditions Ahead', 'Sluggy The Unshaven’s Fort', 'Goonie Rides!', 'Welcome To Cloud World', 'Shifting Platforms Ahead', 'Raphael The Raven’s Castle', 'Kamek’s Revenge'],
    ['Scary Skeleton Goonies!', 'The Cave Of The Bandits', 'Beware The Spinning Logs', 'Tap-Tap The Red Nose’s Fort', 'The Very Loooooong Cave', 'The Deep, Underground Maze', 'KEEP MOVING!!!!', 'King Bowser’s Castle', 'Castles - Masterpiece Set'],
  ];
  // The game numbers levels twelve to a world: 0 to 7, then the extra one.
  const nameOf = (st) => (NAMES[Math.floor(st / 12)] || [])[st % 12] || null, short = (st) => `${Math.floor(st / 12) + 1}-${st % 12 === 8 ? 'Extra' : st % 12 + 1}`;

  // Achievements that belong to one level, by RetroAchievements' names. What each asks comes with the live list.
  const HUNDRED = { 3: 'Dying of Embarrassment', 7: 'Slimeball', 15: 'Bigger Scare', 19: 'Potted Terror', 27: 'Froggy Appetite', 31: 'Naval Power', 39: 'Marching Oblivious', 43: 'Tripped Koopa', 51: 'Shaved the Slug', 55: 'Planetside', 63: 'Tap Dancer', 67: 'Godzilla!' };
  const WORLDS = ['100 Points in Beautiful Hills', '100 Points in Towering Mountains', '100 Points in the Humid Jungle', '100 Points in a Fungal Land', '100 Points High in the Sky', '100 Points in the Driest Desert'];
  const HERE = { 0: ['Egg Savior'], 2: ['Controller Shape', 'Running Blind'], 6: ['I\'m on Drugs!'], 7: ['Simple Pudding'], 12: ['The Floor Is Lava'], 14: ['Underground Digger', 'Cave Race'], 16: ['Wall Runner'], 24: ['Fall, Aim, Shoot, Repeat'], 27: ['Wounded Palate'], 28: ['Cash Coaster'], 29: ['See Above'], 31: ['Cute Little Flower', 'Weedkiller'], 38: ['Helicopter Shortcut'], 42: ['Flying Lesson'], 49: ['It\'s Icy!'], 51: ['Fluffy Buffer', 'Minigames Whenever You Want'], 53: ['A Room in a Room'], 55: ['Pole Swallower'], 60: ['Underground Party'], 62: ['Eeny, Meeny, Miny, Moe'], 63: ['Spiky Fool'], 66: ['Quite Dark'] };

  // Which rooms make up each level (6-8 lists what's behind all four doors).
  const ROOMS_OF = {0: [0, 58], 1: [1, 59], 2: [2, 60, 109], 3: [3, 110, 153, 61], 4: [4], 5: [5, 154, 62, 111], 6: [6, 63], 7: [7, 155, 64, 112], 8: [8], 12: [9, 65, 113, 156, 186], 13: [10, 66, 114], 14: [11, 67, 115], 15: [12, 68, 157, 199, 206, 187, 116], 16: [13, 69, 117, 158, 188], 17: [14, 70, 189, 159, 118], 18: [15, 71, 160, 119], 19: [16, 72, 120, 212, 161, 190, 200, 207], 20: [17, 73], 24: [18, 74, 121, 162], 25: [19, 75], 26: [20, 76, 122], 27: [21, 77, 215, 123, 213, 163, 191, 201, 208], 28: [22, 78, 124, 164], 29: [23, 79, 165], 30: [24, 80, 192, 166, 126], 31: [25, 81, 167, 127], 32: [26], 36: [27, 82, 168, 128], 37: [28, 83, 169, 129], 38: [29, 84], 39: [30, 85, 170, 193, 130], 40: [31, 86, 131], 41: [32, 87, 132, 171], 42: [33, 88, 133], 43: [34, 89, 172, 134], 44: [35, 90], 48: [36, 91, 194, 135, 173], 49: [37, 92, 136, 174], 50: [38, 93, 137, 175, 195, 202, 209], 51: [39, 94, 176, 138], 52: [40, 95, 177, 139], 53: [41, 96, 140], 54: [42, 97, 178, 141], 55: [43, 98, 142, 179, 196, 210, 203], 56: [44, 99, 143, 180], 60: [45, 100, 181, 144], 61: [46, 101, 145], 62: [47, 102, 146], 63: [48, 182, 147, 103, 197, 204], 64: [49, 104, 148], 65: [50, 105, 149], 66: [51, 106, 150, 183], 67: [52, 151, 184, 198, 216, 217, 205, 214, 211, 107, 221], 68: [53, 108, 152, 185]};
  // A room is told by where its object list sits in the cartridge. Each entry is seven characters: what it is, its number
  // among the room's objects, and its tile, two digits each in base 36. The last string is the room's marks: its page, then for each entry its screen's number.
  //   red coins: r loose, y a Fly Guy has it, b a Coin Bandit has it, i a bonus item, e out of a flashing egg, q out of a block that gives one, p under a post
  //   flowers:   f loose, w in a winged cloud, h in a hidden winged cloud, j a bonus item
  const ROOMS = {
    '168583': [0, 'w053x2uf0a1e33f0c303af0i2m39r19323ar1a343ar1b3a3ar1c3c3af1e1f2sr1f1h2sr1g1j2sr1h1l2sr1i1n2sr1j1p2sr1k1r2sr1l4d2nr1m4f2n', '03C8D8999CCCCCCCTT'],
    '4ce976': [1, 'f021338w084n39w0a2b37r121r3ar131t3ar142n3ar152p3ar163w37r173y37r184137r19503br1a513br1b523br1c3z37r1f2r3ar1g2l3a', '07942345GGIAAAG54'],
    '1690b5': [2, ''],
    '14869d': [3, 'f003522f012t1pr0k4b1wr0l4d1vr0m4f1ur0n4j1ur0o4l1vr0p4n1wr0q2u1vr0r2v1xf1a3d3cr1l5z3ar1m5x38r1n5y39r1o6a3ar1p6c38r1q6b39f1s453cr1t6r38r202521r212721r222j21r233h20r243n20', '04EAAABBB33UHHHIIIVZ22S4P'],
    '514505': [4, 'f002m3cf051e3bf0b0n2qf0k0q28f0l1y1cy0m1g33y0n1i1ar0w2w39r0x2q39r0y2i3br0z2c3br101m39r111k39r120e27r130g27r140i27r150k27r160m27r170y1wr180x1hr191z1mr1a201mr1b211mr1c221mr1d231m', '0I9QAROVJJII993DDDDCERRRRR'],
    '11d2c6': [5, 'f063a3cf083t3cf0e482xr0o1w2vr0p1y2vr0q202vr0r3b3br0s3n39r0t3x39e130f22', '069C222699R'],
    '12cf1d': [6, 'f0g4e3df0h153de0j2030e0k2530f0p5j38f0q393af0r242zr112r2zr122n34r133h37r143i37r153j37r163u33r173v33r186j3ar196k3ar1i0s18r1j0r18r1k0t18r1l0a17r1m1a17', '0K699PF9DCFFFIIRRbbbWc'],
    '15866b': [7, 'f0c1y1jf0d1s1zr0l061ir0m071ir0n141yr0o151yr0p161yr0q1t1pr0r1u1p', '0A933444AA'],
    '1694a5': [8, 'f0o5n30f0p4q2xf0q2t35f0r2e38f0s1r3er0u2i2yr0v2k2xr0w2m2xr0x2o2xr0y2q2xr0z2s2yr104f36r114g36r125131r135231r145331r155f33r165g33r175k33r185l33r195w36r1a5x38r1b5y3ar1c603cr1d633d', '0OM547222GGGKLNNNOOOOSSSSS'],
    '12d8f8': [9, 'f081v22r0a2824r0b2a24r0c2f21r0d2h21r0e2f29r0f2h29', '089999AA'],
    '1493bf': [10, 'w0f5f24y0j3c1hy0k3g1gf151a3dr1a1t38r1b1z38r1c2738r1d2d38r1e631xr1f6v23r1h462dr1i4c2j', '0YEETPPPWXjaa'],
    '159245': [11, 'w03243bw06403er0u1s38r0v3p3ar0y4d3b', '05A59A'],
    '159d95': [12, 'f051i37r0b2638r0c2739r0d2a39r0e2b38', '261122'],
    '15ab8e': [13, 'f0g5e3fy0q2k37w0r2p37r0v4h39r0w4o39r0x563ar0y593ar0z5o3cr1h253cr1i0k3bp000c3d', '04EF22334DHC'],
    '15b8f5': [14, 'f0d0b1kr0z0o38r100p38r110r38r120a1kr130c1kr140y1gr150z1gr16101gr170g12r180h12', '0A888AAJJJ33'],
    '14a39b': [15, 'y0k1u10y0l5c0jy0m5z0ky0n610ky0o5x0kf125l0xf1p2k24r1u2d16r1v2i16r1w1p1ar1x1s1ar1y4s0pf2p6r0qp002c0up006h0rp002a18p002w17p003e19p004613p004715p005k11', '0NBCCC5TRRWNE2V1RLK995'],
    'f614': [16, 'r011e0qr021g0qr031i0q', '0555'],
    '12dd60': [17, 'f092q2ar0c2p25r0d2t25r0e2l25r0f2h25r0h1s2nr0i1v2pr0j1y2rr0k212tf0o5m1yr0p3l2nr0q3k2or0r3n2nr0s452nr0t442or0u472nr0v5o1zr0w5k1zf0y5b1zr0z5a1zr105c1zr114t2jr124v2jf133m2mf14462m', '0DAABB8PPPHLJLSTSHHFFHUULS'],
    '14ad4a': [18, 'w001037f022t37r0b0j3br0c2d3cr0d2s3ar0e3e3ap002g3d', '03726786'],
    '14b123': [19, 'f15253ef164n2tf173w3af1h511fr1o213er1p223er1q233er1r2t3dr1s4e2rr1t4f2rr1u4g2rr1v4h2rr1w4o1fr1x4s1fr1y5h1kr1z5j1kr20411qr21421qy235b1ey252x36w274g2br290w1jr2a0q1hr2c0i1hr2d0m1g', '059PG5557BB99FFMMJJG7LRSSS'],
    '14bae3': [20, 'w0m342xw0n183br0s2838r0t323dr0u3n36r0v4b38r0w5a3cr0x243dr0y4n3er0z4x3dr10423d', '09478BCE6DEC'],
    '11de82': [21, ''],
    '15c19a': [22, 'f0a2o38w0b1r37r0m1p38r0n1t38r0o2u37r0p2r3f', '1711277'],
    '169e75': [23, 'r03181rr04161rr051a1rr06141r', '19999'],
    '16a7c0': [24, 'f0b5239', '09'],
    '14c6c6': [25, ''],
    '15c4e2': [26, 'f0f3235f0h1j37r0u1c3cr0v1l38r0w1339r0x1e3af0z1y3ff102t3hf114k38r122o37r132g37r142d38r15343br163n37r173h37r183e3fr193a3fr1a0g3cr1b0b3cy1c4b38y1d4936y1e3736y1f0938r1g0q3ap000o3ep001v3d', '074443457A7669899921BB91225'],
    '14d2c1': [27, 'f0o1936f15523dr182s2xr192a38r1a5h3cr1b5m3cr1c5w3cr1d6m2wr1e6a2wy1i5i2x', '0B1FE446773'],
    '14de8f': [28, ''],
    '15ca77': [29, 'f043e15w084z03f0b1o26f116n04r1f0z21r1g1020r1h171yr1i181xr1j221sr1k2d1qr1l2e1pr1m2u0lr1n2w0lr1o2y0lr1p5804r1q341gy1r0j1uy1s3l0wy1z570y', '0EQZSYYYY6AAGGGQKWVN'],
    '12e8bd': [30, 'f094p38r0w2l3ar0x273ar0y433cr0z5039', '084379'],
    '14e794': [31, 'f000m0rf050n1wf194334y1e1i28r1t0c20r1u0n28r1v3y31r1w4232r1x4031r1y221nr1z1y1nr295i3ar2a5j3a', '02KfQMNghhDDqq'],
    '16b3c1': [32, 'f02233ay181s35y1a4c2uf1d402yr1f1j38r1g1q38r1h3p30r1i3r30r1j4j3cr1k4l3cr1m0e35', '0MMQQ77RRAA2'],
    '11e772': [33, 'f03122zf084y17r0y2020r0z221zr104d15r114f16r124l15r134h16r144j16', '07WBBSSTTT'],
    '16c01c': [34, 'f09322yf0d1r2yr166f2vr176h2ur186c2ur196e2vr1a5830r1b5730r1c6p34r1d6q31', '0F6AAAAKKBC'],
    '4cf3d9': [35, 'q0d1b0sq0e1c0sf0f1f28r0h1d28r0i1b28r0j171xr0k1c1xr0l181xr0m1b1xf0s0k1l', '0AC5568G88H'],
    '15d759': [36, 'f0c1j39f0g6p11y0l2g36r0v4i2nr0w5o1or105d1x', '04f6GSP'],
    '14eff2': [37, 'r021q2rr033a2jr04392jr051u2tr071o2tr081s2r', '2633868'],
    '15e689': [38, 'f050y1kr0l3t1gr0m401gr0n421gr0o581gr0p571hr0q3r1g', '2Wfbbggf'],
    '16cbda': [39, 'r0l612yr0m5l2rf18042br1c0x2hr1d2t2rr1e2x2rr1f471wr1g341rr1h3b1tr215e1bj23201f', '0TD7PIIfklwy'],
    '16dd21': [40, 'r0m6g2jr0n6h2kr0r5b2d', '0CCK'],
    '12eed8': [41, 'f00102dw033428f074q23r0i192fr0j1b2ff0l2j24r0n1i2br0q2p26r0r2v26r0z2c2ar102h2ar114h24r124i24r133h2b', '03PG33S5RRBBGGP'],
    '10fab8': [42, 'f0n1t04f0o2y08r221v04r231r04r244c1cr254d1dr264b1hr274a1i', '0T0TVbbbb'],
    '16ef27': [43, ''],
    '12f793': [44, 'f0h2u1wy0i311uy0j3d1ur0t0w1wr0u1k21r0y1e1y', '0889344'],
    '11f1ec': [45, 'f0g1y3br112s3ar122z3ar13123ar14153ar1c653fr1d6c3f', '068844FB'],
    '15f013': [46, 'b05172fb06312iw0p2z2cf0q522br0v1e2cr0w1s2cr0z1z2cr102b2cr11452h', '0377C4556A'],
    '12fe49': [47, 'f04211ur0l271wr0m141yr0n3b1wr0p4622r0q2y1xr0r0l22r0s3g1wf0u6u24r0v361vr0w3q1vp006g22', '0553D8B2DID7H'],
    '4cfc29': [48, 'r1c373dr1d383df1e353er1f5z37r1g6136r1h6637r1i6436r1j5l3gr1k5m3e', '0DDDNNNNMM'],
    '16fec6': [49, 'f051h1tf06262qr0u161sr0v181sr0w1r1ur0x2m2fr0y2s2jr0z1u2mr103k2ly14212my152l3cy163736', '08D668HMCZCIK'],
    '51548c': [50, 'r1r1d1ur1s1f1v', '077'],
    '14fcb8': [51, 'y074o11y084k13y094q12r0i4i2ar0j4k2ar0n4y0br0o500br0p580bf0u370o', '0SSSIIgggW'],
    '15fd47': [52, 'f0o6c3br0p0h3br0q3j3br0r5237f0s1y39', '0G39D6'],
    '11fbaa': [53, 'f0t1o3af0x6g2gr0y2r2ur0z2t2ur101r35r111t35r126l39r136n39', '04J7745DD'],
    '168642': [58, 'y010i2ty030w2tr08192tr091d2tr0a1b2tr0b0l2tr0c0p2tr0d0n2t', '124434222'],
    '4cea17': [59, 'f0e3k1wr0f2h28r0g2f28r0j4u1xr0k4w1zr0l4y21r0n5629r0o5729f1b2m26', '1F99POOKKA'],
    '1690d5': [60, 'f0k2q3cf0l2i3cf0m3w2nf0n5p2cf0o6g2br1g1z2sr1h1x2ur1i222sr1j242ur1k2h3cr1l2j3cr1m2p3cr1n2r3cr1o3k39r1p3m39r1q3o39r1r3q39r1s4c2qr1t4h2qr1u6r25r1v6q28r1w6o2ap001o2yp00472xp00482z', '1BAWMO3333AABBFFFFHJVUU2HH'],
    '14878f': [61, ''],
    '11d358': [62, 'f083z2lr0g412lr0h432kr0i452lr0j472mr0k492nr0l472or0m4m2wr0n4n2v', '1CDDDDDB88'],
    '12cfd3': [63, 'r090d0ar0a0l0ar0b0t0ar0c110a', '13445'],
    '1586c7': [64, 'f010v2v', '14'],
    '12d933': [65, 'y18100uy190y0xy1a1212f1c3z1wf1d4y1uf1e060vr1h5j1zr1i5k1zr1j5q1zr1k5r1zr1l661vy1m1016r1q6a1v', '1cddKQ8UUUUYdS'],
    '1494b7': [66, 'w0e0z0or0j2h0if0l1b1lr0m0s0s', '13854'],
    '1592b0': [67, 'f000g2yf01322vw052x1iy1i2i14r1t2f16r1u2d26r221h16r231l16r240p14r250r14', '1bfLEEG9933'],
    '159dc4': [68, 'f0g2m2nr0w262sr0x252tr0y242ur0z242er101w2e', '06AAABB'],
    '15ac4a': [69, 'w032d37w043938y0j0s36y0k2236y0l3s37r0n0i3by0o0v36r0p0o3by0q1l36r0r3j3by0s1t36p002t3fp003g3f', '178369333586A8'],
    '15b981': [70, 'r0t0r2xr0u0s2xr0v0t2xr0w1s22r0x1u22r0y1w22f110l2pf13032ci172u3ai182w38i192y3ai1a2s38j1b3039', '1888GGG87OOOOO'],
    '14a4c3': [71, 'f0u0l23f0y030l', '198'],
    'f625': [72, 'r0d423af0e303cr0l0o3dr0m0q3dr0n1i3dr0o1k3dr0p1m3d', '0JGBBDDD'],
    '12dde0': [73, ''],
    '14ad7c': [74, 'w0r4d2ef123c37r1i0f2fr1j2z37r1k343ar1l3a3ar1m3o38r1n4123r1o5d1yr1p5g1yr1q5x22p003w3b', '174234456DDE5'],
    '14b233': [75, ''],
    '14bb57': [76, 'w0y5s3dw1l0y1er1s463br1t3j3br1u523dr1v6033r1w6d3dr1x6q3fr1y6s38r1z0k1gr200q1gr211u1jj2a4m1h', '1MVHEKROQQUUXg'],
    '11dec0': [77, 'f0j2q1hr0m0z1hr0n171hr0r5p1hr0s5u1hr0t4i1hr0u4d1hr103c1fr113a1fw124z1fr14251g', '0577CBA933G1'],
    '15c1f0': [78, 'f0g3a36f0h3w37r0m2636r0n2b36r0o2838r0p2938r0q3n39r0r3p39r0s3o3br0t3q3br0u0q2sr0v0s2s', '0CF8AAAFFFF33'],
    '169e92': [79, 'r0v3n2jr0w3p2jr0x3r2lr0y3a2qr0z3b2qf191o35r1a1p39r1b1n39r1c1l39r1d1j39f1e0422f1f032sf1g392or1h0624r1i0825r1j0i25r1k0k24r1l3c2pr1n1e27r1o1827', '0SSSPPCCCCCA3PAA99PaZ'],
    '16a80a': [80, 'f052q34f0l6335r145433r155633r166531r176731y182f32', '14LGGKK6'],
    '14c5d9': [81, 'f0l4d2gf0z2f2of1k5v32r1r1e10r1s1g10r1t022wr1u032wr1v042wr1w5u33r1x5w33r1y2204', '1TKh88lllhh5'],
    '14d377': [82, 'f0d1q2w', '16'],
    '14dea0': [83, 'f0b4j2tw0z2a34r1c282sr1d193br1e1m35r1f2134r1g2038r1h243dr1n2h2s', '0A43BD2223'],
    '15cb51': [84, 'f032y03r0a5106r0b5206r0c5306r0d5406r0e5506', '1YNNNNN'],
    '12e92b': [85, 'f0o032hf1f100ar1g1d0ir1n0o0ir211q04r220831r230d31r241h2ir250r2k', '1D5837EELM'],
    '14e88f': [86, 'r0r0u2wr0s0m2tr0t122wr0u2e2qr0v2f2qr0w3a2zr0x372zr0y382zr0z362zr10392zh120c2x', '122366888881'],
    '16b480': [87, 'f051j3cf08323cr0u0c3cr0v0v3cr0w0z3c', '18E246'],
    '11e80d': [88, 'f040i1gf0h1o1rf0i5u1xr0n101qr0o131qr0p161qr0q191qr0r1c1tr0s1e21r0t181zr0u1b21r0v2v1xr0w2w1wr0x2x1vr0y5t1xr0z5v1x', '15COBBBB66EEAAAOO'],
    '16c0bd': [89, 'r0q4j2zr0r4g2zr0s5x31r0t5t33r0u6421r0v5g1xr0w5i1yr145g2ff1c5930f1d252zf1e1u2zr1g6221r1h6022r1j5k1z', '155339CCA6FF99C'],
    '4cf43b': [90, 'r0b3z2hr0c452hf0d422hf0g2u14r0l2w2br0m2u29r0n2s27r0o2q25f0p3c2yr0s3q13r0t3r16r0u3s13r0v3t16r0w4a1er10401y', '0133JFFEE67777LM'],
    '15d7d6': [91, 'w0d451ir11221jr12461kr13131e', '1M9M7'],
    '14f030': [92, 'w071g1hr0a181hr0b331nr0c351nr0i1o1hf0k051f', '143784A'],
    '15e6fa': [93, 'f0o1a1mr0u5b1kr0v3z1hr0w1g1ir0x151i', '1XgdYX'],
    '16ccd5': [94, 'f081l37r0b2g37r0h3n37r0i3p37y0j3y37y0k4237f0p4r37r0s5s3dr0t5t3dr0x4c38f1c1i23r1d0k24y1r2y1hy1s3a1h', '146999ABEEAMJVX'],
    '16dda7': [95, 'f0d711fr1x351rr1y331qr1z391rr203b1qf215q1mr222m1ur232q1ur242a1zr252c1xr261o1wr271r1zr284r1qr294v1pr2a4z1o', '12A6AACL8LLUUNNO'],
    '12efaf': [96, 'r0z0z2vr103v1ef12521fr134n1gr144p1fr181w2jr191x2jr1a182lr1b192kr1c201kr1f2o1d', '13NUTT66889G'],
    '10fbb0': [97, 'f021o26r031h26r041j26r051l26', '26666'],
    '16ef62': [98, 'f072l1qf092g1br0h1c0lr0i1e0lr0j1g0lr0k2i1br0l2m1bf0m190l', '1APIIIPPN'],
    '12f7fe': [99, 'f053422r063622r073823r086l2vr09412fr0a3u2b', '3EEEUIH'],
    '11f293': [100, 'f0a313ff0d643gr0e5a3dr0h183ar0i1b3ar0j3k3cr0q1y3ar0r1z3ar0s4b3fr0t4f3f', '19DC33B7755'],
    '15f096': [101, 'w073c37f091i3dr0x2m3cr0y303br0z3n3ar10163br11173br125e2ur13652xr181039b191536', '18467933FK33'],
    '12fed8': [102, 'r0a2z20r0c3r22r0d2u20r0e0i1wr0f0v1zr0m481xr0n2m1yr0s0y1zr0t3k1ur0u3d1zf0w131zf0x2l1vf103a1v', '1BDB22GA3DC3AC'],
    '4cfcd6': [103, ''],
    '16ff4c': [104, 'f010l2qr0j622wf0l612sp00592yp005g2yp005n2yp005u2y', '14VVRTTV'],
    '51557b': [105, 'r0p1h1fr0q1j1fr0r1g1gr0s1k1gr0t1h2sr0u2b16r0v2d16r0w251pr0x241pw122e2pr131l2sw141j2p', '133336EE99I66'],
    '14fd17': [106, 'f173i27r1q150yr1r1b0yr1s0f0zr1t0d0zr1u0n1ar1v0p1ar1w3j2gf1x3e2pr201z1br21282a', '1a9933ooWRfY'],
    '15fda0': [107, 'r053e05r061n06r073g05r082y05f093f05r0a2405', '1737674'],
    '11fc2d': [108, 'r030m2wr040o2wr0i1k2wr0j1m2wr0n2a2xr0o2c2xr0p2e2xr0s2v2ur0t2x2uf0u2w2y', '12244666777'],
    '1691b5': [109, ''],
    '14879a': [110, 'j085o1x', '14'],
    '11d3a5': [111, 'r03102cr040g2e', '223'],
    '1586de': [112, ''],
    '12d9fe': [113, 'r081y2zr09202xr0a222xr0b242z', '29999'],
    '14951c': [114, 'r0x3q1mr0y521ur0z362af145637r154d39r16442br193h1lr1a2u1lr1s5522', '29M7fcF51M'],
    '1593c9': [115, 'r040j37r050l37r060r37r070t37r080338r090538r0a1538r0b1738r0c0n37r0d0p37', '23333225533'],
    '159e3e': [116, ''],
    '15acd3': [117, 'f090v20', '35'],
    '15ba16': [118, 'f021p36', '24'],
    '14a52e': [119, ''],
    'f678': [120, 'r000q3br040l15r050o15j0i1k1h', '15AAC'],
    '14ae44': [121, 'f041k36r070m3br08293ar091f3er0a143bp000c3f', '2426431'],
    '14bc5e': [122, 'r1o333c', '27'],
    '11df3d': [123, 'f0j0p09f0k1q0cr0m0m0mr0n0q0mr0o0u0mr0p1t0mr0q1x0mr0r210m', '148555BBB'],
    '15c258': [124, 'f013q38r0q0z30r0r1130r0s1k34r0t1m34r0u1o3er0v1q3e', '2HMMLLLL'],
    '16a8a2': [126, 'f0a2y3cr0s593er0t4o3er0u2l3er0v0w39r0w0y39', '29ED855'],
    '14c6c8': [127, ''],
    '14d3b8': [128, 'f0c102ir0s0937r0t202br0u222af172828r1b3c2br1c2l29r1d2z2b', '2A4LLOQOP'],
    '14df5c': [129, 'f0g1a23f0j3x39y0y1g38r1a2r21r1b2v2or1c2z32r1d3j39r1f2f20r1g2621f1k363br1l1023', '1RGX577C1TCR'],
    '12ea38': [130, ''],
    '14e909': [131, 'f010a3a', '21'],
    '16b4f1': [132, 'f070d35y0g0i32y0h0q2sr0x0b3c', '23553'],
    '11e881': [133, ''],
    '16c167': [134, ''],
    '15d868': [135, 'r0n3w1mf0r2p1cf0s1d1gy0t191ey0u271ey0v0t1ey0w3017r0z441np001f1n', '2C632418D3'],
    '14f095': [136, 'f073p2vr0i4a39r0j5938r0k4d29f0l512ar0q1u21r0r1w21f0u1921r0v1721r0w0m21r0x0q21r0y1b21r154p29', '0BUVCLggiijjiI'],
    '15e7a4': [137, 'r160q1ar171i1cr182n0zr194r10f1a6c15', '1G5AHP'],
    '16cd9d': [138, ''],
    '16deae': [139, 'f041o1uf0s3x0pr0t360yr0u330zr0v1m1vr0w1q1v', '28TPL88'],
    '12f059': [140, ''],
    '10fbc4': [141, 'f01311mr022z1mr032x1mf0d5615r0h5815r0i5a15r0j5c15r0k3s1rr0l3y1qr0m4s18r0n4l1br0o5d1wr0p5c1w', '1AAAIIITFFHHOO'],
    '16eff4': [142, 'f04081hr05031sr060b1sr07071s', '23222'],
    '12f821': [143, 'f001m24r012k2dr022j2dr032i2dr041924r051g23', '28AAA48'],
    '11f304': [144, 'r09693ar0a3a2sr0b3e2sr0c1s3ar0d1q3af0e412zf0n123gr0x3c2s', '21LLGHI3L'],
    '15f137': [145, 'r0k543cr0l2l3ar0m1r37r0n1c3cf0o5z39', '2C644E'],
    '12ff4f': [146, ''],
    '4cfce7': [147, ''],
    '16ff96': [148, 'r024j3ar034k38r0n4l3ar0o4m38r0p4n3af0q4o38', '2JJJJJJ'],
    '51560a': [149, 'r0k182mr0m162mr0n1j1vr0o1l1vr0p142mr0q122mr0w1y2rr0x202rf0y2225f0z1h1vf10132p', '2336633CCA64'],
    '14fdf7': [150, 'w073t0nf0f4t0jr0x620jr0y630jr0z490e', '28GMMI'],
    '15fdc3': [151, ''],
    '11fc9e': [152, 'f1r0307f1x2j36', '22I'],
    '1487c3': [153, ''],
    '11d3bf': [154, 'r070v1mr080x1lr090z1kf0h111w', '3C336'],
    '1586e6': [155, 'f0g501pf0h551fr0q3c1vr0r3f1vr0s541jr0t4u1tr0u4v1ur0v4w1vr0w521vr0x531ur0y541tr0z441ur10481ur113s21r123t21', '37711788AAAA6644'],
    '12da30': [156, 'f040936', '34'],
    '159e43': [157, 'f05221zr0j1p1xr0k1q1yr0l1r1zr0m1o27r0n1n28r0o242br0p222dr0q3h3ar0r3i3ar0s3x3ar0t3y3aj12022f', '1344441225588A'],
    '15ad50': [158, ''],
    '15ba30': [159, ''],
    '14a5a5': [160, 'r05072qr06092q', '211'],
    'f6b3': [161, 'f091p0ar0b0w0af0o1n3gr0q1v2qr0r1y2xr0s2436', '276JLLF'],
    '14ae76': [162, ''],
    '11dfae': [163, ''],
    '15c2c9': [164, ''],
    '169f74': [165, 'f020438', '24'],
    '16a916': [166, 'f0h1m38r0k0v38r0l1j39r0m1p39r0n123ar0o223b', '3424435'],
    '14c6cd': [167, 'w03123df041c3dr05063dr06073dr07053dr080q3er090s3er0a1p3dr0b113er0c133er0g1q3dr0h1o3dr0i0r3er0j043d', '241222331441132'],
    '14d45f': [168, 'r07183cr081e3br091k3ar0a162wr0b123cr0c0w3c', '3344833'],
    '14e015': [169, 'r020j1jr03061wr040m23r05012hr060b35', '37E8F3'],
    '12ea40': [170, 'b066f18w0j5h0qr215x06r226206r23530ur266g3br27683cr296p2qr2a6o2qf2e5z39', '23466BMMQQG'],
    '16b559': [171, 'r062c2sr072636r080w2sr09142sr0a0i2q', '3B9554'],
    '16c172': [172, 'i020o28', '31'],
    '15d8d6': [173, 'r04161i', '31'],
    '14f127': [174, ''],
    '15e83c': [175, 'f0a3h1pr0g1j0yr0h4f2af0j602ur0k4j2br0l210zr0m562ir0n2x1j', '3D7JRK8LB'],
    '16cda8': [176, ''],
    '16df61': [177, 'j02081x', '31'],
    '10fc23': [178, 'f021j09', '38'],
    '16f017': [179, 'r0r0o33r0s1333r101135r110q35r121j2z', '364325'],
    '12f835': [180, 'f011v20r0t2g33r0u2i2cr0v2j2or0w142cr0x152of0y5e1f', '1RIHIBCh'],
    '11f37e': [181, ''],
    '4cfde2': [182, 'f0f040nf0p041gr0q121gr0r131gr0s151gr0t141gr0x162gr0y172fr0z182gr10192f', '21233334444'],
    '14fe86': [183, ''],
    '15fdce': [184, 'f071k3af0j3636r0l3b38r0m3d37r0n3f36r0o3i36r0p3k37r0q3m38r0r2s3dr0s2u3dr0t2w3dr0u2y3dr0v1v37r0w2537', '238888877999955'],
    '11fd75': [185, 'r043d39r053f39r064g31r07612ur08622u', '388CGG'],
    '12da6b': [186, ''],
    '159ebd': [187, 'f050237', '32'],
    '15ad64': [188, ''],
    '15ba4a': [189, ''],
    'f71e': [190, 'r0b0n1qr0c0p1sr0d131qr0e111s', '35697'],
    '11dfc5': [191, ''],
    '16a963': [192, 'r0b0j3br0c0i3br0d0y38r0e0r37r0f1738', '022323'],
    '12eb4d': [193, 'r0d1n3b', '32'],
    '15d8e7': [194, 'r07010er080u0dr09080dr0a030jr0b0h0j', '323245'],
    '15e886': [195, ''],
    '16f091': [196, ''],
    '4cfe7d': [197, 'r011333r021933r031f33r041l33f0p1c33f0q5a3a', '355666S'],
    '15fe39': [198, 'r0i0637r0j0837r0m0o37r0n0q37r0o1p3ar0p1r3ar0q2n39r0r2p39r0u273er0v293e', '299AA88DECD'],
    '159ed1': [199, ''],
    'f750': [200, ''],
    '11dfca': [201, ''],
    '15e8a6': [202, ''],
    '16f097': [203, ''],
    '4cfed3': [204, ''],
    '15fef3': [205, 'i030y2ai04102ci05122ai06142ci07162ai08182cr0b0b2kr0c092kr0d072kr0e052ir0f032kr0g0d2h', '2111111222222'],
    '159f06': [206, ''],
    'f773': [207, ''],
    '11dfcf': [208, ''],
    '15e8de': [209, ''],
    '16f099': [210, 'f035h0kr0i5r0ar0j5h07r0k5x1ar0l620rr0m5w0fr0n620wr0o610k', '3277A39A3'],
    '15ff28': [211, 'r010g3br020i3br030k3br040m3br050o3br060e3bf070q3bf082r3br092t3br0a2v3br0b2x3br0c2z3br0d313br0e333b', '222222127777777'],
    'f77b': [212, 'f050z3a', '31'],
    '11dfd4': [213, 'r063t34r073x34r084134j0a2k3d', '35567'],
    '15ff69': [214, 'f043y3df050j3f', '2MD'],
    '11dffd': [215, 'r030n38r0a0s3e', '222'],
    '15fe9e': [216, 'f0g2337f0i0237r0j1e38r0k1g38', '27366'],
    '15fee8': [217, ''],
    '15ffd0': [221, ''],
    '14ff83': [54, ''], '14ff91': [55, ''],
  };

  const EMPTY = 128;   // a screen with nothing in it; the same bit on any other number is still that screen
  const SIDE = [54, 55];   // two side rooms down a pipe that 1-1, 1-3, 1-6, 1-7 and 2-3 share: nothing in them counts
  const DOORS = [[184], [198, 216, 217], [205, 214], [211]];   // 6-8's four
  // What a red coin or a flower can be while it's out: the coin itself, a Fly Guy or Bandit just hit or in Yoshi's mouth, a flashing egg.
  const OUT_RED = [0x115, 0x65, 0x8D, 0x12C, 0x5B, 0x22], OUT_FLOWER = [0xFA, 0x110, 0xB8, 0x67], SURE = 240, HOLD = 12, TRIES = 8;   // frames of play until a lost coin is lost; looks an old answer stays up, and looks a new room gets to arrive

  const RED_KIND = 'rybieqp';
  const HOW = { y: 'A Fly Guy has it. Hit him before he flies off.', b: 'A Coin Bandit has it.', e: 'In a flashing egg: throw the egg at something.', q: 'In a flashing egg block: hit it, then throw the egg at something.', p: 'Under a post: pound it all the way down.', w: 'In the winged cloud.', h: 'In a hidden cloud: it shows when you touch the spot.', i: 'It drops once every enemy on screen is beaten.', j: 'It drops once every enemy on screen is beaten.' };
  const n36 = (s) => parseInt(s, 36), IDS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
  const listOf = (s) => (s.match(/.{7}/g) || []).map(t => ({ k: t[0], i: n36(t.slice(1, 3)), x: n36(t.slice(3, 5)), y: n36(t.slice(5, 7)), red: RED_KIND.includes(t[0]) }));
  // Each with its mark: the page the room writes on and the number of the screen it's in.
  const BY_NO = Object.fromEntries(Object.values(ROOMS).map(([no, s, marks = '']) => [no, listOf(s).map((p, k) => ({ ...p, page: Number(marks[0]), id: IDS.indexOf(marks[k + 1]) }))]));
  const need = { red: 20, flowers: 5, stars: 30 };

  // The victory scene, the way out and the score screens: the game counts his coins down to nothing there, and past it.
  const adding = (m) => m === 0x10 || m === 0x1E || m === 0x1F || m >= 0x31 && m <= 0x36, inRoom = (m) => m >= 0x0D && m <= 0x0F;   // fading in, the new room is already laid out
  const isOver = (m) => m === 0x3F || m === 0x40, isEnd = (m) => m >= 0x16 && m <= 0x1D, isStory = (m) => m >= 0x05 && m <= 0x0A;   // game over; the ending and the credits; a story scene, as after a world
  const inLevel = (m) => m >= 0x0B && m <= 0x15 || m === 0x1E || m === 0x1F || m >= 0x31 && m <= 0x36 || m >= 0x3A && m <= 0x3E;
  const onMap = (m) => m >= 0x20 && m <= 0x29, inBonus = (m) => m >= 0x2A && m <= 0x30;
  const screen = (x, y) => (y >> 4) * 16 + (x >> 4), cell = (id, x, y) => (id & 63) * 512 + ((y & 15) * 16 + (x & 15)) * 2;

  // The next look also fetches the shape of a room just entered, and whether its posts still stand.
  const ranges = (prev) => {
    const r = prev && (prev.next || prev.room), out = [[MODE, 1], [WORLD, 0xE8], [BAG, MARKS + 0x200 - BAG], [YOSHI, 6], [SCREENS, 128], [ALIVE, SLOTS * 4], [TYPE, NUMBER + SLOTS * 4 - TYPE], [EGGS, 2], [ROOM, SPAWNED + 256 - ROOM]];
    if (r && r.got < r.blocks) { for (let k = r.got; k < Math.min(r.blocks, r.got + AT_ONCE); k++) out.push([TILES + k * BLOCK, BLOCK]); }
    if (r && !r.exits) out.push([EXITS, 512]);
    if (r && r.got >= r.blocks) for (const p of r.items.filter(p => p.k === 'p')) { const id = r.ids[screen(p.x, p.y)]; if (id !== EMPTY) out.push([TILES + cell(id, p.x, p.y), 2]); }
    return out.slice(0, 24);   // the bridge's most; what doesn't fit goes by the marks until it does
  };

  // The mark the game keeps for a spot once what was there is taken: one bit a column in each screen, one page a room. A room's page and
  // screen numbers never change, so the marks of rooms he was in before the page was opened can be read as well.
  const marked = (m, p) => p.id >= 0 && !!(m.u16(MARKS + p.page * 128 + p.id * 2) & 0x8000 >> (p.x & 15));

  // Everything solid in the room as one drawing, a tile a unit, and the edges of what's used.
  function shape(ids, tiles) {
    let d = '', x0 = 256, x1 = 0, y0 = 128, y1 = 0;
    const at = (x, y) => { const id = ids[screen(x, y)]; if (id === EMPTY) return 0; const o = cell(id, x, y); return tiles[o] | tiles[o + 1] << 8; };
    const solid = (v) => v && v >> 8 !== 0x60;   // loose coins aren't ground
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
      if (!solid(at(x, y))) continue;
      let e = x; while (e < 256 && solid(at(e, y))) e++;
      d += `M${x} ${y}h${e - x}v1h-${e - x}z`; x0 = Math.min(x0, x); x1 = Math.max(x1, e); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); x = e;
    }
    return d ? { d, box: [x0, y0, x1, y1] } : { d: '', box: null };
  }
  // The room's ways out, one for each stretch of screens that leads to the same spot.
  function waysOut(m, st) {
    const mine = ROOMS_OF[st] || [], out = [], seen = new Set();
    const get = (s) => { const [to, x, y, how] = m.list(EXITS + s * 4, 4); return to == null || !(to || x || y || how) ? null : to >= 0xDE && to < 0xF0 ? { game: true, key: `g${to}` } : mine.includes(to) || SIDE.includes(to) ? { to, key: `${to},${x},${y}` } : null; };
    for (let s = 0; s < 128; s++) {
      const e = get(s); if (!e || seen.has(s)) continue;
      const group = [], todo = [s]; seen.add(s);
      while (todo.length) { const a = todo.pop(); group.push(a); for (const b of [a - 1, a + 1, a - 16, a + 16]) { if (b < 0 || b > 127 || seen.has(b) || Math.abs((b & 15) - (a & 15)) > 1) continue; const f = get(b); if (f && f.key === e.key) { seen.add(b); todo.push(b); } } }
      const mid = (f) => group.reduce((n, a) => n + f(a), 0) / group.length * 16 + 8;
      out.push({ to: e.to, game: !!e.game, x: mid(a => a & 15), y: mid(a => a >> 4) });
    }
    return out;
  }

  function decode(m, prev) {
    const mode = m.u8(MODE), st = m.u16(0x21A), w = m.u16(WORLD);
    if (mode == null || st == null || w == null) return prev && (prev.held || 0) < HOLD ? { ...prev, held: (prev.held || 0) + 1 } : null;   // a lost answer: what was known stays up a while
    const scores = m.list(SCORES, 72).map(v => Math.min(100, (v || 0) & 127)), base = { mode, world: Math.min(5, w >> 1), scores, lives: m.u16(LIVES) ?? (prev ? prev.lives : null), coins: m.u16(0x37B), held: 0 };
    const before = prev && (prev.kind === 'level' ? prev : prev.was) || null, at = before && before.stage === st ? before : null;
    if (isEnd(mode) || isStory(mode)) return prev ? { ...base, scores: prev.scores, world: prev.world, kind: 'map', battle: false } : isEnd(mode) ? { ...base, kind: 'map', battle: false } : null;   // the credits wipe the scores
    if (onMap(mode) || isOver(mode)) return { ...base, kind: 'map', battle: false };
    if (inBonus(mode)) return { ...base, kind: 'bonus', battle: false, quick: false, was: before };   // a game against a Bandit goes back to the level
    if (adding(mode)) return at ? { ...at, ...base } : { ...base, kind: 'map', battle: false };
    if (!inLevel(mode)) return null;
    const run = { hue: m.u8(HUE), red: m.u16(RED), stars: Math.floor((m.u16(STARS) || 0) / 10), flowers: m.u16(FLOWERS) };
    if (run.red == null) return at && (at.held || 0) < HOLD ? { ...at, held: (at.held || 0) + 1 } : null;
    if (run.red > 99 || run.flowers > 20 || st > 71) return null;
    const same = at && run.red + run.flowers >= at.red + at.flowers;   // the same go at it
    const s = { ...base, kind: 'level', battle: false, quick: true, stage: st, ...run, eggs: (m.u16(EGGS) || 0) / 2, room: null };
    if (same) for (const k of ['room', 'next', 'gone', 'gap', 'lost', 'most', 'rooms', 'door', 'since', 'low', 'away', 'x', 'y']) s[k] = at[k];
    s.score = Math.min(30, s.stars) + Math.min(20, s.red) + Math.min(5, s.flowers) * 10;
    s.best = scores[st] || 0;
    if (!inRoom(mode)) return s;   // between rooms the old one stays up, with him where he was
    const ptr = m.list(ROOM, 3), key = ptr.includes(null) ? '' : (ptr[0] | ptr[1] << 8 | ptr[2] << 16).toString(16), known = ROOMS[key], ids = m.list(SCREENS, 128);
    if (ids.includes(null) || [CLOCK, YOSHI, ALIVE, TYPE, SPAWNED].some(a => m.u8(a) == null)) return s;   // half an answer: what was known stays up
    const fits = (q) => q && q.key === key && q.ids.every((v, i) => v === ids[i]);
    let r = fits(s.room) ? s.room : fits(s.next) ? s.next : null;
    if (!r) { const top = Math.max(-1, ...ids.map(v => v === EMPTY ? -1 : v & 63)); r = { key, no: known ? known[0] : null, items: known ? BY_NO[known[0]] : [], ids, tries: 0, blocks: Math.ceil((top + 1) / 4), got: 0, tiles: null, d: '', box: null, exits: null }; }
    if (r.got < r.blocks && m.u8(TILES + r.got * BLOCK) != null) {
      const tiles = r.tiles || new Uint8Array(r.blocks * BLOCK); let k = r.got;
      while (k < r.blocks && m.u8(TILES + k * BLOCK) != null) { tiles.set(m.list(TILES + k * BLOCK, BLOCK), k * BLOCK); k++; }
      r = { ...r, tiles, got: k, ...(k >= r.blocks ? shape(ids, tiles) : {}) };
    }
    if (!r.exits && m.u8(EXITS) != null) r = { ...r, exits: waysOut(m, st) };
    if (r.got < r.blocks && !fits(s.room) && r.tries < TRIES) { s.next = { ...r, tries: r.tries + 1 }; return s; }   // the old room stays up until the new one is here whole
    s.next = null;
    // In this room the game's own list of what's about settles it; for the others, their marks.
    const live = new Set(); for (let k = 0; k < SLOTS; k++) if (m.u8(ALIVE + k * 4)) live.add(m.u8(NUMBER + k * 4));
    const post = (p) => { const id = ids[screen(p.x, p.y)], v = id === EMPTY ? null : m.u16(TILES + cell(id, p.x, p.y)); return v == null ? null : v >> 8 === 0xA3; };
    const taken = (p) => { if (p.k === 'p') { const up = post(p); return up == null ? marked(m, p) : !up; } return live.has(p.i) ? false : m.u8(SPAWNED + p.i) === 0xFF || marked(m, p); };
    r.left = r.items.filter(p => !taken(p));
    s.room = r; const spot = (a) => (m.u16(a) << 16 >> 16) / 16; s.x = spot(YOSHI); s.y = spot(YOSHI + 4);   // above the room's top edge he's below zero
    // Left in every other room, by its marks.
    s.rooms = Object.fromEntries((ROOMS_OF[st] || []).map(no => { const xs = no === r.no ? r.left : BY_NO[no].filter(p => !marked(m, p)); return [no, { red: xs.filter(p => p.red).length, flowers: xs.filter(p => !p.red).length }]; }));
    // 6-8 has four doors with as much behind each: only the one he took counts, and until then any of them will do.
    const doors = st === 67 ? DOORS : []; s.door = doors.find(d => d.includes(r.no)) || s.door;
    let vague = false;
    if (!s.door && doors.length) { const used = doors.map(d => d.reduce((n, no) => n + BY_NO[no].filter(p => marked(m, p)).length, 0)), top = Math.max(...used); if (top && used.filter(n => n === top).length === 1) s.door = doors[used.indexOf(top)]; else vague = top > 0; }   // opened past the door: the marks tell which, or else nothing is called lost
    const path = (ROOMS_OF[st] || []).filter(no => !doors.some(d => d.includes(no)) || (s.door || doors[0]).includes(no));
    const count = (red, of) => path.reduce((n, no) => n + of(no, red), 0), all = (no, red) => BY_NO[no].filter(p => p.red === red).length;
    // Marked as taken but not counted: on its way to him, or gone for good. A coin or flower that's out is an object of
    // its own, and so is a flashing egg he carries to another room; whatever none of those explain is lost once
    // the game has been played on for a few seconds. Its clock stands still in a pause.
    const out = (types) => { let n = 0; for (let k = 0; k < SLOTS; k++) if (m.u8(ALIVE + k * 4) && m.u8(NUMBER + k * 4) === 0xFF && types.includes(m.u16(TYPE + k * 4))) n++; return n; };
    const open = (red, got) => Math.max(0, count(red, (no) => all(no, red) - s.rooms[no][red ? 'red' : 'flowers']) - got), was = s.gap, had = s.gone, now = m.u16(CLOCK);
    s.gone = vague ? [0, 0] : [open(true, s.red), open(false, s.flowers)];
    const gap = [Math.max(0, s.gone[0] - out(OUT_RED)), Math.max(0, s.gone[1] - out(OUT_FLOWER))]; s.gap = gap.join();
    if (s.gap !== was || s.since == null || now < s.since) s.since = now;
    if (!s.lost) s.lost = [0, 0];
    if (now - s.since >= SURE) s.lost = s.lost.map((n, k) => Math.max(n, gap[k]));   // the game marks a lost one itself, so this holds when he leaves the room and comes back
    // It turned up after all: only once the same smaller number is missing for a second. Another coin in the air, or one counted a look before its mark, says nothing.
    s.low = s.gone.map((n, k) => n >= s.lost[k] ? null : s.low && s.low[k] != null && had && had[k] === n && now >= s.low[k] ? s.low[k] : now);
    s.lost = s.lost.map((n, k) => s.low[k] != null && now - s.low[k] >= 60 ? s.gone[k] : n);
    const most = (red, of) => Math.min(of, count(red, all) - s.lost[red ? 0 : 1]);
    s.most = path.length ? need.stars + most(true, need.red) + 10 * most(false, need.flowers) : null;   // practice has nothing to find
    // What the other rooms still have, spare ones too (3-Extra and 5-7 have one more than he needs).
    const others = path.filter(no => no !== r.no); s.away = vague ? null : { red: s.red >= need.red ? 0 : others.reduce((n, no) => n + s.rooms[no].red, 0), flowers: s.flowers >= need.flowers ? 0 : others.reduce((n, no) => n + s.rooms[no].flowers, 0) };
    return s;
  }

  // Counters behind achievements that are still to do.
  function goals(s, left) {
    if (!s || !s.scores) return [];
    const wants = (n) => !left || left.some(a => a.n === n), out = [], full = (w) => s.scores.slice(w * 12, w * 12 + 8).filter(v => v >= 100).length;
    const add = (a, n, at, of) => { if (wants(a)) out.push({ a, n, at: Math.min(at, of), of, earned: false }); };
    if (s.kind === 'level' && HUNDRED[s.stage]) add(HUNDRED[s.stage], '100 points here', s.score, 100);
    if (s.lives != null) add('One Cat\'s Worth', 'Lives', s.lives, 9);
    add(WORLDS[s.world], `World ${s.world + 1}: levels at 100`, full(s.world), 8);
    add('100 Points Around the World!', 'All levels at 100', [0, 1, 2, 3, 4, 5].reduce((n, w) => n + full(w), 0), 48);
    return out;
  }

  // ─── The page ─────────────────────────────────────────────
  const PIC = {
    star: '<path d="M10 1l2.7 5.6 6.1.8-4.5 4.2 1.2 6.1L10 14.7l-5.5 3 1.2-6.1L1.2 7.4l6.1-.8z"/>',
    red: '<ellipse cx="10" cy="10" rx="7" ry="8.5"/><ellipse class="in" cx="10" cy="10" rx="2.5" ry="5"/>',
    flower: '<g class="pet"><circle cx="10" cy="4" r="3.6"/><circle cx="16" cy="8.3" r="3.6"/><circle cx="13.7" cy="15.3" r="3.6"/><circle cx="6.3" cy="15.3" r="3.6"/><circle cx="4" cy="8.3" r="3.6"/></g><circle class="mid" cx="10" cy="10.2" r="4"/>',
  };
  // Yoshi's spot on the map: one of his eggs.
  const EGG = '<ellipse class="halo" rx="1.9" ry="2.1"/><ellipse class="shell" rx="1.2" ry="1.45"/><g class="spot"><circle cx="-.35" cy="-.6" r=".38"/><circle cx=".55" cy="-.05" r=".34"/><circle cx="-.4" cy=".55" r=".36"/></g>';
  const pic = (k) => `<svg class="yi-i ${k}" viewBox="0 0 20 20" aria-hidden="true">${PIC[k]}</svg>`;
  const WIDE = 64, HIGH = 23;   // tiles in the window: four of the game's screens wide

  // Where the window sits: it holds still while he's well inside it, so the picture isn't always sliding.
  function frame(s) {
    const [x0, y0, x1, y1] = s.room.box || [0, 0, 256, 128], fit = (at, a, b, size) => b - a <= size ? (a + b - size) / 2 : Math.max(a, Math.min(b - size, Math.round((at - size / 2) / 8) * 8));
    return [fit(s.x, x0 - 1, x1 + 1, WIDE), fit(s.y, y0 - 6, y1, HIGH)];
  }
  function dot(p, r) {
    const wing = `<path class="wing" d="M${-r - .1} ${-r * .2}q${-r * 1.3} ${-r * 1.1} ${-r * 1.5} ${r * .3}zM${r + .1} ${-r * .2}q${r * 1.3} ${-r * 1.1} ${r * 1.5} ${r * .3}z"/>`;
    const at = `<g class="${p.red ? 'red' : 'flower'}" transform="translate(${p.x + .5} ${p.y + .5})">`;
    if (p.red) return `${at}${p.k === 'y' ? wing : ''}<ellipse rx="${r * .85}" ry="${r}"/>${p.k === 'p' ? `<path class="tip" d="M${-r} ${-r * 1.5}L0 ${-r * 2.4}L${r} ${-r * 1.5}" transform="rotate(180 0 ${-r * 1.9})"/>` : `<ellipse class="in" rx="${r * .3}" ry="${r * .6}"/>`}</g>`;
    const pet = [0, 72, 144, 216, 288].map(a => `<circle cx="${(Math.sin(a * Math.PI / 180) * r * .75).toFixed(2)}" cy="${(-Math.cos(a * Math.PI / 180) * r * .75).toFixed(2)}" r="${r * .5}"/>`).join('');
    return `${at}${p.k === 'w' || p.k === 'h' ? wing : ''}<g class="pet">${pet}</g><circle class="mid" r="${r * .55}"/></g>`;
  }
  const tally = (o) => [o.red ? `<b class="red">${o.red}</b>` : '', o.flowers ? `<b class="flower">${o.flowers}</b>` : ''].join('');

  function map(s, foot) {
    const r = s.room, [x, y] = frame(s), inside = (p) => p.x + .5 >= x && p.x + .5 < x + WIDE && p.y + .5 >= y && p.y + .5 < y + HIGH;
    const keep = (v, from, size, r = 1.5) => Math.max(from + r, Math.min(from + size - r, v)).toFixed(1);   // jumping over the top or down a hole: at the edge
    const off = { left: [], right: [], up: [], down: [] };
    for (const p of r.left) if (!inside(p)) { const dx = p.x < x ? p.x - x : p.x >= x + WIDE ? p.x - x - WIDE + 1 : 0, dy = p.y < y ? p.y - y : p.y >= y + HIGH ? p.y - y - HIGH + 1 : 0; off[Math.abs(dx) >= Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down'].push(p); }
    const count = (xs) => ({ red: xs.filter(p => p.red).length, flowers: xs.filter(p => !p.red).length });
    const says = { left: 'to the left', right: 'to the right', up: 'above', down: 'below' };
    // Where along its edge an arrow goes: the middle, unless that would cover something to pick up or Yoshi himself.
    const near = [...r.left.filter(inside).map(p => [p.x + .5 - x, p.y + .5 - y]), [s.x + 1 - x, s.y + 1 - y]];
    const spot = (k) => { const side = k === 'left' || k === 'right', free = (at) => !near.some(([a, b]) => side ? (k === 'left' ? a : WIDE - a) < 13 && Math.abs(b - at * HIGH) < 3.5 : (k === 'up' ? b : HIGH - b) < 5 && Math.abs(a - at * WIDE) < 8), at = [.5, .2, .8].find(free) || .5; return `${side ? 'top' : 'left'}:${at * 100}%`; };
    const edges = Object.entries(off).filter(([, xs]) => xs.length).map(([k, xs]) => `<span class="yi-edge ${k}" style="${spot(k)}" aria-label="${xs.length} more ${says[k]}"><i></i>${tally(count(xs))}</span>`).join('');
    const doors = (r.exits || []).map(e => { const o = e.game ? null : s.rooms && s.rooms[e.to], px = (e.x - x) / WIDE * 100, py = (e.y - y) / HIGH * 100; if (px < 3 || px > 97 || py < 6 || py > 94) return '';
      return `<span class="yi-door${!e.game && !(o && (o.red || o.flowers)) ? ' done' : ''}" style="left:${px.toFixed(1)}%;top:${py.toFixed(1)}%">${e.game ? 'Game' : o && (o.red || o.flowers) ? tally(o) : '✓'}</span>`; }).join('');
    const [bx0, by0, bx1, by1] = r.box || [0, 0, 1, 1], wide = bx1 - bx0 > WIDE + 8 || by1 - by0 > HIGH + 12;
    // The whole room in small, with the window marked on it.
    const real = root.GTYoshiStage && root.GTYoshiStage.on(r.no);   // this device has the game's own pictures: yoshi-stage.js paints both
    const pad = 3, all = wide && r.box ? real ? '<canvas class="yi-all" aria-hidden="true"></canvas>' : `<svg class="yi-all" viewBox="${bx0 - pad} ${Math.max(0, by0 - 8)} ${bx1 - bx0 + pad * 2} ${by1 - Math.max(0, by0 - 8)}" aria-hidden="true"><use href="#yi-g" class="ground"/><rect class="frame" x="${x}" y="${y}" width="${WIDE}" height="${HIGH}" rx="2"/>${r.left.map(p => `<circle class="${p.red ? 'red' : 'flower'}" cx="${p.x + .5}" cy="${p.y + .5}" r="2.2"/>`).join('')}<circle class="me" cx="${keep(s.x + 1, bx0 - pad, bx1 - bx0 + pad * 2, 2.8)}" cy="${keep(s.y + 1, Math.max(0, by0 - 8), by1 - Math.max(0, by0 - 8), 2.8)}" r="2.8"/></svg>` : '';
    return `<div class="yi-map">${real ? '<canvas class="yi-near" role="img" aria-label="Map of the room around Yoshi"></canvas>' : `<svg class="yi-near" viewBox="${x} ${y} ${WIDE} ${HIGH}" role="img" aria-label="Map of the room around Yoshi">${r.d ? `<defs><path id="yi-g" d="${r.d}"/></defs><use href="#yi-g" class="grass" y="-.45"/><use href="#yi-g" class="ground"/>` : ''}${r.left.filter(inside).map(p => dot(p, 1.050)).join('')}<g class="me" transform="translate(${keep(s.x + 1, x, WIDE)} ${keep(s.y + 1, y, HIGH)})">${EGG}</g></svg>`}${doors}${edges}</div>${foot(all)}`;
  }

  // opts: { esc, left }
  function view(s, { esc, left = null }) {
    const bar = (at, of) => `<div class="bar"><i style="width:${of ? Math.max(0, Math.min(100, at / of * 100)) : 0}%"></i></div>`;
    const G = goals(s, left).filter(g => g.at < g.of), goal = (g) => `<div class="lv-g"><p>${esc(g.n)}<em><b>${g.at}</b>/${g.of}</em></p>${bar(g.at, g.of)}</div>`;
    const todo = (st, all) => [...HERE[st] || [], ...all && HUNDRED[st] ? [HUNDRED[st]] : []].map(n => (left || []).find(a => a.n === n)).filter(Boolean);
    if (s.kind === 'level') {
      const part = (k, at, of, pts) => `<span class="${k}${at >= of ? ' full' : ''}">${pic(k)}<b>${at}</b><small>/${of}</small></span>`, r = s.room;
      const top = `<div class="yi-top"><p><b>${nameOf(s.stage) ? short(s.stage) : 'Practice'}</b> ${esc(nameOf(s.stage) || 'Yoshi’s first steps')}</p>${s.most != null && s.most < 100 ? `<span class="yi-lost"><b>${s.most}</b> at most this time</span>` : s.best ? `<span>Best <b>${s.best}</b></span>` : ''}</div>
        <div class="yi-pts"><p class="yi-sum${s.score >= 100 ? ' full' : ''}"><b>${s.score}</b><small>${s.score >= 100 ? 'Perfect!' : 'of 100'}</small></p>${part('star', s.stars, 30)}${part('red', s.red, 20)}${part('flower', s.flowers, 5)}</div>`;
      let where = '';
      if (r && r.left && nameOf(s.stage)) {
        const here = { red: r.left.filter(p => p.red).length, flowers: r.left.filter(p => !p.red).length }, away = s.away;
        const say = (o) => o.red || o.flowers ? tally(o) : '<i>nothing</i>';
        const next = r.left.map(p => [p, Math.hypot(p.x - s.x, p.y - s.y)]).sort((a, b) => a[1] - b[1])[0], tip = next && next[1] < 40 && HOW[next[0].k];
        const foot = (all) => `<div class="yi-foot${all ? ' two' : ''}"><p class="yi-where"><span>Here ${say(here)}</span>${away ? `<span>Elsewhere ${say(away)}</span>` : ''}</p>${all}</div>`;
        where = `${r.no == null ? '<p class="lv-note">This room isn’t in the list, so there’s no map of it.</p>' : map(s, foot)}${tip ? `<p class="yi-tip"><b>Nearest ${next[0].red ? 'red coin' : 'flower'}</b> ${esc(tip)}</p>` : ''}`;
      }
      const extra = todo(s.stage).map(a => `<dt>Goal here</dt><dd><b>${esc(a.n)}</b> ${esc(a.d || '')}</dd>`).join('');
      return `<div class="yi">${top}${where}${extra ? `<dl class="lv-way">${extra}</dl>` : ''}${G.length ? `<div class="lv-goals">${G.map(goal).join('')}</div>` : ''}</div>`;
    }
    const w = s.world, tiles = NAMES[w].map((n, i) => { const v = s.scores[w * 12 + i]; return `<li class="${v >= 100 ? 'full' : v ? '' : 'none'}"><b>${i === 8 ? 'Extra' : i + 1}</b><span>${v >= 100 ? pic('flower') : v || '–'}</span></li>`; }).join('');
    const most = NAMES[w].map((n, i) => [i, s.scores[w * 12 + i]]).filter(([, v]) => v && v < 100).sort((a, b) => b[1] - a[1])[0], left8 = NAMES[w].flatMap((n, i) => todo(w * 12 + i, true).map(a => [w * 12 + i, a]));
    return `<div class="yi"><div class="yi-top"><p><b>World ${w + 1}</b> ${s.kind === 'bonus' ? 'Bonus game' : isOver(s.mode) ? 'Game over' : isEnd(s.mode) ? 'The end' : 'Best scores'}</p></div><ol class="yi-isle">${tiles}</ol>
      ${most ? `<p class="yi-tip"><b>Closest to 100</b> ${short(w * 12 + most[0])}, ${esc(NAMES[w][most[0]])}: ${100 - most[1]} to go.</p>` : ''}
      ${G.length ? `<div class="lv-goals">${G.map(goal).join('')}</div>` : ''}${left8.length ? `<dl class="lv-way">${left8.map(([st, a]) => `<dt>${short(st)}</dt><dd><b>${esc(a.n)}</b> ${esc(a.d || '')}</dd>`).join('')}</dl>` : ''}</div>`;
  }

  root.GTYoshi = { ref: 558, id: 231, title: 'Yoshi’s Island', shows: 'score, coins and a map of the room', look: 'yoshi', crc: ['cf98ddaa'], file: /yoshi.?s ?island/i, not: /europe|japan|\bjpn?\b|\bpal\b|[([][je][\])]|hack|random|translat|kaizo|advance|\bds\b|new island|\brev(?! ?(?:0?1|a)(?![\w.]))|\bv1\.(?!1(?![\w.]))|\[[tbh]/i, NAMES, ROOMS, ROOMS_OF, BY_NO, listOf, ranges, decode, goals, view, frame, WIDE, HIGH,
    pack: /^(pix[12]|set|def|room|pal|sky|ic)$/, whole: () => root.GTYoshiStage && root.GTYoshiStage.SIZE, wear: (art, done) => root.GTYoshiStage && root.GTYoshiStage.wear(art, done), paint: (el, s) => root.GTYoshiStage && root.GTYoshiStage.paint(el, s) };
  root.GTLive.register(root.GTYoshi);
})(typeof globalThis !== 'undefined' ? globalThis : this);
