package dev.holocron.secondscreen;

import java.security.SecureRandom;

/** The one site the app shows, and how it gets signed in there. No Android in here, so test/BridgeTest.java runs it. */
final class Site {
    static final String HOME = "https://family-holocron.pages.dev", PAGE = HOME + "/game-tracker/companion.html";

    /** May this be a page in the app's own window? Anything else opens in the browser. */
    static boolean ours(String url) { return url != null && url.startsWith(HOME + "/"); }
    static boolean web(String url) { return url != null && (url.startsWith("https://") || url.startsWith("http://")); }

    /*
     * The app's window has no passkeys, so he unlocks in the browser and that page hands the session back through a
     * link any page or app could open. So it only counts with the code this app gave out for it: the last one, once,
     * and for ten minutes.
     */
    static final long GOOD_FOR_MS = 10 * 60_000;
    private String code;
    private long end;

    String ask(long now) {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        end = now + GOOD_FOR_MS;
        return code = s.toString();
    }

    boolean answers(String given, long now) {
        if (code == null || !code.equals(given) || now >= end) return false;
        code = null;
        return true;
    }

    /**
     * What the page's family-auth.js keeps, as the script that keeps it. Quoted, so the values can't be anything but
     * text. It looks where it is first: a page can move on to another site without shouldOverrideUrlLoading hearing it.
     */
    static String remember(String session, String sites) {
        return "if(location.origin===" + Bridge.quote(HOME) + "){localStorage.setItem('fh_session'," + Bridge.quote(session) + ");localStorage.setItem('fh_sites'," + Bridge.quote(sites) + ")}";
    }
}
