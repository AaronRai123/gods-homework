import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcesPath = path.join(root, "data/research-sources.json");
const profilesPath = path.join(root, "data/research-verifier-profiles.json");
const catalogPath = path.join(root, "data/open-biological-problems.json");
const capabilityPath = path.join(root, "data/research-verifier-capabilities.json");
const examplesPath = path.join(root, "data/research-verifier-examples.json");
const verifierKeyPath = path.join(root, "data/research-verifier-key.json");
const output = path.join(root, "dist/data");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const catalog = readJson(catalogPath);
const sourceRegistry = readJson(sourcesPath);
const verifierRegistry = readJson(profilesPath);
const capabilities = readJson(capabilityPath);
const examples = readJson(examplesPath);
const verifierKey = readJson(verifierKeyPath);
const sourceIds = new Set(sourceRegistry.sources.map((source) => source.id));
const profileIds = new Set(verifierRegistry.profiles.map((profile) => profile.id));
const targetIds = new Set();
const numbers = new Set();
const statuses = new Set([
  "field_background_only",
  "primary_source_explicit_statement_status_check_required",
  "primary_source_explicit_conjecture_status_check_required",
  "primary_source_open_question_status_check_required",
  "primary_source_open_extension_status_check_required",
  "research_direction_in_primary_paper",
  "scope_needs_reconciliation_with_source",
  "primary_source_explicit_open_problem_status_check_required",
  "published_result_covers_stated_target",
  "broader_classification_unverified_related_conjecture_refuted",
  "derived_target_novelty_unchecked",
  "research_frontier_status_unchecked"
]);

if (sourceIds.size !== sourceRegistry.sources.length) throw new Error("Source registry contains duplicate IDs.");
if (profileIds.size !== verifierRegistry.profiles.length) throw new Error("Verifier profile registry contains duplicate IDs.");
if (Object.keys(capabilities.capabilities).length !== profileIds.size) throw new Error("Every verifier profile must have a runnable checker.");
for (const profile of verifierRegistry.profiles) {
  const capability = capabilities.capabilities[profile.id];
  if (!capability || capability.verifierVersion !== capabilities.verifierVersion) throw new Error(`Missing runnable capability for ${profile.id}.`);
  if (profile.implementationStatus !== "bounded_certificate_checker_available") throw new Error(`Profile ${profile.id} is not marked as implemented.`);
  if (JSON.stringify(profile.checker.claimTypes.slice().sort()) !== JSON.stringify(capability.claimTypes.slice().sort())) {
    throw new Error(`Claim types differ between profile and checker for ${profile.id}.`);
  }
}
if (examples.examples.length !== profileIds.size || new Set(examples.examples.map((example) => example.profileId)).size !== profileIds.size) {
  throw new Error("Every profile must have one public runnable certificate example.");
}
if (verifierKey.schemaVersion !== 1 || verifierKey.algorithm !== "Ed25519" || !verifierKey.keyId || !/^[A-Za-z0-9_-]{43}$/.test(verifierKey.publicKey)) {
  throw new Error("Research verifier signing key must be a versioned Ed25519 public key.");
}

if (catalog.records.length !== 100) throw new Error(`Expected 100 research targets; found ${catalog.records.length}.`);
for (const target of catalog.records) {
  if (targetIds.has(target.id)) throw new Error(`Duplicate research target ID: ${target.id}`);
  if (numbers.has(target.number)) throw new Error(`Duplicate research target number: ${target.number}`);
  if (!profileIds.has(target.verifierProfile)) throw new Error(`Unknown verifier profile ${target.verifierProfile} on ${target.id}.`);
  if (!statuses.has(target.sourceStatus)) throw new Error(`Unknown source/status value ${target.sourceStatus} on ${target.id}.`);
  if (!Array.isArray(target.sourceRefs) || target.sourceRefs.length === 0) throw new Error(`No source-review record is attached to ${target.id}.`);
  for (const ref of target.sourceRefs) {
    if (!sourceIds.has(ref.sourceId)) throw new Error(`Unknown source ${ref.sourceId} on ${target.id}.`);
    if (!ref.relation) throw new Error(`Missing source relationship for ${ref.sourceId} on ${target.id}.`);
  }
  if (!target.sourceStatus || !target.verificationStatus || !target.statusNote && target.sourceStatus === "published_result_covers_stated_target") {
    throw new Error(`Missing evidence or verification status for ${target.id}.`);
  }
  targetIds.add(target.id);
  numbers.add(target.number);
}
for (let number = 1; number <= 100; number += 1) {
  if (!numbers.has(number)) throw new Error(`Missing research target number ${number}.`);
}
for (const source of sourceRegistry.sources) {
  const url = new URL(source.url);
  if (url.protocol !== "https:") throw new Error(`Source URL must use HTTPS: ${source.id}`);
}

fs.mkdirSync(output, { recursive: true });
for (const [name, value] of [
  ["open-biological-problems.json", catalog],
  ["research-sources.json", sourceRegistry],
  ["research-verifier-profiles.json", verifierRegistry],
  ["research-verifier-capabilities.json", capabilities],
  ["research-verifier-examples.json", examples],
  ["research-verifier-key.json", verifierKey]
]) {
  fs.writeFileSync(path.join(output, name), `${JSON.stringify(value, null, 2)}\n`);
}

fs.rmSync(path.join(root, "dist/verifiers-runtime"), { recursive: true, force: true });
console.log(`Built ${catalog.records.length} research targets, ${sourceRegistry.sources.length} source records, and ${verifierRegistry.profiles.length} runnable verifier profiles.`);
