# Second Screen bridge

A small Android app for the AYN Thor. A web page can't talk to RetroArch, so this sits between
them: `../companion.html` asks it over `127.0.0.1:55380`, and it asks RetroArch over the network
command port, `127.0.0.1:55355`.

**It can only read.** RetroArch turns hardcore off when anything writes memory, so the only two
commands in here are `GET_STATUS` and `READ_CORE_RAM`, and a test checks nothing else is ever sent.
It answers `https://family-holocron.pages.dev` and no other site, and isn't reachable from the network.
One read takes up to 24 ranges (12 before 1.4); `/v1/status` says how many. RetroArch answers about one a frame.

RetroAchievements' published rules (read 2026-12-22) forbid changing memory, cheats, and "memory
editors, debuggers" in hardcore. They say nothing about read-only companions, so that is not the
same as permission. The page keeps enemy HP off until asked for.

## Using it

1. Install the APK and open **Second Screen**. Leave it on.
2. RetroArch: Settings, Network, Network Commands: On. Needs a RetroArch newer than 1.22.2: in the 1.22
   releases for Android the switch shows but does nothing and its port reads 0 (libretro/RetroArch#19568).
3. Start the game with achievements on, open the app on the bottom screen, tap **Connect** on the page's Live tab.

Do that once. RetroArch keeps the setting and the page remembers Connect, so from then on either of these is enough:

### By itself, from Cocoon

In Cocoon, press Y on the game, then **Edit**, **Companion app**, **Second Screen**. From then on, starting
that game also opens this app on the bottom screen: it turns the bridge on, waits up to 8 seconds for the game
to load, opens the page (on that game, when it has an icon here), and brings the game to the front again so
the Thor's buttons go to it. The game has to run in a RetroArch the bridge can read (step 2): RetroArch (AArch64),
which Cocoon calls "RetroArch (64 bits)", with the same file name its saves were made under.

A new console goes in first: Start, **Cocoon settings**, **Library & data**, **Platforms**, **+**. Then open it in
that list to pick the player and the folder, and run **Rescan games**. Super Mario Bros. 3 was added this way, with
"RetroArch (64 bits) - fceumm".

Cocoon hands RetroArch the new game even while another one is running, and anything not saved in that one is lost.

### Or in one tap

The **Super Mario RPG**, **Super Mario Bros. 3** and **Super Mario World 2 - Yoshi's Island** icons do the same and start the game too. They
bring a running game back rather than starting it again: RetroArch is opened first, and only gets the game once it
says it's in its menu. That costs a few seconds from closed, and means a running game can't be lost. They expect RetroArch (AArch64) with
the game in its own files; each game is one `activity-alias` in the manifest. The label has to be how the
game's file name starts. While another game is running, an icon only says to close that one first.

These icons show in a launcher that lists every icon an app has. Cocoon 3.13 lists one per app, so there it's only
**Second Screen**: use the companion app setting above.

NES games need achievements on and signed in: without them RetroArch shares only the console's own 2 KB.

Opened by hand on the top screen, or from its notification, the app only shows its panel. Cocoon sees one app on
the bottom screen.

Both were tried on an emulator with two screens and a stand-in for RetroArch (Android 13, 2026-12-24). On a Thor the
icons were tried with a game already running (same day), not yet from closed.

### Now playing, on a home screen (1.7)

A widget with the tracker's Now Playing: the last game played as a big cover, up to three more below it. Tapping it
opens the tracker. It has nothing to do with the bridge, which can stay off.

In Cocoon: select a tile, Start, **New**, **New widget**, **Android widget**, **Now playing**, **Create**. It takes that tile's
place; the D-pad moves it, A drops it, B is done. Go two pages away and back once, because Cocoon keeps showing the first
picture until then.

- It reads `games.json` and `covers.json` from the public GitHub Pages copy, when it's added and then about every half
  hour while the device is awake. Nothing is sent. Offline it keeps the last picture.
- Android holds back an app nobody has ever opened: open Second Screen once, or only the first numbers come.
- Switching presets in Cocoon 3.13 loses it (it says "Tap to bind", and tapping does nothing): remove it and add it again.

Tried in Cocoon 3.13 on an emulator (Android 13, 2026-12-25), not yet on a Thor. The letters are Nunito (`NUNITO-OFL.txt`).

### The page's own window (1.4)

On the bottom screen the page is a window of the app (`PageActivity.java`, a WebView) and fills the screen.

- **A tap doesn't take the buttons.** Android gives them to one screen at a time, and a browser takes them with the
  first tap. This window says it doesn't want them while the other screen has them. When it does get them (just
  opened, a list popped up, Back from the edge of the screen) it takes them, because buttons without a window to go
  to freeze an app, and a running game is brought to the front again right after.
- That last part needs a game the bridge can read. With any other game, touch the top screen once after the page has
  opened; from then on taps leave the buttons there too.
- **Typing** needs the buttons here: they come with the cursor in a text field, and go back when it leaves, when the
  keyboard is closed, or when the game is touched.
- **Only the tracker's site opens in it.** Any other link goes to the browser. No files, no other apps' content, and
  plain http only to the bridge (`res/xml/network.xml`).
- **It keeps its own things.** What the browser remembered (Connect, the sign-in, an art pack) has to be done once more.
- **Signing in** happens in the browser, because this window has no passkeys. `SecondScreen.signIn()` opens the page
  there with `#app=<code>`; after the unlock, a link brings the session back:
  `intent://signed-in#Intent;scheme=secondscreen;package=dev.holocron.secondscreen;S.code=..;S.session=..;S.sites=..;end`
  It counts with the last code given out, once, for ten minutes (`Site.java`). Anything else is ignored.
  `SecondScreen.version()` is the only other thing the page can ask of the app.
- **When it can't,** the page is a Custom Tab as before 1.4: on the top screen, on a device with one screen or older
  than Android 11, without a WebView, or when the WebView crashes. Without internet it says so, with a way to try
  again; once it has been opened, the site's service worker opens it offline too.

Seen on a real Thor (2026-12-23, RetroArch nightly of 2026-12-22 with its Snes9x core):

- Everything on the Live tab matched the game's own menus, twice, with a restart in between, and in a
  boss fight. RetroAchievements doesn't have to be signed in for the memory to be readable.
- That RetroArch draws its touch controls on the bottom screen, over the page. Turn off **Display
  Overlay** (On-Screen Overlay settings).
- Touching the bottom screen doesn't pause the game, but with the page in a browser the Thor then sends its
  buttons to the bottom screen until the top one is touched. That is what the app's own window is for.
- The page keeps the bottom screen awake.

RetroArch's command port listens on the whole network, not just the device, and anything that can
reach it could also write. That is RetroArch's own behaviour; turn Network Commands off on Wi-Fi you
don't trust.

## Building

`build.sh` runs the tests, then builds `out/second-screen.apk` with a JDK 17 and the Android SDK's
build-tools and platform 34 (no Gradle). `build.sh test` only runs the tests. Paths are at the top of
the script. Sign with the same key every time or the update won't install.
