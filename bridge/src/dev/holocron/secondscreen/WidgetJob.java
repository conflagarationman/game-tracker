package dev.holocron.secondscreen;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Fetches the tracker's lists, then repaints. When that fails the widget keeps what it had. */
public class WidgetJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            boolean ok = TrackerStore.fetch(this);
            NowPlayingWidget.paint(this);
            jobFinished(p, !ok && p.getJobId() == NowPlayingWidget.ONCE);   // the repeating one comes round again by itself
        }, "widget").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return p.getJobId() == NowPlayingWidget.ONCE; }
}
