package dev.holocron.secondscreen;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.Display;

/**
 * A game's own icon: opens the game's page on the bottom screen and the game on the top one.
 *
 * It never restarts a running game. RetroArch quits at once when asked for a different game than the one
 * it was started with, and one picked from its own History counts as different. So unless it's closed or
 * sitting in its menu, it is only brought to the front. One that has never answered is brought to the front
 * first, and only gets the game once it says it's in its menu.
 */
public class PlayActivity extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (saved != null) { finish(); return; }
        final Bundle game;
        try { game = getPackageManager().getActivityInfo(getComponentName(), PackageManager.GET_META_DATA).metaData; }
        catch (PackageManager.NameNotFoundException e) { finish(); return; }
        if (game == null) { finish(); return; }
        Screens.go(this, new Intent(this, MainActivity.class).putExtra(MainActivity.AT, game.getString("page")), Screens.bottom(this), null);
        new Thread(() -> {
            int phase = Bridge.phase(Bridge.RETROARCH_PORT);
            boolean load = Bridge.mayLoad(phase, Screens.answered(this, phase));
            runOnUiThread(() -> { if (!isDestroyed()) { play(this, game, load); finish(); } });
            if (load || phase != Bridge.CLOSED) return;
            Context app = getApplicationContext();
            for (long end = System.currentTimeMillis() + 10000; System.currentTimeMillis() < end; Screens.pause(400)) {
                phase = Bridge.phase(Bridge.RETROARCH_PORT);
                if (phase == Bridge.CLOSED) continue;
                Screens.answered(app, phase);
                if (phase == Bridge.MENU) play(app, game, true);
                return;
            }
        }).start();
    }

    private static void play(Context c, Bundle game, boolean load) {
        Intent i = Screens.retroarch();
        if (load) i   // what RetroArch's own start screen and other launchers pass
            .putExtra("ROM", Screens.FILES + "/T/roms/" + game.getString("rom"))
            .putExtra("LIBRETRO", "/data/user/0/" + Screens.RETROARCH + "/cores/" + game.getString("core") + "_libretro_android.so")
            .putExtra("CONFIGFILE", Screens.FILES + "/retroarch.cfg")
            .putExtra("IME", "com.android.inputmethod.latin/.LatinIME")
            .putExtra("DATADIR", "/data/user/0/" + Screens.RETROARCH)
            .putExtra("SDCARD", "/storage/emulated/0")
            .putExtra("EXTERNAL", Screens.FILES);
        Screens.go(c, i, Display.DEFAULT_DISPLAY, "RetroArch (AArch64) isn't on this device.");
    }
}
