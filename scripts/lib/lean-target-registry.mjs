import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function readLeanTargetRegistry(root) {
  const file = path.join(root, "data/formalized-lean-targets.json");
  const registry = JSON.parse(fs.readFileSync(file, "utf8"));
  const catalog = JSON.parse(fs.readFileSync(path.join(root, "data/open-biological-problems.json"), "utf8"));
  const sources = JSON.parse(fs.readFileSync(path.join(root, "data/research-sources.json"), "utf8"));
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.targets)) throw new Error("Formal Lean target registry must use schema version 1 and contain targets.");

  const catalogById = new Map(catalog.records.map((record) => [record.id, record]));
  const sourceIds = new Set(sources.sources.map((source) => source.id));
  const ids = new Set();
  const statementFiles = new Set();
  const proofFiles = new Set();
  const ready = [];
  const proofTargets = [];

  for (const target of registry.targets) {
    if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(target.id) || ids.has(target.id)) throw new Error(`Invalid or duplicate formal target ID: ${target.id}`);
    ids.add(target.id);
    if (!catalogById.has(target.problemId)) throw new Error(`Unknown catalog problem ${target.problemId} on Lean target ${target.id}.`);
    if (!Array.isArray(target.sourceRefs) || target.sourceRefs.length === 0 || target.sourceRefs.some((id) => !sourceIds.has(id))) throw new Error(`Lean target ${target.id} must cite known source records.`);
    const catalogSourceIds = new Set(catalogById.get(target.problemId).sourceRefs.map((ref) => ref.sourceId));
    if (target.sourceRefs.some((id) => !catalogSourceIds.has(id))) throw new Error(`Lean target ${target.id} cites a source not linked from its catalog record.`);

    if (target.status === "formalization_open") {
      for (const field of ["statementFile", "statementModule", "statementDeclaration", "statementSha256", "proofFile", "proofModule", "statementReviewedBy", "statementReviewedOn"]) {
        if (target[field] !== null) throw new Error(`Open formalization ${target.id} must not set ${field}.`);
      }
      continue;
    }
    if (!["review_pending", "active", "solved"].includes(target.status)) throw new Error(`Unsupported Lean target status ${target.status} on ${target.id}.`);

    const modulePattern = /^GodsHomework\.Targets\.[A-Za-z][A-Za-z0-9_]*$/;
    if (!modulePattern.test(target.statementModule || "")) throw new Error(`Invalid statement module for ${target.id}.`);
    const expectedStatementFile = `lean/${target.statementModule.replaceAll(".", "/")}.lean`;
    if (target.statementFile !== expectedStatementFile || statementFiles.has(target.statementFile)) throw new Error(`Statement file for ${target.id} must be the unique module path ${expectedStatementFile}.`);
    statementFiles.add(target.statementFile);
    const declarationPrefix = `${target.statementModule}.`;
    const declarationSuffix = typeof target.statementDeclaration === "string" && target.statementDeclaration.startsWith(declarationPrefix)
      ? target.statementDeclaration.slice(declarationPrefix.length)
      : "";
    if (!/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/.test(declarationSuffix)) {
      throw new Error(`Statement declaration for ${target.id} must be a fully qualified declaration in its registered module.`);
    }
    if (!/^[0-9a-f]{64}$/.test(target.statementSha256 || "")) throw new Error(`Statement hash for ${target.id} must be SHA-256.`);
    const statementPath = path.join(root, target.statementFile);
    const actualHash = createHash("sha256").update(fs.readFileSync(statementPath)).digest("hex");
    if (actualHash !== target.statementSha256) throw new Error(`Frozen Lean statement hash changed for ${target.id}; update it in a statement-review pull request.`);

    if (target.proofFile !== `proofs/${target.id}.proof` || proofFiles.has(target.proofFile)) throw new Error(`Proof artifact for ${target.id} must be the unique path proofs/${target.id}.proof.`);
    proofFiles.add(target.proofFile);
    if (!/^GodsHomework\.ProofSubmissions\.[A-Za-z][A-Za-z0-9_]*$/.test(target.proofModule || "")) throw new Error(`Invalid generated proof module for ${target.id}.`);
    if (target.status === "active" && (!target.statementReviewedBy || !/^\d{4}-\d{2}-\d{2}$/.test(target.statementReviewedOn || ""))) {
      throw new Error(`Active target ${target.id} requires a recorded statement reviewer and review date.`);
    }
    if (target.status === "active") ready.push(target);
    if (["active", "solved"].includes(target.status)) proofTargets.push(target);
  }

  return { registry, ready, proofTargets, catalogById };
}
