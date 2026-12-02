import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLeanTargetRegistry } from "./lib/lean-target-registry.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcesPath = path.join(root, "data/research-sources.json");
const profilesPath = path.join(root, "data/research-verifier-profiles.json");
const catalogPath = path.join(root, "data/open-biological-problems.json");
const statusReviewsPath = path.join(root, "research/status-reviews");
const capabilityPath = path.join(root, "data/research-verifier-capabilities.json");
const examplesPath = path.join(root, "data/research-verifier-examples.json");
const verifierKeyPath = path.join(root, "data/research-verifier-key.json");
const backendPath = path.join(root, "data/research-verifier-backends.json");
const leanTargetsPath = path.join(root, "data/formalized-lean-targets.json");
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
const backends = readJson(backendPath);
const leanTargets = readLeanTargetRegistry(root);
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
  "source_reviewed_appears_open",
  "source_reviewed_scope_reconciliation",
  "source_reviewed_appears_covered_pending_human_review",
  "source_reviewed_uncertain_pending_broader_review",
  "published_result_covers_stated_target",
  "public_preprint_claimed_resolution_pending_human_review",
  "public_preprint_claimed_counterexample_pending_human_review",
  "broader_classification_unverified_related_conjecture_refuted",
  "derived_target_novelty_unchecked",
  "research_frontier_status_unchecked"
]);

if (sourceIds.size !== sourceRegistry.sources.length) throw new Error("Source registry contains duplicate IDs.");
if (profileIds.size !== verifierRegistry.profiles.length) throw new Error("Verifier profile registry contains duplicate IDs.");
if (Object.keys(capabilities.capabilities).length !== profileIds.size) throw new Error("Every verifier profile must have a runnable checker.");
if (backends.schemaVersion !== 1 || !Array.isArray(backends.backends)) throw new Error("Verifier backend registry must use schema version 1.");
const backendIds = new Set(backends.backends.map((backend) => backend.id));
if (backendIds.size !== backends.backends.length) throw new Error("Verifier backend registry contains duplicate IDs.");
const certificateBackend = backends.backends.find((backend) => backend.id === "hosted-research-certificates");
if (!certificateBackend || JSON.stringify(certificateBackend.profiles.slice().sort()) !== JSON.stringify([...profileIds].sort())) {
  throw new Error("Every hosted research profile must be routed to the hosted certificate backend.");
}
for (const required of ["biomodels-exact-challenges", "lean-proof-pull-requests", "validated-numerics", "sat-smt-proof-certificates"]) {
  if (!backendIds.has(required)) throw new Error(`Missing verifier backend ${required}.`);
}
for (const profile of verifierRegistry.profiles) {
  const capability = capabilities.capabilities[profile.id];
  if (!capability || capability.verifierVersion !== capabilities.verifierVersion) throw new Error(`Missing runnable capability for ${profile.id}.`);
  if (profile.implementationStatus !== "bounded_certificate_checker_available") throw new Error(`Profile ${profile.id} is not marked as implemented.`);
  if (JSON.stringify(profile.checker.claimTypes.slice().sort()) !== JSON.stringify(capability.claimTypes.slice().sort())) {
    throw new Error(`Claim types differ between profile and checker for ${profile.id}.`);
  }
}
const exampleClaims = new Set(examples.examples.map((example) => `${example.profileId}:${example.claimType}`));
for (const profile of verifierRegistry.profiles) {
  for (const claimType of profile.checker.claimTypes) {
    if (!exampleClaims.has(`${profile.id}:${claimType}`)) throw new Error(`Missing public runnable certificate example for ${profile.id}:${claimType}.`);
  }
}
if (examples.examples.some((example) => !profileIds.has(example.profileId) || !capabilities.capabilities[example.profileId]?.claimTypes.includes(example.claimType))) {
  throw new Error("Certificate example references an unknown profile or claim type.");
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

const statusReviews = fs.existsSync(statusReviewsPath)
  ? fs.readdirSync(statusReviewsPath)
    .filter((name) => /^bio-open-[0-9]{3}\.json$/.test(name))
    .map((name) => {
      const review = JSON.parse(fs.readFileSync(path.join(statusReviewsPath, name), "utf8"));
      if (name !== `${review.problemId}.json`) throw new Error(`Source-status review filename does not match its target: ${name}.`);
      return review;
    })
  : [];
const knownTargetIds = new Set(catalog.records.map((target) => target.id));
for (const review of statusReviews) {
  if (!knownTargetIds.has(review.problemId)) {
    throw new Error(`Source-status review references an unknown target: ${review.problemId}.`);
  }
}

fs.mkdirSync(output, { recursive: true });
for (const [name, value] of [
  ["open-biological-problems.json", catalog],
  ["research-sources.json", sourceRegistry],
  ["research-verifier-profiles.json", verifierRegistry],
  ["research-verifier-capabilities.json", capabilities],
  ["research-verifier-examples.json", examples],
  ["research-verifier-key.json", verifierKey],
  ["research-verifier-backends.json", backends],
  ["formalized-lean-targets.json", leanTargets.registry],
  ["research-status-reviews.json", { schemaVersion: 1, reviews: statusReviews }]
]) {
  fs.writeFileSync(path.join(output, name), `${JSON.stringify(value, null, 2)}\n`);
}

fs.rmSync(path.join(root, "dist/verifiers-runtime"), { recursive: true, force: true });
console.log(`Built ${catalog.records.length} research targets, ${sourceRegistry.sources.length} source records, ${verifierRegistry.profiles.length} runnable certificate profiles, and ${leanTargets.ready.length} proof-ready Lean targets across ${backends.backends.length} verifier routes.`);
