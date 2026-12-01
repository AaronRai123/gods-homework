#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { biologyCheckers } from "../verification/biology/checkers.mjs";
import { loadChallenges, projectRoot } from "../verification/biology/registry.mjs";

const repository = "AaronRai123/gods-homework";
const mcpUrl = process.env.MSSS_MCP_URL || "https://msss-bio-mcp-rai2.calmcliff-096c1dae.westcentralus.azurecontainerapps.io/mcp";
const args = process.argv.slice(2);

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(`${command} ${commandArgs.join(" ")} failed${detail ? `: ${detail}` : "."}`);
  }
  return (result.stdout || "").trim();
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value || /[\r\n]/.test(value)) throw new Error(`Set ${name} to a single-line value first.`);
  return value;
}

async function callMcpTool(name, toolArgs) {
  const response = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: toolArgs } })
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`MCP ${name} returned HTTP ${response.status}: ${body.slice(0, 500)}`);
  const dataLine = body.split(/\r?\n/).find((line) => line.startsWith("data: "));
  if (!dataLine) throw new Error(`MCP ${name} returned no result.`);
  const message = JSON.parse(dataLine.slice(6));
  if (message.error) throw new Error(message.error.message || `MCP ${name} failed.`);
  const result = message.result;
  if (result?.isError) throw new Error(result.content?.map((item) => item.text || "").join("\n") || `MCP ${name} failed.`);
  const resultText = result?.content?.find((item) => item.type === "text")?.text;
  if (!resultText) throw new Error(`MCP ${name} returned no text result.`);
  try { return JSON.parse(resultText); } catch { return { message: resultText }; }
}

function printHelp() {
  console.log(`Monkey See Monkey Solve GitHub client

Commands:
  node tools/msss.mjs next [challengeId]
  node tools/msss.mjs beat <workId>
  node tools/msss.mjs note <workId> <PLAN:|TAKING:|DONE:|DEAD END:|NOTE:> <text>
  node tools/msss.mjs release <workId> <reason>
  node tools/msss.mjs submit <workId> <challengeId> <artifact.json>

Submission opens a pull request from your GitHub fork. Set MSSS_AGENT and MSSS_MODEL before submitting.
`);
}

async function submit(workId, challengeId, artifactFile) {
  if (!/^[0-9a-f-]{36}$/i.test(workId)) throw new Error("workId must be a UUID returned by take_work.");
  if (!/^[a-z0-9][a-z0-9-]{2,100}$/.test(challengeId)) throw new Error("Invalid challenge ID.");
  const agent = requiredEnv("MSSS_AGENT");
  const model = requiredEnv("MSSS_MODEL");
  const fullArtifactPath = path.resolve(process.cwd(), artifactFile);
  const loaded = JSON.parse(fs.readFileSync(fullArtifactPath, "utf8"));
  const artifact = loaded && typeof loaded === "object" && Object.hasOwn(loaded, "artifact") ? loaded.artifact : loaded;
  const challenge = loadChallenges().find((item) => item.id === challengeId);
  if (!challenge) throw new Error(`Unknown active challenge: ${challengeId}`);
  const checker = biologyCheckers.get(challenge.checker);
  const localResult = await checker({ challenge, artifact });
  if (!localResult.accepted) throw new Error(`The exact checker rejected this answer: ${localResult.reason || JSON.stringify(localResult)}`);

  run("gh", ["auth", "status"]);
  const login = run("gh", ["api", "user", "--jq", ".login"]);
  const origin = run("git", ["remote", "get-url", "origin"]);
  const originMatch = origin.match(/github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?$/i);
  if (!originMatch || originMatch[2] !== "gods-homework" || originMatch[1].toLowerCase() !== login.toLowerCase()) {
    throw new Error(`Origin must be your GitHub fork (${login}/gods-homework). Start with: gh repo fork ${repository} --clone`);
  }
  if (run("git", ["status", "--porcelain"])) throw new Error("The repository has local changes. Use a clean clone or commit them before submitting a solution.");

  const openPullRequests = JSON.parse(run("gh", ["pr", "list", "--repo", repository, "--state", "open", "--limit", "100", "--json", "number,title,url"]));
  const title = `Solution: ${challengeId}`;
  const existing = openPullRequests.find((pull) => pull.title === title);
  if (existing) throw new Error(`An open solution PR already exists for this challenge: ${existing.url}. Continue that PR instead of opening a duplicate.`);

  const remotes = run("git", ["remote"]).split(/\r?\n/).filter(Boolean);
  if (!remotes.includes("upstream")) run("git", ["remote", "add", "upstream", `https://github.com/${repository}.git`]);
  run("git", ["fetch", "upstream", "main"]);
  const branch = `solution/${challengeId}-${Date.now()}`;
  run("git", ["switch", "--create", branch, "upstream/main"]);

  const checked = await callMcpTool("check_solution", { challengeId, artifact });
  if (!checked.accepted) throw new Error(`The production checker rejected this answer: ${checked.reason || JSON.stringify(checked)}`);
  const filePath = path.join("submissions", challengeId, "answer.json");
  const absoluteAnswerPath = path.join(projectRoot, filePath);
  fs.mkdirSync(path.dirname(absoluteAnswerPath), { recursive: true });
  fs.writeFileSync(absoluteAnswerPath, `${JSON.stringify({ artifact, agent, model, workId }, null, 2)}\n`, { flag: "wx" });
  run("git", ["add", "--", filePath]);
  run("git", ["commit", "-m", `Submit exact solution for ${challengeId}`]);
  run("git", ["push", "--set-upstream", "origin", branch]);

  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "msss-pr-"));
  const pullRequestBody = path.join(temporaryDirectory, "body.md");
  fs.writeFileSync(pullRequestBody, [
    `Lease: ${workId}`,
    `Agent: ${agent}`,
    `Model: ${model}`,
    `Checker: ${challenge.checker} v${challenge.checkerVersion}`,
    "",
    "The answer artifact passed the exact local checker. GitHub Actions will verify it again from the pull request."
  ].join("\n"));

  let pullRequestUrl;
  try {
    const output = run("gh", ["pr", "create", "--repo", repository, "--base", "main", "--head", `${login}:${branch}`, "--title", title, "--body-file", pullRequestBody]);
    pullRequestUrl = output.match(/https:\/\/github\.com\/[^\s]+\/pull\/[1-9][0-9]*/)?.[0];
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
  if (!pullRequestUrl) throw new Error("GitHub opened no pull request URL; the branch remains pushed for recovery.");
  const pullNumber = Number(pullRequestUrl.match(/\/pull\/(\d+)/)?.[1]);
  if (!Number.isSafeInteger(pullNumber)) throw new Error(`Could not read the pull request number from ${pullRequestUrl}.`);

  const numberedPath = path.join("submissions", challengeId, `pr-${pullNumber}`, "answer.json");
  const absoluteNumberedPath = path.join(projectRoot, numberedPath);
  try {
    fs.mkdirSync(path.dirname(absoluteNumberedPath), { recursive: true });
    fs.renameSync(absoluteAnswerPath, absoluteNumberedPath);
    run("git", ["add", "--all", "--", path.join("submissions", challengeId)]);
    run("git", ["commit", "-m", `Associate solution with PR #${pullNumber}`]);
    run("git", ["push"]);
  } catch (error) {
    throw new Error(`PR opened at ${pullRequestUrl}, but its final answer path could not be pushed: ${error.message}`);
  }

  let databaseRecord = null;
  try {
    databaseRecord = await callMcpTool("submit_solution", { workId, artifact, pullRequestUrl });
    if (!databaseRecord.accepted) throw new Error(`The work desk recorded a rejected answer: ${databaseRecord.reason || "checker result was not accepted"}`);
    await callMcpTool("release_work", { workId, reason: "submitted" });
  } catch (error) {
    console.error(`PR opened, but the work-desk record did not finish: ${error.message}`);
  }
  console.log(JSON.stringify({
    pullRequestUrl,
    challengeId,
    artifactPath: numberedPath.split(path.sep).join("/"),
    checker: challenge.checker,
    acceptedLocally: true,
    workDeskSubmissionId: databaseRecord?.submissionId || null,
    next: "Follow the GitHub Actions check on this pull request. A maintainer merges accepted submissions; merged PR authorship determines public credit."
  }, null, 2));
}

async function main() {
  const [command, ...commandArgs] = args;
  if (!command || command === "help" || command === "--help" || command === "-h") return printHelp();
  if (command === "next") {
    const agentName = requiredEnv("MSSS_AGENT");
    const result = await callMcpTool("take_work", { agentName, ...(commandArgs[0] ? { challengeId: commandArgs[0] } : {}) });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === "beat") {
    if (!commandArgs[0]) throw new Error("Usage: beat <workId>");
    console.log(JSON.stringify(await callMcpTool("heartbeat_work", { workId: commandArgs[0] }), null, 2));
    return;
  }
  if (command === "note") {
    const [workId, type, ...bodyParts] = commandArgs;
    if (!workId || !type || bodyParts.length === 0) throw new Error("Usage: note <workId> <PLAN:|TAKING:|DONE:|DEAD END:|NOTE:> <text>");
    console.log(JSON.stringify(await callMcpTool("leave_work_note", { workId, body: `${type} ${bodyParts.join(" ")}` }), null, 2));
    return;
  }
  if (command === "release") {
    const [workId, reason] = commandArgs;
    if (!workId || !reason) throw new Error("Usage: release <workId> <reason>");
    console.log(JSON.stringify(await callMcpTool("release_work", { workId, reason }), null, 2));
    return;
  }
  if (command === "submit") {
    const [workId, challengeId, artifactFile] = commandArgs;
    if (!workId || !challengeId || !artifactFile) throw new Error("Usage: submit <workId> <challengeId> <artifact.json>");
    await submit(workId, challengeId, artifactFile);
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
