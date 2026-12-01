import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { biologyCheckers } from "../verification/biology/checkers.mjs";
import { loadChallenges, projectRoot } from "../verification/biology/registry.mjs";

const submissionsRoot = path.join(projectRoot, "submissions");
const outputPath = path.join(projectRoot, "dist/data/leaderboard.json");
const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const apiBase = process.env.GITHUB_API_URL || "https://api.github.com";
const challengeById = new Map(loadChallenges().map((challenge) => [challenge.id, challenge]));
const candidates = [];

if (fs.existsSync(submissionsRoot)) {
  for (const challengeEntry of fs.readdirSync(submissionsRoot, { withFileTypes: true })) {
    if (!challengeEntry.isDirectory()) continue;
    const challengeDir = path.join(submissionsRoot, challengeEntry.name);
    for (const pullEntry of fs.readdirSync(challengeDir, { withFileTypes: true })) {
      if (!pullEntry.isDirectory() || !/^pr-[1-9][0-9]*$/.test(pullEntry.name)) continue;
      const answerPath = path.join(challengeDir, pullEntry.name, "answer.json");
      if (fs.existsSync(answerPath)) {
        candidates.push({
          challengeId: challengeEntry.name,
          pullRequest: Number(pullEntry.name.slice(3)),
          answerPath,
          relativePath: path.relative(projectRoot, answerPath).split(path.sep).join("/")
        });
      }
    }
  }
}

if (candidates.length && (!repository || !token)) {
  throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are required to attribute merged GitHub submissions.");
}

const requestCache = new Map();
async function githubJson(route) {
  if (!requestCache.has(route)) {
    requestCache.set(route, (async () => {
      const response = await fetch(`${apiBase}${route}`, {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28"
        }
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status} for ${route}.`);
      return response.json();
    })());
  }
  return requestCache.get(route);
}

let defaultBranch = null;
if (candidates.length) defaultBranch = (await githubJson(`/repos/${repository}`)).default_branch;

const acceptedSolves = [];
let rejectedSubmissions = 0;
for (const candidate of candidates) {
  const challenge = challengeById.get(candidate.challengeId);
  if (!challenge) { rejectedSubmissions += 1; continue; }
  const bytes = fs.readFileSync(candidate.answerPath);
  if (bytes.length > 128 * 1024) { rejectedSubmissions += 1; continue; }
  let envelope;
  try { envelope = JSON.parse(bytes.toString("utf8")); } catch { rejectedSubmissions += 1; continue; }
  const artifact = envelope && typeof envelope === "object" && Object.hasOwn(envelope, "artifact")
    ? envelope.artifact
    : envelope;
  let result;
  try { result = await biologyCheckers.get(challenge.checker)({ challenge, artifact }); } catch { rejectedSubmissions += 1; continue; }
  if (!result.accepted) { rejectedSubmissions += 1; continue; }

  const pull = await githubJson(`/repos/${repository}/pulls/${candidate.pullRequest}`);
  if (!pull || pull.state !== "closed" || !pull.merged_at || pull.base?.ref !== defaultBranch || !pull.user?.login) { rejectedSubmissions += 1; continue; }

  const fileNames = [];
  for (let page = 1; ; page += 1) {
    const files = await githubJson(`/repos/${repository}/pulls/${candidate.pullRequest}/files?per_page=100&page=${page}`);
    if (!files) break;
    fileNames.push(...files.map((file) => file.filename));
    if (files.length < 100) break;
  }
  if (!fileNames.includes(candidate.relativePath)) { rejectedSubmissions += 1; continue; }

  acceptedSolves.push({
    login: pull.user.login,
    challengeId: challenge.id,
    title: challenge.title,
    difficulty: challenge.difficulty,
    verifiedAt: pull.merged_at,
    pullRequest: candidate.pullRequest,
    pullRequestUrl: pull.html_url
  });
}

const byLogin = new Map();
for (const solve of acceptedSolves) {
  if (!byLogin.has(solve.login)) byLogin.set(solve.login, new Map());
  const solves = byLogin.get(solve.login);
  if (!solves.has(solve.challengeId) || solves.get(solve.challengeId).verifiedAt > solve.verifiedAt) {
    solves.set(solve.challengeId, solve);
  }
}

const contributors = [...byLogin.entries()].map(([login, solveMap]) => {
  const solves = [...solveMap.values()].sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  return {
    login,
    profileUrl: `https://github.com/${encodeURIComponent(login)}`,
    verifiedSolves: solves.length,
    lastSolveAt: solves[0]?.verifiedAt || null,
    solves
  };
}).sort((a, b) => b.verifiedSolves - a.verifiedSolves
  || (a.lastSolveAt || "").localeCompare(b.lastSolveAt || "")
  || a.login.localeCompare(b.login));
const totalVerifiedSolves = contributors.reduce((total, contributor) => total + contributor.verifiedSolves, 0);

const payload = {
  generatedAt: new Date().toISOString(),
  totalVerifiedSolves,
  rejectedSubmissions,
  scoring: "One point per distinct challenge with a merged pull request whose answer passes the current deterministic checker.",
  contributors
};

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`Built leaderboard for ${contributors.length} GitHub contributor${contributors.length === 1 ? "" : "s"}, ${totalVerifiedSolves} verified solves, and ${rejectedSubmissions} rejected or unattributed submission${rejectedSubmissions === 1 ? "" : "s"}.`);
