import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { biologyCheckers } from "./checkers.mjs";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const catalogFile = path.join(projectRoot, "data/bio-verifiable-challenges.json");
const checkerFile = path.join(projectRoot, "verification/biology/checkers.mjs");
let cachedChallenges;

function readPinnedProjection(spec) {
  const projectionPath = path.resolve(projectRoot, spec.projectionFile);
  if (!projectionPath.startsWith(`${projectRoot}${path.sep}`)) throw new Error("Invalid generated challenge projection path.");
  const bytes = fs.readFileSync(projectionPath);
  const projectionSha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  if (projectionSha256 !== spec.projectionSha256) throw new Error(`Projection file hash mismatch for ${spec.modelId}.`);
  const projection = JSON.parse(bytes.toString("utf8"));
  if (projection.modelSha256 !== spec.modelSha256 || projection.modelId !== spec.modelId) {
    throw new Error(`Projection provenance mismatch for ${spec.modelId}.`);
  }
  const modelPath = path.resolve(projectRoot, spec.modelFile);
  if (!modelPath.startsWith(`${projectRoot}${path.sep}`)
    || crypto.createHash("sha256").update(fs.readFileSync(modelPath)).digest("hex") !== spec.modelSha256) {
    throw new Error(`Pinned model file hash mismatch for ${spec.modelId}.`);
  }
  return {
    projection,
    graph: { nodes: projection.nodes, edges: projection.edges },
    projectionSha256
  };
}

function readPinnedStoichiometry(spec) {
  if (!spec.stoichiometryFile || !/^[a-f0-9]{64}$/.test(spec.stoichiometrySha256 || "")) {
    throw new Error(`Missing pinned stoichiometry file for ${spec.modelId}.`);
  }
  const stoichiometryPath = path.resolve(projectRoot, spec.stoichiometryFile);
  if (!stoichiometryPath.startsWith(`${projectRoot}${path.sep}`)) throw new Error("Invalid pinned stoichiometry path.");
  const bytes = fs.readFileSync(stoichiometryPath);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== spec.stoichiometrySha256) throw new Error(`Stoichiometry file hash mismatch for ${spec.modelId}.`);
  const stoichiometry = JSON.parse(bytes.toString("utf8"));
  if (stoichiometry.modelId !== spec.modelId || stoichiometry.modelSha256 !== spec.modelSha256
    || !Array.isArray(stoichiometry.species) || !Array.isArray(stoichiometry.reactions)) {
    throw new Error(`Stoichiometry provenance mismatch for ${spec.modelId}.`);
  }
  const modelPath = path.resolve(projectRoot, spec.modelFile);
  if (!modelPath.startsWith(`${projectRoot}${path.sep}`)
    || crypto.createHash("sha256").update(fs.readFileSync(modelPath)).digest("hex") !== spec.modelSha256) {
    throw new Error(`Pinned model file hash mismatch for ${spec.modelId}.`);
  }
  return { stoichiometry, stoichiometrySha256: sha256 };
}

function shortestDistances(graph, source) {
  const adjacency = new Map(graph.nodes.map((node) => [node, []]));
  for (const [from, to] of graph.edges) adjacency.get(from).push(to);
  const distances = new Map([[source, 0]]);
  const queue = [source];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const here = queue[cursor];
    for (const next of adjacency.get(here)) {
      if (!distances.has(next)) {
        distances.set(next, distances.get(here) + 1);
        queue.push(next);
      }
    }
  }
  return { distances, adjacency };
}

function difficultyScore({ distance, maxDistance, endpointBranching, maxEndpointBranching, kind }) {
  const distanceScore = maxDistance <= 1 ? 0 : (distance - 1) / (maxDistance - 1);
  const branchingScore = maxEndpointBranching === 0
    ? 0
    : Math.log2(1 + endpointBranching) / Math.log2(1 + maxEndpointBranching);
  const taskWeight = kind === "minimum-node-cut" ? 2 : 0;
  return Math.max(1, Math.min(10, 1 + Math.round(6 * distanceScore + 2 * branchingScore + taskWeight)));
}

export function loadChallenges() {
  if (cachedChallenges) return cachedChallenges;
  const document = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
  if (document.schemaVersion !== 2 || document.difficultyScale !== 10
    || !Array.isArray(document.generators) || document.generators.length === 0) {
    throw new Error("Invalid generated machine-checkable challenge catalog.");
  }
  const verifierDigest = crypto.createHash("sha256").update(fs.readFileSync(checkerFile)).digest("hex");
  const challenges = [];
  const ids = new Set();

  for (const generator of document.generators) {
    if (!/^[a-z0-9][a-z0-9-]{2,50}$/.test(generator.idPrefix || "")
      || !generator.source?.url || !generator.domain || !Array.isArray(generator.families)) {
      throw new Error(`Invalid challenge generator: ${generator.idPrefix || "(missing)"}`);
    }
    const graphKinds = new Set(["shortest-path", "minimum-node-cut"]);
    const stoichiometryKinds = new Set(["conservation-law-basis", "reaction-dependency-basis", "network-deficiency"]);
    const tasks = generator.spec.tasks;
    if (!Array.isArray(tasks) || tasks.length === 0 || tasks.length > 100) {
      throw new Error(`Generator ${generator.idPrefix} must define a finite, curated task list.`);
    }
    const hasGraphTasks = tasks.some((task) => graphKinds.has(task.kind));
    const pinnedProjection = hasGraphTasks ? readPinnedProjection(generator.spec) : null;
    const projection = pinnedProjection?.projection ?? null;
    const graph = pinnedProjection?.graph ?? null;
    const projectionSha256 = pinnedProjection?.projectionSha256 ?? null;
    const { stoichiometry, stoichiometrySha256 } = readPinnedStoichiometry(generator.spec);
    if (graph && (graph.nodes.length < 2 || graph.nodes.length > 150 || graph.edges.length > 2_000)) {
      throw new Error(`Graph size is outside checker limits for ${generator.spec.modelId}.`);
    }
    const nodeIndex = new Map((graph?.nodes ?? []).map((node, index) => [node, index]));
    const edgeSet = new Set((graph?.edges ?? []).map(([from, to]) => `${from}\0${to}`));
    const inDegree = new Map((graph?.nodes ?? []).map((node) => [node, 0]));
    const outDegree = new Map((graph?.nodes ?? []).map((node) => [node, 0]));
    for (const [from, to] of graph?.edges ?? []) {
      outDegree.set(from, outDegree.get(from) + 1);
      inDegree.set(to, inDegree.get(to) + 1);
    }
    const sourceData = {
      id: generator.spec.modelId,
      label: generator.source.label,
      url: generator.source.url,
      primaryPaper: generator.source.primaryPaper,
      license: generator.source.license
    };
    const modelId = stoichiometry.modelId;
    const modelName = generator.modelName || stoichiometry.modelName || modelId;
    const commonModelSpec = {
      modelId,
      modelName,
      modelSha256: generator.spec.modelSha256,
      ...(projection ? { projection: projection.projection, projectionSha256 } : {})
    };
    const families = new Map();
    for (const family of generator.families) {
      if (!biologyCheckers.has(family.checker) || !family.checkerVersion || !family.kind) {
        throw new Error(`Generator ${generator.idPrefix} uses an unregistered checker family.`);
      }
      if (!graphKinds.has(family.kind) && !stoichiometryKinds.has(family.kind)) {
        throw new Error(`Generator ${generator.idPrefix} has an unsupported task kind: ${family.kind}`);
      }
      families.set(family.kind, family);
    }

    const graphTasks = tasks.filter((task) => graphKinds.has(task.kind));
    const sources = [...new Set(graphTasks.map((task) => task.source))];
    const bySource = new Map(sources.map((source) => [source, shortestDistances(graph, source)]));
    let maxDistance = 1;
    let maxEndpointBranching = 0;
    for (const task of graphTasks) {
      if (!nodeIndex.has(task.source) || !nodeIndex.has(task.target) || task.source === task.target) {
        throw new Error(`Task ${task.id || "(missing id)"} has invalid graph endpoints.`);
      }
      const distance = bySource.get(task.source).distances.get(task.target);
      if (!Number.isInteger(distance)) throw new Error(`Task ${task.id || "(missing id)"} has no directed path in the pinned projection.`);
      maxDistance = Math.max(maxDistance, distance);
      maxEndpointBranching = Math.max(maxEndpointBranching, outDegree.get(task.source) + inDegree.get(task.target));
    }

    for (const task of tasks) {
      if (!/^[a-z0-9][a-z0-9-]{2,70}$/.test(task.id || "") || ids.has(task.id)) {
        throw new Error(`Generator ${generator.idPrefix} has a missing, invalid, or duplicate task ID.`);
      }
      const { kind, source, target } = task;
      const family = families.get(kind);
      if (!family) throw new Error(`Task ${task.id} has no registered checker family.`);
      const isGraphTask = graphKinds.has(kind);
      if (isGraphTask && (!nodeIndex.has(source) || !nodeIndex.has(target) || source === target)) {
        throw new Error(`Task ${task.id} has invalid graph endpoints.`);
      }
      if (kind === "minimum-node-cut" && edgeSet.has(`${source}\0${target}`)) {
        throw new Error(`Task ${task.id} has a direct edge and no internal-node-cut challenge.`);
      }
      const distance = isGraphTask ? bySource.get(source).distances.get(target) : null;
      const endpointBranching = isGraphTask ? outDegree.get(source) + inDegree.get(target) : null;
      const title = family.title.replaceAll("{source}", source || "").replaceAll("{target}", target || "");
      const statement = family.statement.replaceAll("{modelId}", modelId)
        .replaceAll("{modelName}", modelName)
        .replaceAll("{source}", source || "").replaceAll("{target}", target || "");
      const verificationScope = family.verificationScope.replaceAll("{modelId}", modelId)
        .replaceAll("{modelName}", modelName);
      const difficulty = isGraphTask
        ? difficultyScore({ distance, maxDistance, endpointBranching, maxEndpointBranching, kind })
        : task.difficulty;
      if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 10) {
        throw new Error(`Task ${task.id} must have a difficulty from 1 to 10.`);
      }
      challenges.push({
        id: task.id,
        title: title.replaceAll("{modelId}", modelId).replaceAll("{modelName}", modelName),
        statement,
        domain: generator.domain,
        kind,
        source: sourceData,
        checker: family.checker,
        checkerVersion: family.checkerVersion,
        verifierDigest,
        difficulty,
        difficultyScale: document.difficultyScale,
        difficultyBasis: document.difficultyPolicy,
        ...(isGraphTask ? { shortestPathLength: distance, endpointBranching } : {}),
        verificationScope,
        answerFormat: family.answerFormat,
        limits: isGraphTask ? { maxNodes: 150, maxEdges: 2_000 } : { maxSpecies: 500, maxReactions: 1_000 },
        spec: {
          source,
          target,
          graph,
          ...commonModelSpec,
          stoichiometry,
          stoichiometrySha256
        }
      });
      ids.add(task.id);
    }
  }

  challenges.sort((a, b) => b.difficulty - a.difficulty || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  cachedChallenges = challenges;
  return cachedChallenges;
}
