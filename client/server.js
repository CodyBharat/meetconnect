// Simple static server for Azure App Service.
// It serves the Vite build output (dist folder) and sends React
// Router pages back to index.html, so /login, /meetings and
// /meet/ABC-123 work on refresh and direct open.
// Only built-in Node modules are used, so no extra package is needed.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distFolder = path.join(__dirname, "dist");
const port = process.env.PORT || 8080;

const mimeTypes = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain" });
    res.end("Method not allowed");
    return;
  }

  let urlPath;
  try {
    urlPath = decodeURIComponent(req.url.split("?")[0]);
  } catch (error) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Bad request");
    return;
  }

  let filePath = path.join(distFolder, urlPath);
  const insideDist =
    filePath === distFolder ||
    filePath.startsWith(distFolder + path.sep);
  if (!insideDist) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  const exists = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  if (!exists) {
    // A missing file with an extension is a real 404. Returning
    // index.html for an old JS/CSS file hides deployment problems.
    if (path.extname(urlPath)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    filePath = path.join(distFolder, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(503, { "Content-Type": "text/plain" });
    res.end("Frontend build not found");
    return;
  }

  const ext = path.extname(filePath);
  const isIndex = path.basename(filePath) === "index.html";
  res.writeHead(200, {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Cache-Control": isIndex
      ? "no-cache"
      : "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, () => {
  console.log("MeetConnect frontend running on port " + port);
});
