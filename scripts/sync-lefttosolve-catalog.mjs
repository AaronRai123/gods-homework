import { appendFile, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const API = "https://lefttosolve.com/api/problems";
const outputFile = resolve("data/lefttosolve-catalog.ndjson");
const manifestFile = resolve("data/lefttosolve-catalog-manifest.json");
const pageSize = 200;
const requestGapMs = 2_500;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function loadExisting() {
  try {
    const text = await readFile(outputFile, "utf8");
    const rows = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const row = JSON.parse(line);
        if (row?.id) rows.push(row);
      } catch {
        // Ignore a partial final line left by an interrupted append.
      }
    }
    if (rows.length !== text.split("\n").filter((line) => line.trim()).length) {
      await writeFile(outputFile, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
    }
    return rows;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function fetchPage(offset) {
  const url = `${API}?limit=${pageSize}&offset=${offset}`;
  const response = await fetch(url, { headers: { "User-Agent": "GodsHomework catalog index sync" } });
  if (!response.ok) throw new Error(`Left to Solve returned HTTP ${response.status} at offset ${offset}`);
  const result = await response.json();
  if (!Array.isArray(result.items) || !Number.isSafeInteger(result.total)) {
    throw new Error(`Unexpected catalog response at offset ${offset}`);
  }
  return result;
}

async function main() {
  await mkdir(dirname(outputFile), { recursive: true });
  const rows = await loadExisting();
  const seen = new Set(rows.map((row) => row.id));
  let offset = rows.length;
  let total = null;
  let upstream = null;
  let pages = 0;
  const startedAt = new Date().toISOString();

  while (total === null || offset < total) {
    if (pages > 0) await pause(requestGapMs);
    const page = await fetchPage(offset);
    total = page.total;
    upstream = page.upstream || upstream;
    if (!page.items.length) break;
    const added = [];
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        added.push(item);
      }
    }
    if (added.length) await appendFile(outputFile, `${added.map((item) => JSON.stringify(item)).join("\n")}\n`);
    offset += page.items.length;
    pages += 1;
    const manifest = {
      source: "Left to Solve catalog API",
      endpoint: API,
      fetchedAt: new Date().toISOString(),
      startedAt,
      upstream,
      total,
      collected: seen.size,
      nextOffset: offset,
      pageSize,
      requestGapMs,
      dataFile: "lefttosolve-catalog.ndjson",
      complete: offset >= total
    };
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    if (pages % 10 === 0 || offset >= total) {
      console.log(`Fetched ${seen.size}/${total} catalog records (offset ${offset}); ${pages} pages this run.`);
    }
  }
  console.log(`Catalog sync ${offset >= total ? "complete" : "stopped"}: ${seen.size}/${total} records in ${pages} pages this run.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
