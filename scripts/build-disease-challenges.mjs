import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { loadChallenges, projectRoot } from "../verification/biology/registry.mjs";

const root = projectRoot;
const outputPath = path.join(root, "dist/data/disease-challenges.json");
const definitions = JSON.parse(fs.readFileSync(path.join(root, "data/bio-verifiable-challenges.json"), "utf8"));
const challenges = loadChallenges();
const first = challenges[0];
const countsByDifficulty = {};
const countsByType = {};
for (const item of challenges) {
  countsByDifficulty[item.difficulty] = (countsByDifficulty[item.difficulty] || 0) + 1;
  countsByType[item.kind] = (countsByType[item.kind] || 0) + 1;
}

const payload = {
  name: definitions.name,
  schemaVersion: 2,
  mcpEndpoint: process.env.MSSS_BIOLOGY_MCP_URL || null,
  verifierPolicy: "Only tasks with an active registered deterministic checker are published.",
  difficultyScale: definitions.difficultyScale,
  difficultyPolicy: definitions.difficultyPolicy,
  domain: first.domain,
  source: first.source,
  checkers: Object.fromEntries(definitions.generators.flatMap((generator) => generator.families.map((family) => [family.kind, {
    name: family.checker,
    version: family.checkerVersion,
    statementTemplate: family.statement,
    titleTemplate: family.title,
    verificationScope: family.verificationScope.replaceAll("{modelId}", first.spec.modelId),
    answerFormat: family.answerFormat
  }]))),
  model: {
    id: first.spec.modelId,
    modelSha256: first.spec.modelSha256,
    projectionSha256: first.spec.projectionSha256,
    projectionRule: first.spec.projection,
    stoichiometrySha256: first.spec.stoichiometrySha256,
    stoichiometryConvention: first.spec.stoichiometry.matrixConvention,
    nodes: first.spec.graph.nodes,
    edges: first.spec.graph.edges
  },
  verifierDigest: first.verifierDigest,
  summary: {
    total: challenges.length,
    byDifficulty: countsByDifficulty,
    byType: countsByType
  },
  records: challenges.map((item) => ({
    id: item.id,
    kind: item.kind,
    sourceNode: item.spec.source,
    targetNode: item.spec.target,
    difficulty: item.difficulty,
    shortestPathLength: item.shortestPathLength
  }))
};

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(payload)}\n`);
const typeSummary = Object.entries(countsByType).map(([kind, count]) => `${count} ${kind}`).join(", ");
console.log(`Built ${challenges.length} machine-checkable disease challenges (${typeSummary}).`);
