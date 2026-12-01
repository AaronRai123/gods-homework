import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const corePath = path.join(root, "data/external/openbiorq-full-core-657.jsonl");
const rubricPath = path.join(root, "data/external/openbiorq-rubrics-657.jsonl");
const outputPath = path.join(root, "data/disease-research-questions.json");
const snapshot = "db59a048e16100d9d4709ebabf78c50f0242f321";

function readJsonl(file) {
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((line, index) => {
    try { return JSON.parse(line); }
    catch (error) { throw new Error(`${path.relative(root, file)}:${index + 1}: ${error.message}`); }
  });
}

const diseaseMention = /\b(disease|cancer|carcinoma|tumou?r|neoplasm|diabetes|alzheimer|parkinson|infection|infectious|syndrome|disorder|patholog|malignan|leukemia|lymphoma|asthma|arthritis|fibrosis|stroke|epilepsy|schizophrenia|depression|obesity|sepsis|hiv|aids|covid|hepatitis|cirrhosis|ulcer|migraine|osteoporosis|hypertension|cardiovascular|renal failure|kidney failure|dementia|multiple sclerosis|myopathy|dystrophy)\b/i;
const core = readJsonl(corePath);
const rubrics = new Map(readJsonl(rubricPath).map((record) => [record.task_id, record]));
const records = [];

for (const item of core) {
  const filterText = [item.original_question, item.self_contained_question, item.clinical_domain,
    item.taxonomy_l1, item.taxonomy_l2, item.taxonomy_l3].join(" ");
  if (!diseaseMention.test(filterText)) continue;

  const rubric = rubrics.get(item.task_id);
  if (!rubric || !Array.isArray(rubric.criteria) || rubric.criteria.length === 0) {
    throw new Error(`Missing frozen rubric for disease question ${item.task_id}.`);
  }
  const components = {
    clinicalKnowledge: Number(item.difficulty_clinical_knowledge),
    researchDepth: Number(item.difficulty_research_depth),
    multiStepReasoning: Number(item.difficulty_multi_step_reasoning)
  };
  const componentValues = Object.values(components);
  const sourceDifficulty = Number(item.difficulty);
  if (componentValues.some((value) => !Number.isFinite(value) || value < 1 || value > 5)
    || !Number.isFinite(sourceDifficulty) || sourceDifficulty < 1 || sourceDifficulty > 5) {
    throw new Error(`Invalid source difficulty for disease question ${item.task_id}.`);
  }

  records.push({
    id: item.task_id,
    sourceId: item.source_id,
    source: { title: item.source_title, url: item.source_url },
    question: item.self_contained_question,
    originalQuestion: item.original_question,
    questionType: item.question_type,
    domain: item.clinical_domain,
    taxonomy: [item.taxonomy_l1, item.taxonomy_l2, item.taxonomy_l3].filter(Boolean),
    progress: item.why_open,
    statusReasoning: item.status_reasoning,
    openStatus: item.open_status,
    upstreamStatusSnapshot: "2026-06",
    verificationVenues: item.verification_venues || [],
    relevantMcpTools: item.relevant_mcp_tools || [],
    difficulty: Math.max(1, Math.min(10, Math.round(1 + ((sourceDifficulty - 1) * 9) / 4))),
    difficultyScale: 10,
    sourceDifficulty,
    difficultyComponents: components,
    verifier: {
      type: "frozen-evidence-rubric",
      name: "msss-frozen-evidence-rubric",
      version: "1.0.0",
      scoreStates: { met: 1, partial: 0.5, not_met: 0 },
      criteria: rubric.criteria.map((criterion) => ({
        id: String(criterion.id),
        text: criterion.text,
        type: criterion.type,
        weight: Number(criterion.weight)
      }))
    }
  });
}

records.sort((a, b) => b.difficulty - a.difficulty || a.sourceId.localeCompare(b.sourceId) || a.id.localeCompare(b.id));

const output = {
  schemaVersion: 1,
  name: "Disease-related open research questions",
  sourceDataset: {
    name: "OpenBioRQ public core and frozen rubrics",
    author: "Minbyul Jeong",
    url: "https://huggingface.co/datasets/Minbyul/OpenBioRQ",
    revision: snapshot,
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/"
  },
  filter: {
    description: "Keep records whose question, clinical domain, or taxonomy explicitly mentions a disease or a named disease class.",
    pattern: diseaseMention.source,
    totalSourceRecords: core.length,
    includedDiseaseRecords: records.length
  },
  difficultyPolicy: "The upstream 1–5 overall difficulty estimate is linearly mapped to 1–10 with round(1 + (score − 1) × 9 / 4). This is an inherited estimate, not measured solve time.",
  rubricPolicy: "Scores deterministically aggregate caller-supplied criterion judgments and evidence. The MCP does not independently establish that a judgment is factually correct, that a cited study supports a claim, or that a scientific discovery has been made. Rubric scores do not earn leaderboard points.",
  statusPolicy: "Open and partially-answered labels come from the upstream 2026-06 snapshot and have not been independently rechecked.",
  attribution: `Derived from OpenBioRQ, © Minbyul Jeong, CC BY 4.0. Dataset revision ${snapshot}. Gold-answer fields are excluded.`,
  records
};

fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Imported ${records.length} disease-related questions with frozen rubrics from ${core.length} source records.`);
