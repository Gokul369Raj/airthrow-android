import { startHost } from "./host.mjs";
await startHost(new URL("../../dist", import.meta.url).pathname);
console.log("AirThrow local server: http://localhost:5173");
