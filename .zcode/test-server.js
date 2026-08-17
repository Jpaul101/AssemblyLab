// Local test server: serves ../public and injects a Supabase mock stub into
// HTML pages right after supabase-config.js so flows can be tested without
// real credentials. Test harness only — never used in production.
const http = require("http");
const fs = require("fs");
const path = require("path");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const STUB_PATH = path.join(__dirname, "test-stub.js");
const PORT = 8787;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/__test_stub.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    fs.createReadStream(STUB_PATH).pipe(res);
    return;
  }
  if (urlPath === "/" || urlPath.endsWith("/")) urlPath += "login.html";

  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found: " + urlPath);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".html") {
      let html = buf.toString("utf8");
      html = html.replace(
        /<script src="supabase-config\.js"><\/script>/,
        '<script src="supabase-config.js"></script>\n<script src="/__test_stub.js"></script>'
      );
      buf = Buffer.from(html, "utf8");
    }
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(buf);
  });
});

server.listen(PORT, () => console.log("Test server on http://localhost:" + PORT));
