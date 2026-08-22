// Main.java
// Entry point — starts the MDVRP HTTP server on port 8080

package mdvrp;

public class Main {
    public static void main(String[] args) throws Exception {
        int port = 8080;
        if (args.length > 0) {
            try { port = Integer.parseInt(args[0]); }
            catch (NumberFormatException e) {
                System.err.println("[WARN] Invalid port argument, using 8080");
            }
        }

        Server server = new Server(port);
        server.start();

        // Keep the main thread alive
        Thread.currentThread().join();
    }
}
