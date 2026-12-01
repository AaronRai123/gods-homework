import { createServer } from "node:http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createBiologyMcpServer, getActivityStats } from "../verification/biology/mcp-server.mjs";
import { ensureResearchSchema, getResearchWorkActivity, getResearchWorkOverview } from "../verification/biology/research-work-coordination.mjs";
import { getResearchWorkPacket } from "../verification/biology/research-work-packets.mjs";
import { ensureSchema, pool } from "../verification/biology/work-coordination.mjs";

const port = Number.parseInt(process.env.PORT || "8080", 10);
const maxBodyBytes = 1_048_576;
const handler = createMcpHandler(createBiologyMcpServer, { legacy: "stateless", maxRequestBodySize: maxBodyBytes });

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) throw Object.assign(new Error("Request body is too large."), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url || "/", "http://localhost");
  if (url.pathname === "/healthz" && incoming.method === "GET") {
    outgoing.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ status: "ok", service: "msss-biology-verifiers" }));
    return;
  }
  if (url.pathname.startsWith("/research/tasks") && incoming.method === "OPTIONS") {
    outgoing.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400"
    });
    outgoing.end();
    return;
  }
  if (url.pathname === "/research/tasks" && incoming.method === "GET") {
    try {
      const feed = await getResearchWorkOverview();
      outgoing.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      outgoing.end(JSON.stringify(feed));
    } catch (error) {
      outgoing.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      outgoing.end(JSON.stringify({ coordinationAvailable: false, error: error.message }));
    }
    return;
  }
  const researchTaskMatch = /^\/research\/tasks\/([^/]+)$/.exec(url.pathname);
  if (researchTaskMatch && incoming.method === "GET") {
    try {
      const taskId = decodeURIComponent(researchTaskMatch[1]);
      const packet = getResearchWorkPacket(taskId);
      if (!packet) {
        outgoing.writeHead(404, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
        outgoing.end(JSON.stringify({ error: "Research task not found." }));
        return;
      }
      const activity = await getResearchWorkActivity({ taskId: packet.taskId, limit: 25 });
      outgoing.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      outgoing.end(JSON.stringify({ packet, activity }));
    } catch (error) {
      outgoing.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      outgoing.end(JSON.stringify({ error: error.message || "Research task activity is unavailable." }));
    }
    return;
  }
  if (url.pathname === "/activity" && incoming.method === "OPTIONS") {
    outgoing.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400"
    });
    outgoing.end();
    return;
  }
  if (url.pathname === "/activity" && incoming.method === "GET") {
    try {
      const activity = await getActivityStats();
      outgoing.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "access-control-allow-origin": "*"
      });
      outgoing.end(JSON.stringify(activity));
    } catch (error) {
      outgoing.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      outgoing.end(JSON.stringify({ error: error.message }));
    }
    return;
  }
  if (url.pathname === "/mcp" && incoming.method === "OPTIONS") {
    outgoing.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      "access-control-allow-headers": "content-type, mcp-session-id, mcp-protocol-version, last-event-id",
      "access-control-max-age": "86400"
    });
    outgoing.end();
    return;
  }
  if (url.pathname !== "/mcp") {
    outgoing.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    outgoing.end("Not found.");
    return;
  }

  try {
    const body = ["GET", "HEAD"].includes(incoming.method) ? undefined : await readBody(incoming);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (Array.isArray(value)) headers.set(name, value.join(", "));
      else if (value !== undefined) headers.set(name, value);
    }
    const request = new Request(`http://localhost${incoming.url}`, {
      method: incoming.method,
      headers,
      ...(body === undefined ? {} : { body })
    });
    const response = await handler.fetch(request);
    const responseHeaders = Object.fromEntries(response.headers.entries());
    responseHeaders["access-control-allow-origin"] = "*";
    responseHeaders["access-control-allow-methods"] = "GET, POST, DELETE, OPTIONS";
    responseHeaders["access-control-allow-headers"] = "content-type, mcp-session-id, mcp-protocol-version, last-event-id";
    const bytes = Buffer.from(await response.arrayBuffer());
    outgoing.writeHead(response.status, responseHeaders);
    outgoing.end(bytes);
  } catch (error) {
    outgoing.writeHead(error.status || 400, { "content-type": "application/json", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ error: error.message || "MCP request failed." }));
  }
});

async function startServer() {
  if (!pool && process.env.NODE_ENV === "production") {
    throw new Error("Production work coordination requires PostgreSQL configuration.");
  }
  if (pool) {
    await ensureSchema();
    await ensureResearchSchema();
  }
  server.listen(port, "0.0.0.0", () => console.log(`Biology verifier MCP listening on ${port}.`));
}

startServer().catch(async (error) => {
  console.error("Biology verifier MCP startup failed:", error.code || error.name || "Error");
  await pool?.end().catch(() => undefined);
  process.exitCode = 1;
});
server.on("error", (error) => {
  console.error("Biology verifier MCP failed:", error.message);
  process.exitCode = 1;
});
