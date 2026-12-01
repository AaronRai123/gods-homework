import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findResearchReviewTask, validateResearchStatusReview } from "../verification/biology/research-review-schema.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = path.join(root, "research/status-reviews");
if (!fs.existsSync(directory)) {
  console.log("No source-status review artifacts are present yet.");
  process.exit(0);
}

const files = fs.readdirSync(directory).filter((name) => name.endsWith(".json")).sort();
const errors = [];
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
  if (name !== `${task.problemId}.json`) errors.push(`${path.relative(root, file)}: filename must be ${task.problemId}.json.`);
  const result = validateResearchStatusReview(task, artifact);
  for (const issue of result.errors) errors.push(`${path.relative(root, file)}: ${issue}`);
}
if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Validated ${files.length} source-status review artifact${files.length === 1 ? "" : "s"} for structure and citation completeness. This check does not validate source interpretation, correctness, novelty, or biological relevance.`);
}
