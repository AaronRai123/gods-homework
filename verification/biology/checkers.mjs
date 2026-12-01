import { add, multiply, parseRational, rank, rational, isZero, ZERO } from "./exact-linear-algebra.mjs";

function hasPath(graph, source, target, removed = new Set()) {
  if (removed.has(source) || removed.has(target)) return false;
  const adjacency = new Map(graph.nodes.map((node) => [node, []]));
  for (const [from, to] of graph.edges) {
    if (!removed.has(from) && !removed.has(to)) adjacency.get(from).push(to);
  }
  const seen = new Set([source]);
  const queue = [source];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const here = queue[cursor];
    if (here === target) return true;
    for (const next of adjacency.get(here) || []) {
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return false;
}

function validGraph(graph, maximumNodes = 40, maximumEdges = 400) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)
    || graph.nodes.length < 2 || graph.nodes.length > maximumNodes || graph.edges.length > maximumEdges) return false;
  const nodes = new Set(graph.nodes);
  return nodes.size === graph.nodes.length
    && graph.nodes.every((node) => typeof node === "string" && node.length > 0 && node.length <= 100)
    && graph.edges.every((edge) => Array.isArray(edge) && edge.length === 2 && nodes.has(edge[0]) && nodes.has(edge[1]));
}

function minimumNodeCutSize(graph, source, target) {
  const index = new Map(graph.nodes.map((node, position) => [node, position]));
  const count = graph.nodes.length * 2;
  const residual = Array.from({ length: count }, () => []);
  const infinity = graph.nodes.length + 1;
  function addEdge(from, to, capacity) {
    const forward = { to, capacity, reverse: residual[to].length };
    const reverse = { to: from, capacity: 0, reverse: residual[from].length };
    residual[from].push(forward);
    residual[to].push(reverse);
  }
  graph.nodes.forEach((node, position) => {
    addEdge(position * 2, position * 2 + 1, node === source || node === target ? infinity : 1);
  });
  for (const [from, to] of graph.edges) addEdge(index.get(from) * 2 + 1, index.get(to) * 2, infinity);
  const start = index.get(source) * 2 + 1;
  const finish = index.get(target) * 2;
  let total = 0;
  while (true) {
    const level = Array(count).fill(-1);
    const queue = [start];
    level[start] = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      for (const edge of residual[queue[cursor]]) {
        if (edge.capacity > 0 && level[edge.to] < 0) { level[edge.to] = level[queue[cursor]] + 1; queue.push(edge.to); }
      }
    }
    if (level[finish] < 0) return total;
    const nextEdge = Array(count).fill(0);
    function send(node, flow) {
      if (node === finish) return flow;
      for (; nextEdge[node] < residual[node].length; nextEdge[node] += 1) {
        const edge = residual[node][nextEdge[node]];
        if (edge.capacity <= 0 || level[edge.to] !== level[node] + 1) continue;
        const pushed = send(edge.to, Math.min(flow, edge.capacity));
        if (pushed > 0) {
          edge.capacity -= pushed;
          residual[edge.to][edge.reverse].capacity += pushed;
          return pushed;
        }
      }
      return 0;
    }
    let pushed;
    while ((pushed = send(start, infinity)) > 0) total += pushed;
    if (total >= infinity) return infinity;
  }
}

export async function checkDirectedPath({ challenge, artifact }) {
  const graph = challenge.spec?.graph;
  const { source, target } = challenge.spec || {};
  if (!validGraph(graph, 150, 2_000) || !graph.nodes.includes(source) || !graph.nodes.includes(target)) {
    throw new Error("The pinned graph or its source/target specification is invalid.");
  }
  const path = artifact?.path;
  if (!Array.isArray(path) || path.length < 2 || path.length > graph.nodes.length
    || path[0] !== source || path.at(-1) !== target
    || path.some((node) => !graph.nodes.includes(node))
    || new Set(path).size !== path.length) {
    return { accepted: false, reason: "The submitted path must be a simple source-to-target node sequence." };
  }
  const edges = new Set(graph.edges.map(([from, to]) => `${from}\0${to}`));
  for (let index = 1; index < path.length; index += 1) {
    if (!edges.has(`${path[index - 1]}\0${path[index]}`)) {
      return { accepted: false, reason: `No directed edge ${path[index - 1]} → ${path[index]} exists in the pinned graph.` };
    }
  }
  return { accepted: true, certificate: { path, edgeCount: path.length - 1 }, claim: challenge.verificationScope };
}

export async function checkShortestDirectedPath({ challenge, artifact }) {
  const checkedPath = await checkDirectedPath({ challenge, artifact });
  if (!checkedPath.accepted) return checkedPath;
  const graph = challenge.spec.graph;
  const { source, target } = challenge.spec;
  const adjacency = new Map(graph.nodes.map((node) => [node, []]));
  for (const [from, to] of graph.edges) adjacency.get(from).push(to);
  const distances = new Map([[source, 0]]);
  const queue = [source];
  for (let cursor = 0; cursor < queue.length && !distances.has(target); cursor += 1) {
    const here = queue[cursor];
    for (const next of adjacency.get(here)) {
      if (!distances.has(next)) {
        distances.set(next, distances.get(here) + 1);
        queue.push(next);
      }
    }
  }
  const exactMinimum = distances.get(target);
  const edgeCount = checkedPath.certificate.edgeCount;
  if (!Number.isInteger(exactMinimum)) throw new Error("The pinned graph has no source-to-target path.");
  if (edgeCount !== exactMinimum) {
    return { accepted: false, reason: `The submitted path has ${edgeCount} edges; the exact shortest path has ${exactMinimum}.` };
  }
  return {
    accepted: true,
    certificate: { ...checkedPath.certificate, exactMinimum },
    claim: challenge.verificationScope
  };
}

export async function checkMinimumNodeCut({ challenge, artifact }) {
  const graph = challenge.spec?.graph;
  const { source, target } = challenge.spec || {};
  if (!validGraph(graph, 150, 2_000) || !graph.nodes.includes(source) || !graph.nodes.includes(target) || source === target) {
    throw new Error("The pinned graph or its source/target specification is invalid.");
  }
  const cut = artifact?.cut;
  const eligible = graph.nodes.filter((node) => node !== source && node !== target);
  if (!Array.isArray(cut) || cut.some((node) => !eligible.includes(node)) || new Set(cut).size !== cut.length) {
    return { accepted: false, reason: "cut must contain unique internal graph nodes only." };
  }
  if (hasPath(graph, source, target, new Set(cut))) {
    return { accepted: false, reason: "The proposed cut leaves a source-to-target path." };
  }
  const minimumSize = minimumNodeCutSize(graph, source, target);
  if (minimumSize >= graph.nodes.length + 1) return { accepted: false, reason: "The pinned graph has no finite internal node cut." };
  if (cut.length !== minimumSize) return { accepted: false, reason: `The submitted cut has size ${cut.length}; the exact minimum is ${minimumSize}.` };
  return {
    accepted: true,
    certificate: { cut: [...cut].sort(), size: cut.length, exactMinimum: minimumSize },
    claim: challenge.verificationScope
  };
}

function stoichiometricMatrix(stoichiometry) {
  if (!stoichiometry || !Array.isArray(stoichiometry.species) || !Array.isArray(stoichiometry.reactions)
    || stoichiometry.species.length < 2 || stoichiometry.species.length > 500
    || stoichiometry.reactions.length < 1 || stoichiometry.reactions.length > 1_000) {
    throw new Error("The pinned stoichiometric matrix is invalid or exceeds verifier limits.");
  }
  const species = stoichiometry.species;
  const reactions = stoichiometry.reactions;
  const speciesIds = new Set(species.map((item) => item.id));
  const reactionIds = new Set(reactions.map((item) => item.id));
  if (speciesIds.size !== species.length || reactionIds.size !== reactions.length
    || species.some((item) => typeof item.id !== "string" || typeof item.name !== "string")) {
    throw new Error("The pinned stoichiometric matrix has invalid or duplicate identifiers.");
  }
  const matrix = species.map(() => reactions.map(() => ZERO));
  reactions.forEach((reaction, column) => {
    for (const [side, sign] of [[reaction.reactants, -1n], [reaction.products, 1n]]) {
      if (!Array.isArray(side)) throw new Error("The pinned reaction has an invalid stoichiometric side.");
      for (const reference of side) {
        if (!Number.isInteger(reference.species) || reference.species < 0 || reference.species >= species.length
          || !Number.isSafeInteger(reference.coefficient) || reference.coefficient < 1) {
          throw new Error("The pinned reaction has an invalid species reference or coefficient.");
        }
        matrix[reference.species][column] = add(matrix[reference.species][column], rational(sign * BigInt(reference.coefficient)));
      }
    }
  });
  return { matrix, species, reactions };
}

function parseSparseBasis(input, labels, kind, expectedDimension) {
  if (!Array.isArray(input) || input.length > labels.length || input.length !== expectedDimension) {
    return { error: `basis must contain exactly ${expectedDimension} vectors.` };
  }
  const index = new Map(labels.map((label, position) => [label, position]));
  const vectors = [];
  for (const item of input) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "Each basis vector must be a sparse JSON object." };
    const vector = labels.map(() => ZERO);
    for (const [label, value] of Object.entries(item)) {
      if (!index.has(label)) return { error: `Unknown ${kind} coordinate: ${label}.` };
      try { vector[index.get(label)] = parseRational(value); }
      catch (error) { return { error: error.message }; }
    }
    if (vector.every(isZero)) return { error: "A basis cannot contain a zero vector." };
    vectors.push(vector);
  }
  return { vectors };
}

function multiplyLeft(vector, matrix) {
  return matrix[0].map((_, column) => vector.reduce((sum, value, row) => add(sum, multiply(value, matrix[row][column])), ZERO));
}

function multiplyRight(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, column) => add(sum, multiply(value, vector[column])), ZERO));
}

function checkNullspaceBasis({ challenge, artifact, side }) {
  const { matrix, species, reactions } = stoichiometricMatrix(challenge.spec.stoichiometry);
  const isLeft = side === "left";
  const labels = isLeft ? species.map((item) => item.id) : reactions.map((item) => item.id);
  const matrixRank = rank(matrix);
  const expectedDimension = labels.length - matrixRank;
  const parsed = parseSparseBasis(artifact?.basis, labels, isLeft ? "species" : "reaction", expectedDimension);
  if (parsed.error) return { accepted: false, reason: parsed.error };
  for (const [vectorIndex, vector] of parsed.vectors.entries()) {
    const residual = isLeft ? multiplyLeft(vector, matrix) : multiplyRight(matrix, vector);
    if (residual.some((value) => !isZero(value))) {
      return { accepted: false, reason: `Basis vector ${vectorIndex + 1} is not in the exact ${isLeft ? "left" : "right"} nullspace.` };
    }
  }
  const basisRank = rank(parsed.vectors);
  if (parsed.vectors.length !== expectedDimension || basisRank !== expectedDimension) {
    return {
      accepted: false,
      reason: `The submitted vectors span dimension ${basisRank}; a complete ${isLeft ? "left" : "right"} nullspace basis has dimension ${expectedDimension}.`,
      certificate: { submittedVectors: parsed.vectors.length, basisRank, expectedDimension, stoichiometricRank: matrixRank }
    };
  }
  return {
    accepted: true,
    certificate: {
      basisRank,
      nullity: expectedDimension,
      speciesCount: species.length,
      reactionCount: reactions.length,
      stoichiometricRank: matrixRank,
      matrixConvention: challenge.spec.stoichiometry.matrixConvention
    },
    claim: challenge.verificationScope
  };
}

export async function checkConservationLawBasis({ challenge, artifact }) {
  return checkNullspaceBasis({ challenge, artifact, side: "left" });
}

export async function checkReactionDependencyBasis({ challenge, artifact }) {
  return checkNullspaceBasis({ challenge, artifact, side: "right" });
}

function integerField(value) { return Number.isSafeInteger(value) && value >= 0; }

function networkDeficiency(stoichiometry) {
  const { matrix, reactions } = stoichiometricMatrix(stoichiometry);
  const complexes = new Set();
  const links = [];
  const signature = (references) => {
    const counts = new Map();
    for (const reference of references) counts.set(reference.species, (counts.get(reference.species) || 0) + reference.coefficient);
    return [...counts].sort((a, b) => a[0] - b[0]).map(([speciesIndex, coefficient]) => `${speciesIndex}:${coefficient}`).join(",");
  };
  for (const reaction of reactions) {
    const left = signature(reaction.reactants);
    const right = signature(reaction.products);
    complexes.add(left);
    complexes.add(right);
    links.push([left, right]);
  }
  const parent = new Map([...complexes].map((complex) => [complex, complex]));
  function find(complex) {
    let root = complex;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(complex) !== complex) {
      const next = parent.get(complex);
      parent.set(complex, root);
      complex = next;
    }
    return root;
  }
  for (const [left, right] of links) parent.set(find(left), find(right));
  const linkageClasses = new Set([...complexes].map(find)).size;
  const stoichiometricRank = rank(matrix);
  return {
    complexCount: complexes.size,
    linkageClassCount: linkageClasses,
    stoichiometricRank,
    deficiency: complexes.size - linkageClasses - stoichiometricRank
  };
}

export async function checkNetworkDeficiency({ challenge, artifact }) {
  const expected = networkDeficiency(challenge.spec.stoichiometry);
  const fields = Object.keys(expected);
  if (!artifact || typeof artifact !== "object" || fields.some((field) => !integerField(artifact[field]))) {
    return { accepted: false, reason: `Submit integer fields: ${fields.join(", ")}.` };
  }
  const mismatches = fields.filter((field) => artifact[field] !== expected[field]);
  if (mismatches.length) {
    return { accepted: false, reason: `Incorrect exact network count(s): ${mismatches.join(", ")}.`, certificate: expected };
  }
  return { accepted: true, certificate: expected, claim: challenge.verificationScope };
}

export const biologyCheckers = new Map([
  ["directed-path-v1", checkDirectedPath],
  ["shortest-directed-path-v1", checkShortestDirectedPath],
  ["minimum-node-cut-v1", checkMinimumNodeCut],
  ["conservation-law-basis-v1", checkConservationLawBasis],
  ["reaction-dependency-basis-v1", checkReactionDependencyBasis],
  ["chemical-network-deficiency-v1", checkNetworkDeficiency]
]);
