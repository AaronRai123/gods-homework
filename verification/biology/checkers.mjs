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

export const biologyCheckers = new Map([
  ["directed-path-v1", checkDirectedPath],
  ["shortest-directed-path-v1", checkShortestDirectedPath],
  ["minimum-node-cut-v1", checkMinimumNodeCut]
]);
