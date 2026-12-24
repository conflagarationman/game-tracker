package dev.holocron.secondscreen;

import android.app.ActivityOptions;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.hardware.display.DisplayManager;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.widget.Toast;

/** Two screens: the game on the top one, the page on the bottom one. */
final class Screens {
    static final String RETROARCH = "com.retroarch.aarch64", FILES = "/storage/emulated/0/Android/data/" + RETROARCH + "/files";

    /** The other screen, or the only one. */
    static int bottom(Context c) {
        for (Display d : c.getSystemService(DisplayManager.class).getDisplays()) if (d.getDisplayId() != Display.DEFAULT_DISPLAY) return d.getDisplayId();
        return Display.DEFAULT_DISPLAY;
    }

    /** RetroArch's game screen. Without extras this only brings a running one to the front. */
    static Intent retroarch() { return new Intent().setComponent(new ComponentName(RETROARCH, "com.retroarch.browser.retroactivity.RetroActivityFuture")); }

    static void go(Context c, Intent i, int display, String missing) {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            try { c.startActivity(i, ActivityOptions.makeBasic().setLaunchDisplayId(display).toBundle()); }
            catch (SecurityException e) { c.startActivity(i); }   // that screen isn't ours to pick
        } catch (RuntimeException e) {
            if (missing != null) new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(c.getApplicationContext(), missing, Toast.LENGTH_LONG).show());
        }
    }

    /**
     * The Thor sends its buttons to the screen that was opened or touched last, and the page opens after the
     * game. So once a game answers, it is brought to the front again. A closed RetroArch is never started here.
     */
    static void buttonsToGame(Context c) {
        final Context app = c.getApplicationContext();
        final int mine = ++giving;
        new Thread(() -> {
            for (long end = System.currentTimeMillis() + 8000; mine == giving && System.currentTimeMillis() < end; pause(400))
                if (Bridge.phase(Bridge.RETROARCH_PORT) == Bridge.IN_GAME) {
                    if (mine == giving) go(app, retroarch().addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION), Display.DEFAULT_DISPLAY, null);
                    return;
                }
        }, "buttons").start();
    }
    /** The page is gone, or he's on this app: leave the screens alone. */
    static void keepButtons() { giving++; }
    private static volatile int giving;

    static void pause(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
}
