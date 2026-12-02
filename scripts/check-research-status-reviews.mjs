import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findResearchReviewTask, validateResearchStatusReview } from "../verification/biology/research-review-schema.mjs";
import { loadResearchWorkPackets } from "../verification/biology/research-work-packets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = path.join(root, "research/status-reviews");
if (!fs.existsSync(directory)) {
  console.log("No source-status review artifacts are present yet.");
  process.exit(0);
}

const files = fs.readdirSync(directory).filter((name) => name.endsWith(".json")).sort();
const tasks = loadResearchWorkPackets();
const errors = [];
if (files.length !== tasks.length) errors.push(`Expected one source-status review for each of ${tasks.length} targets; found ${files.length}.`);
const reviewedIds = new Set();
for (const name of files) {
  const file = path.join(directory, name);
  let artifact;
  try { artifact = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) { errors.push(`${path.relative(root, file)}: invalid JSON (${error.message})`); continue; }
  const task = findResearchReviewTask(artifact.problemId);
  if (!task) {
    errors.push(`${path.relative(root, file)}: problemId is not in the research catalog.`);
    continue;
  }
  if (reviewedIds.has(artifact.problemId)) errors.push(`${path.relative(root, file)}: duplicate review for ${artifact.problemId}.`);
  reviewedIds.add(artifact.problemId);
  if (name !== `${task.problemId}.json`) errors.push(`${path.relative(root, file)}: filename must be ${task.problemId}.json.`);
  const result = validateResearchStatusReview(task, artifact);
  for (const issue of result.errors) errors.push(`${path.relative(root, file)}: ${issue}`);
}
for (const task of tasks) if (!reviewedIds.has(task.problemId)) errors.push(`Missing source-status review for ${task.problemId}.`);
if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Validated ${files.length} source-status review artifact${files.length === 1 ? "" : "s"} for structure and citation completeness. This check does not validate source interpretation, correctness, novelty, or biological relevance.`);
}
