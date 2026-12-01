import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputPath = path.join(root, "data/disease-research-questions.json");
const outputPath = path.join(root, "dist/data/research-questions.json");
const document = JSON.parse(fs.readFileSync(inputPath, "utf8"));
if (document.schemaVersion !== 1 || !Array.isArray(document.records) || document.records.length === 0) {
  throw new Error("Invalid disease research question catalog.");
}
const ids = new Set();
for (const record of document.records) {
  if (!record.id || ids.has(record.id) || !record.question || !record.source?.url
    || record.difficulty < 1 || record.difficulty > 10 || record.difficultyScale !== 10
    || !Array.isArray(record.verifier?.criteria) || record.verifier.criteria.length === 0
    || record.verifier.criteria.some((criterion) => !criterion.id || !criterion.text || !Number.isFinite(criterion.weight) || criterion.weight <= 0)) {
    throw new Error(`Invalid or duplicate disease research question: ${record.id || "(missing id)"}`);
  }
  const sourceUrl = new URL(record.source.url);
  if (sourceUrl.protocol !== "https:") throw new Error(`Research source must use HTTPS: ${record.id}`);
  ids.add(record.id);
}

const payload = {
  ...document,
  mcpEndpoint: process.env.MSSS_BIOLOGY_MCP_URL
    || "https://msss-bio-mcp-rai2.calmcliff-096c1dae.westcentralus.azurecontainerapps.io/mcp"
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(payload)}\n`);
console.log(`Built public feed for ${document.records.length} source-linked disease research questions.`);
