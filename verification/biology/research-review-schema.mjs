import { loadResearchWorkPackets } from "./research-work-packets.mjs";

const verdicts = new Set(["appears_open", "appears_covered", "scope_differs", "uncertain"]);
const nextSteps = new Set(["retain_as_open_target", "revise_target_scope", "mark_covered_pending_human_review", "needs_more_research"]);

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isCurrentOrPastDate(value) {
  return isDate(value) && value <= new Date().toISOString().slice(0, 10);
}

function isHttpsUrl(value) {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}

function text(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

function checkKeys(value, allowed, label, errors) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`${label} contains unsupported field ${key}.`);
}

export function validateResearchStatusReview(task, artifact) {
  const errors = [];
  if (!task || !artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
    return { accepted: false, errors: ["Artifact must be a JSON object for a registered research task."] };
  }
  checkKeys(artifact, ["schemaVersion", "problemId", "reviewedThrough", "verdict", "primarySource", "literatureSearch", "currentAssessment", "recommendedNextStep"], "artifact", errors);
  if (artifact.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  if (artifact.problemId !== task.problemId) errors.push(`problemId must be ${task.problemId}.`);
  if (!isCurrentOrPastDate(artifact.reviewedThrough)) errors.push("reviewedThrough must be a real YYYY-MM-DD date no later than today.");
  if (!verdicts.has(artifact.verdict)) errors.push(`verdict must be one of: ${[...verdicts].join(", ")}.`);
  if (!artifact.primarySource || typeof artifact.primarySource !== "object") {
    errors.push("primarySource is required.");
  } else {
    checkKeys(artifact.primarySource, ["sourceId", "title", "url", "locator", "statementEvidence"], "primarySource", errors);
    const allowedSourceIds = task.sourceLeads.map((source) => source.id);
    if (!allowedSourceIds.includes(artifact.primarySource.sourceId)) {
      errors.push("primarySource.sourceId must match one of this target's registered source leads; add a new source lead in the same pull request if needed.");
    }
    if (!text(artifact.primarySource.title, 3, 300)) errors.push("primarySource.title is required and must be 3–300 characters.");
    if (!isHttpsUrl(artifact.primarySource.url)) errors.push("primarySource.url must be an HTTPS source link.");
    const registeredSource = task.sourceLeads.find((source) => source.id === artifact.primarySource.sourceId);
    if (registeredSource && artifact.primarySource.title !== registeredSource.title) errors.push("primarySource.title must match the registered title.");
    if (registeredSource && artifact.primarySource.url !== registeredSource.url) errors.push("primarySource.url must match the registered source URL.");
    if (!text(artifact.primarySource.locator, 2, 500)) errors.push("primarySource.locator must identify a page, theorem, section, or stable passage.");
    if (!text(artifact.primarySource.statementEvidence, 30, 2000)) errors.push("primarySource.statementEvidence must include at least 30 characters of source-grounded statement evidence.");
  }
  const search = artifact.literatureSearch;
  if (!search || typeof search !== "object") {
    errors.push("literatureSearch is required.");
  } else {
    checkKeys(search, ["searchedThrough", "databases", "queries", "results"], "literatureSearch", errors);
    if (!isCurrentOrPastDate(search.searchedThrough)) errors.push("literatureSearch.searchedThrough must be a real YYYY-MM-DD date no later than today.");
    if (!Array.isArray(search.databases) || search.databases.length < 2 || search.databases.some((item) => !text(item, 2, 100))) errors.push("literatureSearch.databases must name at least two databases or indexes.");
    if (!Array.isArray(search.queries) || search.queries.length < 3 || search.queries.some((item) => !text(item, 3, 300))) errors.push("literatureSearch.queries must contain at least three recorded queries.");
    if (!Array.isArray(search.results) || search.results.length < 2 || search.results.length > 50) {
      errors.push("literatureSearch.results must contain 2–50 entries.");
    } else {
      search.results.forEach((result, index) => {
        checkKeys(result, ["title", "url", "relation"], `literatureSearch.results[${index}]`, errors);
        if (!result || !text(result.title, 3, 300)) errors.push(`literatureSearch.results[${index}].title is required.`);
        if (!result || !isHttpsUrl(result.url)) errors.push(`literatureSearch.results[${index}].url must be an HTTPS source link.`);
        if (!result || !text(result.relation, 3, 500)) errors.push(`literatureSearch.results[${index}].relation must explain its relevance.`);
      });
    }
  }
  if (!artifact.currentAssessment || typeof artifact.currentAssessment !== "object") {
    errors.push("currentAssessment is required.");
  } else {
    checkKeys(artifact.currentAssessment, ["status", "reasoning"], "currentAssessment", errors);
    if (!verdicts.has(artifact.currentAssessment.status)) errors.push("currentAssessment.status must use a supported verdict.");
    if (artifact.currentAssessment.status !== artifact.verdict) errors.push("currentAssessment.status must match verdict.");
    if (!text(artifact.currentAssessment.reasoning, 80, 6000)) errors.push("currentAssessment.reasoning must explain the evidence in 80–6000 characters.");
  }
  if (!nextSteps.has(artifact.recommendedNextStep)) errors.push(`recommendedNextStep must be one of: ${[...nextSteps].join(", ")}.`);
  return {
    accepted: errors.length === 0,
    errors,
    scope: "Schema and citation-completeness checks only; no claim about truth, proof, novelty, or biological validity."
  };
}

export function findResearchReviewTask(problemId) {
  return loadResearchWorkPackets().find((task) => task.problemId === problemId) || null;
}
