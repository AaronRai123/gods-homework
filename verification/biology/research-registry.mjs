import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const catalogPath = path.join(projectRoot, "data/disease-research-questions.json");
let cachedCatalog;

export function loadResearchCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const document = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  if (document.schemaVersion !== 1 || !Array.isArray(document.records)) {
    throw new Error("Invalid disease research question catalog.");
  }
  const ids = new Set();
  for (const record of document.records) {
    if (!record.id || ids.has(record.id) || !record.question || !record.source?.url
      || !Array.isArray(record.verifier?.criteria) || record.verifier.criteria.length === 0) {
      throw new Error(`Invalid disease research question: ${record.id || "(missing id)"}`);
    }
    ids.add(record.id);
  }
  cachedCatalog = document;
  return cachedCatalog;
}

export function loadResearchQuestion(id) {
  return loadResearchCatalog().records.find((record) => record.id === id) || null;
}
