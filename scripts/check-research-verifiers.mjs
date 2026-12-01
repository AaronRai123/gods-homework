import { writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { examples } from "../verification/research/examples.mjs";
import { verifierCapabilities, verifyResearchCertificate } from "../verification/research/checkers.mjs";

const capabilities = verifierCapabilities();
const backendRegistry = JSON.parse(readFileSync(new URL("../data/research-verifier-backends.json", import.meta.url), "utf8"));
const certificateBackend = backendRegistry.backends.find((backend) => backend.id === "hosted-research-certificates");
if (examples.length !== Object.keys(capabilities).length) throw new Error("Every verifier profile must have exactly one passing example.");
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
  if (broken.profileId === "crnt-dynamics") broken.certificate.deficiency += 1;
  else if (broken.profileId === "stochastic-nonexplosion") broken.certificate.driftMargin = "2";
  else if (broken.profileId === "identifiability-algebra") broken.certificate.parameterPointB = ["3", "1"];
  else if (broken.profileId === "boolean-attractors") broken.certificate.attractors = [["00"]];
  else if (broken.profileId === "evolution-operators") broken.certificate.eigenvector = ["0", "1"];
  else if (broken.profileId === "evolutionary-graphs") broken.certificate.fixationProbabilities[1] = "1";
  else if (broken.profileId === "phylogenetic-networks") broken.certificate.displayedTriples = ["a&c|b"];
  else if (broken.profileId === "discrete-ecology") broken.input.box = [["2", "3"]];
  else if (broken.profileId === "spatial-dynamics") broken.certificate.rootInterval = ["3", "4"];
  else if (broken.profileId === "threshold-linear-networks") broken.certificate.lyapunovMatrix = [["-1"]];
  const result = verifyResearchCertificate(broken);
  if (result.state !== "rejected_or_inconclusive") throw new Error(`${example.profileId} accepted a deliberately invalid certificate.`);
}

const capabilitiesPath = new URL("../data/research-verifier-capabilities.json", import.meta.url);
const examplesPath = new URL("../data/research-verifier-examples.json", import.meta.url);
await writeFile(capabilitiesPath, `${JSON.stringify({ schemaVersion: 1, verifierVersion: "1.0.0", capabilities }, null, 2)}\n`);
await writeFile(examplesPath, `${JSON.stringify({ schemaVersion: 1, examples }, null, 2)}\n`);
console.log(`Checked ${examples.length} bounded verifier examples and rejected ${examples.length} altered certificates.`);
