import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { verifyResearchCertificate } from "../verification/research/checkers.mjs";

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
function sha256(value) { return createHash("sha256").update(canonical(value)).digest("hex"); }

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run research:verify -- certificate.json");
  process.exit(2);
}

try {
  const envelope = JSON.parse(await readFile(file, "utf8"));
  const result = verifyResearchCertificate(envelope);
  if (result.state === "certificate_verified") {
    Object.assign(result, {
      statementHash: sha256({ profileId: envelope.profileId, claimType: envelope.claimType, statement: envelope.statement.trim(), input: envelope.input }),
      inputHash: sha256(envelope.input),
      certificateHash: sha256(envelope.certificate),
      receiptSignature: "unsigned"
    });
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.state !== "certificate_verified") process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not read certificate JSON.");
  process.exitCode = 1;
}
