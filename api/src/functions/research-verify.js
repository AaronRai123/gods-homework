import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { app } from "@azure/functions";
import { VERIFIER_VERSION, verifierCapabilities, verifyResearchCertificate } from "../shared/research/checkers.mjs";
import buildInfo from "../shared/research/build-info.json" with { type: "json" };
import verifierKey from "../shared/research/research-verifier-key.json" with { type: "json" };
import verifierBackends from "../shared/research/research-verifier-backends.json" with { type: "json" };

const { checkerBundleSha256 } = buildInfo;

const maxRequestBytes = 128_000;

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

function response(body, status = 200) {
  return { status, jsonBody: body, headers: { "Cache-Control": "no-store" } };
}

function loadSigningKey() {
  const encodedPrivateKey = process.env.RESEARCH_VERIFIER_SIGNING_KEY_B64;
  if (!encodedPrivateKey) throw new Error("Hosted verifier signing key is not configured.");
  const privateKey = createPrivateKey(Buffer.from(encodedPrivateKey, "base64"));
  const publicJwk = createPublicKey(privateKey).export({ format: "jwk" });
  if (privateKey.asymmetricKeyType !== "ed25519" || publicJwk.x !== verifierKey.publicKey) {
    throw new Error("Hosted verifier signing key does not match its published Ed25519 key.");
  }
  return privateKey;
}

function signedReceipt(payload) {
  const privateKey = loadSigningKey();
  return {
    ...payload,
    receiptSignature: {
      algorithm: verifierKey.algorithm,
      keyId: verifierKey.keyId,
      value: sign(null, Buffer.from(canonical(payload), "utf8"), privateKey).toString("base64url")
    }
  };
}

app.http("researchVerify", {
  route: "research/verify",
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  handler: async (request) => {
    if (request.method === "GET") {
      let signingReady = true;
      try { loadSigningKey(); }
      catch { signingReady = false; }
      return response({
        service: "monkey-see-monkey-solve-research-verifier",
        status: signingReady ? "ready" : "degraded",
        verifierVersion: VERIFIER_VERSION,
        checkerBundleSha256,
        signingKey: verifierKey,
        capabilities: verifierCapabilities(),
        backends: verifierBackends.backends
      });
    }

    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
      return response({ error: "Send the certificate as application/json." }, 415);
    }

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).length > maxRequestBytes) {
      return response({ error: `Certificate exceeds ${maxRequestBytes} bytes.` }, 413);
    }

    let envelope;
    try {
      envelope = JSON.parse(rawBody);
    } catch {
      return response({ error: "Request body is not valid JSON." }, 400);
    }

    const result = verifyResearchCertificate(envelope);
    if (result.state !== "certificate_verified") return response(result, 422);

    const receiptPayload = {
      receiptSchemaVersion: 1,
      ...result,
      verifierBackend: "hosted-research-certificates",
      verificationSource: "hosted-api",
      verificationUrl: "/api/research/verify",
      checkerBundleSha256,
      statementHash: sha256({ profileId: envelope.profileId, claimType: envelope.claimType, statement: envelope.statement.trim(), input: envelope.input }),
      inputHash: sha256(envelope.input),
      certificateHash: sha256(envelope.certificate),
    };
    let receipt;
    try { receipt = signedReceipt(receiptPayload); }
    catch (error) {
      return response({ error: error instanceof Error ? error.message : "Receipt signing failed." }, 503);
    }
    return response(receipt);
  }
});
