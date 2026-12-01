import { createHash } from "node:crypto";
import { app } from "@azure/functions";
import { verifierCapabilities, verifyResearchCertificate } from "../shared/research/checkers.mjs";
import buildInfo from "../shared/research/build-info.json" with { type: "json" };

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

app.http("researchVerify", {
  route: "research/verify",
  methods: ["GET", "POST"],
  authLevel: "anonymous",
  handler: async (request) => {
    if (request.method === "GET") {
      return response({
        service: "monkey-see-monkey-solve-research-verifier",
        status: "ready",
        verifierVersion: "1.0.0",
        checkerBundleSha256,
        capabilities: verifierCapabilities()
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

    const receipt = {
      receiptSchemaVersion: 1,
      ...result,
      verificationSource: "hosted-api",
      verificationUrl: "/api/research/verify",
      checkerBundleSha256,
      statementHash: sha256({ profileId: envelope.profileId, claimType: envelope.claimType, statement: envelope.statement.trim(), input: envelope.input }),
      inputHash: sha256(envelope.input),
      certificateHash: sha256(envelope.certificate),
      receiptSignature: "unsigned"
    };
    return response(receipt);
  }
});
