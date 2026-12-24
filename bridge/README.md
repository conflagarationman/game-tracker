# Second Screen bridge

A small Android app for the AYN Thor. A web page can't talk to RetroArch, so this sits between
them: `../companion.html` asks it over `127.0.0.1:55380`, and it asks RetroArch over the network
command port, `127.0.0.1:55355`.

**It can only read.** RetroArch turns hardcore off when anything writes memory, so the only two
commands in here are `GET_STATUS` and `READ_CORE_RAM`, and a test checks nothing else is ever sent.
It answers `https://family-holocron.pages.dev` and no other site, and isn't reachable from the network.

RetroAchievements' published rules (read 2026-12-22) forbid changing memory, cheats, and "memory
editors, debuggers" in hardcore. They say nothing about read-only companions, so that is not the
same as permission. The page keeps enemy HP off until asked for.

## Using it

1. Install the APK and open **Second Screen**. Leave it on.
2. RetroArch: Settings, Network, Network Commands: On. Needs a RetroArch newer than 1.22.2: in the 1.22
   releases for Android the switch shows but does nothing and its port reads 0 (libretro/RetroArch#19568).
3. Start the game with achievements on, open `companion.html` on the bottom screen, tap **Connect**.

Do that once. RetroArch keeps the setting and the page remembers Connect, so from then on either of these is enough:

### By itself, from Cocoon

In Cocoon, press Y on the game, then **Edit**, **Companion App**, **Second Screen**. From then on, starting
that game also opens this app on the bottom screen: it turns the bridge on, waits up to 8 seconds for the game
to load, opens the page (on that game, when it has an icon here), and brings the game to the front again so
the Thor's buttons go to it. The game has to run in a RetroArch the bridge can read (step 2). For Super Mario
RPG that is RetroArch (AArch64), with the same file name its saves were made under.

### Or in one tap

The **Super Mario RPG** icon does the same and starts the game too. It brings a running game back rather than
starting it again: it only loads the game when RetroArch says it's in its menu, or is closed after having
answered this app before. With Network Commands off a running game looks closed, so leave it on. It expects
RetroArch (AArch64) with the game in its own files; each game is one `activity-alias` in the manifest. The
label has to be how the game's file name starts.

Opened by hand on the top screen, or from its notification, the app only shows its panel. The page is a Custom
Tab in the app's own task: the browser's sign-in carries over, and Cocoon sees one app on the bottom screen.

Both were tried on an emulator with two screens and a stand-in for RetroArch (Android 13, 2026-12-23), not on
a Thor yet.

Seen on a real Thor (2026-12-23, RetroArch nightly of 2026-12-22 with its Snes9x core):

- Everything on the Live tab matched the game's own menus, twice, with a restart in between, and in a
  boss fight. RetroAchievements doesn't have to be signed in for the memory to be readable.
- That RetroArch draws its touch controls on the bottom screen, over the page. Turn off **Display
  Overlay** (On-Screen Overlay settings).
- Touching the bottom screen doesn't pause the game, but the Thor then sends its buttons to the bottom
  screen until the top one is touched. Its own Focus Mode set to Top screen fixes that.
- The page keeps the bottom screen awake.

RetroArch's command port listens on the whole network, not just the device, and anything that can
reach it could also write. That is RetroArch's own behaviour; turn Network Commands off on Wi-Fi you
don't trust.

## Building

`build.sh` runs the tests, then builds `out/second-screen.apk` with a JDK 17 and the Android SDK's
build-tools and platform 34 (no Gradle). `build.sh test` only runs the tests. Paths are at the top of
the script. Sign with the same key every time or the update won't install.
