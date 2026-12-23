package dev.holocron.secondscreen;

import android.app.Activity;
import android.app.ActivityOptions;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.Display;
import android.widget.Toast;

/**
 * A game's own icon: turns the bridge on, opens the game's page on the bottom screen and the game on
 * the top one. The game goes last, so the buttons are its own from the start.
 *
 * It never restarts a running game. RetroArch quits at once when asked for a different game than the one
 * it was started with, and one picked from its own History counts as different. So unless it's closed or
 * sitting in its menu, it is only brought to the front.
 */
public class PlayActivity extends Activity {
    static final String RETROARCH = "com.retroarch.aarch64", FILES = "/storage/emulated/0/Android/data/" + RETROARCH + "/files";

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (saved != null) { finish(); return; }
        final Bundle game;
        try { game = getPackageManager().getActivityInfo(getComponentName(), PackageManager.GET_META_DATA).metaData; }
        catch (PackageManager.NameNotFoundException e) { finish(); return; }
        if (game == null) { finish(); return; }
        startForegroundService(new Intent(this, BridgeService.class));
        go(new Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.PAGE + game.getString("page")))
            .putExtra("com.android.browser.application_id", getPackageName()), bottom(), "No browser found on this device.");   // the same tab each time
        new Thread(() -> {
            int phase = Bridge.phase(Bridge.RETROARCH_PORT);
            runOnUiThread(() -> { if (!isDestroyed()) { play(game, phase); finish(); } });
        }).start();
    }

    private void play(Bundle game, int phase) {
        Intent i = new Intent().setComponent(new ComponentName(RETROARCH, "com.retroarch.browser.retroactivity.RetroActivityFuture"));
        if (phase == Bridge.CLOSED || phase == Bridge.MENU) i   // what RetroArch's own start screen and other launchers pass
            .putExtra("ROM", FILES + "/T/roms/" + game.getString("rom"))
            .putExtra("LIBRETRO", "/data/user/0/" + RETROARCH + "/cores/" + game.getString("core") + "_libretro_android.so")
            .putExtra("CONFIGFILE", FILES + "/retroarch.cfg")
            .putExtra("IME", "com.android.inputmethod.latin/.LatinIME")
            .putExtra("DATADIR", "/data/user/0/" + RETROARCH)
            .putExtra("SDCARD", "/storage/emulated/0")
            .putExtra("EXTERNAL", FILES);
        go(i, Display.DEFAULT_DISPLAY, "RetroArch (AArch64) isn't on this device.");
    }

    private void go(Intent i, int display, String missing) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            try { startActivity(i, ActivityOptions.makeBasic().setLaunchDisplayId(display).toBundle()); }
            catch (SecurityException e) { startActivity(i); }   // that screen isn't ours to pick
        } catch (RuntimeException e) { Toast.makeText(this, missing, Toast.LENGTH_LONG).show(); }
    }

    /** The other screen, or the only one. */
    private int bottom() {
        for (Display d : getSystemService(DisplayManager.class).getDisplays()) if (d.getDisplayId() != Display.DEFAULT_DISPLAY) return d.getDisplayId();
        return Display.DEFAULT_DISPLAY;
    }
}
