import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { attachSignaling, addresses } from "./packages/protocol/server.mjs";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "local-signaling",
      configureServer(server) {
        attachSignaling(server.httpServer);
        server.middlewares.use("/api/network", (_, res) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(addresses()));
        });
      },
    },
  ],
  server: { host: "0.0.0.0", port: 5173, strictPort: true },
  build: { outDir: "dist" },
});
