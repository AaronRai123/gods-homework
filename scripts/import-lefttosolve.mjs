import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const API = "https://lefttosolve.com/api";
const CATALOG = resolve("data/problems.json");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function option(name, fallback) {
  const prefix = `--${name}=`;
  const value = process.argv.find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

function intOption(name, fallback) {
  const value = Number(option(name, String(fallback)));
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`--${name} must be a non-negative integer`);
  return value;
}

async function getJson(url) {
  const response = await fetch(url, { headers: { "User-Agent": "GodsHomework problem catalog importer" } });
  if (!response.ok) throw new Error(`Left to Solve returned HTTP ${response.status} for ${url}`);
  return response.json();
}

function toCatalogProblem(item, detail) {
  const sourceUrl = `${API}/problems/${encodeURIComponent(item.id)}`;
  const status = item.solved ? "formally_verified" : "open";
  const upstreamMetadata = {
    site: "Left to Solve",
    problemId: item.id,
    kind: item.kind,
    difficulty: item.difficulty,
    solvedAtImport: Boolean(item.solved),
    fields: item.fields || [],
    originalSource: detail.ref || null,
    importedAt: new Date().toISOString()
  };
  const attribution = `Imported from Left to Solve (${item.id}); upstream kind: ${item.kind}; upstream Lean status at import: ${item.solved ? "solved" : "open"}.`;
  return {
    id: item.id,
    title: detail.title || item.title,
    field: (detail.fields || item.fields || ["Uncategorised"]).join(", "),
    kind: item.kind === "open" ? "Conjecture" : item.kind,
    statement: detail.statement || item.excerpt || item.title,
    detail: `${attribution}${detail.lean ? `\n\nLean declaration: ${detail.lean}` : ""}`,
    status,
    source: { label: `Left to Solve · ${item.source || "problem record"}`, url: sourceUrl },
    upstream: upstreamMetadata
  };
}

async function main() {
  const kind = option("kind", "open");
  if (!new Set(["open", "unformalized"]).has(kind)) throw new Error("--kind must be open or unformalized");
  const limit = intOption("limit", 20);
  const offset = intOption("offset", 0);
  const existing = JSON.parse(await readFile(CATALOG, "utf8"));
  const knownIds = new Set(existing.map((problem) => problem.id));
  const page = await getJson(`${API}/problems?kind=${kind}&sort=easiest&limit=${limit}&offset=${offset}`);
  let added = 0;
  for (const item of page.items || []) {
    if (knownIds.has(item.id)) continue;
    // The upstream asks clients to keep requests to at most one every few seconds.
    if (added > 0) await pause(2200);
    const detail = await getJson(`${API}/problems/${encodeURIComponent(item.id)}`);
    const problem = toCatalogProblem(item, detail);
    existing.push(problem);
    knownIds.add(problem.id);
    added += 1;
    await writeFile(CATALOG, `${JSON.stringify(existing, null, 2)}\n`);
    console.log(`${added}/${limit}: ${problem.title} [${problem.status}]`);
  }
  console.log(`Added ${added} problems (${page.total} ${kind} entries available at offset ${offset}); catalog now has ${existing.length}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
