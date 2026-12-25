package dev.holocron.secondscreen;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.BitmapShader;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import java.util.List;

/**
 * Draws the widget: the last game played as one big cover, up to three more in a row below it. One picture, so it
 * looks the same whatever launcher holds it. Sizes are for a widget 378 wide, the size of two of Cocoon's tiles.
 */
final class WidgetArt {
    private static final int GREEN = 0xff74dcab, BACK = 0xff17181b, TRACK = 0xff3a3d44, WHITE = 0xfff6f6f6, SOFT = 0xffd5d8dd;

    static Bitmap draw(Context c, List<Tracker.Game> games, int dpWide, int dpHigh) {
        float dens = c.getResources().getDisplayMetrics().density;
        int w = dpWide > 0 ? Math.round(dpWide * dens) : 756, h = dpHigh > 0 ? Math.round(dpHigh * dens) : w;
        float fit = Math.min(1f, 1000f / Math.max(w, h));   // a launcher refuses pictures much bigger than the screen
        w = Math.max(1, Math.round(w * fit)); h = Math.max(1, Math.round(h * fit));
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        boolean flat = w > h * 1.8f;   // one tile high: only the big cover
        float u = flat ? h / 200f : Math.min(w, h) / 378f, pad = 18 * u, round = 12 * u;
        Path card = new Path();
        card.addRoundRect(new RectF(0, 0, w, h), round, round, Path.Direction.CW);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        p.setColor(BACK);
        k.drawPath(card, p);
        TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        Typeface face = c.getResources().getFont(R.font.nunito_bold);
        t.setTypeface(face);

        if (games == null || games.isEmpty()) {
            t.setColor(GREEN); t.setTextSize(24 * u);
            k.drawText("Now playing", pad, pad + 24 * u, t);
            t.setColor(SOFT); t.setTextSize(20 * u);
            k.drawText(games == null ? "Waiting for the tracker" : "Nothing right now", pad, pad + 58 * u, t);
            return b;
        }

        int more = games.size() - 1;
        float row = more > 0 && !flat ? 70 * u : 0, label = row > 0 ? 25 * u : 0;
        float hero = row > 0 ? h - pad - label - row - 14 * u : h;
        Tracker.Game g = games.get(0);
        cover(c, k, p, t, g, new RectF(0, 0, w, hero), round, .3f, u);
        p.setShader(new LinearGradient(0, hero * .3f, 0, hero, 0x0017181b, BACK, Shader.TileMode.CLAMP));
        k.drawRect(0, hero * .3f, w, hero + 1, p);
        p.setShader(null);

        float y = hero - (row > 0 ? 10 : 20) * u;
        if (g.percent >= 0) {
            p.setColor(TRACK); k.drawRoundRect(pad, y - 9 * u, w - pad, y, 5 * u, 5 * u, p);
            p.setColor(GREEN); if (g.percent > 0) k.drawRoundRect(pad, y - 9 * u, pad + (w - 2 * pad) * Math.min(100, Math.max(3, g.percent)) / 100f, y, 5 * u, 5 * u, p);
            y -= 18 * u;
        }
        t.setShadowLayer(6 * u, 0, 1 * u, 0xcc000000);
        t.setTextSize(18 * u); t.setColor(SOFT);
        k.drawText(Tracker.platform(g.platform), pad, y, t);
        String done = Tracker.progress(g);
        k.drawText(done, w - pad - t.measureText(done), y, t);
        t.setTextSize(27 * u); t.setColor(WHITE);
        k.drawText(TextUtils.ellipsize(g.title, t, w - 2 * pad, TextUtils.TruncateAt.END).toString(), pad, y - 24 * u, t);
        t.clearShadowLayer();
        if (row == 0) return clip(b, card);

        float gap = 12 * u, each = (w - 2 * pad - 2 * gap) / 3, top = h - pad - label - row;
        for (int i = 0; i < Math.min(3, more); i++) {
            Tracker.Game o = games.get(i + 1);
            float x = pad + i * (each + gap);
            cover(c, k, p, t, o, new RectF(x, top, x + each, top + row), 9 * u, .3f, u);
            t.setTextSize(16 * u); t.setColor(SOFT);
            String s = Tracker.progress(o);
            if (s.isEmpty() || t.measureText(s) > each) s = Tracker.platform(o.platform);
            s = TextUtils.ellipsize(s, t, each, TextUtils.TruncateAt.END).toString();
            k.drawText(s, x + (each - t.measureText(s)) / 2, h - pad + 1 * u, t);
        }
        return clip(b, card);
    }

    /** Fills the box, cropped; a tall cover keeps more of its top. Without a cover: the title on a plain tile. */
    private static void cover(Context c, Canvas k, Paint p, TextPaint t, Tracker.Game g, RectF box, float round, float from, float u) {
        Bitmap b = TrackerStore.picture(c, g, (int) box.width(), (int) box.height());
        if (b == null) {
            p.setColor(TRACK); k.drawRoundRect(box, round, round, p);
            if (box.width() < 200 * u) {
                t.setTextSize(14 * u); t.setColor(SOFT);
                String s = TextUtils.ellipsize(g.title, t, box.width() - 10 * u, TextUtils.TruncateAt.END).toString();
                k.drawText(s, box.centerX() - t.measureText(s) / 2, box.centerY() + 5 * u, t);
            }
            return;
        }
        float s = Math.max(box.width() / b.getWidth(), box.height() / b.getHeight());
        Matrix m = new Matrix();
        m.setScale(s, s);
        m.postTranslate(box.left + (box.width() - b.getWidth() * s) / 2, box.top + (box.height() - b.getHeight() * s) * from);
        BitmapShader sh = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        sh.setLocalMatrix(m);
        p.setColor(0xff000000);
        p.setShader(sh);
        k.drawRoundRect(box, round, round, p);
        p.setShader(null);
    }

    private static Bitmap clip(Bitmap from, Path card) {
        Bitmap b = Bitmap.createBitmap(from.getWidth(), from.getHeight(), Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(from, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(b).drawPath(card, p);
        return b;
    }
}
