package dev.holocron.secondscreen;

/**
 * Full screen, or the plain tab with the browser's bar? No Android in here, so test/BridgeTest.java runs it.
 *
 * Full screen takes a session with the browser and its word that the site belongs to this app (its own check, over
 * the network). Once that word was yes, later openings go by it and only need the session. Without them it's the
 * plain tab.
 *
 * The clock only limits how long a page that's ready to open is held up. While the game is still loading nothing is
 * held up, so a yes that comes after it counts just the same. Once the page is open nothing changes it. One thread only.
 */
final class FullOrTab {
    interface Answer { void open(boolean full); }

    /** From the moment the browser is asked. After this a page that's ready to open goes by what is known. */
    static final int WAIT_MS = 1500;
    private final boolean trusted;          // the browser said yes before
    private boolean session, late;
    private Boolean site;                   // the browser's word this time; null until it comes
    private Answer asking;

    FullOrTab(boolean trusted) { this.trusted = trusted; }

    void session() { session = true; settle(); }
    void site(boolean ours) { site = ours; settle(); }
    /** The browser went away and took the session with it. Android connects again by itself. */
    void lost() { session = false; site = null; settle(); }
    /** Time's up, or there is nothing to wait for. */
    void late() { late = true; settle(); }

    /** Answers once, now or as soon as it's known. Null: never mind. */
    void ask(Answer a) { asking = a; settle(); }

    private void settle() {
        boolean full = session && (site == null ? trusted : site), tab = late || Boolean.FALSE.equals(site);
        if (asking == null || !full && !tab) return;
        Answer a = asking;
        asking = null;
        a.open(full);
    }
}
