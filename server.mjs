import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { localResearchApi } from "./vite.config.mjs";

if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL before starting the production server.");
}

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const staticRoot = resolve(projectRoot, "dist");
const port = Number.parseInt(process.env.PORT || "8080", 10);
const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".ndjson", "application/x-ndjson; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"]
]);

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins.has(origin)) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Vary", "Origin");
  return true;
}

function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end("Method not allowed.");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
  } catch {
    res.statusCode = 400;
    res.end("Invalid path.");
    return;
  }

  const requested = resolve(staticRoot, `.${pathname}`);
  if (requested !== staticRoot && !requested.startsWith(`${staticRoot}${sep}`)) {
    res.statusCode = 403;
    res.end("Forbidden.");
    return;
  }

  let filePath = requested;
  if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = resolve(filePath, "index.html");
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    res.statusCode = 404;
    res.end("Not found.");
    return;
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", mimeTypes.get(extname(filePath)) || "application/octet-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  }).pipe(res);
}

let apiMiddleware;
const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    const originAllowed = setCorsHeaders(req, res);
    if (req.method === "OPTIONS") {
      if (!originAllowed) {
        res.statusCode = 403;
        res.end();
      } else {
        res.statusCode = 204;
        res.end();
      }
      return;
    }

    req.url = `${url.pathname.slice(4) || "/"}${url.search}`;
    apiMiddleware(req, res, () => {
      if (res.headersSent || res.destroyed) return;
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "API route not found." }));
    });
    return;
  }
  serveStatic(req, res);
});

localResearchApi().configureServer({
  httpServer: server,
  middlewares: {
    use(prefix, middleware) {
      if (prefix !== "/api") throw new Error(`Unexpected API prefix: ${prefix}`);
      apiMiddleware = middleware;
    }
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`God’s Homework server listening on port ${port}.`);
});

server.on("error", (error) => {
  console.error("God’s Homework server failed:", error.message);
  process.exitCode = 1;
});
