package dev.holocron.secondscreen;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Keeps the bridge running while a game has the top screen. */
public class BridgeService extends Service {
    static final String STOP = "stop";
    static volatile Bridge bridge;
    static volatile String problem;

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && STOP.equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("bridge", "Second screen", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).putExtra(MainActivity.PANEL, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, BridgeService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        startForeground(1, new Notification.Builder(this, "bridge").setSmallIcon(R.drawable.icon)
            .setContentTitle("Second screen is on").setContentText("Reading the game, never changing it")
            .setContentIntent(open).setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Turn off", stop).build()).build());
        if (bridge == null) {
            Bridge b = new Bridge(Bridge.PORT, Bridge.RETROARCH_PORT, MainActivity.SITE);
            try { b.start(); bridge = b; problem = null; }
            catch (Exception e) { problem = "Couldn't start: " + e.getMessage(); stopSelf(); return START_NOT_STICKY; }
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        if (bridge != null) bridge.stop();
        bridge = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
