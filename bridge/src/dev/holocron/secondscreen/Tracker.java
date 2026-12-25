package dev.holocron.secondscreen;

import java.util.ArrayList;
import java.util.List;

/** What the home screen widget says about the game tracker. No Android in here, so test/BridgeTest.java runs it. */
final class Tracker {
    static final String DATA = "https://conflagarationman.github.io/game-tracker/", SITE = Site.HOME + "/game-tracker/";

    static final class Game {
        String title = "", platform = "", last = "", cover = "";
        int percent = -1;              // achievements, -1 when it has none
        double hours, logged;          // the platform's own count; Switch play logged since December 2026
    }

    /** Being played now, the last one played first. Same day: the tracker's own order. */
    static List<Game> now(List<Game> playing, int most) {
        List<Game> l = new ArrayList<>(playing);
        l.sort((a, b) -> b.last.compareTo(a.last));
        return l.size() > most ? new ArrayList<>(l.subList(0, most)) : l;
    }

    /** "85%", or hours when there's no percentage. Logged hours aren't a total, so there's room for saying so or not. */
    static String progress(Game g, boolean room) {
        if (g.percent >= 0) return g.percent + "%";
        double h = g.hours > 0 ? g.hours : g.logged;
        if (h <= 0) return "";
        String s = h == Math.rint(h) ? String.valueOf((long) h) : String.valueOf(Math.round(h * 10) / 10.0);
        return s + "h" + (room && g.hours <= 0 ? " logged" : "");
    }

    /** The site's own names (PL in index.html). */
    static String platform(String p) {
        switch (p) {
            case "steam": return "Steam";
            case "steamdeck": return "Steam Deck";
            case "pc": return "PC";
            case "ps5": return "PS5";
            case "switch": return "Switch";
            case "switch2": return "Switch 2";
            case "ayn": return "AYN Thor";
            case "retro": return "Retro";
            case "wiiu": return "Wii U";
            case "mobile": return "Mobile";
            default: return p;
        }
    }

    /** For a screen reader: the widget is one picture. */
    static String aloud(List<Game> l) {
        if (l.isEmpty()) return "Game tracker: nothing being played";
        StringBuilder s = new StringBuilder("Now playing: ");
        for (int i = 0; i < l.size(); i++) s.append(i > 0 ? ", " : "").append(l.get(i).title).append(progress(l.get(i), true).isEmpty() ? "" : " " + progress(l.get(i), true));
        return s.toString();
    }
}
