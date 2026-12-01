# Machine-checkable disease challenge verifiers

Only challenge records in `data/bio-verifiable-challenges.json` can appear on the public site or through the MCP service. A record is publishable only if its `checker` names a trusted implementation in `checkers.mjs`, its checker version is explicit, and its verification scope states exactly what acceptance means.

## MCP service

The same checker registry serves both local stdio clients and the hosted Streamable HTTP endpoint:

```sh
npm run mcp:stdio
npm run mcp:http
```

The MCP tools are:

- `list_challenges`: only records with a registered checker. Results are paginated with `offset` (default `0`) and `limit` (default `100`, maximum `500`); continue with `nextOffset` until it is `null`.
- `get_challenge`: full pinned problem statement, data/model spec, and acceptance scope.
- `check_solution`: checks a structured JSON artifact using trusted code shipped with this repo.

The service never executes code supplied in an artifact. Input size and graph sizes are bounded by each checker.

## Current exact checkers

- `directed-path-v1`: verifies a simple directed path in the pinned finite graph.
- `shortest-directed-path-v1`: verifies the submitted path and computes the shortest-path distance with BFS.
- `minimum-node-cut-v1`: uses an exact vertex-splitting max-flow reduction to verify that removing a submitted set disconnects the specified source and target and that no smaller set does. The graph is limited to 150 vertices and 2,000 edges.

These certify graph properties in the exact pinned representation. They do not prove that a graph fully captures disease biology or that an intervention works in patients.

The current generator uses BioModels model `BIOMD0000000453`, a published non-small-cell lung cancer model. It creates one shortest-path task for every reachable ordered pair of distinct species and one minimum internal vertex-cut task for every such pair without a direct edge. These are distinct parameterized graph problems over one source model, not thousands of independent disease models or clinical hypotheses. The SBML model is CC0; its source paper is PMID 23133538.

Difficulty is shown on a 1–10 scale. The reproducible estimate uses shortest-path distance (up to 6 points), endpoint branching (up to 2), and two additional points for minimum-cut tasks. It is a graph-structure heuristic, not measured human solve time.

## Adding a challenge

Add a generator or a bounded static record to `data/bio-verifiable-challenges.json` with stable IDs, disease context, exact task statements, source/model provenance, checker name and version, a 1–10 difficulty policy, precise verification scope, and the checker's spec. `npm run disease:build` rejects any generator that lacks a registered deterministic checker or a valid pinned model and projection. GitHub CI must run the same checker implementation before a submission can be accepted.
