package dev.holocron.secondscreen;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Opened on the bottom screen, by Cocoon as a game's Companion App or by a game's icon, this goes straight to
 * the page. Anywhere else, and once the page is closed, it's a panel: one switch, whether the game is being
 * read, and a way to the page.
 *
 * The page is a browser tab inside this app's own task (a Custom Tab), so the launcher sees one app on the
 * bottom screen while the page keeps the browser's sign-in. It fills the screen when the browser agrees to that in
 * time (FullScreen), and has the browser's bar when it doesn't.
 */
public class MainActivity extends Activity {
    static final String SITE = "https://family-holocron.pages.dev", PAGE = SITE + "/game-tracker/companion.html";
    /** Extras: the page's own address part ("#id=56", or "" for whatever it was on); open it wherever we are; only the panel. */
    static final String AT = "at", OPEN = "open", PANEL = "panel";
    private int turn;                       // a newer call ends an older one's wait
    private boolean shown, asked, opened;   // on screen, or called there; the page is about to open; it was just opened
    private FullScreen full;                // while the browser is being asked for the whole screen
    private final Handler tick = new Handler(Looper.getMainLooper());
    private TextView status;
    private Button toggle;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        col.setPadding(pad, pad, pad, pad);
        status = text(20);
        toggle = new Button(this);
        toggle.setOnClickListener(v -> {
            Intent i = new Intent(this, BridgeService.class);
            if (BridgeService.bridge != null) stopService(i); else startForegroundService(i);
            tick.postDelayed(this::paint, 200);
        });
        Button open = new Button(this);
        open.setText("Open the second screen");
        open.setOnClickListener(v -> Screens.go(this, new Intent(this, MainActivity.class).putExtra(AT, ""), Screens.bottom(this), null));
        TextView help = text(15);
        help.setText("In RetroArch: Settings, Network, Network Commands: On.\n\nThis app only reads the game's memory. It has no way to change it, so it can't turn hardcore off.\n\nRetroArch listens for those commands on your whole Wi-Fi, not only on this device. Turn them off on Wi-Fi you don't trust.");
        col.addView(status); col.addView(toggle); col.addView(open); col.addView(help);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(col);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
        if (saved == null) arrive(getIntent());
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); arrive(i); }

    private void arrive(Intent i) {
        final int mine = ++turn;
        shown = true;   // or in a moment: a call can come just before onStart. Leaving after it is what ends it.
        leaveBrowser();
        if (i.getBooleanExtra(PANEL, false)) return;
        if (BridgeService.bridge == null) startForegroundService(new Intent(this, BridgeService.class));
        final String at = i.getStringExtra(AT);
        if (at != null || i.getBooleanExtra(OPEN, false) || onBottom()) meetBrowser();
        tick.postDelayed(() -> {   // a moment, so a move to the other screen has landed
            if (mine != turn || isDestroyed()) return;
            boolean wait = at == null && (i.getBooleanExtra(OPEN, false) || onBottom());
            if (shown && (at != null || wait)) meetBrowser(); else leaveBrowser();
            if (shown && at != null) open(at);
            if (wait) new Thread(() -> {   // away or not: he may be back before the game is up
                String found = waitForGame(mine);
                runOnUiThread(() -> { if (mine == turn && shown && !isDestroyed()) open(found); });
            }, "wait").start();
        }, 250);
    }

    private void meetBrowser() { if (full == null) full = new FullScreen(this); }
    private void leaveBrowser() { if (full != null) full.close(); full = null; }

    private boolean onBottom() { return getWindowManager().getDefaultDisplay().getDisplayId() != Display.DEFAULT_DISPLAY; }

    /** The launcher opens us right after the game, so give that a moment to load. Then the page opens either way. */
    private String waitForGame(int mine) {
        for (long end = System.currentTimeMillis() + 8000; mine == turn && System.currentTimeMillis() < end; Screens.pause(300)) {
            String s = Bridge.status(Bridge.RETROARCH_PORT);
            if (Bridge.phase(s) == Bridge.IN_GAME) return pageOf(Bridge.game(s));
        }
        return "";
    }

    /** The running game's own page, when one of the game icons is for it. */
    private String pageOf(String game) {
        PackageManager pm = getPackageManager();
        try {
            PackageInfo us = pm.getPackageInfo(getPackageName(), PackageManager.GET_ACTIVITIES | PackageManager.GET_META_DATA);
            for (ActivityInfo a : us.activities)
                if (a.metaData != null && a.metaData.getString("page") != null && game.startsWith(a.loadLabel(pm).toString())) return a.metaData.getString("page");
        } catch (PackageManager.NameNotFoundException e) { /* that's us */ }
        return "";
    }

    /** Opens the page as soon as it's known how. Leaving in that moment means never mind (onStop). */
    private void open(String at) {
        final int mine = turn;
        meetBrowser();
        asked = true;
        full.ask(whole -> {
            if (mine != turn || !asked || isDestroyed()) return;
            asked = false;
            if (whole && start(full.fill(tab(at))) || start(tab(at))) return;
            leaveBrowser();
            status.setText("No browser found on this device.");
        });
    }

    private static Intent tab(String at) {
        Bundle tab = new Bundle();
        tab.putBinder("android.support.customtabs.extra.SESSION", null);   // what makes it a Custom Tab
        tab.putBoolean("android.support.customtabs.extra.ENABLE_URLBAR_HIDING", true);
        tab.putInt("androidx.browser.customtabs.extra.COLOR_SCHEME", 2);   // dark
        return new Intent(Intent.ACTION_VIEW, Uri.parse(PAGE + at)).putExtras(tab);
    }

    private boolean start(Intent page) {
        try { startActivity(page); return opened = true; }
        catch (ActivityNotFoundException | SecurityException e) { return false; }
    }

    @Override protected void onStart() { super.onStart(); shown = true; Screens.keepButtons(); }
    @Override protected void onStop() {
        super.onStop();
        shown = false;
        if (opened && Screens.bottom(this) != Display.DEFAULT_DISPLAY) Screens.buttonsToGame(this);   // the page has the screen now
        leaveBrowser();   // its page is up, or he left
        opened = asked = false;
    }
    @Override protected void onDestroy() { super.onDestroy(); leaveBrowser(); }

    private TextView text(int sp) {
        TextView t = new TextView(this);
        t.setTextSize(sp);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 16, 0, 16);
        return t;
    }

    private final Runnable loop = new Runnable() { @Override public void run() { paint(); tick.postDelayed(this, 1000); } };
    @Override protected void onResume() { super.onResume(); tick.post(loop); }
    @Override protected void onPause() { super.onPause(); tick.removeCallbacks(loop); }

    private void paint() {
        Bridge b = BridgeService.bridge;
        boolean reading = b != null && System.currentTimeMillis() - b.lastRead() < 5000;
        status.setText(BridgeService.problem != null ? BridgeService.problem : b == null ? "Off" : reading ? "On, reading the game" : "On, waiting for the page and a game");
        toggle.setText(b == null ? "Turn on" : "Turn off");
    }
}
