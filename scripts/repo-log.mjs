import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const logFile = resolve(projectRoot, "logs.md");
const lockFile = resolve(projectRoot, ".logs.md.lock");
const genesisHash = "0".repeat(64);
const mode = process.argv[2] || "verify";

function digest(previousHash, body) {
  return createHash("sha256").update(`${previousHash}\n${body}`, "utf8").digest("hex");
}

function verifyLog(contents) {
  const entries = [];
  const beginPattern = /<!-- GHLOG ENTRY (\d+) BEGIN previous=([a-f0-9]{64}) -->\n/g;
  let previousHash = genesisHash;
  let expectedNumber = 1;
  let begin;

  while ((begin = beginPattern.exec(contents))) {
    const numberText = begin[1];
    const number = Number(numberText);
    if (number !== expectedNumber) throw new Error(`Expected log entry ${expectedNumber}, found ${numberText}.`);
    if (begin[2] !== previousHash) throw new Error(`Entry ${numberText} does not point to the previous hash.`);

    const bodyStart = begin.index + begin[0].length;
    const remaining = contents.slice(bodyStart);
    const endPattern = new RegExp(`<!-- GHLOG ENTRY ${numberText} END sha256=([a-f0-9]{64}) -->`);
    const end = endPattern.exec(remaining);
    if (!end) throw new Error(`Entry ${numberText} is missing its closing hash marker.`);

    const body = remaining.slice(0, end.index);
    const actualHash = digest(previousHash, body);
    if (actualHash !== end[1]) throw new Error(`Entry ${numberText} hash mismatch.`);

    entries.push({ number, hash: actualHash });
    previousHash = actualHash;
    expectedNumber += 1;
    beginPattern.lastIndex = bodyStart + end.index + end[0].length;
  }

  const begins = [...contents.matchAll(/<!-- GHLOG ENTRY \d+ BEGIN previous=[a-f0-9]{64} -->/g)].length;
  const ends = [...contents.matchAll(/<!-- GHLOG ENTRY \d+ END sha256=[a-f0-9]{64} -->/g)].length;
  if (begins !== entries.length || ends !== entries.length) throw new Error("The log contains an incomplete or malformed entry marker.");
  return { entries, head: previousHash };
}

function getFlags(args) {
  const fields = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (!flag.startsWith("--")) throw new Error(`Unexpected argument: ${flag}`);
    const name = flag.slice(2);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Provide a value for ${flag}.`);
    if (!fields.has(name)) fields.set(name, []);
    fields.get(name).push(value);
    index += 1;
  }
  return fields;
}

function textValue(value) {
  return value.replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;").trim();
}

function renderList(title, values) {
  const lines = [`**${title}:**`];
  if (!values.length) lines.push("- None recorded.");
  else values.forEach((value) => lines.push(`- ${textValue(value)}`));
  return lines.join("\n");
}

function usage() {
  return [
    "Usage:",
    "  node scripts/repo-log.mjs verify",
    "  node scripts/repo-log.mjs append --type <change|problem|fix|decision|baseline> --summary <text> [--change <text>] [--problem <text>] [--fix <text>] [--comment <text>]",
    "Repeat --change, --problem, --fix, or --comment for multiple items."
  ].join("\n");
}

if (mode === "verify") {
  if (!existsSync(logFile)) throw new Error("logs.md does not exist.");
  const result = verifyLog(readFileSync(logFile, "utf8"));
  process.stdout.write(`Verified ${result.entries.length} append-only log entr${result.entries.length === 1 ? "y" : "ies"}. Head: ${result.head}\n`);
} else if (mode === "append") {
  let lockDescriptor;
  try {
    lockDescriptor = openSync(lockFile, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("Another log writer holds .logs.md.lock; do not append until it is released.");
    throw error;
  }

  try {
    if (!existsSync(logFile)) throw new Error("logs.md does not exist; create its policy header before appending.");
    const flags = getFlags(process.argv.slice(3));
    const type = flags.get("type")?.[0];
    const summary = flags.get("summary")?.[0];
    if (!new Set(["change", "problem", "fix", "decision", "baseline"]).has(type)) throw new Error("Choose a supported --type.\n" + usage());
    if (!summary) throw new Error("Provide --summary.\n" + usage());

    const contents = readFileSync(logFile, "utf8");
    const { entries, head } = verifyLog(contents);
    const sequence = entries.length + 1;
    const numberText = String(sequence).padStart(4, "0");
    const timestamp = new Date();
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(timestamp);
    const body = [
      `### ${numberText} · ${date} · ${type}`,
      "",
      `**Recorded at (UTC):** ${timestamp.toISOString()}`,
      `**Summary:** ${textValue(summary)}`,
      "",
      renderList("Changes", flags.get("change") || []),
      "",
      renderList("Problems and constraints", flags.get("problem") || []),
      "",
      renderList("Fixes", flags.get("fix") || []),
      "",
      renderList("Comments and decisions", flags.get("comment") || []),
      "",
      `**Previous hash:** \`${head}\``,
      ""
    ].join("\n");
    const entryHash = digest(head, body);
    const block = `<!-- GHLOG ENTRY ${numberText} BEGIN previous=${head} -->\n${body}<!-- GHLOG ENTRY ${numberText} END sha256=${entryHash} -->\n\n`;
    appendFileSync(logFile, block, { encoding: "utf8", flag: "a" });
    process.stdout.write(`Appended entry ${numberText}. Hash: ${entryHash}\n`);
  } finally {
    closeSync(lockDescriptor);
    rmSync(lockFile, { force: true });
  }
} else {
  process.stderr.write(`${usage()}\n`);
  process.exitCode = 2;
}
