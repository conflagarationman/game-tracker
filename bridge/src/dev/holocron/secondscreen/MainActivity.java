package dev.holocron.secondscreen;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** One switch, whether the game is being read, and a way to the page. */
public class MainActivity extends Activity {
    static final String SITE = "https://family-holocron.pages.dev", PAGE = SITE + "/game-tracker/companion.html";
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
        open.setOnClickListener(v -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(PAGE))); }
            catch (ActivityNotFoundException e) { status.setText("No browser found on this device."); }
        });
        TextView help = text(15);
        help.setText("In RetroArch: Settings, Network, Network Commands: On.\n\nThis app only reads the game's memory. It has no way to change it, so it can't turn hardcore off.\n\nRetroArch listens for those commands on your whole Wi-Fi, not only on this device. Turn them off on Wi-Fi you don't trust.");
        col.addView(status); col.addView(toggle); col.addView(open); col.addView(help);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(col);
        setContentView(scroll);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
        if (saved == null && BridgeService.bridge == null) startForegroundService(new Intent(this, BridgeService.class));
    }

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
