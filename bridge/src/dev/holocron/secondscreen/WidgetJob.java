package dev.holocron.secondscreen;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.ConcurrentHashMap;

/** Fetches the tracker's lists, then repaints. When that fails the widget keeps what it had. */
public class WidgetJob extends JobService {
    private final ConcurrentHashMap<Integer, Thread> busy = new ConcurrentHashMap<>();

    @Override public boolean onStartJob(JobParameters p) {
        int id = p.getJobId();
        Thread t = new Thread(() -> {
            boolean ok = TrackerStore.fetch(this);
            if (!busy.remove(id, Thread.currentThread())) return;   // stopped meanwhile: Android has moved on
            if (ok) NowPlayingWidget.paint(this);
            jobFinished(p, !ok && id == NowPlayingWidget.ONCE);   // the repeating one comes round again by itself
        }, "widget");
        busy.put(id, t);
        t.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) {
        Thread t = busy.remove(p.getJobId());
        if (t != null) t.interrupt();
        return p.getJobId() == NowPlayingWidget.ONCE;
    }
}
