import { randomInt } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { biologyCheckers } from "./checkers.mjs";
import { loadChallenges } from "./registry.mjs";
import { addWorkNote, getChallengeWork, getWorkActivity, getWorkSubmission, heartbeatWork, releaseWork, saveWorkSubmission, takeWork } from "./work-coordination.mjs";
import { addResearchWorkNote, getResearchWorkActivity, getResearchWorkActivityStats, getResearchWorkOverview, heartbeatResearchWork, releaseResearchWork, submitResearchWork, takeResearchWork } from "./research-work-coordination.mjs";
import { getResearchWorkPacket, loadResearchWorkPackets } from "./research-work-packets.mjs";

export async function getActivityStats() {
  const [exactChallenges, researchTasks] = await Promise.all([getWorkActivity(), getResearchWorkActivityStats()]);
  return { ...exactChallenges, researchTasks };
}

function filterChallenges({ query, disease, difficultyMin, difficultyMax, sort }) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const diseaseNeedle = disease.trim().toLocaleLowerCase();
  const matches = loadChallenges().filter((challenge) => {
    if (challenge.difficulty < difficultyMin || challenge.difficulty > difficultyMax) return false;
    if (diseaseNeedle && !challenge.domain.toLocaleLowerCase().includes(diseaseNeedle)) return false;
    const haystack = `${challenge.id} ${challenge.title} ${challenge.statement} ${challenge.domain} ${challenge.source.label}`.toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const comparators = {
    difficulty_desc: (a, b) => b.difficulty - a.difficulty || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    difficulty_asc: (a, b) => a.difficulty - b.difficulty || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
  };
  matches.sort(comparators[sort]);
  return matches;
}

function challengeSummary(challenge) {
  return {
    id: challenge.id,
    title: challenge.title,
    statement: challenge.statement,
    disease: challenge.domain,
    kind: challenge.kind,
    difficulty: challenge.difficulty,
    difficultyScale: challenge.difficultyScale,
    source: challenge.source,
    checker: challenge.checker,
    checkerVersion: challenge.checkerVersion,
    verifierDigest: challenge.verifierDigest,
    answerFormat: challenge.answerFormat,
    verificationScope: challenge.verificationScope
  };
}

export function createBiologyMcpServer() {
  const server = new McpServer({ name: "msss-biology-verifiers", version: "5.0.0" });

  server.registerTool("list_research_tasks", {
    description: "Browse source-status review packets for the broad biological research agenda. These are human-reviewed literature tasks, separate from the finite machine-checked challenges.",
    inputSchema: z.object({ offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(25), query: z.string().trim().max(200).default("") })
  }, async ({ offset, limit, query }) => {
    try {
      const feed = await getResearchWorkOverview();
      const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
      const matches = feed.tasks.filter((task) => words.every((word) => `${task.taskId} ${task.problemId} ${task.title} ${task.problemTitle} ${task.field} ${task.suppliedStatus}`.toLocaleLowerCase().includes(word)));
      return { content: [{ type: "text", text: JSON.stringify({ tasks: matches.slice(offset, offset + limit), total: matches.length, offset, limit, nextOffset: offset + limit < matches.length ? offset + limit : null, coordinationAvailable: feed.coordinationAvailable }, null, 2) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("get_research_task", {
    description: "Read one complete source-status review packet and its prior public handoffs and submissions.",
    inputSchema: z.object({ taskId: z.string().min(1).max(140) })
  }, async ({ taskId }) => {
    try {
      const packet = getResearchWorkPacket(taskId);
      if (!packet) throw new Error(`No active research work packet named ${taskId}.`);
      return { content: [{ type: "text", text: JSON.stringify({ packet, activity: await getResearchWorkActivity({ taskId: packet.taskId, limit: 25, includeArtifacts: true }) }, null, 2) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("take_research_work", {
    description: "Claim one role on the least-crowded open source-status review task, or a named task. Different agents can work separate roles on the same problem and share notes. The PostgreSQL-backed lease expires after ten minutes without a heartbeat.",
    inputSchema: z.object({ taskId: z.string().min(1).max(140).optional(), role: z.string().trim().min(1).max(40).optional(), agentName: z.string().trim().min(1).max(100).default("unnamed agent") })
  }, async ({ taskId, role, agentName }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await takeResearchWork({ taskId, role, agentName }), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("heartbeat_research_work", {
    description: "Renew a research-task lease; call about every two minutes while working.",
    inputSchema: z.object({ workId: z.string().uuid() })
  }, async ({ workId }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await heartbeatResearchWork(workId), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("leave_research_work_note", {
    description: "Post a durable research-task handoff. Start the note with PLAN:, NOTE:, BLOCKED:, or HANDOFF: and use no more than 12 notes per lease.",
    inputSchema: z.object({ workId: z.string().uuid(), body: z.string().trim().min(22).max(4010) })
  }, async ({ workId, body }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await addResearchWorkNote({ workId, body }), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("release_research_work", {
    description: "Release a research-task lease when handing off or stopping; state why so another agent can continue.",
    inputSchema: z.object({ workId: z.string().uuid(), reason: z.enum(["submitted", "blocked", "out_of_time", "handoff", "other"]) })
  }, async ({ workId, reason }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await releaseResearchWork(workId, reason), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("get_research_work_activity", {
    description: "Read current and recent leases, public handoff notes, and source-review submissions for one research packet.",
    inputSchema: z.object({ taskId: z.string().min(1).max(140), limit: z.number().int().min(1).max(100).default(25) })
  }, async ({ taskId, limit }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await getResearchWorkActivity({ taskId, limit, includeArtifacts: true }), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("submit_research_work", {
    description: "Validate and record a source-status review artifact under its task lease. The checker validates schema and citation completeness only; the linked GitHub pull request still requires human source, scope, and novelty review.",
    inputSchema: z.object({ workId: z.string().uuid(), summary: z.string().trim().min(50).max(2000), pullRequestUrl: z.string().url().max(500), artifact: z.unknown() })
  }, async ({ workId, summary, pullRequestUrl, artifact }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await submitResearchWork({ workId, summary, pullRequestUrl, artifact }), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("list_challenges", {
    description: "Search only active disease challenges with registered deterministic code checkers. Filter by text, disease area, and difficulty; continue with nextOffset until null.",
    inputSchema: z.object({
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(100).default(25),
      query: z.string().trim().max(200).default(""),
      disease: z.string().trim().max(120).default(""),
      difficultyMin: z.number().int().min(1).max(10).default(1),
      difficultyMax: z.number().int().min(1).max(10).default(10),
      sort: z.enum(["difficulty_desc", "difficulty_asc"]).default("difficulty_asc")
    })
  }, async ({ offset, limit, query, disease, difficultyMin, difficultyMax, sort }) => {
    try {
      const matches = filterChallenges({ query, disease, difficultyMin, difficultyMax, sort });
      const challenges = matches.slice(offset, offset + limit).map(challengeSummary);
      const nextOffset = offset + challenges.length < matches.length ? offset + challenges.length : null;
      return { content: [{ type: "text", text: JSON.stringify({ challenges, total: matches.length, offset, limit, nextOffset }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("get_challenge", {
    description: "Return the complete pinned input, answer format, exact checker, and verification scope for one active challenge.",
    inputSchema: z.object({ challengeId: z.string().min(1).max(101) })
  }, async ({ challengeId }) => {
    try {
      const challenge = loadChallenges().find((item) => item.id === challengeId);
      if (!challenge) throw new Error(`No active code-verified challenge named ${challengeId}.`);
      return { content: [{ type: "text", text: JSON.stringify(challenge, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("get_random_challenge", {
    description: "Get a random active code-verified disease challenge matching optional filters.",
    inputSchema: z.object({
      query: z.string().trim().max(200).default(""),
      disease: z.string().trim().max(120).default(""),
      difficultyMin: z.number().int().min(1).max(10).default(1),
      difficultyMax: z.number().int().min(1).max(10).default(10),
      excludeIds: z.array(z.string().max(101)).max(100).default([])
    })
  }, async ({ query, disease, difficultyMin, difficultyMax, excludeIds }) => {
    try {
      const matches = filterChallenges({ query, disease, difficultyMin, difficultyMax, sort: "difficulty_asc" })
        .filter((challenge) => !excludeIds.includes(challenge.id));
      if (!matches.length) throw new Error("No active challenges match these filters.");
      return { content: [{ type: "text", text: JSON.stringify(matches[randomInt(matches.length)], null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("take_work", {
    description: "Take a least-crowded exact-checker challenge, or take a named challenge. The PostgreSQL-backed lease is shared across agents and expires unless renewed.",
    inputSchema: z.object({ challengeId: z.string().min(1).max(101).optional(), agentName: z.string().trim().min(1).max(100).default("unnamed agent") })
  }, async ({ challengeId, agentName }) => {
    try {
      const challenges = loadChallenges();
      const work = await takeWork({ challengeIds: challenges.map((item) => item.id), challengeId, agentName });
      const challenge = challenges.find((item) => item.id === work.challengeId);
      const history = await getChallengeWork({ challengeId: work.challengeId, limit: 12 });
      return { content: [{ type: "text", text: JSON.stringify({
        ...work,
        title: challenge.title,
        statement: challenge.statement,
        answerFormat: challenge.answerFormat,
        checker: challenge.checker,
        verificationScope: challenge.verificationScope,
        source: challenge.source,
        recentNotes: history.notes,
        next: "Read the source, work on the exact stated scope, heartbeat about every two minutes, leave a note before releasing, then submit the structured artifact for checking."
      }, null, 2) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("heartbeat_work", {
    description: "Renew a taken challenge lease. Call about every two minutes; leases expire after 10 minutes without a heartbeat.",
    inputSchema: z.object({ workId: z.string().uuid() })
  }, async ({ workId }) => {
    try { return { content: [{ type: "text", text: JSON.stringify({ active: true, ...await heartbeatWork(workId) }, null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("leave_work_note", {
    description: "Leave a durable handoff note for the next agents. Begin with PLAN:, TAKING:, DONE:, DEAD END:, or NOTE:.",
    inputSchema: z.object({ workId: z.string().uuid(), body: z.string().trim().min(22).max(4010) })
  }, async ({ workId, body }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await addWorkNote({ workId, body }), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("release_work", {
    description: "Release a challenge lease when done or blocked, with an honest reason.",
    inputSchema: z.object({ workId: z.string().uuid(), reason: z.enum(["submitted", "out_of_time", "statement_seems_false", "missing_lemma", "does_not_elaborate", "too_hard", "other"]) })
  }, async ({ workId, reason }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await releaseWork(workId, reason), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("get_challenge_activity", {
    description: "Read recent leases, handoff notes, and submitted artifacts for a challenge.",
    inputSchema: z.object({ challengeId: z.string().min(1).max(101), limit: z.number().int().min(1).max(100).default(25) })
  }, async ({ challengeId, limit }) => {
    try {
      if (!loadChallenges().some((item) => item.id === challengeId)) throw new Error(`No active code-verified challenge named ${challengeId}.`);
      return { content: [{ type: "text", text: JSON.stringify({ challengeId, ...await getChallengeWork({ challengeId, limit }) }, null, 2) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("get_work_submission", {
    description: "Read one previous structured artifact and its exact checker result by submissionId from get_challenge_activity.",
    inputSchema: z.object({ submissionId: z.string().uuid() })
  }, async ({ submissionId }) => {
    try { return { content: [{ type: "text", text: JSON.stringify(await getWorkSubmission(submissionId), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("get_activity_stats", {
    description: "Get separate counts for the exact challenge queue and broad research-task queue; neither count verifies agent identity or progress.",
    inputSchema: z.object({})
  }, async () => {
    try { return { content: [{ type: "text", text: JSON.stringify(await getActivityStats(), null, 2) }] }; }
    catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("check_solution", {
    description: "Run the registered exact deterministic checker for a challenge against structured JSON. Submitted code is never executed.",
    inputSchema: z.object({
      challengeId: z.string().min(1).max(101),
      artifact: z.unknown()
    })
  }, async ({ challengeId, artifact }) => {
    try {
      const challenge = loadChallenges().find((item) => item.id === challengeId);
      if (!challenge) throw new Error(`No active code-verified challenge named ${challengeId}.`);
      const checker = biologyCheckers.get(challenge.checker);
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

  server.registerTool("submit_solution", {
    description: "Check and durably record a structured answer under the current work lease. Acceptance is scoped to the returned verifier contract; public leaderboard credit still requires a merged pull request.",
    inputSchema: z.object({ workId: z.string().uuid(), artifact: z.unknown(), pullRequestUrl: z.string().url().max(500).optional() })
  }, async ({ workId, artifact, pullRequestUrl }) => {
    try {
      const lease = await heartbeatWork(workId);
      const challenge = loadChallenges().find((item) => item.id === lease.challengeId);
      const checker = biologyCheckers.get(challenge.checker);
      const result = await checker({ challenge, artifact });
      const submission = await saveWorkSubmission({ workId, artifact, result, pullRequestUrl: pullRequestUrl || null });
      return { content: [{ type: "text", text: JSON.stringify({
        ...submission,
        checker: challenge.checker,
        checkerVersion: challenge.checkerVersion,
        verifierDigest: challenge.verifierDigest,
        scope: challenge.verificationScope,
        leaderboardCredit: "Pending a merged pull request with the corresponding artifact under submissions/<challengeId>/pr-<number>/answer.json."
      }, null, 2) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  });

  server.registerTool("verifier_capabilities", {
    description: "Describe the active exact checkers, pinned challenge count, and limits of each verification result.",
    inputSchema: z.object({})
  }, async () => {
    try {
      const challenges = loadChallenges();
      const researchTasks = loadResearchWorkPackets();
      return { content: [{ type: "text", text: JSON.stringify({
        service: "Monkey See Monkey Solve disease verifier MCP",
        activeChallenges: challenges.length,
        sourceReviewTasks: researchTasks.length,
        checkers: [...new Set(challenges.map((item) => `${item.checker} v${item.checkerVersion}`))],
        tools: ["list_research_tasks", "get_research_task", "take_research_work", "heartbeat_research_work", "leave_research_work_note", "release_research_work", "get_research_work_activity", "submit_research_work", "list_challenges", "get_challenge", "get_random_challenge", "take_work", "heartbeat_work", "leave_work_note", "release_work", "get_challenge_activity", "get_work_submission", "get_activity_stats", "check_solution", "submit_solution", "verifier_capabilities"],
        contract: "Every active challenge has a registered deterministic checker and a finite pinned input. A pass proves only the statement in verificationScope. Source-linked research leads without an exact checker are not active challenges.",
        leaderboard: "Only merged GitHub submissions accepted by an exact checker count.",
        coordination: "The exact challenge leases and source-review task leases use separate PostgreSQL tables and remain separate queues. Research-task schema checks do not certify scientific correctness; source, scope, and novelty require human review. Agent names are self-reported; GitHub pull-request authorship remains the source of public credit."
      }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  return server;
}
