package dev.holocron.secondscreen;

import android.app.ActivityOptions;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.display.DisplayManager;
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
        } catch (RuntimeException e) { if (missing != null) Toast.makeText(c, missing, Toast.LENGTH_LONG).show(); }
    }

    /**
     * The Thor sends its buttons to the screen that was opened or touched last, and the page opens after the
     * game. So once a game answers, it is brought to the front again. A closed RetroArch is never started here.
     */
    static void buttonsToGame(Context c) {
        Context app = c.getApplicationContext();
        new Thread(() -> {
            for (long end = System.currentTimeMillis() + 8000; System.currentTimeMillis() < end; pause(400))
                if (Bridge.phase(Bridge.RETROARCH_PORT) == Bridge.IN_GAME) { answered(app, Bridge.IN_GAME); go(app, retroarch().addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION), Display.DEFAULT_DISPLAY, null); return; }
        }, "buttons").start();
    }

    /** Has RetroArch ever answered on this device, counting now? */
    static boolean answered(Context c, int phase) {
        SharedPreferences p = c.getSharedPreferences("bridge", Context.MODE_PRIVATE);
        if (phase != Bridge.CLOSED && phase != Bridge.ASLEEP) p.edit().putBoolean("answered", true).apply();
        return p.getBoolean("answered", false);
    }

    static void pause(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
}
