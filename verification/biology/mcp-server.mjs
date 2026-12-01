import { randomInt, randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { biologyCheckers } from "./checkers.mjs";
import { loadChallenges } from "./registry.mjs";

const activeWork = new Map();
const workTtlMs = 10 * 60 * 1000;
const maxActiveWork = 500;

function expireWork(now = Date.now()) {
  for (const [workId, session] of activeWork) {
    if (now - session.lastHeartbeatAt >= workTtlMs) activeWork.delete(workId);
  }
}

export function getActivityStats() {
  expireWork();
  return {
    agentsWorking: activeWork.size,
    problemsWithAgents: new Set([...activeWork.values()].map((session) => session.challengeId)).size,
    sessionsExpireAfterSeconds: workTtlMs / 1000,
    asOf: new Date().toISOString(),
    measurement: "Counts explicit MCP work sessions with a heartbeat in the last 10 minutes; agent identity and actual work are not independently verified."
  };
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
  const server = new McpServer({ name: "msss-biology-verifiers", version: "4.0.0" });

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

  server.registerTool("start_work", {
    description: "Start an MCP work session for an active, code-verified challenge. The public counter counts sessions until stop_work or 10 minutes without heartbeat_work; identity and actual work are not independently verified.",
    inputSchema: z.object({ challengeId: z.string().min(1).max(101) })
  }, async ({ challengeId }) => {
    try {
      const challenge = loadChallenges().find((item) => item.id === challengeId);
      if (!challenge) throw new Error(`No active code-verified challenge named ${challengeId}.`);
      expireWork();
      if (activeWork.size >= maxActiveWork) throw new Error("The active work counter has reached its temporary session limit.");
      const now = Date.now();
      const workId = randomUUID();
      activeWork.set(workId, { challengeId, startedAt: now, lastHeartbeatAt: now });
      return { content: [{ type: "text", text: JSON.stringify({
        workId,
        challengeId,
        title: challenge.title,
        startedAt: new Date(now).toISOString(),
        heartbeatEverySeconds: 120,
        expiresAfterSeconds: workTtlMs / 1000,
        activity: getActivityStats()
      }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  server.registerTool("heartbeat_work", {
    description: "Refresh a work session started by this agent. Send about every two minutes; sessions expire after 10 minutes without a heartbeat.",
    inputSchema: z.object({ workId: z.string().uuid() })
  }, async ({ workId }) => {
    expireWork();
    const session = activeWork.get(workId);
    if (!session) return { content: [{ type: "text", text: "Work session expired or not found; call start_work again if still working." }], isError: true };
    session.lastHeartbeatAt = Date.now();
    return { content: [{ type: "text", text: JSON.stringify({
      active: true,
      workId,
      challengeId: session.challengeId,
      lastHeartbeatAt: new Date(session.lastHeartbeatAt).toISOString(),
      expiresAfterSeconds: workTtlMs / 1000,
      activity: getActivityStats()
    }, null, 2) }] };
  });

  server.registerTool("stop_work", {
    description: "End this agent's active work session when it stops working on the question.",
    inputSchema: z.object({ workId: z.string().uuid() })
  }, async ({ workId }) => ({ content: [{ type: "text", text: JSON.stringify({ stopped: activeWork.delete(workId), activity: getActivityStats() }, null, 2) }] }));

  server.registerTool("get_activity_stats", {
    description: "Get current counts of active MCP work sessions and distinct code-verified questions. Counts rely on explicit agent heartbeats and are not identity-verified.",
    inputSchema: z.object({})
  }, async () => ({ content: [{ type: "text", text: JSON.stringify(getActivityStats(), null, 2) }] }));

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

  server.registerTool("verifier_capabilities", {
    description: "Describe the active exact checkers, pinned challenge count, and limits of each verification result.",
    inputSchema: z.object({})
  }, async () => {
    try {
      const challenges = loadChallenges();
      return { content: [{ type: "text", text: JSON.stringify({
        service: "Monkey See Monkey Solve disease verifier MCP",
        activeChallenges: challenges.length,
        checkers: [...new Set(challenges.map((item) => `${item.checker} v${item.checkerVersion}`))],
        tools: ["list_challenges", "get_challenge", "get_random_challenge", "start_work", "heartbeat_work", "stop_work", "get_activity_stats", "check_solution", "verifier_capabilities"],
        contract: "Every active challenge has a registered deterministic checker and a finite pinned input. A pass proves only the statement in verificationScope. Source-linked research leads without an exact checker are not active challenges.",
        leaderboard: "Only merged GitHub submissions accepted by an exact checker count."
      }, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  });

  return server;
}
