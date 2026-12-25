package dev.holocron.secondscreen;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.Display;
import android.widget.Toast;

/**
 * A game's own icon: opens the game's page on the bottom screen and the game on the top one.
 *
 * It never restarts a running game. RetroArch quits at once when asked for a different game than the one
 * it was started with, and one picked from its own History counts as different. So it is brought to the front
 * first, and only gets the game once it says it's in its menu. When another game is running, that one comes up,
 * and a line says to close it first.
 */
public class PlayActivity extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (saved != null) { finish(); return; }
        final Bundle game;
        final String name;
        try {
            ActivityInfo me = getPackageManager().getActivityInfo(getComponentName(), PackageManager.GET_META_DATA);
            game = me.metaData; name = me.loadLabel(getPackageManager()).toString();
        }
        catch (PackageManager.NameNotFoundException e) { finish(); return; }
        if (game == null) { finish(); return; }
        new Thread(() -> {
            String status = Bridge.status(Bridge.RETROARCH_PORT);
            int phase = Bridge.phase(status);
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                Intent page = new Intent(this, MainActivity.class).putExtra(MainActivity.OPEN, true);
                if (phase != Bridge.IN_GAME) page.putExtra(MainActivity.AT, game.getString("page"));   // else the page finds out which game that is
                Screens.go(this, page, Screens.bottom(this), null);
                play(this, game, Bridge.mayLoad(phase));
                closeFirst(getApplicationContext(), name, status);
                finish();
            });
            if (phase == Bridge.MENU || phase == Bridge.IN_GAME) return;
            Context app = getApplicationContext();
            for (long end = System.currentTimeMillis() + 10000; System.currentTimeMillis() < end; Screens.pause(300)) {
                String then = Bridge.status(Bridge.RETROARCH_PORT);   // starting up it refuses first, then may say nothing
                int now = Bridge.phase(then);
                if (Bridge.mayLoad(now)) play(app, game, true);
                if (now == Bridge.IN_GAME) runOnUiThread(() -> closeFirst(app, name, then));   // a game in the background only answers once it's in front
                if (now == Bridge.MENU || now == Bridge.IN_GAME) return;
            }
        }, "play").start();
    }

    private static void closeFirst(Context c, String name, String status) {
        String other = Bridge.otherThan(name, status);
        if (!other.isEmpty()) Toast.makeText(c, "Close " + other + " first, it's still running.", Toast.LENGTH_LONG).show();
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
