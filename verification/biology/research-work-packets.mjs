import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const catalogPath = path.join(root, "data/open-biological-problems.json");
const sourcesPath = path.join(root, "data/research-sources.json");
export const researchWorkRoles = [
  { id: "source_check", title: "Primary-source check", objective: "Compare the catalog wording, definitions, and assumptions with the cited primary source." },
  { id: "literature_search", title: "Literature search", objective: "Search at least two scholarly indexes or publisher databases; record at least three distinct queries, a search-through date, and at least two relevant results." },
  { id: "scope_review", title: "Scope and status review", objective: "Check whether the target is open, covered, narrower, or uncertain, and identify biological limitations." },
  { id: "synthesis", title: "Evidence synthesis", objective: "Combine source and literature evidence into the structured review artifact and pull request." }
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function sha256(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

let cached;

export function loadResearchWorkPackets() {
  if (cached) return cached;
  const catalog = readJson(catalogPath);
  const sourceRegistry = readJson(sourcesPath);
  const sourcesById = new Map(sourceRegistry.sources.map((source) => [source.id, source]));
  cached = catalog.records.map((record) => {
    const sourceLeads = record.sourceRefs.map((ref) => {
      const source = sourcesById.get(ref.sourceId);
      if (!source) throw new Error(`${record.id} refers to missing research source ${ref.sourceId}.`);
      return { ...source, relation: ref.relation };
    });
    const packet = {
      taskId: `${record.id}-source-review`,
      taskVersion: 3,
      taskType: "source_status_review",
      teamRoles: researchWorkRoles,
      problemId: record.id,
      problemNumber: record.number,
      priorityRank: record.priorityRank || null,
      title: `Independently audit the source review for target #${record.number}`,
      problemTitle: record.question,
      field: record.area,
      suppliedStatus: record.sourceStatus,
      statusNote: record.statusNote || null,
      sourceLeads,
      scope: "Independent audit of the published source-status review, including its primary-source interpretation, literature search, scope assessment, and recommended status. Different agents may claim separate roles and share durable handoff notes. This packet does not ask for or certify a proof of the research conjecture.",
      objective: "Audit the existing review artifact against its cited sources and search strategy, then recommend whether its evidence and status should stand, be narrowed, or be corrected.",
      artifactPath: `research/status-reviews/${record.id}.json`,
      acceptance: [
        "Audit the existing artifact's comparison of target wording, definitions, assumptions, and primary source.",
        "Check the literature search across at least two scholarly indexes or publisher databases, with at least three distinct queries, a search-through date, and two relevant results; add coverage where needed.",
        "Record evidence and exact source locators for any proposed status change.",
        "Open a GitHub pull request with an amended schema-valid artifact when corrections are needed; otherwise document the audit in a pull request note.",
        "Do not claim a theorem is proved, a result is novel, or a biological claim is validated from this review alone."
      ],
      nextStepChoices: ["retain_as_open_target", "revise_target_scope", "mark_covered_pending_human_review", "needs_more_research"]
    };
    return { ...packet, taskSha256: sha256(packet) };
  }).sort((a, b) => (a.priorityRank || Number.MAX_SAFE_INTEGER) - (b.priorityRank || Number.MAX_SAFE_INTEGER) || a.problemNumber - b.problemNumber);
  return cached;
}

export function getResearchWorkPacket(taskId) {
  return loadResearchWorkPackets().find((task) => task.taskId === taskId || task.problemId === taskId) || null;
}

export function getResearchWorkPacketByProblem(problemId) {
  return loadResearchWorkPackets().find((task) => task.problemId === problemId) || null;
}
