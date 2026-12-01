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
    const { projection, graph, projectionSha256 } = readPinnedProjection(generator.spec);
    if (graph.nodes.length < 2 || graph.nodes.length > 150 || graph.edges.length > 2_000) {
      throw new Error(`Graph size is outside checker limits for ${generator.spec.modelId}.`);
    }
    const nodeIndex = new Map(graph.nodes.map((node, index) => [node, index]));
    const edgeSet = new Set(graph.edges.map(([from, to]) => `${from}\0${to}`));
    const inDegree = new Map(graph.nodes.map((node) => [node, 0]));
    const outDegree = new Map(graph.nodes.map((node) => [node, 0]));
    for (const [from, to] of graph.edges) {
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
    const commonModelSpec = {
      modelId: projection.modelId,
      modelSha256: projection.modelSha256,
      projection: projection.projection,
      projectionSha256
    };
    const families = new Map();
    for (const family of generator.families) {
      if (!biologyCheckers.has(family.checker) || !family.checkerVersion || !family.kind) {
        throw new Error(`Generator ${generator.idPrefix} uses an unregistered checker family.`);
      }
      if (!["shortest-path", "minimum-node-cut"].includes(family.kind)) {
        throw new Error(`Generator ${generator.idPrefix} has an unsupported task kind: ${family.kind}`);
      }
      families.set(family.kind, family);
    }

    const bySource = graph.nodes.map((node) => shortestDistances(graph, node));
    let maxDistance = 1;
    let maxEndpointBranching = 0;
    for (let sourceIndex = 0; sourceIndex < graph.nodes.length; sourceIndex += 1) {
      const source = graph.nodes[sourceIndex];
      for (const [target, distance] of bySource[sourceIndex].distances) {
        if (target === source) continue;
        maxDistance = Math.max(maxDistance, distance);
        maxEndpointBranching = Math.max(maxEndpointBranching, outDegree.get(source) + inDegree.get(target));
      }
    }

    for (let sourceIndex = 0; sourceIndex < graph.nodes.length; sourceIndex += 1) {
      const source = graph.nodes[sourceIndex];
      const { distances } = bySource[sourceIndex];
      for (const [target, distance] of distances) {
        if (target === source) continue;
        const targetIndex = nodeIndex.get(target);
        const endpointBranching = outDegree.get(source) + inDegree.get(target);
        const common = {
          source,
          target,
          graph,
          modelId: projection.modelId,
          modelSha256: projection.modelSha256,
          projection: projection.projection,
          projectionSha256
        };
        for (const kind of ["shortest-path", "minimum-node-cut"]) {
          const family = families.get(kind);
          if (!family) continue;
          if (kind === "minimum-node-cut" && edgeSet.has(`${source}\0${target}`)) continue;
          const id = `${generator.idPrefix}-${family.idPart}-${sourceIndex}-${targetIndex}`;
          if (ids.has(id)) throw new Error(`Duplicate generated challenge id: ${id}`);
          const title = family.title.replaceAll("{source}", source).replaceAll("{target}", target);
          const statement = family.statement.replaceAll("{modelId}", projection.modelId)
            .replaceAll("{source}", source).replaceAll("{target}", target);
          const verificationScope = family.verificationScope.replaceAll("{modelId}", projection.modelId);
          const difficulty = difficultyScore({ distance, maxDistance, endpointBranching, maxEndpointBranching, kind });
          const record = {
            id,
            title,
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
            shortestPathLength: distance,
            endpointBranching,
            verificationScope,
            answerFormat: family.answerFormat,
            limits: { maxNodes: 150, maxEdges: 2_000 },
            spec: { ...common, ...commonModelSpec }
          };
          ids.add(id);
          challenges.push(record);
        }
      }
    }
  }

  challenges.sort((a, b) => b.difficulty - a.difficulty || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  cachedChallenges = challenges;
  return cachedChallenges;
}
