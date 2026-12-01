import { createPublicKey, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import verifierKey from "../data/research-verifier-key.json" with { type: "json" };

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run research:verify-receipt -- receipt.json");
  process.exit(2);
}

try {
  const receipt = JSON.parse(await readFile(file, "utf8"));
  const { receiptSignature, ...payload } = receipt;
  if (receiptSignature?.algorithm !== verifierKey.algorithm || receiptSignature?.keyId !== verifierKey.keyId) {
    throw new Error("Receipt uses an unknown signing key or algorithm.");
  }
  const publicKey = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: verifierKey.publicKey },
    format: "jwk"
  });
  const valid = verify(
    null,
    Buffer.from(canonical(payload), "utf8"),
    publicKey,
    Buffer.from(receiptSignature.value, "base64url")
  );
  if (!valid) throw new Error("Receipt signature is invalid.");
  process.stdout.write(`${JSON.stringify({ valid: true, keyId: verifierKey.keyId, verifierId: receipt.verifierId, verifierVersion: receipt.verifierVersion, checkedClaim: receipt.checkedClaim }, null, 2)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not verify receipt.");
  process.exitCode = 1;
}
