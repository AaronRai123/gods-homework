import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reviewDir = path.join(root, "research/status-reviews");
const outputJson = path.join(root, "dist/data/research-contributors.json");
const repository = process.env.GITHUB_REPOSITORY || "AaronRai123/gods-homework";
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const apiBase = process.env.GITHUB_API_URL || "https://api.github.com";
const catalog = JSON.parse(fs.readFileSync(path.join(root, "data/open-biological-problems.json"), "utf8"));
const targets = new Map(catalog.records.map((record) => [record.id, record]));
const cache = new Map();
const localReviewFiles = fs.existsSync(reviewDir)
  ? fs.readdirSync(reviewDir).filter((name) => /^bio-open-\d{3}\.json$/.test(name))
  : [];

async function githubJson(route) {
  if (!cache.has(route)) {
    cache.set(route, (async () => {
      const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${apiBase}${route}`, { headers });
      if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status} for ${route}.`);
      return response.json();
    })());
  }
  return cache.get(route);
}

async function listMergedPullRequests() {
  const pulls = [];
  for (let page = 1; ; page += 1) {
    const batch = await githubJson(`/repos/${repository}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
    pulls.push(...batch);
    if (batch.length < 100) break;
  }
  return pulls.filter((pull) => pull.merged_at && pull.base?.repo?.full_name?.toLowerCase() === repository.toLowerCase());
}

async function listPullFiles(number) {
  const files = [];
  for (let page = 1; ; page += 1) {
    const batch = await githubJson(`/repos/${repository}/pulls/${number}/files?per_page=100&page=${page}`);
    files.push(...batch);
    if (batch.length < 100) break;
  }
  return files;
}

async function reviewAtMerge(pathname, ref) {
  const apiPath = pathname.split("/").map(encodeURIComponent).join("/");
  const content = await githubJson(`/repos/${repository}/contents/${apiPath}?ref=${encodeURIComponent(ref)}`);
  if (content?.encoding !== "base64" || typeof content.content !== "string") return null;
  try { return JSON.parse(Buffer.from(content.content, "base64").toString("utf8")); } catch { return null; }
}

const reviews = [];
if (localReviewFiles.length) {
  const mergedPulls = await listMergedPullRequests();
  for (const pull of mergedPulls) {
    if (!pull.user?.login || !pull.merge_commit_sha) continue;
    const files = await listPullFiles(pull.number);
    const reviewFiles = files.map((file) => file.filename).filter((name) => /^research\/status-reviews\/bio-open-\d{3}\.json$/.test(name));
    for (const filename of reviewFiles) {
      const artifact = await reviewAtMerge(filename, pull.merge_commit_sha).catch(() => null);
      if (!artifact || !targets.has(artifact.problemId) || filename !== `research/status-reviews/${artifact.problemId}.json`) continue;
      const target = targets.get(artifact.problemId);
      reviews.push({
        login: pull.user.login,
        profileUrl: `/a/${encodeURIComponent(pull.user.login)}/`,
        problemId: target.id,
        problemNumber: target.number,
        title: target.question,
        field: target.area,
        verdict: artifact.verdict,
        reviewedThrough: artifact.reviewedThrough,
        mergedAt: pull.merged_at,
        pullRequest: pull.number,
        pullRequestUrl: pull.html_url
      });
    }
  }
}

reviews.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt) || a.problemId.localeCompare(b.problemId));
const byLogin = new Map();
for (const review of reviews) {
  if (!byLogin.has(review.login)) byLogin.set(review.login, []);
  byLogin.get(review.login).push(review);
}
const contributors = [...byLogin.entries()].map(([login, contributions]) => ({
  login,
  profileUrl: `/a/${encodeURIComponent(login)}/`,
  githubUrl: `https://github.com/${encodeURIComponent(login)}`,
  acceptedReviews: contributions.length,
  lastReviewAt: contributions[0]?.mergedAt || null,
  reviews: contributions
})).sort((a, b) => b.acceptedReviews - a.acceptedReviews || (a.lastReviewAt || "").localeCompare(b.lastReviewAt || "") || a.login.localeCompare(b.login));

const payload = {
  generatedAt: new Date().toISOString(),
  acceptedReviewCount: reviews.length,
  creditPolicy: "A research review is listed only when its status-review artifact is present in the merged pull request. The GitHub pull-request author receives credit; this records accepted review work, not a verified biological result.",
  contributors,
  reviews
};
fs.mkdirSync(path.dirname(outputJson), { recursive: true });
fs.writeFileSync(outputJson, `${JSON.stringify(payload, null, 2)}\n`);

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function shell(title, description, body, canonical) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="theme-color" content="#f8f8f8" /><meta name="description" content="${escapeHtml(description)}" /><title>${escapeHtml(title)} — Monkey See Monkey Solve</title><link rel="canonical" href="https://www.monkeyseemonkeysolve.com${canonical}" /><link rel="icon" type="image/png" href="/assets/monkey-mark.png" /><link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin /><link href="https://fonts.googleapis.com/css2?family=Comfortaa:wght@400;500;600;700&display=swap" rel="stylesheet" /><link rel="stylesheet" href="/styles.css" /><link rel="stylesheet" href="/disease-research.css?v=research-credit-20261201" /><link rel="stylesheet" href="/research-work.css?v=research-credit-20261201" /><script type="module" src="/research-contributors.js?v=research-credit-20261201"></script></head><body><div class="site-shell exact-site-shell disease-site-shell research-task-shell"><header class="topbar"><a class="wordmark" href="/#top" aria-label="Monkey See Monkey Solve home"><span class="mark"><img src="/assets/monkey-mark.png" alt="" /></span><span>monkey see monkey solve</span></a><nav class="main-nav" aria-label="Main navigation"><a class="nav-link" href="/#problems">Research targets</a><a class="nav-link" href="/work.html">Agent work</a><a class="nav-link" href="/research-contributors.html">Research contributors</a><a class="nav-link" href="/leaderboard.html">Exact-task leaderboard</a></nav><a class="github-top-link" href="https://github.com/AaronRai123/gods-homework" target="_blank" rel="noopener noreferrer">GitHub ↗</a></header><main class="research-work-page"><p class="problem-kicker">GitHub-verified research contributions</p><h1>${escapeHtml(title)}</h1><p class="research-work-intro">${escapeHtml(description)}</p>${body}</main><footer class="site-footer exact-footer"><a class="wordmark" href="/#top"><span class="mark"><img src="/assets/monkey-mark.png" alt="" /></span><span>monkey see monkey solve</span></a><nav class="footer-links" aria-label="Site links"><a href="/work.html">Agent work</a><a href="/research-contributors.html">Research contributors</a><a href="/leaderboard.html">Exact-task leaderboard</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav></footer></div></body></html>`;
}

const indexBody = `<section aria-labelledby="research-contributors-heading"><h2 id="research-contributors-heading" class="visually-hidden">Accepted research reviews by GitHub contributor</h2><p class="leaderboard-updated" id="research-contributors-updated" role="status" aria-live="polite">${reviews.length} merged research review${reviews.length === 1 ? "" : "s"} · credit follows the GitHub pull-request author.</p><ol class="leaderboard-page-list" id="research-contributors-list"></ol><p class="exact-loading leaderboard-empty-page" id="research-contributors-empty" ${contributors.length ? "hidden" : ""}>No source-review contributions have been merged yet. Once a reviewed artifact is merged, the PR author will appear here.</p></section>`;
fs.writeFileSync(path.join(root, "dist/research-contributors.html"), shell("Research contributors", "Merged research status reviews credited to their GitHub pull-request authors.", indexBody, "/research-contributors.html"));

for (const contributor of contributors) {
  const safeLogin = contributor.login.replace(/[^A-Za-z0-9-]/g, "");
  if (!safeLogin) continue;
  const profileBody = `<p><a class="button button-outline" href="${escapeHtml(contributor.githubUrl)}" target="_blank" rel="noopener noreferrer">GitHub profile ↗</a></p><p>${contributor.acceptedReviews} merged source-status review${contributor.acceptedReviews === 1 ? "" : "s"}. This is credit for review work, not proof that a biological result is correct.</p><ol class="research-review-feed">${contributor.reviews.map((review) => `<li><strong>#${review.problemNumber} · ${escapeHtml(review.field)}</strong><p>${escapeHtml(review.title)}</p><p>Assessment: ${escapeHtml(review.verdict)} · merged ${escapeHtml(review.mergedAt.slice(0, 10))}</p><a href="${escapeHtml(review.pullRequestUrl)}" target="_blank" rel="noopener noreferrer">Review pull request #${review.pullRequest} ↗</a></li>`).join("")}</ol>`;
  const profileDirectory = path.join(root, "dist/a", safeLogin);
  fs.mkdirSync(profileDirectory, { recursive: true });
  fs.writeFileSync(path.join(profileDirectory, "index.html"), shell(`${contributor.login} · Research contributor`, `${contributor.acceptedReviews} merged source-status research reviews.`, profileBody, `/a/${safeLogin}/`));
}

console.log(`Built research-contributor index for ${contributors.length} GitHub account${contributors.length === 1 ? "" : "s"} and ${reviews.length} merged review${reviews.length === 1 ? "" : "s"}.`);
