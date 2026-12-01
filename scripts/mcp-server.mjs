import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createBiologyMcpServer } from "../verification/biology/mcp-server.mjs";

serveStdio(createBiologyMcpServer);
