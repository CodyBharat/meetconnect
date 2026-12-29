// Simple static server for Azure App Service.
// It serves the Vite build output (dist folder) and sends every
// unknown route back to index.html, so React Router pages like
// /login, /meetings and /meet/ABC-123 work on refresh and direct open.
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
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  let filePath = path.join(distFolder, urlPath);

  // Do not allow paths outside the dist folder.
  if (!filePath.startsWith(distFolder)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  // If the file does not exist, it is a React Router page,
  // so serve index.html and let React show the correct page.
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distFolder, "index.html");
  }

  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, () => {
  console.log("MeetConnect frontend running on port " + port);
});
