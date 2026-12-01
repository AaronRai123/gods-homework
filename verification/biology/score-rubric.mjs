import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const feedPath = path.join(root, "dist/data/disease-challenges.json");
const [challengeId, inputPath] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

if (!challengeId || !inputPath) {
  fail("Usage: node verification/biology/score-rubric.mjs <challenge-id> <judgment.json>");
} else {
  try {
    const feed = JSON.parse(fs.readFileSync(feedPath, "utf8"));
    const challenge = feed.records.find((record) => record.id === challengeId);
    if (!challenge) throw new Error(`Unknown challenge: ${challengeId}`);

    const judgment = JSON.parse(fs.readFileSync(path.resolve(inputPath), "utf8"));
    if (!Array.isArray(judgment.annotations)) throw new Error("judgment.annotations must be an array");

    const criteria = challenge.verifier.criteria;
    const expected = new Map(criteria.map((criterion) => [criterion.id, criterion]));
    const provided = new Map();
    for (const annotation of judgment.annotations) {
      const id = String(annotation.criterionId ?? "");
      if (!expected.has(id)) throw new Error(`Unexpected criterion id: ${id || "(empty)"}`);
      if (provided.has(id)) throw new Error(`Duplicate criterion id: ${id}`);
      if (!["met", "partial", "not_met"].includes(annotation.state)) {
        throw new Error(`Invalid state for criterion ${id}`);
      }
      const criterion = expected.get(id);
      if (criterion.type === "must_ground" && annotation.state !== "not_met" && !String(annotation.evidence || "").trim()) {
        throw new Error(`Criterion ${id} requires an evidence excerpt`);
      }
      provided.set(id, annotation);
    }

    const missing = [...expected.keys()].filter((id) => !provided.has(id));
    if (missing.length) throw new Error(`Missing criterion ratings: ${missing.join(", ")}`);

    const point = challenge.verifier.scoreStates;
    let earned = 0;
    let possible = 0;
    const breakdown = criteria.map((criterion) => {
      const annotation = provided.get(criterion.id);
      const weight = Number(criterion.weight);
      const contribution = weight * point[annotation.state];
      possible += weight;
      earned += contribution;
      return {
        criterionId: criterion.id,
        type: criterion.type,
        state: annotation.state,
        weight,
        earned: contribution,
        evidence: annotation.evidence || null,
        sources: Array.isArray(annotation.sources) ? annotation.sources : [],
      };
    });

    const score = possible === 0 ? 0 : earned / possible;
    const rubricHash = crypto.createHash("sha256")
      .update(JSON.stringify(challenge.verifier.criteria))
      .digest("hex");
    const report = {
      verifier: "msss-weighted-evidence-rubric-v1",
      challengeId,
      challengeSourceId: challenge.sourceId,
      rubricSha256: rubricHash,
      score: Number(score.toFixed(6)),
      threshold: challenge.verifier.passThreshold,
      result: score >= challenge.verifier.passThreshold ? "rubric_pass" : "rubric_not_pass",
      claim: "This result scores an evidence-grounded research response against a frozen checklist; it does not establish an experimental discovery.",
      evaluator: String(judgment.evaluator || "unidentified").slice(0, 120),
      createdAt: new Date().toISOString(),
      breakdown,
    };

    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    fail(error.message || "Could not score the rubric.");
  }
}
