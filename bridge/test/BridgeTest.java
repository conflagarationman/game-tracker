package dev.holocron.secondscreen;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketAddress;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** The bridge against a pretend RetroArch that answers the way v1.22.2's command.c does. */
public class BridgeTest {
    static final String SITE = "https://family-holocron.pages.dev";
    static int pass = 0, fail = 0;
    interface Check { void run() throws Exception; }
    static void test(String name, Check c) {
        try { c.run(); pass++; System.out.println("PASS  " + name); }
        catch (Throwable e) { fail++; System.out.println("FAIL  " + name + "\n        " + e); }
    }
    static void eq(Object want, Object got) { if (!want.equals(got)) throw new AssertionError("wanted " + want + "\n        got    " + got); }

    static class FakeRetroArch extends Thread {
        final DatagramSocket s; final List<String> heard = new CopyOnWriteArrayList<>();
        volatile String status = "GET_STATUS PLAYING super_nes,Super Mario RPG, The (USA),crc32=1b8a0625\n";
        volatile boolean silent = false, stale = false, late = false;
        FakeRetroArch() throws Exception { s = new DatagramSocket(0, Bridge.loopback()); setDaemon(true); start(); }
        public void run() {
            byte[] b = new byte[4096];
            try { for (;;) {
                DatagramPacket p = new DatagramPacket(b, b.length); s.receive(p);
                String q = new String(p.getData(), 0, p.getLength(), "US-ASCII"); heard.add(q);
                if (silent) continue;
                if (late) {   // the right address, the wrong moment
                    byte[] old = "READ_CORE_RAM 10 EE\n".getBytes(); SocketAddress to = p.getSocketAddress();
                    new Thread(() -> { try { Thread.sleep(500); s.send(new DatagramPacket(old, old.length, to)); } catch (Exception e) { /* closed */ } }).start();
                    continue;
                }
                String r = status;
                if (q.startsWith("READ_CORE_RAM ")) {
                    String[] w = q.split(" "); int at = Integer.parseInt(w[1], 16), n = Integer.parseInt(w[2]);
                    StringBuilder o = new StringBuilder("READ_CORE_RAM " + w[1]);
                    if (at >= 0xA0000) o.append(" -1"); else for (int i = 0; i < n; i++) o.append(String.format(" %02X", (at + i) & 255));
                    r = o.append("\n").toString();
                }
                if (stale) { byte[] old = "READ_CORE_RAM 9999 FF\n".getBytes(); s.send(new DatagramPacket(old, old.length, p.getSocketAddress())); }
                byte[] out = r.getBytes("UTF-8"); s.send(new DatagramPacket(out, out.length, p.getSocketAddress()));
            } } catch (Exception e) { /* closed */ }
        }
    }

    static String[] http(int port, String method, String path, String origin, String host) throws Exception {
        try (Socket c = new Socket(Bridge.loopback(), port)) {
            c.setSoTimeout(5000);
            c.getOutputStream().write((method + " " + path + " HTTP/1.1\r\nHost: " + host + "\r\n" + (origin == null ? "" : "Origin: " + origin + "\r\n") + "\r\n").getBytes());
            ByteArrayOutputStream o = new ByteArrayOutputStream(); InputStream in = c.getInputStream(); byte[] b = new byte[4096];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            String[] r = o.toString("UTF-8").split("\r\n\r\n", 2);
            return new String[] {r[0].split(" ")[1], r[0], r.length > 1 ? r[1] : ""};
        }
    }

    public static void main(String[] a) throws Exception {
        FakeRetroArch ra = new FakeRetroArch();
        Bridge bridge = new Bridge(0, ra.s.getLocalPort(), SITE);
        bridge.start();
        int port = bridge.localPort(); String host = "127.0.0.1:" + port;

        test("status says what is running, whatever is in the name", () -> {
            eq("{\"v\":1,\"ranges\":24,\"ra\":{\"state\":\"PLAYING\",\"system\":\"super_nes\",\"game\":\"Super Mario RPG, The (USA)\",\"crc\":\"1b8a0625\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
            ra.status = "GET_STATUS CONTENTLESS";
            eq("{\"v\":1,\"ranges\":24,\"ra\":{\"state\":\"CONTENTLESS\",\"system\":\"\",\"game\":\"\",\"crc\":\"\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
            ra.status = "GET_STATUS PAUSED super_nes,Pok\u00e9 \"x\"\\,crc32=a1\n";
            eq("{\"v\":1,\"ranges\":24,\"ra\":{\"state\":\"PAUSED\",\"system\":\"super_nes\",\"game\":\"Pok\\u00e9 \\\"x\\\"\\\\\",\"crc\":\"000000a1\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
        });
        test("reads several ranges, with null for what the core won't give", () ->
            eq("{\"v\":1,\"mem\":{\"1f800\":\"000102\",\"a0032\":null,\"230c8\":\"c8\"}}", http(port, "GET", "/v1/read?r=1f800:3,a0032:1,230c8:1", SITE, host)[2]));
        test("24 ranges in one go, each a full block, and not one more", () -> {
            StringBuilder ask = new StringBuilder("10000:1536");
            for (int i = 1; i < 24; i++) ask.append(",").append(Integer.toHexString(0x10000 + i * 0x800)).append(":1536");
            String[] r = http(port, "GET", "/v1/read?r=" + ask, SITE, host);
            eq("200", r[0]); eq(24, r[2].split("\":\"").length - 1); eq(false, r[2].contains("null"));
            int before = ra.heard.size();
            eq("400", http(port, "GET", "/v1/read?r=" + ask + ",10:1", SITE, host)[0]);
            eq(before, ra.heard.size());
        });
        test("a full battle block fits in one answer", () -> eq(true, http(port, "GET", "/v1/read?r=fa00:1536", SITE, host)[2].length() > 3072));
        test("a late answer to an older question is dropped", () -> {
            ra.stale = true;
            eq("{\"v\":1,\"mem\":{\"10\":\"1011\"}}", http(port, "GET", "/v1/read?r=10:2", SITE, host)[2]);
            ra.stale = false;
        });
        test("a late answer about the same address isn't taken for the new one", () -> {
            ra.late = true;
            eq("{\"v\":1,\"mem\":{\"10\":null}}", http(port, "GET", "/v1/read?r=10:1", SITE, host)[2]);
            ra.late = false; Thread.sleep(600);
            eq("{\"v\":1,\"mem\":{\"10\":\"10\"}}", http(port, "GET", "/v1/read?r=10:1", SITE, host)[2]);
        });
        test("only the tracker's page may ask", () -> {
            int before = ra.heard.size();
            for (String o : new String[] {null, "https://evil.example", "null", SITE + ".evil.example", "http://family-holocron.pages.dev"}) {
                String[] r = http(port, "GET", "/v1/read?r=10:2", o, host);
                eq("403", r[0]); eq(false, r[1].contains("Allow-Origin"));
            }
            eq("403", http(port, "GET", "/v1/status", SITE, "evil.example:" + port)[0]);
            eq(before, ra.heard.size());
        });
        test("nothing but reads: other methods, paths and odd ranges never reach RetroArch", () -> {
            int before = ra.heard.size();
            eq("405", http(port, "POST", "/v1/read?r=10:2", SITE, host)[0]);
            eq("404", http(port, "GET", "/v1/write?r=10:2", SITE, host)[0]);
            for (String bad : new String[] {"", "10", "10:0", "10:9999", "zz:1", "10:1%0AWRITE_CORE_RAM", "1fffff:2", "10:1,", "-1:1", "10:1:1"})
                eq("400", http(port, "GET", "/v1/read?r=" + bad, SITE, host)[0]);
            eq(before, ra.heard.size());
        });
        test("the browser's preflight is answered", () -> {
            String[] r = http(port, "OPTIONS", "/v1/status", SITE, host);
            eq("204", r[0]); eq(true, r[1].contains("Access-Control-Allow-Private-Network: true"));
        });
        test("RetroArch closed or silent: null, quickly, and it recovers", () -> {
            ra.silent = true;
            long t = System.nanoTime();
            eq("{\"v\":1,\"mem\":{\"10\":null,\"20\":null,\"30\":null}}", http(port, "GET", "/v1/read?r=10:1,20:1,30:1", SITE, host)[2]);
            eq(true, (System.nanoTime() - t) / 1_000_000 < 900);
            eq("{\"v\":1,\"ranges\":24,\"ra\":null}", http(port, "GET", "/v1/status", SITE, host)[2]);
            ra.silent = false;
            eq("{\"v\":1,\"mem\":{\"10\":\"10\"}}", http(port, "GET", "/v1/read?r=10:1", SITE, host)[2]);
        });
        test("not reachable from the network", () -> {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) for (java.net.InetAddress i : Collections.list(n.getInetAddresses())) {
                if (i.isLoopbackAddress()) continue;
                boolean open; try (Socket s = new Socket()) { s.connect(new java.net.InetSocketAddress(i, port), 300); open = true; } catch (Exception e) { open = false; }
                eq(false, open);
            }
        });
        test("closed, silent, in the menu and in a game are told apart", () -> {
            int at = ra.s.getLocalPort();
            ra.status = "GET_STATUS CONTENTLESS\n"; eq(Bridge.MENU, Bridge.phase(at));
            ra.status = "GET_STATUS PLAYING super_nes,Super Mario RPG\n"; eq(Bridge.IN_GAME, Bridge.phase(at));
            ra.status = "GET_STATUS PAUSED super_nes,Another Game\n"; eq(Bridge.IN_GAME, Bridge.phase(at));
            ra.silent = true; eq(Bridge.ASLEEP, Bridge.phase(at)); ra.silent = false;
            DatagramSocket gone = new DatagramSocket(0, Bridge.loopback()); int closed = gone.getLocalPort(); gone.close();
            long t = System.nanoTime(); eq(Bridge.CLOSED, Bridge.phase(closed)); eq(true, (System.nanoTime() - t) / 1_000_000 < 500);
        });
        test("a game is only loaded when RetroArch says none is running", () -> {
            eq(true, Bridge.mayLoad(Bridge.MENU));   // closed may just mean Network Commands is off
            for (int phase : new int[] {Bridge.CLOSED, Bridge.ASLEEP, Bridge.IN_GAME}) eq(false, Bridge.mayLoad(phase));
        });
        test("the running game's name is read off the status, and only while one is in", () -> {
            int at = ra.s.getLocalPort();
            ra.status = "GET_STATUS PLAYING super_nes,Super Mario RPG - Legend of the Seven Stars (USA),crc32=1b8a0625\n";
            eq(true, Bridge.game(Bridge.status(at)).startsWith("Super Mario RPG - Legend of the Seven Stars (USA)"));
            eq("", Bridge.game("GET_STATUS CONTENTLESS\n")); eq("", Bridge.game("")); eq("", Bridge.game(null));
            String rpg = "GET_STATUS PLAYING super_nes,Super Mario RPG - Legend of the Seven Stars (USA),crc32=1b8a0625", smb3 = "GET_STATUS PAUSED nes,Super Mario Bros. 3 (USA) (Rev 1)";
            eq("", Bridge.otherThan("Super Mario RPG", rpg)); eq("", Bridge.otherThan("Super Mario Bros. 3", smb3)); eq("", Bridge.otherThan("Super Mario RPG", "GET_STATUS CONTENTLESS")); eq("", Bridge.otherThan("Super Mario RPG", null));
            eq("Super Mario RPG", Bridge.otherThan("Super Mario Bros. 3", rpg)); eq("Super Mario Bros. 3", Bridge.otherThan("Super Mario RPG", smb3));
            String yoshi = "GET_STATUS PLAYING super_nes,Super Mario World 2 - Yoshi's Island (USA) (Rev 1),crc32=cf98ddaa";
            eq("", Bridge.otherThan("Super Mario World 2 - Yoshi's Island", yoshi)); eq("Super Mario World 2", Bridge.otherThan("Super Mario RPG", yoshi)); eq("Super Mario RPG", Bridge.otherThan("Super Mario World 2 - Yoshi's Island", rpg));
            eq("[Hack] Some Game", Bridge.otherThan("Super Mario RPG", "GET_STATUS PLAYING nes,[Hack] Some Game,crc32=00000000"));
            eq(Bridge.CLOSED, Bridge.phase((String) null)); eq(Bridge.ASLEEP, Bridge.phase(""));
        });
        test("every game's icon has a file, a core and a page, and is named the way its file starts", () -> {
            String xml = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("AndroidManifest.xml")), "UTF-8");
            java.util.regex.Matcher icon = java.util.regex.Pattern.compile("(?s)<activity-alias .*?android:label=\"([^\"]+)\" android:icon=\"@drawable/([a-z0-9_]+)\".*?</activity-alias>").matcher(xml);
            int n = 0;
            for (; icon.find(); n++) {
                String all = icon.group(); java.util.Map<String, String> has = new java.util.HashMap<>();
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("meta-data android:name=\"(\\w+)\" android:value=\"([^\"]*)\"").matcher(all);
                while (m.find()) has.put(m.group(1), m.group(2));
                eq(true, has.get("rom").startsWith(icon.group(1) + " ")); eq(true, has.get("rom").matches(".+\\.(zip|nes|sfc)")); eq(true, has.get("core").matches("snes9x|fceumm")); eq(true, has.get("page").matches("|#id=\\d+"));
                eq(true, new java.io.File("res/drawable/" + icon.group(2) + ".xml").exists());
            }
            eq(3, n);
        });
        test("only the tracker's own site gets the app's window", () -> {
            for (String u : new String[] {Site.PAGE, Site.PAGE + "#id=56", SITE + "/", SITE + "/game-tracker/index.html"}) eq(true, Site.ours(u));
            for (String u : new String[] {null, "", SITE, SITE + ".evil.example/", SITE + "@evil.example/", SITE + ":8443/", "http" + SITE.substring(5) + "/", "https://evil.example/" + SITE + "/", "javascript:1", "file:///sdcard/x", "content://x/y", "about:blank"}) eq(false, Site.ours(u));
        });
        test("a link that isn't a web page opens nowhere", () -> {
            for (String u : new String[] {"https://example.com/", "http://example.com/"}) eq(true, Site.web(u));
            for (String u : new String[] {null, "intent://x#Intent;end", "secondscreen://signed-in", "javascript:1", "file:///x", "tel:1"}) eq(false, Site.web(u));
        });
        test("a sign-in counts with the right code, once, and for ten minutes", () -> {
            Site s = new Site();
            eq(false, s.answers(null, 0)); eq(false, s.answers("", 0));   // nobody asked
            String code = s.ask(1000);
            eq(true, code.matches("[0-9a-f]{32}"));
            eq(false, s.answers(null, 1001)); eq(false, s.answers("0" + code, 1001)); eq(true, s.answers(code, 1001));
            eq(false, s.answers(code, 1002));
            String late = s.ask(1000); eq(false, s.answers(late, 1000 + Site.GOOD_FOR_MS));
            String first = s.ask(1000), second = s.ask(2000);
            eq(false, first.equals(second)); eq(false, s.answers(first, 2001)); eq(true, s.answers(second, 2001));
        });
        test("a session is stored as text, whatever is in it, and only on the site itself", () -> {
            String here = "if(location.origin===\"" + SITE + "\"){";
            eq(here + "localStorage.setItem('fh_session',\"a.B-1_\");localStorage.setItem('fh_sites',\"[\\\"games\\\"]\")}", Site.remember("a.B-1_", "[\"games\"]"));
            eq(here + "localStorage.setItem('fh_session',\"\\\");x()//\\\\\\u000a\\u2028\");localStorage.setItem('fh_sites',\"\")}", Site.remember("\");x()//\\\n\u2028", ""));
        });
        test("the widget: last played first, the tracker's order on the same day, and only as many as fit", () -> {
            List<Tracker.Game> l = new java.util.ArrayList<>();
            for (String[] g : new String[][] {{"FF7", "2026-12-22"}, {"RPG", "2026-12-25"}, {"Mini", "2026-12-23"}, {"Yotei", "2026-12-22"}, {"New", ""}}) { Tracker.Game o = new Tracker.Game(); o.title = g[0]; o.last = g[1]; l.add(o); }
            StringBuilder order = new StringBuilder();
            for (Tracker.Game g : Tracker.now(l, 4)) order.append(g.title).append(' ');
            eq("RPG Mini FF7 Yotei ", order.toString());
            eq(5, l.size());
            eq(0, Tracker.now(new java.util.ArrayList<>(), 4).size());
        });
        test("the widget: a percentage, else hours, and logged hours say so", () -> {
            Tracker.Game g = new Tracker.Game(); g.title = "FF7";
            eq("", Tracker.progress(g));
            eq("Now playing: FF7", Tracker.aloud(java.util.Arrays.asList(g)));
            g.logged = 12.4; eq("12.4h logged", Tracker.progress(g));
            g.hours = 40; eq("40h", Tracker.progress(g));
            g.percent = 0; eq("0%", Tracker.progress(g));
            eq("Now playing: FF7 0%", Tracker.aloud(java.util.Arrays.asList(g)));
            eq("Switch 2", Tracker.platform("switch2")); eq("vita", Tracker.platform("vita"));
        });
        test("the widget: no percentage for a casual game, no hours for an idle one", () -> {
            Tracker.Game g = new Tracker.Game(); g.percent = 50; g.hours = 9; g.logged = 3;
            Tracker.rules(g, false, "Idler RPG"); eq("50%", Tracker.progress(g));
            Tracker.rules(g, true, "Puzzle"); eq("9h", Tracker.progress(g));
            Tracker.rules(g, false, "Casual, Idle"); eq("", Tracker.progress(g));
            g.logged = 3; Tracker.rules(g, false, "idle"); eq("", Tracker.progress(g));
        });
        test("everything RetroArch ever heard was a question", () -> {
            eq(true, ra.heard.size() > 5);
            for (String q : ra.heard) eq(true, q.equals("GET_STATUS") || q.startsWith("READ_CORE_RAM "));
        });
        test("stops and starts again", () -> { bridge.stop(); eq(-1, bridge.localPort()); bridge.start(); eq(true, bridge.localPort() > 0); bridge.stop(); });
        System.out.println("\n" + pass + "/" + (pass + fail) + " passing");
        System.exit(fail > 0 ? 1 : 0);
    }
}
