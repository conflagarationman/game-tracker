// Termina Journal: what majora.js knows about The Legend of Zelda: Majora's Mask, the Nintendo 64 USA game.
// Facts only, in our own words. No art, text or code from the game: this repo is public.
//
// Where each kind of fact comes from:
//   hours      the game's own notebook table and each character's timetable, read in the zeldaret/mm decompilation
//              (revision c632c7afa7c1501e44cff42e5f45f8ef14d40b69, n64-us), used as a reference: nothing is copied from it
//   flags      the same source's save layout. `flag` marks are wiped by the Song of Time, `kept` ones survive it
//   hearts     thonky.com's list of the 52 pieces, hours as above
//   fairies    zeldacentral.com's list, compared with thonky.com and rpgclassics.com. Numbers differ between guides
//   achievements  RetroAchievements' own set (game 10679), names, points and wording as of 2026-12-29. The live list
//              always wins over this one: it's here so the page works with no connection
// Anything not checked says so in its text ("not proven").
(function (root) {
  // An event: id, t its name, who, at the place, win its hours ("day from-to", game days turn at 6:00, so 0:30 on day 1 is
  // that night), need, gives, hint one spoiler-light line, how the full steps.
  //   flag [reg, mask]: done this cycle    kept [reg, mask] / mask n / persistent: the reward is his for good
  //   after: events this cycle has to have had first    not: events that make it impossible this cycle    a: achievements
  const EVENTS = [
    { id: 'key', chain: 1, t: 'The reservation', who: 'Anju', at: 'Stock Pot Inn, front desk', region: 'Clock Town', win: ['1 13:45-16:00'], gives: 'Room Key', flag: [75, 0x10],
      hint: 'Someone is expected at the inn this afternoon. Get there before he does.', how: 'Talk to Anju at the desk and say you have a reservation. After 16:00 the Goron who really booked takes the room. The key also opens the inn at night.' },
    { id: 'promise', chain: 1, t: 'Ask about Kafei', who: 'Anju', at: 'Stock Pot Inn', region: 'Clock Town', win: ['1 14:30-20:00'], need: 'Kafei’s Mask', gives: 'A meeting tonight', flag: [50, 0x08],
      hint: 'Wear the missing man’s face near the one who misses him.', how: 'Talk to Anju while wearing Kafei’s Mask. She asks you to come to the kitchen at 23:30.' },
    { id: 'midnight', chain: 1, t: 'Midnight meeting', who: 'Anju', at: 'Stock Pot Inn, kitchen', region: 'Clock Town', win: ['1 23:30-5:59'], need: 'Room Key, or in by the roof as Deku Link', gives: 'Letter to Kafei', flag: [50, 0x20], after: ['promise'],
      hint: 'Keep the appointment.', how: 'Go to the kitchen and agree to find Kafei. The inn is locked at night: use the Room Key, or the door on the roof.' },
    { id: 'letter', chain: 1, t: 'Post Anju’s letter', who: 'Any postbox', at: 'Clock Town', region: 'Clock Town', win: ['1 23:30-9:30'], gives: 'Kafei reads it on day 2', flag: [91, 0x04], after: ['midnight'],
      hint: 'A letter only helps if it catches the morning round.', how: 'Put it in any postbox before the postman’s morning round on day 2. The first box is emptied at about 9:31, the last at about 11:25. Posted later, Kafei gets it too late.' },
    { id: 'kafei', chain: 1, t: 'Meet Kafei', who: 'Kafei', at: 'Laundry Pool, back door', region: 'Clock Town', win: ['2 15:10-22:00'], gives: 'Pendant of Memories', flag: [50, 0x80], after: ['letter'],
      hint: 'The bell in the Laundry Pool brings someone out.', how: 'Wait by the Laundry Pool from about 15:10. When the postman rings the bell Kafei comes out: slip in by the back door he leaves open and talk to him inside. He is there until 22:00.' },
    { id: 'pendant', chain: 1, t: 'Bring Anju the pendant', who: 'Anju', at: 'Stock Pot Inn', region: 'Clock Town', win: ['2 17:00-21:00', '3 6:00-12:00'], gives: 'She waits for him', flag: [51, 0x01], after: ['kafei'],
      hint: 'She has to choose to stay.', how: 'Give her the Pendant of Memories. Without it she leaves for the ranch and there is no wedding.' },
    { id: 'mail', chain: 1, t: 'Keaton Mask and Priority Mail', who: 'Curiosity Shop man', at: 'Laundry Pool, back door', region: 'Clock Town', win: ['3 13:00-22:00'], gives: 'Keaton Mask, Priority Mail', flag: [80, 0x10], mask: 6, after: ['kafei'], a: ['Mystical Fox'],
      hint: 'Kafei has gone, but he left something for you.', how: 'Go in by the back door again and talk to the shop man. One letter each cycle: it goes to the postman or to Madame Aroma, not both.' },
    { id: 'sakon', chain: 1, t: 'Sakon’s Hideout', who: 'Kafei', at: 'Ikana Canyon, by the river', region: 'Ikana', win: ['3 18:00-19:00'], need: 'A way into Ikana (Epona, Hookshot, Garo’s Mask)', gives: 'The Sun’s Mask', flag: [51, 0x20], after: ['kafei'], not: ['blast'],
      hint: 'He is watching a rock wall at dusk on the last day.', how: 'Find Kafei behind the rocks before 19:00 and wait with him. When Sakon opens the door, follow Kafei in and take turns on the switches before the mask reaches the end of the belt.' },
    { id: 'couple', chain: 1, t: 'The wedding', who: 'Anju and Kafei', at: 'Stock Pot Inn, employees’ room', region: 'Clock Town', win: ['3 5:00-5:59'], gives: 'Couple’s Mask', flag: [51, 0x40], mask: 15, after: ['pendant', 'sakon'], not: ['blast'], a: ['Love Reunited'],
      hint: 'Be with her at the very end.', how: 'Wait upstairs with Anju. Kafei gets back to town at about 4:00. Have the Song of Time ready: the moon falls at 6:00.' },
    { id: 'hat', chain: 2, t: 'Priority Mail to the postman', who: 'Postman', at: 'Post Office', region: 'Clock Town', win: ['3 18:00-5:59'], gives: 'Postman’s Hat', mask: 0, after: ['mail'], not: ['chateau'], a: ['Clock Town Postal Service'],
      hint: 'He would love to run, but there is a schedule.', how: 'Give him the Priority Mail, then follow him to the Milk Bar and talk to him outside after he delivers it. Uses up this cycle’s letter.' },
    { id: 'chateau', chain: 2, t: 'Priority Mail to Madame Aroma', who: 'Madame Aroma', at: 'Milk Bar', region: 'Clock Town', win: ['3 18:00-5:59'], need: 'Romani’s Mask after 22:00', gives: 'A bottle of Chateau Romani', flag: [70, 0x08], after: ['mail'], not: ['hat'],
      hint: 'Or take it to his mother yourself.', how: 'Give her the Priority Mail in the Milk Bar. A bottle, but no Postman’s Hat this cycle. The Notebook wants both, so it takes two cycles.' },

    { id: 'blast', t: 'Stop the bag thief', who: 'Old lady from the Bomb Shop', at: 'North Clock Town', region: 'Clock Town', win: ['1 0:00-0:30'], gives: 'Blast Mask', flag: [33, 0x08], mask: 2, a: ['Creeper Captor'],
      hint: 'North Clock Town, just after midnight on the first night.', how: 'Hit Sakon with your sword as he runs off with her bag. This closes the Couple’s Mask for the cycle, because Sakon never goes to his hideout. It opens the All-Night Mask on day 3.' },
    { id: 'night', t: 'All-Night Mask on sale', who: 'Curiosity Shop man', at: 'Curiosity Shop, West Clock Town', region: 'Clock Town', win: ['3 22:00-5:00'], need: '500 rupees (a Giant’s Wallet), old lady’s bag saved', gives: 'All-Night Mask', mask: 1, after: ['blast'], a: ['Anti-Insomnia'],
      hint: 'Stolen goods only reach the shop if the thief gets away. This is what is there when he does not.', how: 'Save the bag on night 1, then buy the mask here on the last night for 500 rupees. If the bag was stolen the shop sells that instead.' },
    { id: 'romani', t: 'Romani’s practice', who: 'Romani', at: 'Romani Ranch', region: 'Romani Ranch', win: ['1 6:00-18:00'], need: 'Powder Keg for the boulder on Milk Road, human Link', gives: 'Epona’s Song, a promise for tonight', flag: [21, 0x20], quest: 14, a: ['A Lost Friend Returned'],
      hint: 'The road to the ranch is blocked until day 3, and by then it is too late.', how: 'Blow up the Milk Road boulder on day 1, talk to Romani and shoot her balloons. She teaches Epona’s Song and asks for help at 2:00 tonight. She only does this on day 1.' },
    { id: 'aliens', t: 'Defend the barn', who: 'Romani', at: 'Romani Ranch', region: 'Romani Ranch', win: ['1 2:30-5:15'], need: 'Bow and about 60 arrows, Epona helps', gives: 'A bottle of milk', flag: [22, 0x01], kept: [22, 0x02], after: ['romani'],
      hint: 'Be there by 2:00 with a full quiver.', how: 'Keep the aliens away from the barn until the sun comes up at 5:15. Ride Epona in circles around it. Lose, and Cremia’s wagon ride is gone for this cycle too.' },
    { id: 'cremia', t: 'Cremia’s wagon', who: 'Cremia', at: 'Romani Ranch', region: 'Romani Ranch', win: ['2 18:00-20:00'], need: 'Bow', gives: 'Romani’s Mask', flag: [52, 0x01], mask: 12, after: ['aliens'], a: ['Milk Bar Membership'],
      hint: 'She delivers the milk on the second night.', how: 'Talk to her by the wagon and shoot the two thieves until you reach town. Only if the barn was defended last night.' },
    { id: 'mayor', t: 'Settle the carnival argument', who: 'Mayor Dotour', at: 'Mayor’s Residence', region: 'Clock Town', win: ['1 10:00-20:00', '2 10:00-20:00', '3 10:00-18:00'], need: 'Couple’s Mask', gives: 'Piece of Heart', kept: [60, 0x10],
      hint: 'Someone in that office needs to remember what matters.', how: 'Wear the Couple’s Mask in the meeting room.' },
    { id: 'aroma', t: 'The missing son', who: 'Madame Aroma', at: 'Mayor’s Residence', region: 'Clock Town', win: ['1 10:00-20:00', '2 10:00-20:00'], gives: 'Kafei’s Mask', mask: 14, a: ['The Missing Man'],
      hint: 'The mayor’s wife is hiring.', how: 'Talk to her in the right-hand office as human Link and take the job.' },
    { id: 'toto', t: 'Sound check', who: 'Toto and Gorman', at: 'Milk Bar', region: 'Clock Town', win: ['1 22:00-5:00', '2 22:00-5:00'], need: 'Romani’s Mask; Deku, Goron and Zora Masks; Ocarina', gives: 'Circus Leader’s Mask', mask: 13, a: ['A Heartwarming Melody'],
      hint: 'One boy, four musicians.', how: 'Talk to Toto and play his tune on each lit spot: human, Deku, Goron and Zora. Then Gorman hands over the mask.' },
    { id: 'count', t: 'Count to ten', who: 'Postman', at: 'Post Office', region: 'Clock Town', win: ['1 15:00-0:00', '2 15:00-0:00'], need: '2 rupees', gives: 'Piece of Heart', kept: [77, 0x01], a: ['Precision Postman'],
      hint: 'He trains in the evening.', how: 'Stop the clock at 10 seconds. The Bunny Hood shows the time, but the achievement wants it done without. On day 2 the office opens at 17:00 if Anju’s letter is on its way.' },
    { id: 'rosa', t: 'Teach the Rosa Sisters', who: 'Judo and Marilla', at: 'West Clock Town', region: 'Clock Town', win: ['1 18:00-5:59', '2 18:00-5:59'], need: 'Kamaro’s Mask', gives: 'Piece of Heart', kept: [75, 0x80],
      hint: 'They are stuck for a new dance.', how: 'Dance beside them with Kamaro’s Mask on.' },
    { id: 'hand', t: '???', who: '???', at: 'Stock Pot Inn, toilet', region: 'Clock Town', win: ['1 0:00-5:59', '2 0:00-5:59', '3 0:00-5:59'], need: 'Any letter or title deed', gives: 'Piece of Heart', stuck: [71, 0x01], a: ['Feed Me Paper'],
      hint: 'Paper, please.', how: 'Give it a title deed or a letter. The achievement wants the Ocean Title Deed; the Piece of Heart takes any paper. Don’t feed it Anju’s letter or the Priority Mail in a cycle where you need them.' },
    { id: 'granny', t: 'Grandma’s stories', who: 'Anju’s grandmother', at: 'Stock Pot Inn, ground floor', region: 'Clock Town', win: ['1 8:00-12:00', '1 12:15-18:00', '2 8:00-18:00'], need: 'All-Night Mask', gives: '2 Pieces of Heart', stuck: [71, 0x04], a: ['Story Time'],
      hint: 'Two stories, and staying awake is the trick.', how: 'Wear the All-Night Mask. The short story takes 2 hours, the long one 3. Short story: pick the first answer (the Carnival of Time question). Long story: pick “I dunno”.' },
    { id: 'kamaro', t: 'The dancer', who: 'Kamaro', at: 'Termina Field, mushroom rock north of town', region: 'Termina Field', win: ['1 0:00-5:59', '2 0:00-5:59', '3 0:00-5:59'], need: 'Song of Healing', gives: 'Kamaro’s Mask', mask: 18, a: ['Dancing till Dawn'],
      hint: 'He dances after midnight where nobody can see.', how: 'Climb the rock and play the Song of Healing.' },
    { id: 'grog', t: 'Raise the chicks', who: 'Grog', at: 'Cucco Shack, Romani Ranch', region: 'Romani Ranch', win: ['1 6:00-20:00', '2 6:00-20:00', '3 6:00-20:00'], need: 'Bremen Mask', gives: 'Bunny Hood', mask: 8, a: ['Cucco Rancher'],
      hint: 'He wants to see them grown before the end.', how: 'March with the Bremen Mask until all 10 chicks follow you. On days 1 and 2 you need a Powder Keg to get past Milk Road’s boulder.' },
    { id: 'gorman', t: 'Beat the Gorman Brothers', who: 'Gorman Brothers', at: 'Gorman Track, Milk Road', region: 'Milk Road', win: ['1 6:00-18:00', '2 6:00-18:00', '3 6:00-18:00'], need: 'Epona, 10 rupees', gives: 'Garo’s Mask', mask: 20, a: ['Key to Ikana'],
      hint: 'They cheat.', how: 'Win the horse race. Hold the inside and save your carrots for the jumps.' },
    { id: 'shiro', t: 'The unseen soldier', who: 'Shiro', at: 'Road to Ikana, stone circle', region: 'Ikana', win: ['1 6:00-5:59', '2 6:00-5:59', '3 6:00-5:59'], need: 'Lens of Truth, a red or blue potion', gives: 'Stone Mask', mask: 3, a: ['Plain as a Stone'],
      hint: 'Someone has been calling for help all along.', how: 'Look inside the circle with the Lens of Truth and give him the potion. Skip the mask for the Pirates’ Fortress achievement: that one wants the eggs without it.' },
    { id: 'guru', t: 'Guru-Guru’s story', who: 'Guru-Guru', at: 'Laundry Pool', region: 'Clock Town', win: ['1 18:00-5:59', '2 18:00-5:59'], gives: 'Bremen Mask', mask: 7, a: ['Animal Leader'],
      hint: 'Music by the water after dark.', how: 'Listen to all of it. Night 1 and night 2 only.' },
    { id: 'bombers', t: 'Hide and seek', who: 'Bombers', at: 'North Clock Town', region: 'Clock Town', win: ['1 6:00-18:00', '2 6:00-18:00', '3 6:00-18:00'], gives: 'Bombers’ Notebook', quest: 18, a: ['Secret Society of Justice'],
      hint: 'Win it from them as yourself.', how: 'As human Link, pop the balloon or talk to Jim and find all five. Do this before you use the hideout code: walking back out of the hideout hands you the Notebook without the game. The hours are daylight, when they are out; not proven to the minute.' },

    // Not in the game's notebook, but on a clock all the same
    { id: 'fairy', t: 'Clock Town’s stray fairy', who: 'Stray fairy', at: 'Laundry Pool by day, East Clock Town by night', region: 'Clock Town', win: ['1 6:00-5:59', '2 6:00-5:59', '3 6:00-5:59'], gives: 'Magic first, then the Great Fairy’s Mask', flag: [8, 0x80], mask: 4, a: ['Fairy Siren', 'A Fairy’s Gift'],
      hint: 'By the water in daylight, by the bar at night.', how: 'Bring it to the fountain in North Clock Town. The first time gives magic, and human Link gets the mask.' },
    { id: 'deku', daily: true, t: 'Deku Playground, three days running', who: 'Scrubs', at: 'North Clock Town', region: 'Clock Town', win: ['1 6:00-5:59', '2 6:00-5:59', '3 6:00-5:59'], need: 'Deku Mask, 10 rupees a go', gives: 'Piece of Heart on day 3', kept: [14, 0x80],
      hint: 'One win a day, all three days.', how: 'Beat the time on day 1, day 2 and day 3 of the same cycle. The game keeps a win for each day.' },
    { id: 'honey', daily: true, t: 'Honey and Darling, three days running', who: 'Honey and Darling', at: 'East Clock Town', region: 'Clock Town', win: ['1 6:00-22:00', '2 6:00-22:00', '3 6:00-22:00'], need: 'Bow and bomb bag, 10 rupees a go', gives: 'Piece of Heart on day 3', kept: [22, 0x80], a: ['Honey and Darling'],
      hint: 'A different game each day.', how: 'Win on day 1, day 2 and day 3 of the same cycle: Bombchu, bomb basket, then target shooting.' },
    { id: 'iron', t: 'Second grave', who: 'Captain’s Stalchildren', at: 'Ikana Graveyard', region: 'Ikana', win: ['2 18:00-5:59'], need: 'Captain’s Hat, bombs, Lens of Truth', gives: 'Piece of Heart',
      hint: 'Each night they open a different grave.', how: 'Order them to open the grave on night 2. Find the hidden way on with the Lens, bomb the wall and beat the Iron Knuckle. Night 1’s grave is the Song of Storms.' },
    { id: 'dampe', t: 'Dampé’s dig, and the 6 Big Poes', who: 'Dampé', at: 'Ikana Graveyard, last grave', region: 'Ikana', win: ['3 18:00-5:59'], need: 'Captain’s Hat, Bow', gives: 'A bottle', a: ['Ghost Hunter'],
      hint: 'The last night’s grave leads to someone afraid of the dark.', how: 'Night 3’s grave drops you in with Dampé. Lead him to dig up the blue flames, then beat the Big Poe. Ghost Hunter wants 6 Big Poes carried in here in bottles on the final day.' },
    { id: 'ocean', t: 'Clear the ocean spider house', who: 'Buyer', at: 'Great Bay Coast', region: 'Great Bay', win: ['1 6:00-5:59'], need: 'Hookshot, bombs, Captain’s Hat; Goron or Zora Mask helps', gives: 'Giant’s Wallet', kept: [13, 0x40], a: ['Giant Wallet'],
      hint: 'The buyer pays by the day.', how: 'All 30 Skulltulas on day 1. Later days pay rupees instead.' },
    { id: 'stay', t: 'Clock Tower opens', who: 'Skull Kid', at: 'South Clock Town', region: 'Clock Town', win: ['3 0:00-5:59'], need: 'Oath to Order, for the ending', gives: 'The rooftop', flag: [8, 0x40],
      hint: 'Midnight on the last day.', how: 'Climb up and play Oath to Order with all four giants freed. Without it, play the Song of Time.' },
  ];

  // Masks in the game's own bag order (bag slots 0x18 to 0x2F). ev: the event that gives it.
  const MASKS = [
    ['Postman’s Hat', 'Clock Town', 'Priority Mail to the postman, night 3', 'hat', 'Clock Town Postal Service'],
    ['All-Night Mask', 'Clock Town', 'Curiosity Shop, night 3, 500 rupees, after saving the old lady’s bag', 'night', 'Anti-Insomnia'],
    ['Blast Mask', 'Clock Town', 'Save the old lady’s bag, night 1 just after midnight', 'blast', 'Creeper Captor'],
    ['Stone Mask', 'Road to Ikana', 'Potion for the unseen soldier in the stone circle', 'shiro', 'Plain as a Stone'],
    ['Great Fairy’s Mask', 'Clock Town', 'Bring the town’s stray fairy to its fountain as human Link', 'fairy', 'Fairy Siren'],
    ['Deku Mask', 'Clock Town', 'Song of Healing, end of the first cycle', '', 'Spirit of the Deku'],
    ['Keaton Mask', 'Clock Town', 'Curiosity Shop man, day 3, after meeting Kafei', 'mail', 'Mystical Fox'],
    ['Bremen Mask', 'Clock Town', 'Guru-Guru in the Laundry Pool, nights 1 and 2', 'guru', 'Animal Leader'],
    ['Bunny Hood', 'Romani Ranch', 'March the chicks for Grog with the Bremen Mask', 'grog', 'Cucco Rancher'],
    ['Don Gero’s Mask', 'Mountain Village', 'Rock Sirloin from the Goron Shrine for the hungry Goron', '', 'The Quick and the Fed'],
    ['Mask of Scents', 'Deku Palace', 'Return the princess, then race the butler in the shrine', '', 'Fungus Finder'],
    ['Goron Mask', 'Goron Graveyard', 'Heal Darmani: follow him with the Lens of Truth', '', 'Spirit of Darmani'],
    ['Romani’s Mask', 'Romani Ranch', 'Cremia’s wagon, night 2, after defending the barn', 'cremia', 'Milk Bar Membership'],
    ['Circus Leader’s Mask', 'Clock Town', 'Sound check in the Milk Bar, nights 1 and 2', 'toto', 'A Heartwarming Melody'],
    ['Kafei’s Mask', 'Clock Town', 'Madame Aroma, days 1 and 2', 'aroma', 'The Missing Man'],
    ['Couple’s Mask', 'Clock Town', 'The Anju and Kafei story, to the end', 'couple', 'Love Reunited'],
    ['Mask of Truth', 'Southern Swamp', 'All 30 tokens in the swamp spider house', '', 'Mind Reader'],
    ['Zora Mask', 'Great Bay Coast', 'Push Mikau to shore and heal him', '', 'Spirit of Mikau'],
    ['Kamaro’s Mask', 'Termina Field', 'Heal the dancer, after midnight', 'kamaro', 'Dancing till Dawn'],
    ['Gibdo Mask', 'Ikana Canyon', 'Heal the father in the music box house', '', 'Speaker of the Dead'],
    ['Garo’s Mask', 'Milk Road', 'Beat the Gorman Brothers on Epona', 'gorman', 'Key to Ikana'],
    ['Captain’s Hat', 'Ikana Graveyard', 'Catch and beat Captain Keeta', '', 'The Captain’s Curse'],
    ['Giant’s Mask', 'Stone Tower Temple', 'Chest late in the upside-down temple', '', 'Mask of the Giants'],
    ['Fierce Deity’s Mask', 'The Moon', 'Give away every other mask on the moon', '', 'Ultimate Power'],
  ].map(([t, at, how, ev, a], i) => ({ i, t, at, how, ev, a }));

  // The 52 pieces: region, where, how, what it takes, and the save mark that says he has it, when the game keeps one.
  const HEARTS = [
    ['Clock Town', 'Post Office', 'Stop the postman’s clock at 10 seconds, days 1 and 2 from 15:00', '', [77, 0x01]],
    ['Clock Town', 'Ledge over the Clock Tower door', 'Moon’s Tear to the scrub, then fly up from his flower', 'Moon’s Tear, Deku'],
    ['Clock Town', 'Bank', 'Have 5000 rupees saved up', '', [59, 0x08]],
    ['Clock Town', 'Stock Pot Inn toilet', 'Paper for the hand, midnight to 6:00', 'Letter or title deed', [71, 0x01], 1],
    ['Clock Town', 'North Clock Town, tree by the slide', 'Jump from the platform to the tree', 'Human Link'],
    ['Clock Town', 'Swordsman’s School', 'Perfect 30 in the expert course', '10 rupees', [63, 0x20]],
    ['Clock Town', 'Deku Playground', 'Win on all three days of one cycle', 'Deku', [14, 0x80]],
    ['Termina Field', 'Grass hole near Milk Road', 'Beat the Peahats', ''],
    ['Termina Field', 'Hole under a mushroom rock, northwest', 'Beat both Dodongos', ''],
    ['Termina Field', 'Scrub’s hole by the observatory', 'Turn down 150 rupees, buy at 100', '100 rupees', [53, 0x02]],
    ['Road to the swamp', 'Vine tree near Tingle', 'Climb to the top', ''],
    ['Southern Swamp', 'Roof of the Tourist Center', 'Land Title Deed to the scrub, then fly up', 'Land Title Deed, Deku'],
    ['Romani Ranch', 'Doggy Racetrack', 'Win 150 rupees or more on one race', '50 rupees', [8, 0x20]],
    ['Termina Field', 'Keaton’s quiz', 'Keaton Mask on, cut the moving grass, 5 right answers', 'Keaton Mask', [79, 0x80]],
    ['Termina Field', 'Hole behind the boulder near Great Bay', 'Shoot the hives, then sink for it', 'Bombs or Goron, Zora'],
    ['Clock Town', 'Grandma’s 2-hour story', 'Stay awake and answer right', 'All-Night Mask', [71, 0x02], 1],
    ['Clock Town', 'Grandma’s 3-hour story', 'Stay awake and say “I dunno”', 'All-Night Mask', [71, 0x04], 1],
    ['Clock Town', 'Rosa Sisters', 'Dance for them, nights 1 and 2', 'Kamaro’s Mask', [75, 0x80]],
    ['Deku Palace', 'End of the west inner garden', 'Sneak past the guards', 'Deku'],
    ['Woodfall', 'Chest past the flowers', 'Fly from the owl statue’s side', 'Deku'],
    ['Southern Swamp', 'Tourist Center photo contest', 'Photo of Tingle or the Deku King', 'Pictograph Box'],
    ['Termina Field', 'Four gossip stone holes', 'Same temple song at all four until the colours match', 'Sonata, Lullaby or Bossa Nova', [90, 0x10]],
    ['Clock Town', 'Town shooting gallery', 'Perfect 50', 'Bow', [32, 0x04]],
    ['Clock Town', 'Honey and Darling', 'Win on all three days of one cycle', 'Bow, bombs', [22, 0x80]],
    ['Goron Village', 'Ledge above the scrub', 'Swamp Title Deed, then fly up', 'Swamp Title Deed, Deku'],
    ['Road to the swamp', 'Swamp shooting gallery', 'Score 2120 or more (thonky.com says 2000)', 'Bow', [32, 0x02]],
    ['Southern Swamp', 'Koume’s boat archery', '20 target hits, under 10 on Koume', 'Bow, Odolwa beaten'],
    ['Clock Town', 'Treasure Chest Shop', 'Win it as a Goron', 'Goron'],
    ['Mountain Village', 'Frog choir', 'Bring all five frogs home in spring', 'Don Gero’s Mask, Goht beaten', [35, 0x80]],
    ['Great Bay Coast', 'Ocean spider house, behind the fireplace', 'Shoot the masks in the Stalchildren’s order', 'Captain’s Hat, Bow'],
    ['Great Bay Coast', 'Marine lab tank', 'Feed the fish until it gives', 'About 4 bottled fish', [56, 0x02]],
    ['Path to Goron Village', 'Chest under the water', 'Dive for it in spring', 'Zora, Goht beaten'],
    ['Zora Cape', 'Under the waterfall', 'Beat the Like Like', 'Zora'],
    ['Zora Hall', 'Evan’s room', 'Play him the band’s tune', 'Zora, Ocarina', [39, 0x20]],
    ['Zora Hall', 'Ledge in Lulu’s room', 'Mountain Title Deed, then fly up', 'Mountain Title Deed, Deku'],
    ['Pirates’ Fortress', 'Cell in the sewers', 'Goron on the switch, then roll in', 'Goron, Zora'],
    ['Pinnacle Rock', 'Seahorse reunion', 'Clear the Deep Pythons', 'Seahorse, Zora', [32, 0x01]],
    ['Path to Snowhead', 'Ledge by the scarecrow', 'Lens for the platforms, Hookshot the scarecrow', 'Lens, Hookshot, scarecrow’s song'],
    ['Great Bay Coast', 'Ledge in the northeast', 'Magic bean lift', 'Magic Bean, water'],
    ['Waterfall Rapids', 'Beaver race, second prize', 'Win the first two races for the bottle, then go again', 'Zora, Hookshot', [25, 0x01]],
    ['Great Bay Coast', 'Fisherman’s island game', '20 jumps', 'Gyorg beaten', [82, 0x10]],
    ['Clock Town', 'Any postbox', 'Look inside with the hat on', 'Postman’s Hat'],
    ['Clock Town', 'Mayor’s meeting', 'Wear the mask in the room', 'Couple’s Mask', [60, 0x10]],
    ['Ikana Graveyard', 'Night 2 grave', 'Beat the Iron Knuckle', 'Captain’s Hat, bombs, Lens'],
    ['Ikana Canyon', 'Ledge near Sakon’s Hideout', 'Ocean Title Deed, then fly across', 'Ocean Title Deed, Deku'],
    ['Ikana Canyon', 'Spirit House', 'Beat the four Poe Sisters in time', '30 rupees', [54, 0x40]],
    ['Ikana Castle', 'Rooftop pillar', 'Hit the switch, fly flower to flower', 'Deku'],
    ['Ikana Canyon', 'Secret Shrine', 'Beat every mini-boss', 'Light Arrows'],
    ['The Moon', 'Deku trial', 'Fly the course', 'Deku and masks to give'],
    ['The Moon', 'Goron trial', 'Roll the course', 'Goron and masks to give'],
    ['The Moon', 'Zora trial', 'Swim the maze', 'Zora and masks to give'],
    ['The Moon', 'Link trial', 'Fight through', 'Bombs, Bow and masks to give'],
  ].map(([at, t, how, need, kept, stuck], i) => ({ i, at, t, how, need, kept: kept || null, stuck: !!stuck }));

  // The four temples. fairies: room, how. seq: short objectives; more: the walk behind a tap.
  const DUNGEONS = [
    { k: 'Woodfall Temple', boss: 'Odolwa', open: 'Sonata of Awakening as Deku Link', item: 'Hero’s Bow', gift: 'Great Spin Attack', forms: 'Deku',
      seq: ['Cross the entrance and the main room as Deku Link', 'Small key, then the map room and the dark room', 'Upstairs: Dinolfos for the Hero’s Bow', 'Light the torch in the main room with an arrow through the flame: the poison water clears', 'Gekko for the boss key, then fly to the boss door'],
      win: 'Bow and sword for a normal win. Shoot or slash him when the moths and bugs are off you, and use a flower for bombs from above.', ach: ['Masked Jungle Warrior', 'Flawless Odolwa'], achHow: 'Flawless Odolwa: only Bomb Flowers do the damage, no hits taken and no shield. Leave the sword and bow alone in the arena.',
      fairies: [['Entrance, by the door', 'Floating: Great Fairy’s Mask, or fly into it'], ['Entrance, chest on a platform', 'Fly over as Deku'], ['Main room, foot of the ramp', 'Beat the Deku Baba'], ['Main room, far platform', 'Break the pots, by lily pad'], ['Flower room, beehive', 'Bubble the hive down'], ['Block room, bridge', 'Beat the Skulltula from behind'], ['Block room, under the bridge', 'Pop the bubble'], ['Block room, beehive overhead', 'Bubble or arrow'], ['Dark room', 'Beat all the Boes'], ['Main room, upstairs corner', 'Pop the bubble'], ['Main room, west switch', 'Step on it as human Link, open the chest'], ['Last room, west alcove, lower', 'Fly up by the flowers'], ['Last room, west alcove, upper', 'Keep climbing on that side'], ['Last room, east alcove', 'Glide along the east wall'], ['Last room, pillar in the flames', 'Arrow, then Great Fairy’s Mask']] },
    { k: 'Snowhead Temple', boss: 'Goht', open: 'Goron Lullaby, to put the giant to sleep', item: 'Fire Arrows', gift: 'Bigger magic meter', forms: 'Goron',
      seq: ['Roll in as a Goron and cross the bridge room', 'Small keys through the block and icicle rooms', 'Wizzrobe for the Fire Arrows', 'Melt the way, lower the tall centre pillar by punching out its blocks', 'Second Wizzrobe for the boss key, then roll across to the boss'],
      win: 'Roll after him as a Goron with magic for spikes. Jars on the track refill it.', ach: ['Masked Mechanical Monster', 'Flawless Goht'], achHow: 'Flawless Goht: no hits and no masks at all, so human Link with arrows. Melt him out with a Fire Arrow and stay at range.',
      fairies: [['Bridge room, pillar alcove', 'Arrow, then Great Fairy’s Mask'], ['Bridge room, under the north platform', 'Arrow, then Great Fairy’s Mask'], ['Map room, beside the door', 'Floating'], ['Icicle room, hidden alcove', 'Lens of Truth, chest'], ['Switch room, ceiling', 'Lens, then an arrow'], ['Basement by the lava', 'Goron on the switch, chest'], ['Green door room', 'Beat the Freezards with fire'], ['Crate room, crate on a pillar', 'Bomb it, then Great Fairy’s Mask'], ['Compass room, floor switch', 'Melt the ice, climb the block'], ['Double block room, far wall', 'Use the blocks as steps'], ['Map room, unseen platforms', 'Fire Arrow on the eye, Lens'], ['Eeno room, hidden alcove', 'Lens and an arrow'], ['Dinolfos room', 'First Dinolfos'], ['Dinolfos room', 'Second Dinolfos'], ['Centre, northwest alcove', 'Lens, then roll or fly']] },
    { k: 'Great Bay Temple', boss: 'Gyorg', open: 'New Wave Bossa Nova as Zora Link, with the Hookshot', item: 'Ice Arrows', gift: 'Double defence', forms: 'Zora',
      seq: ['Turn the entrance valve and ride the current', 'Red pipe valves first, then the Wart for the Ice Arrows', 'Gekko and Mad Jelly for the boss key', 'Green pipe valves: freeze water spouts and wheels to reach them', 'Turn the current round, then follow it to the boss'],
      win: 'Stand on the middle platform and shoot, then dive and use the electric shield while he is stunned.', ach: ['Gargantuan Masked Fish', 'Flawless Gyorg'], achHow: 'Flawless Gyorg: no hits, masks allowed. Get back on the platform before he wakes, he rams it.',
      fairies: [['Entrance', 'Light all four torches, chest'], ['Waterwheel room, under the platform', 'Swim under and pop it'], ['Waterwheel room, moving platform', 'Beat the big Skulltula'], ['Whirlpool room, side platform', 'Break the barrel'], ['Whirlpool room, in the water', 'Break the pot, Great Fairy’s Mask'], ['Map room, far pots', 'Hookshot, Great Fairy’s Mask'], ['Bio Baba room', 'Beat them all, chest'], ['Compass room, pot by the Dexihands', 'Arrow, Great Fairy’s Mask'], ['North room, above the grating', 'Ice platforms, then Hookshot'], ['Spiked mine room, torch alcove', 'Hookshot'], ['Spiked mine room, north wall', 'Freeze the water, Hookshot'], ['Seesaw room, barrel under water', 'Fire Arrow on the ice, sink'], ['Seesaw room, closed-off part', 'Green water on, climb the pipes'], ['Last pump room, tunnel', 'Swim through and pop it'], ['Last pump room, under the green platform', 'Arrow, Great Fairy’s Mask']] },
    { k: 'Stone Tower Temple', boss: 'Twinmold', open: 'Elegy of Emptiness to climb the tower', item: 'Light Arrows, Giant’s Mask', gift: 'Great Fairy’s Sword', forms: 'Deku, Goron, Zora',
      seq: ['Right way up: keys through the mirror and water rooms', 'Garo Master for the Light Arrows', 'Outside, shoot the red jewel: the temple turns over', 'Upside down: Wizzrobe, Eyegore for the Giant’s Mask, Gomess for the boss key', 'Across the last gap and jump in'],
      win: 'Giant’s Mask and sword: hit the head and tail. Chateau Romani keeps the magic up.', ach: ['Giant Masked Insect', 'Flawless Twinmold'], achHow: 'Flawless Twinmold: no hits and no masks, so no Giant’s Mask. Arrows at the head and tail from solid ground.',
      fairies: [['Entrance, eye switch', 'Arrow, beat the Bombchu, chest'], ['Dark basement ledge', 'Hookshot a ceiling target'], ['Mirror room, left sun', 'Goron punch, mirror light'], ['Mirror room, sun block', 'Mirror light, chest'], ['Lava room, alcove', 'Ride the air as Deku'], ['Lava room, end of the flight', 'Goron pound the switch, then fly'], ['Bridge room', 'Beat the Eyegore, chest'], ['Upside-down entrance, sun', 'Light Arrow from the big symbol'], ['Air jet room, frozen eye', 'Fire Arrow, then fly'], ['Air jet room, behind flames', 'Elegy statue on the switch'], ['After the block puzzle', 'Beat the Wizzrobe'], ['Entrance chest', 'Death Armos switch upside down, open right way up'], ['Bridge room, crystal switch', 'Hit it from the ledge'], ['Water room, south platform', 'Light Arrow upside down, open right way up'], ['Spiked log room, pit', 'Crystal upside down, chest right way up']] },
  ];

  // name, points, what it asks, kind
  const A = (k, ...rows) => rows.map(([n, p, d]) => ({ n, p, d, k }));
  const ACHIEVEMENTS = [
    ...A('Story', ['A Gift from Zelda', 4, 'Obtain the Ocarina of Time.'], ['A Lost Friend Returned', 5, 'Reunite with Epona.'], ['Melodious Adventurer', 10, 'Learn all songs across Termina.'], ['Masked Jungle Warrior', 5, 'Obtain Odolwa\'s Remains.'], ['Masked Mechanical Monster', 5, 'Obtain Goht\'s Remains.'], ['Gargantuan Masked Fish', 5, 'Obtain Gyorg\'s Remains.'], ['Giant Masked Insect', 5, 'Obtain Twinmold\'s Remains.'], ['A Curse Released', 25, 'Defeat Majora and watch the credits until the end.'], ['The Fourth Day (RIP)', 0, 'Let the Moon crash.'], ['Master of Soaring', 5, 'Find and strike all the Owl Statues.'], ['Termina Cartographer', 5, 'Complete the Map of Termina.'], ['Princess in a Bottle', 2, 'Catch the Deku Princess in a bottle.'], ['Seahorse', 2, 'Obtain a Seahorse from the Fisherman.']),
    ...A('Items', ['Archer of Time', 5, 'Obtain the Hero\'s Bow.'], ['Exploding Roomba', 2, 'Obtain a Bombchu.'], ['Chomp Chomp', 2, 'Obtain a Magic Bean.'], ['Boom Goes The... Spring', 5, 'Obtain the Powder Keg in the springtime.'], ['Swamp Paparazzi', 2, 'Obtain the Pictograph.'], ['The All Seeing Eye', 5, 'Obtain the Lens of Truth.'], ['The Green Grappler', 5, 'Obtain the Hookshot.'], ['Great Fairy\'s Sword', 10, 'Obtain the Great Fairy\'s Sword.'], ['Flaming Arrow', 5, 'Obtain the Fire Arrow.'], ['Frozen Arrow', 5, 'Obtain the Ice Arrow.'], ['Arrow of Light', 5, 'Obtain the Light Arrow.'], ['Witch\'s Brew', 2, 'Obtain a bottle from the Old Hag.'], ['Big Poe', 2, 'Catch a Big Poe Soul in "Beneath the Well".'], ['Adult Wallet', 2, 'Obtain the Adult Wallet.'], ['Giant Wallet', 5, 'Obtain the Giant Wallet.'], ['Biggest Bomb Bag Ever', 4, 'Obtain the Biggest Bomb Bag.'], ['Biggest Quiver Ever', 5, 'Obtain the Biggest Quiver.'], ['MoonLegend\'s Tear', 2, 'Obtain a Moon\'s Tear.'], ['Land Title Deed', 1, 'Obtain the Land Title Deed.'], ['Swamp Title Deed', 2, 'Obtain the Swamp Title Deed.'], ['Mountain Title Deed', 2, 'Obtain the Mountain Title Deed.'], ['Ocean Title Deed', 3, 'Obtain the Ocean Title Deed.'], ['Golden Blade', 5, 'Obtain the Gilded Sword.'], ['Reflection of Light', 5, 'Obtain the Mirror Shield.'], ['Winged Thief', 1, 'Buy back the Sword that Takkuri stole from you.'], ['Scrub Nuggets', 1, 'Obtain some Deku Nuts.']),
    ...A('Masks', ['Clock Town Postal Service', 5, 'Obtain the Postman\'s Hat.'], ['Anti-Insomnia', 4, 'Obtain the All-Night Mask.'], ['Creeper Captor', 2, 'Obtain the Blast Mask.'], ['Plain as a Stone', 2, 'Obtain the Stone Mask.'], ['Fairy Siren', 1, 'Obtain the Great Fairy Mask.'], ['Mystical Fox', 2, 'Obtain the Keaton Mask.'], ['Animal Leader', 2, 'Obtain the Bremen Mask.'], ['Cucco Rancher', 2, 'Obtain the Bunny Hood.'], ['The Quick and the Fed', 2, 'Obtain Don Gero\'s Mask.'], ['Fungus Finder', 2, 'Obtain the Mask of Scents.'], ['Milk Bar Membership', 3, 'Obtain Romani\'s Mask.'], ['A Heartwarming Melody', 2, 'Obtain the Circus Leader\'s Mask.'], ['The Missing Man', 2, 'Obtain Kafei\'s Mask.'], ['Love Reunited', 10, 'Obtain the Couple\'s Mask.'], ['Mind Reader', 4, 'Obtain the Mask of Truth.'], ['Dancing till Dawn', 2, 'Obtain the Kamaro\'s Mask.'], ['Speaker of the Dead', 2, 'Obtain the Gibdo\'s Mask.'], ['Key to Ikana', 2, 'Obtain the Garo\'s Mask.'], ['The Captain\'s Curse', 2, 'Obtain the Captain\'s Hat.'], ['Mask of the Giants', 2, 'Obtain the Giant\'s Mask.'], ['Spirit of the Deku', 3, 'Obtain the Deku Mask.'], ['Spirit of Darmani', 5, 'Obtain the Goron Mask.'], ['Spirit of Mikau', 5, 'Obtain the Zora Mask.'], ['Ultimate Power', 10, 'Obtain the Fierce Deity\'s Mask.']),
    ...A('Hearts', ['Full Power', 25, 'Obtain all 20 Heart Containers.'], ['Secret Shrine', 5, 'Find the Secret Shrine and obtain a reward inside.'], ['The Moon - Deku Trial', 2, 'Find and obtain a reward in the Deku Trial.'], ['The Moon - Zora Trial', 2, 'Find and obtain a reward in the Zora Trial.'], ['The Moon - Link Trial', 2, 'Find and obtain a reward in the Link Trial.'], ['The Moon - Goron Trial', 2, 'Find and obtain a reward in the Goron Trial.']),
    ...A('Fairies', ['Stray Fairy Savior', 50, 'Find all 60 Dungeon Fairies on the same 3 Day Cycle.'], ['A Fairy\'s Gift', 1, 'Obtain the Magic Meter.'], ['Greater Fairy\'s Gift', 5, 'Obtain the Biggest Magic Meter.'], ['Heart Armor', 5, 'Obtain enhanced defense from the Great Fairy.']),
    ...A('Notebook', ['Secret Society of Justice', 5, 'Obtain the Bombers\' Notebook after another round of Hide-and-Seek.'], ['Clock Town Savior', 10, 'Complete all entries in the Bombers\' Notebook.'], ['Story Time', 2, 'Stay awake through Granny\'s story and get a prize.'], ['Feed Me Paper', 3, 'Give the Ocean Title Deed to the Spooky Hand.']),
    ...A('Minigames', ['Pest Control', 2, 'Help clean Stock Pot Inn by catching a bug in the kitchen.'], ['Honey and Darling', 4, 'Obtain a reward from the Happy Couple.'], ['Sword Master', 2, 'Obtain a reward from the Swordsman.'], ['Three-Tailed Fox', 3, 'Solve Keaton\'s Riddle and obtain his prize.'], ['Thrifty Adventurer', 5, 'Deposit over 5,000 Rupees and obtain a reward!'], ['Precision Postman', 5, 'Beat the Postman\'s Game without using the Bunny Hood.'], ['Dog Race 500', 10, 'Win 150 Rupees or more from the Dog Track without using the Mask of Truth.']),
    ...A('Bosses', ['Flawless Odolwa', 25, 'Defeat Odolwa using only Bomb Flowers without taking damage or using any shields.'], ['Flawless Goht', 25, 'Defeat Goht without taking damage or using any masks.'], ['Flawless Gyorg', 25, 'Defeat Gyorg without taking damage.'], ['Flawless Twinmold', 25, 'Defeat Twinmold without taking damage or using any masks.'], ['Flawless Curse-Breaker', 50, 'Defeat Majora without taking damage or using any masks - achievement will unlock at credits.']),
    ...A('Special runs', ['The Three-Day Challenge', 100, 'Beat the game without playing the Song of Time more than once - attempts must include the Prologue.'], ['A Curse Released', 50, 'Beat the game without collecting any Heart Containers.'], ['Traversing the Fortress', 10, 'Collect all 4 Zora Eggs from the Pirate\'s Fortress without using the Stone Mask, in a single session and without reloading a save.'], ['Ghost Hunter', 10, 'Bring 6 Big Poes to "Beneath the Graveyard" on the Final Day.'], ['Explosive Treasure Hunter', 10, 'Without entering a grotto, collect 400 Rupees in Termina Field using only the Blast Mask.'], ['Blind Adventurer', 10, 'Reach the top of the ladder in Mountain Village in winter without using the Lens of Truth.'], ['Gifts for Majora', 10, 'Bring the Deku Princess, Gold Dust, Sea Horse, Magic Mushroom, Chateau Romani and Hot Spring Water to the Moon.']),
  ];

  // Challenge and oddity cards. by: what the wording and the game's own save rules say; unsure: what nobody here has proven.
  const CARDS = [
    { n: 'The Three-Day Challenge', p: 100, miss: 'The second Song of Time that ends a cycle on this save.', by: 'The save counts every time the Song of Time takes you back to day 1, and never counts down. The one that ends the opening as Deku Link is the one you get. So: opening, then everything else in one three-day stretch.',
      unsure: 'The order below comes from the game’s own rules. Nobody here has played it through yet.', steps: 'three' },
    { n: 'A Curse Released', p: 50, miss: 'Taking a boss’s Heart Container.', by: 'Walk away from all four Heart Containers. A Piece of Heart isn’t a Container, but every 4th piece adds a heart just the same.',
      unsure: 'Whether RetroAchievements checks the Containers or the number of hearts. Safe play is to stay on three hearts: no Containers and never a 4th piece.' },
    { n: 'Flawless Curse-Breaker', p: 50, by: 'The whole last fight, all three forms, with no hit and no mask on. It unlocks at the credits, so watch them to the end.', steps: ['Human Link: sword, arrows and Light Arrows', 'Mask form: arrows when it shows its back, then sword', 'Incarnation: keep far away, arrows to stun', 'Wrath: arrows, then close in while it is down'], unsure: 'Fierce Deity is a mask, so leave it off.' },
    { n: 'Traversing the Fortress', p: 10, by: 'All 4 eggs in one sitting without the Stone Mask. Don’t reload a save halfway, and don’t play the Song of Time.', steps: ['Bring 4 bottles if you have them: each one saves a trip', 'Hookshot first, from the same fortress', 'Bow to stun guards, and the beehive trick for the leader', 'Leave the Stone Mask off the whole time'] },
    { n: 'Clock Town Savior', p: 10, by: 'Every sticker in the Notebook. Stickers stay through the Song of Time, but it takes at least 2 cycles: the Priority Mail goes to the postman in one and Madame Aroma in another, and the old lady’s bag shuts the Couple’s Mask.' },
    { n: 'Ghost Hunter', p: 10, by: '6 Big Poes in 6 bottles, into the last night’s grave on the final day. Bottles come back empty after a Song of Time, so fill them in that same cycle.', steps: ['All 6 bottles first', 'Big Poes: Beneath the Well', 'Captain’s Hat, Ikana Graveyard, night 3'] },
    { n: 'Explosive Treasure Hunter', p: 10, by: '400 rupees in Termina Field with only the Blast Mask, and no holes on the way.', steps: ['A wallet that fits them: Giant’s holds 500', 'Hylian Shield up as it goes off takes no damage', 'Empty your wallet in the bank first'], unsure: 'What resets the count apart from entering a hole.' },
    { n: 'Stray Fairy Savior', p: 50, by: 'All 60 temple fairies in one cycle. Every temple’s count goes back to nothing at the Song of Time, so plan it as its own cycle with every item in hand.' },
    { n: 'Boom Goes The... Spring', p: 5, miss: 'Probably getting your first Powder Keg in winter.', by: 'Once you have it the Powder Keg stays in your bag through every Song of Time, so you only get it for the first time once. Beat Goht first, then take the keg test in spring.', unsure: 'The site marks it missable without saying why. This also clashes with the Three-Day Challenge, which needs a keg on day 1: use another save.' },
    { n: 'Secret Society of Justice', p: 5, miss: 'Getting the Notebook without the hide-and-seek game.', by: 'There are two ways to get the Notebook. Win hide and seek again as human Link, and do it before going through the Bombers’ Hideout: walking out of there hands you the Notebook too, and you only ever get it once.' },
    { n: 'Precision Postman', p: 5, by: 'Bunny Hood off. Count along: the postman’s clock runs in real seconds.' },
    { n: 'Dog Race 500', p: 10, by: 'Win 150 or more with the Mask of Truth off, so bet 50 and come first.' },
    { n: 'Blind Adventurer', p: 10, by: 'The unseen ladder in Mountain Village, in winter, without using the Lens. After Goht it’s spring for that cycle; the next cycle is winter again.' },
    { n: 'Gifts for Majora', p: 10, by: 'Six things carried to the moon at once, so all 6 bottles in one cycle. Hot Spring Water cools down, so fetch it last.' },
    { n: 'Full Power', p: 25, by: 'All 52 pieces and all 4 Containers. It can’t share a save with the three-heart run until that one is done.' },
    { n: 'Winged Thief', p: 1, by: 'Let Takkuri, the bird by Milk Road, steal your sword. Buy it back in the Curiosity Shop at night.' },
  ];

  // The Three-Day Challenge as checkpoints, hours in game time. Milestones, not inputs.
  const THREE = [
    ['0', 'Opening', 'As Deku Link: town fairy for magic, Bombers’ code, Moon’s Tear, Land Title Deed, the Ocarina. Play the Song of Time. That was the one you get.'],
    ['1 6:00', 'Slow time at once', 'Song of Time backwards: time runs at about a third of the speed. Play it again after every owl save.'],
    ['1 8:00', 'Swamp', 'Koume and the bottle, Deku Palace for the Sonata, into Woodfall Temple. The Bow is what the mountain needs.'],
    ['1 13:00', 'Mountain', 'Lens of Truth, Darmani, Goron Mask. Then the Powder Keg test in Goron Village.'],
    ['1 18:00', 'Epona, or it’s over', 'Keg on the Milk Road boulder and learn Epona’s Song from Romani as human Link before 18:00 on day 1. Great Bay and Ikana both need the horse.'],
    ['1 5:59', 'Song of Storms', 'Ride to Ikana Graveyard, win the Captain’s Hat and open night 1’s grave before dawn. That grave is only there on night 1, and Ikana Canyon needs its song.'],
    ['2 18:00', 'First two temples', 'Odolwa and Goht down. Garo’s Mask from the Gorman Track, open 6:00 to 18:00.'],
    ['2 5:59', 'Great Bay', 'Mikau, Hookshot, the 4 fortress eggs and 3 at Pinnacle Rock, Ice Arrows, Gyorg.'],
    ['3 0:00', 'Ikana', 'Storms for the river, Gibdo Mask, the well, Mirror Shield, Elegy, Light Arrows, Twinmold.'],
    ['3 5:30', 'Clock Tower', 'Open from midnight. Oath to Order on the roof, then the moon. The clock stops there.'],
  ];

  const REGIONS = { 0: 'Mayor’s Residence', 1: 'Majora’s Lair', 2: 'Potion Shop', 3: 'Ranch House', 4: 'Honey and Darling’s', 5: 'Beneath the Graveyard', 6: 'Southern Swamp', 7: 'Curiosity Shop', 10: 'A hole in the ground', 16: 'Ikana Canyon', 17: 'Pirates’ Fortress', 18: 'Milk Bar', 19: 'Stone Tower Temple', 20: 'Treasure Chest Shop', 21: 'Stone Tower Temple, upside down', 22: 'Clock Tower roof', 23: 'Below Clock Town', 24: 'Woodfall Temple', 25: 'Path to Mountain Village', 26: 'Ikana Castle', 27: 'Deku Playground', 28: 'Odolwa’s Lair', 29: 'Shooting Gallery', 30: 'Snowhead Temple', 31: 'Milk Road', 32: 'Pirates’ Fortress', 33: 'Swamp Shooting Gallery', 34: 'Pinnacle Rock', 35: 'Fairy Fountain', 36: 'Swamp Spider House', 37: 'Ocean Spider House', 38: 'Observatory', 39: 'The Moon', 40: 'Deku Palace', 41: 'Smithy', 42: 'Termina Field', 43: 'Post Office', 44: 'Marine Lab', 45: 'Dampé’s House', 47: 'Goron Shrine', 48: 'Zora Hall', 49: 'Trading Post', 50: 'Romani Ranch', 51: 'Twinmold’s Lair', 52: 'Great Bay Coast', 53: 'Zora Cape', 54: 'Lottery Shop', 56: 'Pirates’ Fortress', 57: 'Fisherman’s Hut', 58: 'Goron Shop', 59: 'Deku King’s Chamber', 60: 'The Moon', 61: 'Road to the Swamp', 62: 'Doggy Racetrack', 63: 'Cucco Shack', 64: 'Ikana Graveyard', 65: 'Goht’s Lair', 66: 'Southern Swamp', 67: 'Woodfall', 68: 'The Moon', 69: 'Goron Village', 70: 'Great Bay Temple', 71: 'Waterfall Rapids', 72: 'Beneath the Well', 73: 'Zora Hall', 74: 'Goron Village', 75: 'Goron Graveyard', 76: 'Sakon’s Hideout', 77: 'Mountain Village', 78: 'Spirit House', 79: 'Deku Shrine', 80: 'Road to Ikana', 81: 'Swordsman’s School', 82: 'Music Box House', 83: 'Igos’s Throne Room', 84: 'Tourist Center', 85: 'Stone Tower', 86: 'Stone Tower, upside down', 87: 'Mountain Village', 88: 'Path to Snowhead', 89: 'Snowhead', 90: 'Path to Goron Village', 91: 'Path to Goron Village', 92: 'Gyorg’s Lair', 93: 'Secret Shrine', 94: 'Stock Pot Inn', 96: 'Clock Tower', 97: 'Woods of Mystery', 98: 'Lost Woods', 99: 'The Moon', 100: 'The Moon', 101: 'Bomb Shop', 102: 'Giants’ Chamber', 103: 'Gorman Track', 104: 'Goron Racetrack', 105: 'East Clock Town', 106: 'West Clock Town', 107: 'North Clock Town', 108: 'South Clock Town', 109: 'Laundry Pool' };

  const SONGS = [[12, 'Song of Time'], [13, 'Song of Healing'], [14, 'Epona’s Song'], [15, 'Song of Soaring'], [16, 'Song of Storms'], [6, 'Sonata of Awakening'], [7, 'Goron Lullaby'], [8, 'New Wave Bossa Nova'], [9, 'Elegy of Emptiness'], [10, 'Oath to Order']];
  const ITEMS = [[0, 'Ocarina of Time'], [1, 'Hero’s Bow'], [2, 'Fire Arrows'], [3, 'Ice Arrows'], [4, 'Light Arrows'], [6, 'Bombs'], [7, 'Bombchu'], [8, 'Deku Sticks'], [9, 'Deku Nuts'], [10, 'Magic Beans'], [12, 'Powder Keg'], [13, 'Pictograph Box'], [14, 'Lens of Truth'], [15, 'Hookshot'], [16, 'Great Fairy’s Sword']];
  const OWLS = ['Great Bay Coast', 'Zora Cape', 'Snowhead', 'Mountain Village', 'Clock Town', 'Milk Road', 'Woodfall', 'Southern Swamp', 'Ikana Canyon', 'Stone Tower'];

  root.GTMajoraData = { AT: '2026-12-29', EVENTS, MASKS, HEARTS, DUNGEONS, ACHIEVEMENTS, CARDS, THREE, REGIONS, SONGS, ITEMS, OWLS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
