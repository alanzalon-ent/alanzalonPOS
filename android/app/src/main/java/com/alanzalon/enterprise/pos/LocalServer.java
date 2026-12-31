package com.alanzalon.enterprise.pos;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Local (IP / shop Wi-Fi) server hosted by the Cashier app.
 *
 * A WebView page cannot listen on a socket, so the server lives here in
 * the native shell. The Cashier web app publishes shop snapshots through
 * the AlanzalonLocal JS bridge; station devices long-poll GET /state and
 * POST Mark Ready / Recall actions to /action. Cloud sync continues in
 * parallel from the web app — this is the fast in-shop path, not a
 * replacement. If the Cashier app is closed or the device sleeps, the
 * server stops and stations fall back to cloud-only.
 *
 * Security: every state/action request must carry the 6-digit pairing
 * code (X-Alanzalon-Token). The business id header
 * (X-Alanzalon-Business) is optional so a station device can connect
 * from the Log In page ("Connect as Station") without an account
 * login and learn the business from the snapshot; when the header is
 * present it must match this Cashier's business.
 * Traffic is plain HTTP on the LAN only — the pairing code keeps random
 * devices on the Wi-Fi from reading tickets or injecting actions, but
 * it is not encryption; use a trusted shop network.
 */
public class LocalServer {
    private static final String TAG = "AlanzalonLocal";
    public static final int PORT = 8787;
    private static final int MAX_BODY_BYTES = 2 * 1024 * 1024;
    private static final long LONG_POLL_MS = 20_000;
    private static final String PREFS = "local_server";
    private static final String PREF_QUEUE = "pending_actions";
    private static final String PREF_SEEN = "seen_action_ids";

    private final Context context;
    private final Object lock = new Object();
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private Thread acceptThread;
    private volatile boolean running;
    private String businessId = "";
    private String token = "";
    private String snapshotJson = "";
    private long seq = 0;
    private String lastError = "";
    /** Queued station actions (raw JSON), persisted across restarts. */
    private final List<String> actionQueue = new ArrayList<>();
    private final Set<String> seenActionIds = new HashSet<>();
    /** Remote IP -> last seen ms, for the connected-stations count. */
    private final Map<String, Long> clients = new HashMap<>();

    public LocalServer(Context context) {
        this.context = context.getApplicationContext();
        loadPersisted();
    }

    public synchronized String start(String businessId, String token) {
        this.businessId = businessId == null ? "" : businessId;
        this.token = token == null ? "" : token;
        if (running) return infoJson();
        try {
            serverSocket = new ServerSocket(PORT);
            serverSocket.setReuseAddress(true);
            pool = Executors.newCachedThreadPool();
            running = true;
            lastError = "";
            acceptThread = new Thread(this::acceptLoop, "alanzalon-local-server");
            acceptThread.setDaemon(true);
            acceptThread.start();
            Log.i(TAG, "Local server listening on " + localIp() + ":" + PORT);
        } catch (IOException e) {
            running = false;
            lastError = "Port " + PORT + " is unavailable: " + e.getMessage();
            Log.e(TAG, "Local server start failed", e);
        }
        return infoJson();
    }

    public synchronized void stop() {
        running = false;
        synchronized (lock) { lock.notifyAll(); }
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        serverSocket = null;
        if (pool != null) pool.shutdownNow();
        pool = null;
    }

    public boolean isRunning() {
        return running;
    }

    /** Cashier web app publishes the newest shop snapshot here. */
    public void publish(String json) {
        if (json == null || !json.startsWith("{")) return;
        synchronized (lock) {
            snapshotJson = json;
            seq++;
            lock.notifyAll();
        }
    }

    /** Station actions waiting for the Cashier web app to apply. */
    public String pollActionsJson() {
        synchronized (lock) {
            return "[" + String.join(",", actionQueue) + "]";
        }
    }

    /** Remove actions the Cashier web app has applied. */
    public void ackActions(List<String> ids) {
        synchronized (lock) {
            actionQueue.removeIf(json -> ids.contains(extractId(json)));
            persistLocked();
        }
    }

    public String infoJson() {
        int clientCount;
        synchronized (lock) {
            long cutoff = System.currentTimeMillis() - 60_000;
            clients.entrySet().removeIf(e -> e.getValue() < cutoff);
            clientCount = clients.size();
        }
        return "{"
                + "\"running\":" + running
                + ",\"ip\":\"" + localIp() + "\""
                + ",\"port\":" + PORT
                + ",\"clients\":" + clientCount
                + ",\"pendingActions\":" + actionQueueSize()
                + (lastError.isEmpty() ? "" : ",\"error\":\"" + escape(lastError) + "\"")
                + "}";
    }

    private int actionQueueSize() {
        synchronized (lock) { return actionQueue.size(); }
    }

    /* ---------------- HTTP handling ---------------- */

    private void acceptLoop() {
        while (running) {
            try {
                Socket socket = serverSocket.accept();
                ExecutorService currentPool = pool;
                if (currentPool == null) {
                    socket.close();
                    break;
                }
                currentPool.execute(() -> handle(socket));
            } catch (IOException e) {
                if (running) Log.w(TAG, "Accept failed", e);
                break;
            }
        }
    }

    private void handle(Socket socket) {
        try {
            socket.setSoTimeout(35_000);
            String remoteIp = socket.getInetAddress() != null
                    ? socket.getInetAddress().getHostAddress() : "";
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            String requestLine = reader.readLine();
            if (requestLine == null) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String path = parts[1];

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(line.substring(0, colon).trim().toLowerCase(),
                            line.substring(colon + 1).trim());
                }
            }
            int contentLength = 0;
            try {
                contentLength = Integer.parseInt(headers.getOrDefault("content-length", "0"));
            } catch (NumberFormatException ignored) {
            }
            String body = "";
            if (contentLength > 0) {
                if (contentLength > MAX_BODY_BYTES) {
                    respond(socket, 413, "{\"error\":\"too large\"}");
                    return;
                }
                char[] buffer = new char[contentLength];
                int read = 0;
                while (read < contentLength) {
                    int n = reader.read(buffer, read, contentLength - read);
                    if (n < 0) break;
                    read += n;
                }
                body = new String(buffer, 0, read);
            }

            if ("OPTIONS".equals(method)) {
                respond(socket, 204, "");
                return;
            }
            String route = path.split("\\?")[0];
            if ("GET".equals(method) && "/health".equals(route)) {
                respond(socket, 200, "{\"app\":\"alanzalon-pos\",\"version\":1,\"running\":" + running + "}");
                return;
            }
            if (!authorized(headers)) {
                respond(socket, 401, "{\"error\":\"pairing code does not match\"}");
                return;
            }
            synchronized (lock) {
                if (!remoteIp.isEmpty()) clients.put(remoteIp, System.currentTimeMillis());
            }

            if ("GET".equals(method) && "/state".equals(route)) {
                long since = queryLong(path, "since", 0);
                String envelope;
                synchronized (lock) {
                    long deadline = System.currentTimeMillis() + LONG_POLL_MS;
                    while (running && seq <= since && System.currentTimeMillis() < deadline) {
                        try {
                            lock.wait(Math.max(1, deadline - System.currentTimeMillis()));
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                            break;
                        }
                    }
                    if (seq > since && !snapshotJson.isEmpty()) {
                        envelope = "{\"seq\":" + seq + ",\"snapshot\":" + snapshotJson + "}";
                    } else {
                        envelope = "{\"seq\":" + seq + ",\"unchanged\":true}";
                    }
                    if (!remoteIp.isEmpty()) clients.put(remoteIp, System.currentTimeMillis());
                }
                respond(socket, 200, envelope);
            } else if ("POST".equals(method) && "/action".equals(route)) {
                String id = extractId(body);
                if (id.isEmpty() || !body.startsWith("{")) {
                    respond(socket, 400, "{\"error\":\"action needs an id\"}");
                    return;
                }
                boolean duplicate;
                synchronized (lock) {
                    duplicate = seenActionIds.contains(id);
                    if (!duplicate) {
                        seenActionIds.add(id);
                        if (seenActionIds.size() > 400) {
                            // Keep the set bounded; oldest ids are also acked
                            // and tracked by the Cashier web app.
                            seenActionIds.clear();
                            seenActionIds.add(id);
                        }
                        actionQueue.add(body);
                        persistLocked();
                    }
                }
                respond(socket, 200, "{\"ok\":true,\"duplicate\":" + duplicate + "}");
            } else {
                respond(socket, 404, "{\"error\":\"not found\"}");
            }
        } catch (IOException e) {
            Log.w(TAG, "Client handling failed", e);
        } finally {
            try { socket.close(); } catch (IOException ignored) {
            }
        }
    }

    private boolean authorized(Map<String, String> headers) {
        String business = headers.getOrDefault("x-alanzalon-business", "");
        String presented = headers.getOrDefault("x-alanzalon-token", "");
        boolean businessOk = business.isEmpty()
                || MessageDigest.isEqual(
                        business.getBytes(StandardCharsets.UTF_8),
                        businessId.getBytes(StandardCharsets.UTF_8));
        return !token.isEmpty()
                && businessOk
                && MessageDigest.isEqual(
                        presented.getBytes(StandardCharsets.UTF_8),
                        token.getBytes(StandardCharsets.UTF_8));
    }

    private void respond(Socket socket, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String reason = status == 200 ? "OK" : status == 204 ? "No Content"
                : status == 400 ? "Bad Request" : status == 401 ? "Unauthorized"
                : status == 404 ? "Not Found" : status == 413 ? "Payload Too Large" : "Error";
        OutputStream out = socket.getOutputStream();
        String head = "HTTP/1.1 " + status + " " + reason + "\r\n"
                + "Content-Type: application/json; charset=utf-8\r\n"
                + "Content-Length: " + bytes.length + "\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
                + "Access-Control-Allow-Headers: Content-Type, X-Alanzalon-Token, X-Alanzalon-Business\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    /* ---------------- helpers ---------------- */

    /** Best LAN IPv4 address (Wi-Fi first), or "" when not on a network. */
    public static String localIp() {
        String fallback = "";
        try {
            List<NetworkInterface> interfaces =
                    Collections.list(NetworkInterface.getNetworkInterfaces());
            for (NetworkInterface iface : interfaces) {
                if (!iface.isUp() || iface.isLoopback()) continue;
                for (InetAddress address : Collections.list(iface.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        String ip = address.getHostAddress();
                        if (iface.getName().startsWith("wlan")) return ip;
                        if (fallback.isEmpty()) fallback = ip;
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "localIp failed", e);
        }
        return fallback;
    }

    private static long queryLong(String path, String name, long fallback) {
        int q = path.indexOf('?');
        if (q < 0) return fallback;
        for (String pair : path.substring(q + 1).split("&")) {
            String[] kv = pair.split("=", 2);
            if (kv.length == 2 && kv[0].equals(name)) {
                try { return Long.parseLong(kv[1]); } catch (NumberFormatException e) { return fallback; }
            }
        }
        return fallback;
    }

    /** Extract "id":"..." from a flat-ish JSON object without a JSON lib. */
    static String extractId(String json) {
        if (json == null) return "";
        int key = json.indexOf("\"id\"");
        if (key < 0) return "";
        int colon = json.indexOf(':', key);
        if (colon < 0) return "";
        int start = json.indexOf('"', colon);
        if (start < 0) return "";
        int end = json.indexOf('"', start + 1);
        if (end < 0) return "";
        return json.substring(start + 1, end);
    }

    private static String escape(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private void loadPersisted() {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String queue = prefs.getString(PREF_QUEUE, "");
            if (queue != null && !queue.isEmpty()) {
                for (String json : queue.split("\n")) {
                    if (!json.isEmpty()) actionQueue.add(json);
                }
            }
            String seen = prefs.getString(PREF_SEEN, "");
            if (seen != null && !seen.isEmpty()) {
                for (String id : seen.split(",")) {
                    if (!id.isEmpty()) seenActionIds.add(id);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "Could not load persisted local queue", t);
        }
    }

    /** Caller must hold lock. */
    private void persistLocked() {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putString(PREF_QUEUE, String.join("\n", actionQueue))
                    .putString(PREF_SEEN, String.join(",", seenActionIds))
                    .apply();
        } catch (Throwable t) {
            Log.w(TAG, "Could not persist local queue", t);
        }
    }
}
