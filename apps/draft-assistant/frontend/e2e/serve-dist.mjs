/** Serves the production build like GitHub Pages: under /FF-DA/, an unknown path is a 404. */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../dist/browser", import.meta.url));
const BASE = "/FF-DA/";
const TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

if (!existsSync(join(DIST, "index.html"))) {
  console.error("No production build in dist/browser. Run `pnpm draft-assistant:e2e`.");
  process.exit(1);
}

createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const file = join(
    DIST,
    normalize(decodeURIComponent(pathname.slice(BASE.length)) || "index.html"),
  );
  const found = pathname.startsWith(BASE) && file.startsWith(DIST) && existsSync(file);
  if (!found || !statSync(file).isFile()) {
    // A reload of a page ends here: 404.html sends the browser back to the app.
    res.writeHead(404, { "content-type": "text/html" });
    createReadStream(join(DIST, "404.html")).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(Number(process.argv[2]), "localhost");
