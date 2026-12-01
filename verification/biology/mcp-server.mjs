import crypto from "node:crypto";
import { randomInt } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { biologyCheckers } from "./checkers.mjs";
import { loadChallenges } from "./registry.mjs";
import { loadResearchCatalog, loadResearchQuestion } from "./research-registry.mjs";

const checkerModules = biologyCheckers;

function queryResearchQuestions({ query, disease, difficultyMin, difficultyMax, openStatus, sort }) {
  const catalog = loadResearchCatalog();
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const diseaseNeedle = disease.trim().toLocaleLowerCase();
  const found = catalog.records.filter((record) => {
    if (record.difficulty < difficultyMin || record.difficulty > difficultyMax) return false;
    if (openStatus !== "any" && record.openStatus !== openStatus) return false;
    if (diseaseNeedle && ![record.domain, ...record.taxonomy].join(" ").toLocaleLowerCase().includes(diseaseNeedle)) return false;
    const haystack = [record.id, record.sourceId, record.question, record.originalQuestion, record.domain,
      ...record.taxonomy, record.source.title, record.progress, record.questionType, record.openStatus]
      .join(" ").toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  const comparators = {
    difficulty_desc: (a, b) => b.difficulty - a.difficulty || a.sourceId.localeCompare(b.sourceId) || a.id.localeCompare(b.id),
    difficulty_asc: (a, b) => a.difficulty - b.difficulty || a.sourceId.localeCompare(b.sourceId) || a.id.localeCompare(b.id),
    source: (a, b) => a.source.title.localeCompare(b.source.title) || a.id.localeCompare(b.id)
  };
  found.sort(comparators[sort]);
  return found;
}

function exactSummary(challenge) {
  return {
    id: challenge.id,
    title: challenge.title,
    statement: challenge.statement,
    kind: challenge.kind,
    disease: challenge.domain,
    difficulty: challenge.difficulty,
    difficultyScale: challenge.difficultyScale,
    source: challenge.source,
    verificationType: "exact",
    checker: challenge.checker,
    checkerVersion: challenge.checkerVersion,
    verifierDigest: challenge.verifierDigest,
    limits: challenge.limits
  };
}

function researchSummary(question) {
  return {
    id: question.id,
    title: question.question,
    statement: question.question,
    kind: question.questionType,
    disease: question.domain,
    difficulty: question.difficulty,
    difficultyScale: question.difficultyScale,
    status: question.openStatus,
    source: { id: question.sourceId, ...question.source },
    verificationType: "frozen-rubric-score",
    rubricCriteria: question.verifier.criteria.length
  };
}

export function createBiologyMcpServer() {
  const server = new McpServer({ name: "msss-biology-verifiers", version: "2.0.0" });

  server.registerTool("list_challenges", {
    description: "Search the disease catalog. Defaults to source-linked research questions; set type='exact' to browse finite tasks with deterministic pass/fail checkers. Rubric scores aggregate caller-supplied judgments and do not independently prove scientific claims.",
    inputSchema: z.object({
      type: z.enum(["research", "exact"]).default("research"),
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(500).default(50),
      query: z.string().trim().max(200).default(""),
      disease: z.string().trim().max(120).default(""),
      difficultyMin: z.number().int().min(1).max(10).default(1),
      difficultyMax: z.number().int().min(1).max(10).default(10),
      openStatus: z.enum(["any", "open", "partially_answered"]).default("any"),
      sort: z.enum(["difficulty_desc", "difficulty_asc", "source"]).default("difficulty_desc")
    })
  }, async ({ type, offset, limit, query, disease, difficultyMin, difficultyMax, openStatus, sort }) => {
    try {
      let records;
      let total;
      if (type === "research") {
        records = queryResearchQuestions({ query, disease, difficultyMin, difficultyMax, openStatus, sort });
        total = records.length;
        records = records.slice(offset, offset + limit).map(researchSummary);
      } else {
        const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
        const exact = loadChallenges().filter((challenge) => {
          if (challenge.difficulty < difficultyMin || challenge.difficulty > difficultyMax) return false;
          if (disease && !challenge.domain.toLocaleLowerCase().includes(disease.toLocaleLowerCase())) return false;
          const haystack = `${challenge.id} ${challenge.title} ${challenge.statement} ${challenge.domain} ${challenge.source.label}`.toLocaleLowerCase();
          return terms.every((term) => haystack.includes(term));
        }).sort((a, b) => b.difficulty - a.difficulty || a.title.localeCompare(b.title));
        total = exact.length;
        records = exact.slice(offset, offset + limit).map(exactSummary);
      }
      const nextOffset = offset + records.length < total ? offset + records.length : null;
      return { content: [{ type: "text", text: JSON.stringify({ type, challenges: records, total, offset, limit, nextOffset }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("get_challenge", {
    description: "Get the complete specification for one source-linked research question or exact-checker challenge by ID.",
    inputSchema: z.object({ challengeId: z.string().min(1).max(101) })
  }, async ({ challengeId }) => {
    try {
      const researchQuestion = loadResearchQuestion(challengeId);
      if (researchQuestion) {
        return { content: [{ type: "text", text: JSON.stringify({
          type: "source-linked research question",
          ...researchQuestion,
          scoringNotice: loadResearchCatalog().rubricPolicy
        }, null, 2) }] };
      }
      const challenge = loadChallenges().find((item) => item.id === challengeId);
      if (!challenge) throw new Error(`No active challenge named ${challengeId}.`);
      return { content: [{ type: "text", text: JSON.stringify({ type: "exact machine-checkable challenge", ...challenge }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("get_random_challenge", {
    description: "Get one randomly selected disease research question matching optional search, disease, difficulty, and status filters.",
    inputSchema: z.object({
      query: z.string().trim().max(200).default(""),
      disease: z.string().trim().max(120).default(""),
      difficultyMin: z.number().int().min(1).max(10).default(1),
      difficultyMax: z.number().int().min(1).max(10).default(10),
      openStatus: z.enum(["any", "open", "partially_answered"]).default("any"),
      excludeIds: z.array(z.string().max(101)).max(200).default([])
    })
  }, async ({ query, disease, difficultyMin, difficultyMax, openStatus, excludeIds }) => {
    try {
      const candidates = queryResearchQuestions({ query, disease, difficultyMin, difficultyMax, openStatus, sort: "difficulty_desc" })
        .filter((record) => !excludeIds.includes(record.id));
      if (!candidates.length) throw new Error("No research questions match these filters.");
      const question = candidates[randomInt(candidates.length)];
      return { content: [{ type: "text", text: JSON.stringify(question, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("score_research_response", {
    description: "Deterministically aggregate evidence-rubric judgments for a research response. The caller supplies each criterion state, evidence excerpt, and source; this tool does not independently validate truth or citations and grants no leaderboard points.",
    inputSchema: z.object({
      challengeId: z.string().min(1).max(101),
      evaluator: z.string().trim().max(120).default("unidentified"),
      annotations: z.array(z.object({
        criterionId: z.string().min(1).max(32),
        state: z.enum(["met", "partial", "not_met"]),
        evidence: z.string().trim().min(1).max(4000),
        sources: z.array(z.string().trim().min(1).max(240)).max(20).default([])
      })).min(1).max(50)
    })
  }, async ({ challengeId, evaluator, annotations }) => {
    try {
      const question = loadResearchQuestion(challengeId);
      if (!question) throw new Error(`No rubric-scored research question named ${challengeId}.`);
      const criteria = question.verifier.criteria;
      const expected = new Map(criteria.map((criterion) => [criterion.id, criterion]));
      const provided = new Map();
      for (const annotation of annotations) {
        if (!expected.has(annotation.criterionId)) throw new Error(`Unexpected criterion id: ${annotation.criterionId}`);
        if (provided.has(annotation.criterionId)) throw new Error(`Duplicate criterion id: ${annotation.criterionId}`);
        const criterion = expected.get(annotation.criterionId);
        if (criterion.type === "must_ground" && annotation.state !== "not_met" && annotation.sources.length === 0) {
          throw new Error(`Criterion ${annotation.criterionId} requires at least one claimed source identifier.`);
        }
        provided.set(annotation.criterionId, annotation);
      }
      const missing = criteria.filter((criterion) => !provided.has(criterion.id)).map((criterion) => criterion.id);
      if (missing.length) throw new Error(`Missing criterion judgments: ${missing.join(", ")}`);

      let earned = 0;
      let possible = 0;
      const breakdown = criteria.map((criterion) => {
        const annotation = provided.get(criterion.id);
        const weight = Number(criterion.weight);
        if (!Number.isFinite(weight) || weight <= 0) throw new Error(`Invalid rubric weight for criterion ${criterion.id}.`);
        const contribution = weight * question.verifier.scoreStates[annotation.state];
        earned += contribution;
        possible += weight;
        return {
          criterionId: criterion.id,
          criterion: criterion.text,
          criterionType: criterion.type,
          state: annotation.state,
          weight,
          earned: contribution,
          evidence: annotation.evidence,
          sources: annotation.sources
        };
      });
      const rubricSha256 = crypto.createHash("sha256").update(JSON.stringify(criteria)).digest("hex");
      const report = {
        verifier: `${question.verifier.name}-v${question.verifier.version}`,
        challengeId,
        sourceId: question.sourceId,
        rubricSha256,
        score: Number((possible ? earned / possible : 0).toFixed(6)),
        earned,
        possible,
        result: "scored",
        evaluator,
        createdAt: new Date().toISOString(),
        leaderboardCredit: 0,
        claim: "This is a deterministic aggregation of caller-supplied criterion judgments. The tool does not independently confirm the judgments, evidence, citations, scientific truth, or discovery.",
        breakdown
      };
      return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("check_solution", {
    description: "Run a registered exact deterministic checker against structured JSON. Research-question IDs use score_research_response instead; their rubric score is not an exact verification.",
    inputSchema: z.object({
      challengeId: z.string().min(1).max(101),
      artifact: z.unknown()
    })
  }, async ({ challengeId, artifact }) => {
    try {
      if (loadResearchQuestion(challengeId)) {
        throw new Error("This is a rubric-scored research question, not an exact checker. Use score_research_response; its score does not independently verify a scientific claim.");
      }
      const challenge = loadChallenges().find((item) => item.id === challengeId);
      if (!challenge) throw new Error(`No active exact-checker challenge named ${challengeId}.`);
      const checker = checkerModules.get(challenge.checker);
      const result = await checker({ challenge, artifact });
      return { content: [{ type: "text", text: JSON.stringify({
        challengeId,
        checker: challenge.checker,
        checkerVersion: challenge.checkerVersion,
        verifierDigest: challenge.verifierDigest,
        result,
        scope: challenge.verificationScope
      }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("verifier_capabilities", {
    description: "Describe supported task types, trust boundaries, difficulty scales, and leaderboard rules.",
    inputSchema: z.object({})
  }, async () => {
    try {
      const catalog = loadResearchCatalog();
      return { content: [{ type: "text", text: JSON.stringify({
        service: "Monkey See Monkey Solve disease verifier MCP",
        tools: ["list_challenges", "get_challenge", "get_random_challenge", "score_research_response", "check_solution", "verifier_capabilities"],
        catalogs: {
          sourceLinkedResearchQuestions: catalog.records.length,
          exactFiniteModelTasks: "Available with list_challenges type=exact"
        },
        difficulty: { scale: "1-10", researchQuestions: catalog.difficultyPolicy },
        verification: {
          researchQuestions: catalog.rubricPolicy,
          exactTasks: "Registered deterministic checkers return pass/fail only for their explicit finite input, pinned model, checker version, and claim scope."
        },
        leaderboard: "Only merged GitHub submissions that pass an exact deterministic checker count. Rubric scores receive no leaderboard credit."
      }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  return server;
}
