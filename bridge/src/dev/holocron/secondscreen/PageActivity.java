package dev.holocron.secondscreen;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The page in the app's own window, on the whole bottom screen. A tap on it doesn't take the buttons away from the
 * game; in a browser the first one does.
 *
 * Android gives the buttons to one screen at a time. While that's the other one, this window doesn't want them
 * (touchOnly), so touching it moves nothing. While it's this one, after opening, a list popping up, Back from the
 * edge of the screen, it does: buttons without a window to go to freeze the app. A running game then gets them
 * back at once. Typing is the exception, it needs them here until the text field is left.
 */
public class PageActivity extends Activity {
    private static final Site signIn = new Site();   // static: opening the browser may cost us the window
    private static final int DARK = 0xFF0D1117;      // the page's own, so nothing flashes while it loads
    private final Handler tick = new Handler(Looper.getMainLooper());
    private WebView web;
    private View lost;                      // "no connection", over the page
    private String at, url, keep;           // where the page starts; what to try again; a session to store once it's there
    private boolean top, typing, keys;      // the buttons come here; a text field has the cursor; the keyboard is up
    private boolean loaded, failed;
    private ValueCallback<Uri[]> picking;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent i = getIntent();
        if (i.getData() != null && !signedIn(i) && saved == null) { finish(); return; }   // saved: it counted the first time, Android is only rebuilding us
        at = i.getStringExtra(MainActivity.AT);
        if (at == null) at = "";
        if (Build.VERSION.SDK_INT < 30) { inBrowser(); return; }   // the ways to hide the bars and hear about the keyboard are newer
        url = Site.PAGE + at;
        touchOnly(true);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setBackgroundDrawable(new ColorDrawable(DARK));
        getWindow().setDecorFitsSystemWindows(false);
        try { web = new WebView(this); } catch (RuntimeException e) { inBrowser(); return; }   // none here, or it's being updated
        web.setBackgroundColor(DARK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> to, FileChooserParams p) {
                // Any file: Android doesn't know .json, and the page checks what it gets.
                try { startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1); }
                catch (ActivityNotFoundException e) { return false; }
                picking = to;
                return true;
            }
        });
        web.addJavascriptInterface(new App(), "SecondScreen");
        FrameLayout all = new FrameLayout(this);
        all.addView(web);
        all.addView(lost = noConnection());
        all.setOnApplyWindowInsetsListener((v, in) -> {   // the keyboard: make room, and closing it ends the typing
            boolean up = in.isVisible(WindowInsets.Type.ime());
            v.setPadding(0, 0, 0, in.getInsets(WindowInsets.Type.ime()).bottom);
            if (keys && !up) stopTyping();
            keys = up;
            return in;
        });
        setContentView(all);
        WindowInsetsController bars = getWindow().getInsetsController();
        bars.hide(WindowInsets.Type.systemBars());
        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        load();
    }

    /** What the page can ask of the app: window.SecondScreen. */
    private class App {
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (PackageManager.NameNotFoundException e) { return ""; }
        }
        /** Face ID needs the browser. It comes back through onNewIntent. */
        @JavascriptInterface public void signIn() {
            runOnUiThread(() -> { if (Site.ours(web.getUrl())) Screens.tab(PageActivity.this, Site.PAGE + "#app=" + signIn.ask(SystemClock.elapsedRealtime())); });
        }
    }

    private class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String to = r.getUrl().toString();
            if (Site.ours(to)) return false;
            if (!r.isForMainFrame()) return true;   // nobody else's page in a frame: SecondScreen would be there too
            if (Site.web(to)) Screens.tab(PageActivity.this, to);
            return true;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) fail(r.getUrl().toString()); }
        @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.cancel(); if (!loaded && Site.ours(e.getUrl())) fail(url); }   // a hotel's Wi-Fi
        @Override public void onPageFinished(WebView v, String done) {
            if (failed) return;
            loaded = true;
            lost.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            if (keep != null) store();
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (d.didCrash()) inBrowser(); else recreate();   // or Android wanted the memory
            return true;
        }
    }

    private void load() { loaded = failed = false; web.loadUrl(url); }
    private void fail(String to) {
        failed = true;
        url = Site.ours(to) ? to : Site.PAGE;
        web.setVisibility(View.INVISIBLE);
        lost.setVisibility(View.VISIBLE);
    }
    /** The way it was before 1.4, through the panel. */
    private void inBrowser() {
        startActivity(new Intent(this, MainActivity.class).putExtra(MainActivity.AT, at).putExtra(MainActivity.BROWSER, true));
        finish();
    }

    // ─── Signing in ─────────────────────────────────────────
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null && signedIn(i) && loaded) store();
    }
    private boolean signedIn(Intent i) {
        String session = i.getStringExtra("session"), sites = i.getStringExtra("sites");
        if (session == null || sites == null || !signIn.answers(i.getStringExtra("code"), SystemClock.elapsedRealtime())) return false;
        keep = Site.remember(session, sites);
        return true;
    }
    private void store() {
        String js = keep;
        keep = null;
        web.evaluateJavascript(js, done -> web.reload());
    }

    // ─── Files ──────────────────────────────────────────────
    @Override protected void onActivityResult(int ask, int result, Intent data) {
        if (picking != null) picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    // ─── Who gets the buttons ───────────────────────────────
    @Override public void onTopResumedActivityChanged(boolean here) {
        top = here;
        touchOnly(!here);
        if (here) { giveBack(); return; }
        Screens.keepButtons();   // the other screen has them: nothing left to hand back
        if (typing) stopTyping();
    }
    private void touchOnly(boolean on) {
        int f = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        getWindow().setFlags(on ? f : 0, f);
    }
    private void giveBack() { tick.removeCallbacks(give); tick.postDelayed(give, 500); }   // a moment, so a Back lands here first
    private final Runnable give = () -> { if (top && !typing) Screens.buttonsToGame(this); };

    private final Runnable look = new Runnable() { @Override public void run() {
        boolean text = web.onCheckIsTextEditor();
        if (text != typing) type(text);
        tick.postDelayed(this, 200);
    } };
    private void type(boolean on) {
        typing = on;
        if (!on) { giveBack(); return; }
        Screens.keepButtons();
        if (!top) Screens.go(this, new Intent(this, PageActivity.class), getWindowManager().getDefaultDisplay().getDisplayId(), null);
    }
    private void stopTyping() { web.evaluateJavascript("document.activeElement.blur()", null); }
    @Override public void onWindowFocusChanged(boolean on) {
        if (on && typing) { web.requestFocus(); getSystemService(InputMethodManager.class).showSoftInput(web, 0); }
    }

    @Override protected void onStart() { super.onStart(); if (web != null) { web.onResume(); tick.post(look); } }
    @Override protected void onStop() { super.onStop(); if (web != null) web.onPause(); tick.removeCallbacksAndMessages(null); if (!isFinishing()) Screens.keepButtons(); }
    @Override protected void onDestroy() { super.onDestroy(); if (web != null) web.destroy(); }
    /** One meant for a game must not do anything here: Android makes an unused B a Back, which would close the page. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) { return KeyEvent.isGamepadButton(e.getKeyCode()) || super.dispatchKeyEvent(e); }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }

    private View noConnection() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER);
        TextView t = new TextView(this);
        t.setText("No connection");
        t.setTextSize(20);
        Button again = new Button(this);
        again.setText("Try again");
        again.setOnClickListener(v -> load());
        col.addView(t, -2, -2);
        col.addView(again, -2, -2);
        col.setVisibility(View.GONE);
        return col;
    }
}
