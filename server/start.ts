import { accessSync, constants } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import { createHotelApi } from "./api.ts";

const dist = new URL("../dist/", import.meta.url);
accessSync(new URL("index.html", dist), constants.R_OK);
const assets = sirv(fileURLToPath(dist), { etag: true });
const api = createHotelApi(process.env);
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

const server = createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  void api(req, res, () => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    assets(req, res, () => { res.writeHead(404).end(); });
  }).catch(() => {
    if (res.headersSent) res.destroy();
    else res.writeHead(500).end();
  });
});

if (process.env.TRAVELATOR_SOCKET) server.listen(process.env.TRAVELATOR_SOCKET);
else server.listen(port, host, () => console.log(`Travelator listening on ${host}:${port}`));
process.once("SIGTERM", () => server.close());
