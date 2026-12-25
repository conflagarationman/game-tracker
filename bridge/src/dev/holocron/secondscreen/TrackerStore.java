package dev.holocron.secondscreen;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The tracker's public lists and the few covers the widget needs, kept on the device. */
final class TrackerStore {
    static final int SHOWN = 4, MAX = 8 << 20;

    private static File dir(Context c) { File d = new File(c.getFilesDir(), "widget"); d.mkdirs(); return d; }
    private static File cover(Context c, String url) { return new File(dir(c), "cover-" + Integer.toHexString(url.hashCode())); }

    /** Null until the first fetch. */
    static List<Tracker.Game> read(Context c) {
        try { return parse(text(new File(dir(c), "tracker.json"))); }
        catch (IOException | JSONException e) { return null; }
    }

    private static String text(File f) throws IOException { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); }

    private static List<Tracker.Game> parse(String both) throws JSONException {
        JSONObject in = new JSONObject(both), art = in.getJSONObject("covers");
        JSONArray all = in.getJSONArray("games");
        List<Tracker.Game> playing = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.getJSONObject(i);
            if (!"playing".equals(o.optString("s"))) continue;
            Tracker.Game g = new Tracker.Game();
            g.title = o.getString("t");
            g.platform = o.optString("p");
            g.last = o.isNull("lastPlayed") ? "" : o.optString("lastPlayed");
            g.percent = o.isNull("achPct") ? -1 : (int) Math.floor(o.optDouble("achPct", -1));
            g.hours = o.isNull("actualHours") ? 0 : o.optDouble("actualHours", 0);
            g.logged = o.isNull("trackedH") ? 0 : o.optDouble("trackedH", 0);
            Tracker.rules(g, o.optBoolean("casual"), o.optString("g"));
            g.cover = art.optString(g.title.toLowerCase(Locale.ROOT));
            playing.add(g);
        }
        return Tracker.now(playing, SHOWN);
    }

    /** One at a time: the widget and its job can ask together. */
    static synchronized boolean fetch(Context c) {
        try {
            String both = "{\"games\":" + new String(get(Tracker.DATA + "games.json"), StandardCharsets.UTF_8)
                + ",\"covers\":" + new String(get(Tracker.DATA + "covers.json"), StandardCharsets.UTF_8) + "}";   // one file, so they always belong together
            List<Tracker.Game> now = parse(both);   // before it replaces a good copy
            Set<String> keep = new HashSet<>();
            for (Tracker.Game g : now) {
                if (!g.cover.startsWith("https://")) continue;
                File f = cover(c, g.cover);
                keep.add(f.getName());
                if (f.length() > 0) continue;   // an empty one is what a power cut leaves
                try {
                    byte[] b = get(g.cover);
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(b, 0, b.length, o);
                    if (o.outWidth > 0) write(f, b);
                } catch (IOException e) { alive(); /* its title stands in, and the next round tries again */ }
            }
            alive();
            write(new File(dir(c), "tracker.json"), both.getBytes(StandardCharsets.UTF_8));
            File[] old = dir(c).listFiles((d, n) -> n.startsWith("cover-") && !keep.contains(n));
            if (old != null) for (File f : old) f.delete();
            return true;
        } catch (IOException | JSONException e) { return false; }
    }

    /** Whole or not at all: a repaint can come in the middle, and so can an empty battery. */
    private static void write(File f, byte[] b) throws IOException {
        File part = new File(f.getPath() + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) { out.write(b); out.getFD().sync(); }
        Files.move(part.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
    }

    /** A stopped fetch ends here. The flag stays up, so nothing further on carries on either. */
    private static void alive() throws IOException { if (Thread.currentThread().isInterrupted()) throw new IOException("stopped"); }

    private static byte[] get(String url) throws IOException {
        alive();
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(10_000);
        h.setReadTimeout(15_000);
        try {
            if (h.getResponseCode() != 200) throw new IOException("answered " + h.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[16384];
                for (int n; (n = in.read(b)) > 0; ) {
                    alive();
                    out.write(b, 0, n);
                    if (out.size() > MAX) throw new IOException("too big");
                }
            }
            return out.toByteArray();
        } finally { h.disconnect(); }
    }

    /** The cover at roughly the size it's drawn, or null. */
    static Bitmap picture(Context c, Tracker.Game g, int w, int h) {
        if (g.cover.isEmpty()) return null;
        String f = cover(c, g.cover).getPath();
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f, o);
        if (o.outWidth <= 0) return null;
        for (o.inSampleSize = 1; o.outWidth / (o.inSampleSize * 2) >= w && o.outHeight / (o.inSampleSize * 2) >= h; ) o.inSampleSize *= 2;
        o.inJustDecodeBounds = false;
        return BitmapFactory.decodeFile(f, o);
    }
}
