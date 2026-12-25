package dev.holocron.secondscreen;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.PortUnreachableException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lets companion.html, open on this device, see RetroArch's memory. No Android in here, so
 * test/BridgeTest.java runs it on a plain JVM.
 *
 * READ ONLY, and that is the point: RetroArch turns hardcore off the moment anything writes memory,
 * so the only two things this can ever send are GET_STATUS and READ_CORE_RAM. Keep it that way.
 * READ_CORE_RAM takes RetroAchievements addresses and works where READ_CORE_MEMORY doesn't
 * (snes9x leaves an SA-1 game's work RAM out of its map).
 *
 *   GET /v1/status                     {"v":1,"ranges":24,"ra":{"state":"PLAYING","system":"..","game":"..","crc":".."}}  ra null: no answer
 *                                      ranges: how many one read may ask for. Before 1.4 it wasn't said, and it was 12.
 *   GET /v1/read?r=<hex addr>:<n>,...  {"v":1,"mem":{"<addr>":"<hex bytes>"}}  null: not readable
 *
 * Listens on 127.0.0.1 only, and only answers pages from the allowed origin.
 */
public final class Bridge {
    public static final int PORT = 55380, RETROARCH_PORT = 55355;
    static final int MAX_RANGES = 24, MAX_BYTES = 2048, MAX_ADDR = 0x1FFFFF;
    private static final int UDP_WAIT_MS = 400, MAX_HEAD = 8192;

    private final int port, retroarchPort;
    private final String origin;
    private final Object asking = new Object();
    private volatile ServerSocket server;
    private ExecutorService pool;
    private DatagramSocket udp;
    private volatile long lastRead;

    public Bridge(int port, int retroarchPort, String origin) {
        this.port = port; this.retroarchPort = retroarchPort; this.origin = origin;
    }

    public synchronized void start() throws IOException {
        if (server != null) return;
        ServerSocket s = new ServerSocket();
        s.setReuseAddress(true);
        try { s.bind(new InetSocketAddress(loopback(), port), 16); } catch (IOException e) { s.close(); throw e; }
        server = s;
        pool = Executors.newFixedThreadPool(4);
        final ExecutorService p = pool;
        Thread t = new Thread(() -> {
            while (!s.isClosed()) {
                try { final Socket c = s.accept(); p.execute(() -> serve(c)); }
                catch (IOException | RuntimeException e) { if (s.isClosed()) return; }
            }
        }, "bridge-accept");
        t.setDaemon(true);
        t.start();
    }

    public synchronized void stop() {
        try { if (server != null) server.close(); } catch (IOException ignored) { }
        if (pool != null) pool.shutdownNow();
        synchronized (asking) { if (udp != null) udp.close(); udp = null; }
        server = null; pool = null;
    }

    public int localPort() { ServerSocket s = server; return s == null ? -1 : s.getLocalPort(); }
    /** When a page last got memory, in System.currentTimeMillis() terms; 0 for never. */
    public long lastRead() { return lastRead; }

    static InetAddress loopback() throws IOException { return InetAddress.getByAddress(new byte[] {127, 0, 0, 1}); }

    // ─── HTTP ───────────────────────────────────────────────
    private void serve(Socket c) {
        try (Socket sock = c) {
            sock.setSoTimeout(3000);
            String[] head = readHead(sock.getInputStream()).split("\r\n");
            String[] first = head[0].split(" ");
            Map<String, String> h = new HashMap<>();
            for (int i = 1; i < head.length; i++) {
                int at = head[i].indexOf(':');
                if (at > 0) h.put(head[i].substring(0, at).trim().toLowerCase(Locale.ROOT), head[i].substring(at + 1).trim());
            }
            String host = h.get("host");
            // The Host check stops another site pointing its own name at 127.0.0.1.
            boolean ok = first.length == 3 && origin.equals(h.get("origin"))
                && (("127.0.0.1:" + localPort()).equals(host) || ("localhost:" + localPort()).equals(host));
            if (!ok) { send(sock, 403, "{\"error\":\"not allowed\"}", false); return; }
            if (first[0].equals("OPTIONS")) { send(sock, 204, "", true); return; }
            if (!first[0].equals("GET")) { send(sock, 405, "{\"error\":\"read only\"}", true); return; }
            String path = first[1], body;
            try {
                if (path.equals("/v1/status")) body = "{\"v\":1,\"ranges\":" + MAX_RANGES + ",\"ra\":" + status() + "}";
                else if (path.startsWith("/v1/read?r=")) body = read(path.substring("/v1/read?r=".length()).replace("%3A", ":").replace("%2C", ","));
                else { send(sock, 404, "{\"error\":\"no such thing\"}", true); return; }
            } catch (IllegalArgumentException e) { send(sock, 400, "{\"error\":\"bad range\"}", true); return; }
            send(sock, 200, body, true);
        } catch (IOException | RuntimeException ignored) { /* the page went away */ }
    }

    private static String readHead(InputStream raw) throws IOException {
        InputStream in = new BufferedInputStream(raw);
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) >= 0; ) {
            b.append((char) c);
            if (c == '\n' && b.length() >= 4 && b.substring(b.length() - 4).equals("\r\n\r\n")) return b.toString();
            if (b.length() > MAX_HEAD) break;
        }
        throw new IOException("bad request");
    }

    private void send(Socket s, int code, String body, boolean cors) throws IOException {
        byte[] out = body.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + code + " X\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\nVary: Origin\r\n"
            + (cors ? "Access-Control-Allow-Origin: " + origin + "\r\nAccess-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Local-Network: true\r\n" : "")
            + "Content-Length: " + out.length + "\r\n\r\n";
        s.getOutputStream().write(head.getBytes(StandardCharsets.US_ASCII));
        s.getOutputStream().write(out);
        s.getOutputStream().flush();
    }

    // ─── RetroArch ──────────────────────────────────────────
    private String status() throws IOException {
        String r = ask("GET_STATUS", "GET_STATUS");
        if (r == null) return "null";
        String s = r.substring("GET_STATUS".length()).trim();
        int sp = s.indexOf(' ');
        String state = sp < 0 ? s : s.substring(0, sp), rest = sp < 0 ? "" : s.substring(sp + 1), crc = "";
        int at = rest.lastIndexOf(",crc32=");   // the game's name can have commas, so from the end
        if (at >= 0) { crc = rest.substring(at + 7).trim(); rest = rest.substring(0, at); while (crc.length() < 8) crc = "0" + crc; }
        int comma = rest.indexOf(',');
        return "{\"state\":" + quote(state) + ",\"system\":" + quote(comma < 0 ? rest : rest.substring(0, comma))
            + ",\"game\":" + quote(comma < 0 ? "" : rest.substring(comma + 1)) + ",\"crc\":" + quote(crc.toLowerCase(Locale.ROOT)) + "}";
    }

    private String read(String spec) throws IOException {
        String[] parts = spec.split(",", -1);
        if (parts.length > MAX_RANGES) throw new IllegalArgumentException();
        int[][] want = new int[parts.length][];
        for (int i = 0; i < parts.length; i++) {
            if (!parts[i].matches("[0-9a-f]{1,6}:[1-9][0-9]{0,3}")) throw new IllegalArgumentException();
            int colon = parts[i].indexOf(':'), addr = Integer.parseInt(parts[i].substring(0, colon), 16), n = Integer.parseInt(parts[i].substring(colon + 1));
            if (n > MAX_BYTES || addr + n - 1 > MAX_ADDR) throw new IllegalArgumentException();
            want[i] = new int[] {addr, n};
        }
        StringBuilder out = new StringBuilder("{\"v\":1,\"mem\":{");
        boolean any = false, gone = false;
        for (int i = 0; i < want.length; i++) {
            String addr = Integer.toHexString(want[i][0]);
            // Once RetroArch misses an answer, don't make the page wait for every other range too.
            String r = gone ? null : ask("READ_CORE_RAM " + addr + " " + want[i][1], "READ_CORE_RAM " + addr + " ");
            if (r == null) gone = true;
            String hex = r == null ? "" : r.substring(("READ_CORE_RAM " + addr).length()).trim().replace(" ", "").toLowerCase(Locale.ROOT);
            boolean good = hex.length() == want[i][1] * 2 && hex.matches("[0-9a-f]+");
            any |= good;
            out.append(i > 0 ? "," : "").append('"').append(addr).append("\":").append(good ? '"' + hex + '"' : "null");
        }
        if (any) lastRead = System.currentTimeMillis();
        return out.append("}}").toString();
    }

    /** One question at a time. Late answers to an earlier one never count. Null when RetroArch is silent. */
    private String ask(String command, String prefix) throws IOException {
        synchronized (asking) {
            if (server == null) return null;
            if (udp == null || udp.isClosed()) udp = new DatagramSocket(0, loopback());
            byte[] q = command.getBytes(StandardCharsets.US_ASCII);
            byte[] buf = new byte[65536];
            try {
                udp.send(new DatagramPacket(q, q.length, loopback(), retroarchPort));
                long end = System.nanoTime() + UDP_WAIT_MS * 1_000_000L;
                for (long left; (left = (end - System.nanoTime()) / 1_000_000L) > 0; ) {
                    udp.setSoTimeout((int) left);
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    udp.receive(p);
                    String r = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                    if (p.getPort() == retroarchPort && r.startsWith(prefix)) return r;
                }
            } catch (IOException e) { /* no answer in time, or nothing listening */ }
            // A fresh socket next time: a late answer about the same address would look like the new one.
            if (udp != null) udp.close();
            udp = null;
            return null;
        }
    }

    static final int CLOSED = 0, ASLEEP = 1, MENU = 2, IN_GAME = 3;

    /**
     * What RetroArch is up to, for the game shortcuts. A closed one refuses at once; one in the background
     * still holds its port but says nothing, so silence never counts as closed: a game may be waiting in it.
     */
    static int phase(int port) { return phase(status(port)); }
    static int phase(String status) { return status == null ? CLOSED : status.isEmpty() ? ASLEEP : status.startsWith("GET_STATUS CONTENTLESS") ? MENU : IN_GAME; }

    /**
     * May a shortcut hand RetroArch a game to load? Only when RetroArch says it's in its menu: it quits on the spot
     * when asked for another game, and one with Network Commands off refuses just like a closed one, game and all.
     */
    static boolean mayLoad(int phase) { return phase == MENU; }

    /** The loaded game's file name, and maybe what follows it: "GET_STATUS PLAYING super_nes,Super Mario RPG (USA),crc32=1b8a0625". */
    static String game(String status) { return phase(status) == IN_GAME ? status.substring(status.indexOf(',') + 1).trim() : ""; }

    /** The name of a running game that isn't the one asked for, "" when there's none. Names are how the file starts, up to the first bracket or dash. */
    static String otherThan(String name, String status) {
        String game = game(status);
        if (game.isEmpty() || game.startsWith(name)) return "";
        String brief = game.replaceAll("\\s*([(\\[,]| - ).*", "");
        return brief.isEmpty() ? game.replaceAll(",crc32=.*", "") : brief;   // "[BIOS] Something" starts with a bracket
    }

    /** RetroArch's own words; null when it's closed, empty when it's silent. */
    static String status(int port) {
        try (DatagramSocket s = new DatagramSocket(0, loopback())) {
            byte[] q = "GET_STATUS".getBytes(StandardCharsets.US_ASCII), buf = new byte[2048];
            s.connect(loopback(), port);
            s.setSoTimeout(1200);
            s.send(new DatagramPacket(q, q.length));
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            s.receive(p);
            return new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
        } catch (PortUnreachableException e) { return null; }
        catch (IOException e) { return ""; }
    }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20 || c > 0x7e) b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }
}
