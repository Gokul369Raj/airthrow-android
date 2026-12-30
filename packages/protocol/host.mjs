import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { attachSignaling, addresses, isLocalAddress } from "./server.mjs";
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};
export function startHost(root, port = 5173, metadata = {}) {
  const server = http.createServer((req, res) => {
    if (!isLocalAddress(req.socket.remoteAddress)) {
      res.writeHead(403);
      return res.end();
    }
    if (req.url === "/api/server") {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(metadata));
    }
    if (req.url === "/api/network") {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(addresses()));
    }
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const file = path.resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    if (!file.startsWith(path.resolve(root) + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        return res.end();
      }
      res.setHeader(
        "Content-Type",
        types[path.extname(file)] || "application/octet-stream",
      );
      fs.createReadStream(file).pipe(res);
    });
  });
  attachSignaling(server);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => resolve(server));
  });
}
