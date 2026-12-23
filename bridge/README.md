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

The **Super Mario RPG** icon does all three in one tap: bridge on, page on the bottom screen, game on the
top one. It brings a running game back rather than starting it again. It expects RetroArch (AArch64) with
the game in its own files; each game is one `activity-alias` in the manifest. Not tried on a Thor yet.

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
