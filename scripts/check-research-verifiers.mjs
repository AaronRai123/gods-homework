import { writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { examples } from "../verification/research/examples.mjs";
import { VERIFIER_VERSION, verifierCapabilities, verifyResearchCertificate } from "../verification/research/checkers.mjs";

const capabilities = verifierCapabilities();
const backendRegistry = JSON.parse(readFileSync(new URL("../data/research-verifier-backends.json", import.meta.url), "utf8"));
const certificateBackend = backendRegistry.backends.find((backend) => backend.id === "hosted-research-certificates");
const exampleClaims = new Set(examples.map((example) => `${example.profileId}:${example.claimType}`));
for (const [profileId, capability] of Object.entries(capabilities)) {
  for (const claimType of capability.claimTypes) {
    if (!exampleClaims.has(`${profileId}:${claimType}`)) throw new Error(`Missing passing example for ${profileId}:${claimType}.`);
  }
}
if (!certificateBackend || JSON.stringify(certificateBackend.profiles.slice().sort()) !== JSON.stringify(Object.keys(capabilities).sort())) {
  throw new Error("Hosted research certificate backend must route every executable profile exactly once.");
}
if (!backendRegistry.backends.some((backend) => backend.id === "lean-proof-pull-requests" && backend.status === "active-after-target-review")) {
  throw new Error("Lean proof submissions must use the registered GitHub Actions backend.");
}
for (const example of examples) {
  const result = verifyResearchCertificate(example);
  if (result.state !== "certificate_verified") throw new Error(`${example.profileId} example failed: ${result.error}`);
  if (result.authoritativeForGeneralTheorem !== false) throw new Error(`${example.profileId} must not claim a general theorem.`);
}

for (const example of examples) {
  const broken = structuredClone(example);
  broken.statement = "A broken certificate claim with a sufficiently descriptive statement.";
  if (broken.profileId === "crnt-dynamics" && broken.claimType === "deficiency") broken.certificate.deficiency += 1;
  else if (broken.profileId === "crnt-dynamics" && broken.claimType !== "deficiency") broken.input.reactions.pop();
  else if (broken.profileId === "stochastic-nonexplosion" && broken.claimType === "finite-generator-drift") broken.certificate.driftMargin = "2";
  else if (broken.profileId === "stochastic-nonexplosion" && broken.claimType === "finite-generator-stationary-distribution") broken.certificate.stationaryDistribution[0] = "1/2";
  else if (broken.profileId === "stochastic-nonexplosion" && broken.claimType === "finite-reversible-generator-spectral-gap") broken.certificate.gapInterval = ["4", "5"];
  else if (broken.profileId === "stochastic-nonexplosion" && broken.claimType === "compartment-model-7-generator-row") broken.certificate.transitions[0].rate = "2";
  else if (broken.profileId === "stochastic-nonexplosion" && broken.claimType === "critical-one-catalyst-projection-row") broken.certificate.fragmentationMarkRates[0].rate = "2";
  else if (broken.profileId === "identifiability-algebra" && broken.claimType === "linear-realization-similarity-witness") broken.certificate.stateTransform = [["0", "0"], ["0", "1"]];
  else if (broken.profileId === "identifiability-algebra" && broken.claimType === "mammillary-unidentifiability-finite-witness") broken.certificate.pointB.a[0] = "0";
  else if (broken.profileId === "identifiability-algebra") broken.certificate.parameterPointB = ["3", "1"];
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-realization-witness") broken.input.targetEdges.pop();
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-update-schedule-attractor-comparison") broken.certificate.sameAttractorStateSet = true;
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-node-deletion-attractor-comparison") broken.certificate.projectionIsBijection = true;
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-signed-architecture-fixed-point-extrema") broken.certificate.maxFixedPoints += 1;
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-signed-async-attractors") broken.certificate.maximumSimpleCycleLength += 1;
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-uniform-motif-avoidance-probability") broken.certificate.networksWithMotifAvoidance += 1;
  else if (broken.profileId === "boolean-attractors" && broken.claimType === "finite-intervention-observational-equivalence") broken.certificate.experimentResults[0].equivalent = false;
  else if (broken.profileId === "boolean-attractors") broken.certificate.attractors = [["00"]];
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-wright-fisher-hitting-time-comparison") broken.certificate.bestOperators = ["no-mutation"];
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-wright-fisher-spectrum-comparison") broken.certificate.populationCharacteristicPolynomial[1] = "0";
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-adaptive-walk-accessibility") broken.certificate.meanUniformImprovingWalkHitProbability = "0";
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-binary-landscape-epistasis-peak-bound") broken.certificate.localPeakCount += 1;
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-polynomial-generator-moment-closure") broken.certificate.images[1].terms[0].coefficient = "2";
  else if (broken.profileId === "evolution-operators" && broken.claimType === "finite-mixed-operator-derivative") broken.certificate.derivativeSign = broken.certificate.derivativeSign === "negative" ? "positive" : "negative";
  else if (broken.profileId === "evolution-operators") broken.certificate.eigenvector = ["0", "1"];
  else if (broken.profileId === "evolutionary-graphs" && broken.claimType === "finite-stationary-distribution") broken.certificate.stationaryDistribution[0] = "1/2";
  else if (broken.profileId === "evolutionary-graphs" && broken.claimType === "finite-fixation-conditional-time") broken.certificate.expectedConditionalFixationSteps[1] = "2";
  else if (broken.profileId === "evolutionary-graphs" && broken.claimType === "finite-uniform-single-mutant-fixation-curve-equivalence") broken.certificate.fixationFunctions[0].stateProbabilities[0].numerator[2] = "2";
  else if (broken.profileId === "evolutionary-graphs") broken.certificate.fixationProbabilities[1] = "1";
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "rooted-tree-triples") broken.certificate.displayedTriples = ["a&c|b"];
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "binary-normal-network-triples") broken.certificate.displayedTriples.push("x&y|z");
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "comparable-near-sibling-counterexample") broken.input.networks[1].edges.pop();
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "circular-split-decomposition") broken.input.distances[0][1] = "9";
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "nanuq-plus-sunlet-distance-matrix") broken.certificate.distances[0][1] = "999";
  else if (broken.profileId === "phylogenetic-networks" && broken.claimType === "level-k-based-finite-recognition") broken.certificate.baseLevel += 1;
  else if (broken.profileId === "discrete-ecology" && broken.claimType === "ricker-period-one-local-stability") {
    if (broken.input.alpha === "3/2") broken.certificate.schurMargins[0] = "0";
    else broken.certificate.jacobian[0][0] = "0";
  }
  else if (broken.profileId === "discrete-ecology" && broken.claimType === "ricker-neimark-sacker-linear-candidate") broken.certificate.trace = "0";
  else if (broken.profileId === "discrete-ecology" && broken.claimType === "classical-ricker-period-one-local-stability") broken.certificate.stabilityMargins[0] = "0";
  else if (broken.profileId === "discrete-ecology") broken.input.box = [["2", "3"]];
  else if (broken.profileId === "spatial-dynamics") broken.certificate.rootInterval = ["3", "4"];
  else if (broken.profileId === "threshold-linear-networks" && broken.claimType === "target-free-clique-counterexample") broken.input.epsilon = "1";
  else if (broken.profileId === "threshold-linear-networks") broken.certificate.lyapunovMatrix = [["-1"]];
  const result = verifyResearchCertificate(broken);
  if (result.state !== "rejected_or_inconclusive") throw new Error(`${example.profileId} accepted a deliberately invalid certificate.`);
}

const pairExample = examples.find((example) => example.claimType === "comparable-near-sibling-counterexample");
const isomorphicPair = structuredClone(pairExample);
const original = isomorphicPair.input.networks[0];
const rename = new Map(original.nodes.map((node, index) => [node, `renamed-${index}`]));
isomorphicPair.input.networks[1] = {
  ...original,
  nodes: original.nodes.map((node) => rename.get(node)),
  root: rename.get(original.root),
  edges: original.edges.map(([from, to]) => [rename.get(from), rename.get(to)]),
  taxa: original.taxa.map((taxon) => ({ ...taxon, node: rename.get(taxon.node) }))
};
const isomorphicResult = verifyResearchCertificate(isomorphicPair);
if (isomorphicResult.state !== "rejected_or_inconclusive" || !isomorphicResult.error.includes("isomorphic")) {
  throw new Error("Comparable near-sibling checker did not reject an isomorphic pair with renamed vertices.");
}

const selectedMomentHierarchy = {
  schemaVersion: 1,
  profileId: "evolution-operators",
  claimType: "finite-polynomial-generator-moment-closure",
  statement: "Check whether the first three raw moments close for one supplied selected Wright–Fisher generator.",
  input: {
    variables: ["x"],
    drift: [[{ exponents: [1], coefficient: "1" }, { exponents: [2], coefficient: "-1" }]],
    diffusion: [{ i: 0, j: 0, terms: [{ exponents: [1], coefficient: "1" }, { exponents: [2], coefficient: "-1" }] }],
    basis: [[0], [1], [2]]
  },
  certificate: {
    images: [
      { terms: [] },
      { terms: [{ exponents: [1], coefficient: "1" }, { exponents: [2], coefficient: "-1" }] },
      { terms: [{ exponents: [1], coefficient: "1" }, { exponents: [2], coefficient: "1" }, { exponents: [3], coefficient: "-2" }] }
    ]
  }
};
const nonclosureResult = verifyResearchCertificate(selectedMomentHierarchy);
if (nonclosureResult.state !== "rejected_or_inconclusive" || !nonclosureResult.error.includes("not closed")) {
  throw new Error("Polynomial generator checker did not detect the selected raw-moment hierarchy's out-of-basis term.");
}

const capabilitiesPath = new URL("../data/research-verifier-capabilities.json", import.meta.url);
const examplesPath = new URL("../data/research-verifier-examples.json", import.meta.url);
await writeFile(capabilitiesPath, `${JSON.stringify({ schemaVersion: 1, verifierVersion: VERIFIER_VERSION, capabilities }, null, 2)}\n`);
await writeFile(examplesPath, `${JSON.stringify({ schemaVersion: 1, examples }, null, 2)}\n`);
console.log(`Checked ${examples.length} bounded verifier examples and rejected ${examples.length} altered certificates.`);
