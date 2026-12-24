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
            eq("{\"v\":1,\"ra\":{\"state\":\"PLAYING\",\"system\":\"super_nes\",\"game\":\"Super Mario RPG, The (USA)\",\"crc\":\"1b8a0625\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
            ra.status = "GET_STATUS CONTENTLESS";
            eq("{\"v\":1,\"ra\":{\"state\":\"CONTENTLESS\",\"system\":\"\",\"game\":\"\",\"crc\":\"\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
            ra.status = "GET_STATUS PAUSED super_nes,Pok\u00e9 \"x\"\\,crc32=a1\n";
            eq("{\"v\":1,\"ra\":{\"state\":\"PAUSED\",\"system\":\"super_nes\",\"game\":\"Pok\\u00e9 \\\"x\\\"\\\\\",\"crc\":\"000000a1\"}}", http(port, "GET", "/v1/status", SITE, host)[2]);
        });
        test("reads several ranges, with null for what the core won't give", () ->
            eq("{\"v\":1,\"mem\":{\"1f800\":\"000102\",\"a0032\":null,\"230c8\":\"c8\"}}", http(port, "GET", "/v1/read?r=1f800:3,a0032:1,230c8:1", SITE, host)[2]));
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
            for (String bad : new String[] {"", "10", "10:0", "10:9999", "zz:1", "10:1%0AWRITE_CORE_RAM", "1fffff:2", "10:1,", "-1:1", "10:1:1", "1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1,1:1"})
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
            eq("{\"v\":1,\"ra\":null}", http(port, "GET", "/v1/status", SITE, host)[2]);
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
        test("a shortcut only starts the game when nothing can be lost", () -> {
            int at = ra.s.getLocalPort();
            ra.status = "GET_STATUS CONTENTLESS\n"; eq(Bridge.MENU, Bridge.phase(at));
            ra.status = "GET_STATUS PLAYING super_nes,Super Mario RPG\n"; eq(Bridge.IN_GAME, Bridge.phase(at));
            ra.status = "GET_STATUS PAUSED super_nes,Another Game\n"; eq(Bridge.IN_GAME, Bridge.phase(at));
            ra.silent = true; eq(Bridge.ASLEEP, Bridge.phase(at)); ra.silent = false;
            DatagramSocket gone = new DatagramSocket(0, Bridge.loopback()); int closed = gone.getLocalPort(); gone.close();
            long t = System.nanoTime(); eq(Bridge.CLOSED, Bridge.phase(closed)); eq(true, (System.nanoTime() - t) / 1_000_000 < 500);
        });
        test("a game is only loaded when none can be running", () -> {
            for (boolean before : new boolean[] {false, true}) {
                eq(true, Bridge.mayLoad(Bridge.MENU, before));
                eq(before, Bridge.mayLoad(Bridge.CLOSED, before));   // refused may just mean Network Commands is off
                eq(false, Bridge.mayLoad(Bridge.ASLEEP, before)); eq(false, Bridge.mayLoad(Bridge.IN_GAME, before));
            }
        });
        test("the running game's name is read off the status, and only while one is in", () -> {
            int at = ra.s.getLocalPort();
            ra.status = "GET_STATUS PLAYING super_nes,Super Mario RPG - Legend of the Seven Stars (USA),crc32=1b8a0625\n";
            eq(true, Bridge.game(Bridge.status(at)).startsWith("Super Mario RPG - Legend of the Seven Stars (USA)"));
            eq("", Bridge.game("GET_STATUS CONTENTLESS\n")); eq("", Bridge.game("")); eq("", Bridge.game(null));
            eq(Bridge.CLOSED, Bridge.phase((String) null)); eq(Bridge.ASLEEP, Bridge.phase(""));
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
