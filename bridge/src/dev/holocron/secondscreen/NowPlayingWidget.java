package dev.holocron.secondscreen;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.util.List;

/** The game tracker's Now Playing on a home screen. Shows what it last fetched at once; WidgetJob fetches. */
public class NowPlayingWidget extends AppWidgetProvider {
    static final int REPEAT = 1, ONCE = 2;

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        // Not updatePeriodMillis: that wakes a sleeping device. A job waits until it's awake.
        if (jobs.getPendingJob(REPEAT) == null) jobs.schedule(job(c, REPEAT).setPeriodic(30 * 60_000).build());
        // The first fetch happens here: Android holds back the jobs of an app nobody has opened yet, for hours.
        PendingResult busy = goAsync();
        new Thread(() -> {
            boolean[] done = {false};
            Thread get = new Thread(() -> { paint(c); if (TrackerStore.fetch(c)) { paint(c); done[0] = true; } }, "widget");
            get.start();
            try { get.join(8_000); } catch (InterruptedException e) { /* the job below takes over */ }   // Android calls ten seconds a freeze
            if (!done[0]) {
                get.interrupt();
                if (m.getAppWidgetIds(new ComponentName(c, NowPlayingWidget.class)).length > 0) jobs.schedule(job(c, ONCE).build());
            }
            busy.finish();
        }, "widget-wait").start();
    }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) {
        PendingResult busy = goAsync();
        new Thread(() -> { try { paint(c); } finally { busy.finish(); } }, "widget").start();
    }

    @Override public void onDisabled(Context c) {
        c.getSystemService(JobScheduler.class).cancel(REPEAT);
        c.getSystemService(JobScheduler.class).cancel(ONCE);
    }

    private static JobInfo.Builder job(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, WidgetJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    /** Every widget, from what's on the device. */
    static void paint(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        List<Tracker.Game> games = TrackerStore.read(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, NowPlayingWidget.class))) {
            Bundle o = m.getAppWidgetOptions(id);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            v.setImageViewBitmap(R.id.picture, WidgetArt.draw(c, games, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)));
            v.setContentDescription(R.id.picture, games == null ? "Game tracker: not loaded yet" : Tracker.aloud(games));
            v.setOnClickPendingIntent(R.id.picture, PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(Tracker.SITE)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            m.updateAppWidget(id, v);
        }
    }
}
