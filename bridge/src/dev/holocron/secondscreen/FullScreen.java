package dev.holocron.secondscreen;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Parcel;
import android.os.RemoteException;

/**
 * Gets the page the whole screen, without a tap: a Trusted Web Activity in immersive mode, which is a Custom Tab
 * the browser shows without its bar. It only does that for a site that names this app and its signing key in
 * /.well-known/assetlinks.json, which it checks itself.
 *
 * One of these per opening: made early, so the browser wakes up while we wait for the game, and closed once the
 * page is up. The browser is asked over a raw Binder, to stay without libraries. The numbers and the order things
 * are written in come from AndroidX's ICustomTabsService.aidl and ICustomTabsCallback.aidl.
 */
final class FullScreen implements ServiceConnection {
    private static final String ACTION = "android.support.customtabs.action.CustomTabsService",
        SERVICE = "android.support.customtabs.ICustomTabsService", CALLBACK = "android.support.customtabs.ICustomTabsCallback";
    private static final int WARM_UP = IBinder.FIRST_CALL_TRANSACTION + 1, NEW_SESSION = IBinder.FIRST_CALL_TRANSACTION + 2,
        CHECK_SITE = IBinder.FIRST_CALL_TRANSACTION + 8, SITE_CHECKED = IBinder.FIRST_CALL_TRANSACTION + 5,
        LAST_NEWS = IBinder.FIRST_CALL_TRANSACTION + 99, HANDLE_ALL_URLS = 2;

    private final Context app;
    private final SharedPreferences saved;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final FullOrTab choice;
    private final String browser, trusted;   // the second: where this browser's yes for this site is kept
    private final Runnable late;

    FullScreen(Context c) {
        app = c.getApplicationContext();
        saved = app.getSharedPreferences("fullscreen", Context.MODE_PRIVATE);
        browser = browser(app.getPackageManager());
        trusted = browser + " " + MainActivity.SITE;
        choice = new FullOrTab(saved.getBoolean(trusted, false));
        late = choice::late;
        boolean found = false;
        // Off the main thread: a browser that hangs must not hang the app, or the clock below.
        try { found = browser != null && app.bindService(new Intent(ACTION).setPackage(browser), Context.BIND_AUTO_CREATE, r -> new Thread(r, "browser").start(), this); }
        catch (RuntimeException e) { /* not for us: the plain tab */ }
        if (found) main.postDelayed(late, FullOrTab.WAIT_MS); else choice.late();
    }

    /** Main thread. Answers there too: by FullOrTab.WAIT_MS after this object was made, or at once when that has passed. */
    void ask(FullOrTab.Answer a) { choice.ask(a); }

    void close() {
        choice.ask(null);
        main.removeCallbacks(late);
        try { app.unbindService(this); } catch (IllegalArgumentException e) { /* never got bound */ }
    }

    /** The plain tab's intent, made full screen. */
    Intent fill(Intent tab) {
        Bundle session = new Bundle(), mode = new Bundle();
        session.putBinder("android.support.customtabs.extra.SESSION", name);
        mode.putInt("androidx.browser.trusted.displaymode.KEY_ID", 1);              // immersive
        mode.putBoolean("androidx.browser.trusted.displaymode.KEY_STICKY", true);   // a swipe only shows the system's bars for a moment
        mode.putInt("androidx.browser.trusted.displaymode.KEY_CUTOUT_MODE", 0);
        return tab.setPackage(browser).putExtras(session).putExtra("android.support.customtabs.extra.LAUNCH_AS_TRUSTED_WEB_ACTIVITY", true)
            .putExtra("androidx.browser.trusted.extra.DISPLAY_MODE", mode);
    }

    /** The default browser, where the page has always opened, or else Chrome. Null when neither offers this. */
    private static String browser(PackageManager pm) {
        ResolveInfo usual = pm.resolveActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("http://")), 0);
        for (String p : new String[] {usual == null ? null : usual.activityInfo.packageName, "com.android.chrome"})
            if (p != null && pm.resolveService(new Intent(ACTION).setPackage(p), 0) != null) return p;
        return null;
    }

    // ─── the browser's side, on other threads ───────────────
    @Override public void onServiceConnected(ComponentName c, IBinder b) {
        try {
            call(b, WARM_UP, 0L);   // the site check wants this first, and the page opens sooner for it
            if (!call(b, NEW_SESSION, name)) { main.post(late); return; }
            main.post(choice::session);
            if (!call(b, CHECK_SITE, name, HANDLE_ALL_URLS, Uri.parse(MainActivity.SITE), null)) main.post(() -> choice.site(false));
        } catch (RemoteException | RuntimeException e) { main.post(choice::lost); }
    }
    @Override public void onServiceDisconnected(ComponentName c) { main.post(choice::lost); }
    @Override public void onBindingDied(ComponentName c) { main.post(choice::lost); main.post(late); }
    @Override public void onNullBinding(ComponentName c) { main.post(late); }

    /** Asks the browser something that takes these and answers yes or no. */
    private static boolean call(IBinder b, int code, Object... args) throws RemoteException {
        Parcel in = Parcel.obtain(), out = Parcel.obtain();
        try {
            in.writeInterfaceToken(SERVICE);
            for (Object a : args)
                if (a instanceof Long) in.writeLong((Long) a);
                else if (a instanceof Integer) in.writeInt((Integer) a);
                else if (a instanceof IBinder) in.writeStrongBinder((IBinder) a);
                else in.writeTypedObject((Uri) a, 0);   // or a null
            if (!b.transact(code, in, out, 0)) return false;
            out.readException();
            return out.readInt() != 0;
        } finally { in.recycle(); out.recycle(); }
    }

    /** Names this opening to the browser, and hears what it found. New each time, so a page never lands in an old, closing one. */
    private final Binder name = new Binder() {
        @Override protected boolean onTransact(int code, Parcel in, Parcel out, int flags) throws RemoteException {
            if (code < IBinder.FIRST_CALL_TRANSACTION || code > LAST_NEWS) return super.onTransact(code, in, out, flags);
            in.enforceInterface(CALLBACK);
            if (code == SITE_CHECKED && in.readInt() == HANDLE_ALL_URLS) {
                in.readTypedObject(Uri.CREATOR);
                boolean ours = in.readInt() != 0;
                saved.edit().putBoolean(trusted, ours).apply();   // may come after the page is open: then it's for next time
                main.post(() -> choice.site(ours));
            }
            if (out != null) { out.writeNoException(); out.writeInt(0); }   // some of it waits for an answer; ours is always "nothing"
            return true;
        }
    };
}
