package mdvrp;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;

public class Server {

    private final int   port;
    private final Graph deliveryMap;
    private final Graph transportMap;

    public Server(int port) {
        this.port         = port;
        this.deliveryMap  = MapFactory.buildDeliveryMap();
        this.transportMap = MapFactory.buildTransportMap();
        System.out.println("[MDVRP] Delivery map  : " +
            deliveryMap.getNodes().size()  + " nodes");
        System.out.println("[MDVRP] Transport map : " +
            transportMap.getNodes().size() + " nodes");
    }

    public void start() throws IOException {
        HttpServer server = HttpServer.create(
            new InetSocketAddress("localhost", port), 0);

        server.createContext("/api/delivery/map",   this::handleDeliveryMap);
        server.createContext("/api/delivery/route", this::handleDeliveryRoute);
        server.createContext("/api/transport/map",  this::handleTransportMap);
        server.createContext("/api/transport/route",this::handleTransportRoute);
        server.createContext("/health", this::handleHealth);
        server.createContext("/",                   this::handleStatic);

        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.start();

        System.out.println("╔══════════════════════════════════════════╗");
        System.out.println("║   MDVRP Server started on port " + port + "       ║");
        System.out.println("║   Open → http://localhost:" + port + "           ║");
        System.out.println("╚══════════════════════════════════════════╝");
    }
    private void handleHealth(HttpExchange ex) throws IOException {
    if (!ex.getRequestMethod().equals("GET")) {
        send405(ex);
        return;
    }

    sendJson(ex, 200, "{\"status\":\"ok\"}");
}

    private void handleDeliveryMap(HttpExchange ex) throws IOException {
        if (!ex.getRequestMethod().equals("GET")) { send405(ex); return; }
        String json = "{\"nodes\":" + deliveryMap.nodesToJson() +
                      ",\"edges\":" + deliveryMap.edgesToJson() + "}";
        sendJson(ex, 200, json);
    }

    private void handleDeliveryRoute(HttpExchange ex) throws IOException {
        if (!ex.getRequestMethod().equals("POST")) { send405(ex); return; }

        String body = readBody(ex);
        try {
            // Parse: {"start":1,"stops":[5,12,30]}
            int          start = extractInt(body, "start");
            List<Integer> stops = extractIntList(body, "stops");

            if (!deliveryMap.hasNode(start)) {
                sendJson(ex, 400, "{\"error\":\"Invalid start node: " + start + "\"}");
                return;
            }
            for (int s : stops) {
                if (!deliveryMap.hasNode(s)) {
                    sendJson(ex, 400, "{\"error\":\"Invalid stop node: " + s + "\"}");
                    return;
                }
            }

            Dijkstra.RouteResult result =
                Dijkstra.greedyRoute(deliveryMap, start, stops);
            sendJson(ex, 200, result.toJson());

        } catch (Exception e) {
            sendJson(ex, 400, "{\"error\":\"Bad request: " + e.getMessage() + "\"}");
        }
    }

    private void handleTransportMap(HttpExchange ex) throws IOException {
        if (!ex.getRequestMethod().equals("GET")) { send405(ex); return; }
        String json = "{\"nodes\":" + transportMap.nodesToJson() +
                      ",\"edges\":" + transportMap.edgesToJson() + "}";
        sendJson(ex, 200, json);
    }

    private void handleTransportRoute(HttpExchange ex) throws IOException {
        if (!ex.getRequestMethod().equals("POST")) { send405(ex); return; }

        String body = readBody(ex);
        try {
            int          depot  = extractInt(body, "start");
            List<Integer> cities = extractIntList(body, "stops");

            if (!transportMap.hasNode(depot)) {
                sendJson(ex, 400, "{\"error\":\"Invalid depot node: " + depot + "\"}");
                return;
            }
            for (int c : cities) {
                if (!transportMap.hasNode(c)) {
                    sendJson(ex, 400, "{\"error\":\"Invalid city node: " + c + "\"}");
                    return;
                }
            }

            Dijkstra.RouteResult result =
                Dijkstra.greedyRoute(transportMap, depot, cities);
            sendJson(ex, 200, result.toJson());

        } catch (Exception e) {
            sendJson(ex, 400, "{\"error\":\"Bad request: " + e.getMessage() + "\"}");
        }
    }

    private void handleStatic(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        if (path.equals("/")) path = "/index.html";

        // Try to serve from ./frontend directory
        Path filePath = Paths.get("frontend" + path);
        if (Files.exists(filePath) && !Files.isDirectory(filePath)) {
            byte[] bytes  = Files.readAllBytes(filePath);
            String mime   = mimeType(path);
            ex.getResponseHeaders().set("Content-Type", mime);
            ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
            ex.sendResponseHeaders(200, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.getResponseBody().close();
        } else {
            String msg = "404 Not Found: " + path;
            sendJson(ex, 404, "{\"error\":\"" + msg + "\"}");
        }
    }

    private void sendJson(HttpExchange ex, int code, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        ex.sendResponseHeaders(code, bytes.length);
        ex.getResponseBody().write(bytes);
        ex.getResponseBody().close();
    }

    private void send405(HttpExchange ex) throws IOException {
        sendJson(ex, 405, "{\"error\":\"Method not allowed\"}");
    }

    private String readBody(HttpExchange ex) throws IOException {
        return new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    private int extractInt(String json, String key) {
        String pattern = "\"" + key + "\":";
        int idx = json.indexOf(pattern);
        if (idx < 0) throw new IllegalArgumentException("Missing field: " + key);
        idx += pattern.length();
        int end = idx;
        while (end < json.length() && (Character.isDigit(json.charAt(end)) || json.charAt(end) == '-'))
            end++;
        return Integer.parseInt(json.substring(idx, end).trim());
    }

    private List<Integer> extractIntList(String json, String key) {
        String pattern = "\"" + key + "\":[";
        int start = json.indexOf(pattern);
        if (start < 0) return Collections.emptyList();
        start += pattern.length();
        int end = json.indexOf("]", start);
        if (end < 0) return Collections.emptyList();
        String inner = json.substring(start, end).trim();
        if (inner.isEmpty()) return Collections.emptyList();
        List<Integer> list = new ArrayList<>();
        for (String s : inner.split(",")) {
            s = s.trim();
            if (!s.isEmpty()) list.add(Integer.parseInt(s));
        }
        return list;
    }

    private String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".css"))  return "text/css";
        if (path.endsWith(".js"))   return "application/javascript";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png"))  return "image/png";
        if (path.endsWith(".ico"))  return "image/x-icon";
        return "application/octet-stream";
    }
}
