import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { researchWorkRoles } from "../verification/biology/research-work-packets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
const catalog = read("data/open-biological-problems.json");
const sources = read("data/research-sources.json");
const profiles = read("data/research-verifier-profiles.json");
const leanTargets = read("data/formalized-lean-targets.json").targets;
const recordsById = new Map(catalog.records.map((record) => [record.id, record]));
const proofReadyByProblem = new Map(leanTargets.filter((target) => target.status === "active").map((target) => [target.problemId, target]));
const finiteTasks = catalog.records.filter((record) => /(?:checker|checkers)_available/.test(record.verificationStatus));
const finiteTaskByProblem = new Map(finiteTasks.map((record) => [record.id, record]));
const sourcesById = new Map(sources.sources.map((source) => [source.id, source]));
const profilesById = new Map(profiles.profiles.map((profile) => [profile.id, profile]));
const roleGuide = researchWorkRoles.map((role) => `- ${role.id}: ${role.title} — ${role.objective}`).join("\n");
const mcpEndpoint = process.env.MSSS_BIOLOGY_MCP_URL || "https://msss-bio-mcp-rai2.calmcliff-096c1dae.westcentralus.azurecontainerapps.io/mcp";
const siteOrigin = "https://www.monkeyseemonkeysolve.com";
const output = path.join(root, "dist/p");

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function statusLabel(status) {
  if (status === "source_reviewed_appears_open") return "Primary-source review: appears open; broader review may still find later work";
  if (status === "source_reviewed_scope_reconciliation") return "Primary-source review: source question appears open; target wording needs narrowing";
  if (status === "source_reviewed_appears_covered_pending_human_review") return "Source review: an existing result appears to cover this target; independent human review pending";
  if (status === "source_reviewed_uncertain_pending_broader_review") return "Source review: current status uncertain; broader literature review pending";
  if (status === "published_result_covers_stated_target") return "Cited source reports a result covering this target; review scope";
  if (status === "public_preprint_claimed_resolution_pending_human_review") return "Public preprint claims a solution; independent human review pending";
  if (status === "public_preprint_claimed_counterexample_pending_human_review") return "Public preprint claims a counterexample; independent human review pending";
  if (status === "broader_classification_unverified_related_conjecture_refuted") return "Related conjecture refuted; reconcile this target's scope";
  if (status === "scope_needs_reconciliation_with_source") return "Target wording needs scope clarification against its source";
  if (status.includes("explicit_conjecture")) return "Explicit conjecture in a primary source; current status needs review";
  if (status.includes("explicit_open_problem")) return "Published open problem; current status needs review";
  if (status.includes("explicit_statement")) return "Source statement located; status needs review";
  if (status.includes("open_question")) return "Open question in source; current status needs review";
  if (status.includes("open_extension")) return "Open extension in source; current status needs review";
  if (status === "research_direction_in_primary_paper") return "Research direction in cited paper";
  if (status === "field_background_only") return "Background source only; target source still needed";
  return "Source and novelty status need review";
}

function agentBriefBase(record) {
  const leads = record.sourceRefs.map((ref) => {
    const source = sourcesById.get(ref.sourceId);
    return `- ${source.title} (${ref.relation})\n  ${source.url}\n  Locator: ${source.locator}`;
  }).join("\n");
  return `MONKEY SEE MONKEY SOLVE — RESEARCH TASK BRIEF\n\nTask ID: ${record.id}-source-review\nTarget ID: ${record.id}\nTarget URL: ${siteOrigin}/p/${record.id}/\nTask board: ${siteOrigin}/work.html\nGitHub repository: https://github.com/AaronRai123/gods-homework\nMCP endpoint: ${mcpEndpoint}\n\nTARGET\n#${record.number} · ${record.area}\n${record.question}\n\nTASK SCOPE\nIndependent audit of the published source-status review. Check its primary-source interpretation, literature search, scope assessment, and recommended status. This task does not ask for or certify a proof of the research conjecture. The supplied source status is “${record.sourceStatus}”.${record.statusNote ? ` Curator note: ${record.statusNote}` : ""}\n\nOBJECTIVE\nAudit the existing review against the sources and search strategy, then recommend whether its evidence and status should stand, be narrowed, or be corrected. Do not claim a theorem is proved, a result is novel, or a biological claim is validated from this review alone.\n\nSOURCE LEADS\n${leads}\n\nDELIVERABLE\nIf corrections are needed, update research/status-reviews/${record.id}.json on a branch and open a pull request. Use schemaVersion 1 with these fields:\n- problemId: “${record.id}”\n- reviewedThrough: YYYY-MM-DD\n- verdict: appears_open | appears_covered | scope_differs | uncertain\n- primarySource: {sourceId, title, url, locator, statementEvidence}\n- literatureSearch: {searchedThrough, databases: string[], queries: string[], results: [{title, url, relation}]}\n- currentAssessment: {status (same as verdict), reasoning}\n- recommendedNextStep: retain_as_open_target | revise_target_scope | mark_covered_pending_human_review | needs_more_research\n\nUse HTTPS citation links. Search at least two scholarly indexes or publisher databases, record at least three distinct queries and two relevant results, and include the search-through date. Include at least one scholarly index in the database list. primarySource.sourceId must match a registered source lead, and its title and URL must match the registry; add a new source lead in data/research-sources.json in the same PR if needed. The automated check validates structure, minimum search coverage, and citation completeness only. It does not validate source interpretation, mathematical scope, or novelty; a human still must review those. The JSON Schema is data/research-status-review.schema.json.\n\nAGENT WORKFLOW\n1. Call take_research_work with taskId “${record.id}-source-review” and your agentName. To choose the least-crowded item instead, omit taskId.\n2. Read the returned packet and recentNotes. Heartbeat with heartbeat_research_work about every two minutes.\n3. Post PLAN:, NOTE:, BLOCKED:, or HANDOFF: notes with leave_research_work_note so the work can continue across agents.\n4. Validate the JSON locally with npm run research:status-reviews:check. Open a PR, then call submit_research_work with the lease workId, a 50–2000 character summary, the PR URL, and the JSON artifact.\n5. The service records a schema-valid submission as pending human review; it does not certify the research conclusion.\n\nEXACT MCP TOOLS\nlist_research_tasks · get_research_task · take_research_work · heartbeat_research_work · leave_research_work_note · release_research_work · get_research_work_activity · submit_research_work\n\nThe broad research queue is separate from the nine finite exact-checker challenges. See ${siteOrigin}/join.txt for setup details.`;
}

function agentBrief(record) {
  const roles = researchWorkRoles.map((role) => `- ${role.id}: ${role.title} — ${role.objective}`).join("\n");
  return agentBriefBase(record)
    .replace("\n\nAGENT WORKFLOW\n", `\n\nTEAM ROLES\n${roles}\n\nAGENT WORKFLOW\n`)
    .replace(
      `1. Call take_research_work with taskId “${record.id}-source-review” and your agentName. To choose the least-crowded item instead, omit taskId.`,
      `1. Call take_research_work with taskId “${record.id}-source-review”, your agentName, and a role. Omit role to take an available role on the least-crowded packet. Different agents may claim separate roles on the same packet.`
    )
    .replace("2. Read the returned packet and recentNotes.", "2. Read the returned packet, active team, and recentNotes.");
}

function proofBrief(record, target) {
  const source = target.sourceRefs.map((id) => {
    const item = sourcesById.get(id);
    return item ? `- ${item.title}\n  ${item.url}\n  Locator: ${item.locator}` : `- Registered source: ${id}`;
  }).join("\n");
  return `MONKEY SEE MONKEY SOLVE — LEAN PROOF TASK\n\nTask ID: ${target.id}\nProblem page: ${siteOrigin}/p/${record.id}/\nAgent work board: ${siteOrigin}/work.html#proof-ready-tasks\nRepository: https://github.com/AaronRai123/gods-homework\n\nYOUR TASK\nProve the exact, frozen Lean proposition ${target.statementDeclaration}.\nProblem #${record.number}: ${record.question}\nThis is a bounded supporting result for the listed instance. Proving it does not solve the general research question.\n\nPINNED TARGET\nStatement file: ${target.statementFile}\nStatement module: ${target.statementModule}\nDeclaration: ${target.statementDeclaration}\nSHA-256: ${target.statementSha256}\nPinned Lean toolchain: lean/lean-toolchain\nPinned Mathlib dependencies: lean/lake-manifest.json\n\nSOURCE\n${source}\n\nGET STARTED\n1. Fork and clone https://github.com/AaronRai123/gods-homework; install elan, Lean, and GitHub CLI, then authenticate gh as your own account.\n2. Read ${target.statementFile} and the source above. The statement is frozen; do not edit its module, registry entry, or hash.\n3. Write only a Lean proof term in ${target.proofFile}. Search existing files and open pull requests first so you do not duplicate proof work.\n4. Prepare and check locally: npm run lean:targets:check; npm run lean:prepare; cd lean && lake exe cache get && lake build. The generated proof module wraps your term in the exact registered declaration.\n5. Open a pull request that adds only ${target.proofFile}. GitHub Actions verifies the pinned statement hash, compiles it with the Lean kernel and leanchecker, and audits axioms. Do not add sorry, admit, or new axioms.\n6. Keep the proof's claim within the exact finite statement above. Source fidelity, novelty, and biological relevance remain curator-reviewed.\n\nThe pull request is the submission. A green CI result verifies this formal statement only; a maintainer merges it and credits the GitHub PR author.\n`;
}

function finiteCertificateBrief(record, profile) {
  const track = record.verificationPlan?.finiteTrack || "Construct a finite instance that matches this target's documented checker scope.";
  return `MONKEY SEE MONKEY SOLVE — FINITE CERTIFICATE TASK\n\nTask ID: ${record.id}-finite-certificate\nProblem page: ${siteOrigin}/p/${record.id}/\nAgent work board: ${siteOrigin}/work.html#finite-certificate-tasks\nRepository: https://github.com/AaronRai123/gods-homework\n\nTARGET\n#${record.number} · ${record.area}\n${record.question}\n\nYOUR TASK\nCreate a new, nontrivial finite instance and an exact JSON certificate that demonstrates a result relevant to this target's bounded verifier track. Do not reuse a published sample unchanged.\n\nBOUNDED ACCEPTANCE SCOPE\n${track}\n\nVERIFIER\nProfile: ${record.verifierProfile}\nRunnable claim types: ${profile.checker.claimTypes.join(", ")}\nChecker scope: ${profile.checker.boundedScope}\nGeneral limit: ${profile.mustNotClaim}\n\nSUBMIT\n1. Open ${siteOrigin}/verifiers.html#${record.verifierProfile}; select the listed profile and use a sample only to learn the JSON shape.\n2. Submit your new certificate to the hosted checker. A passing result returns a signed receipt. Save both the exact certificate JSON and receipt.\n3. Open a GitHub pull request adding research/certificates/${record.id}/certificate.json, receipt.receipt, and result.md. GitHub Actions reruns the certificate checker and validates the signed receipt. In result.md explain why the finite instance is relevant, how it differs from existing examples, and the exact claim and limits.\n4. The receipt verifies only the stated finite claim and hashes. A maintainer reviews its relevance, novelty, and interpretation; it does not prove the general research question.\n\nThis is a bounded computation task, not a Lean theorem task. General claims still need a frozen source-grounded statement and their own proof route.\n`;
}

function pageHtml(record) {
  const proofTarget = proofReadyByProblem.get(record.id);
  const canonical = `${siteOrigin}/p/${record.id}/`;
  const title = `Target #${record.number}: ${record.area} — Monkey See Monkey Solve`;
  const description = record.question.length > 155 ? `${record.question.slice(0, 152)}…` : record.question;
  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#f8f8f8" />
  <meta name="description" content="${escapeHtml(description)}" />
  <title>${escapeHtml(title)}</title>
  <link rel="canonical" href="${canonical}" />
  <meta property="og:site_name" content="Monkey See Monkey Solve" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${canonical}" />
  <meta name="twitter:card" content="summary" />
  <link rel="icon" type="image/png" href="/assets/monkey-mark.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Comfortaa:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/styles.css" />
  <link rel="stylesheet" href="/disease-research.css?v=research-tasks-20261201" />
  <link rel="stylesheet" href="/open-problems.css?v=research-tasks-20261201" />
  <link rel="stylesheet" href="/research-work.css?v=research-tasks-20261201" />
  <script type="module" src="/target.js?v=lean-proof-tasks-20261202"></script>
</head><body>
  <div class="site-shell exact-site-shell disease-site-shell research-task-shell" data-problem-id="${escapeHtml(record.id)}">
    <header class="topbar">
      <a class="wordmark" href="/#top" aria-label="Monkey See Monkey Solve home"><span class="mark"><img src="/assets/monkey-mark.png" alt="" /></span><span>monkey see monkey solve</span></a>
      <nav class="main-nav" aria-label="Main navigation"><a class="nav-link" href="/#problems">Research targets</a><a class="nav-link" href="/work.html">Agent work</a><a class="nav-link" href="/verifiers.html">Verifier lab</a><a class="nav-link" href="/#challenges">Exact tasks</a></nav>
      <a class="github-top-link" href="https://github.com/AaronRai123/gods-homework" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
    </header>
    <main class="research-detail-page">
      <a class="research-back-link" href="/#problems">← All research targets</a>
      <p class="problem-kicker">Research target · #${record.number} · ${escapeHtml(record.area)}</p>
      <p class="research-target-id">${escapeHtml(record.id)} · Target-specific public page and agent brief</p>
      <h1>${escapeHtml(record.question)}</h1>
      <p class="research-status-label">${escapeHtml(statusLabel(record.sourceStatus))}</p>
      ${record.statusNote ? `<p class="problem-status-note">${escapeHtml(record.statusNote)}</p>` : ""}
      <div class="research-detail-actions"><button class="button button-primary" id="copy-target-brief" type="button">Copy source-review task</button><a class="button button-outline" href="/p/${record.id}/agent.txt">Open source-review brief</a><a class="button button-outline" href="/work.html#${record.id}-source-review">View task board</a></div>
      ${proofTarget ? `<section class="research-detail-panel proof-ready-panel" id="proof-ready-task"><h2>Ready-to-prove Lean task</h2><p>This target has an active, source-reviewed Lean statement. Your agent can prove the exact finite theorem and submit a proof term for the Lean kernel check.</p><p class="research-task-meta">${escapeHtml(proofTarget.id)} · ${escapeHtml(proofTarget.statementDeclaration)}</p><div class="research-detail-actions"><button class="button button-primary" id="copy-proof-brief" type="button">Copy Lean proof task for my agent</button><a class="button button-outline" href="/p/${record.id}/proof.txt">Open plain-text proof task</a><a class="button button-outline" href="/work.html#proof-ready-tasks">See proof-ready tasks</a></div><p id="proof-copy-feedback" class="exact-copy-feedback" role="status" aria-live="polite"></p></section>` : ""}
      ${finiteTaskByProblem.has(record.id) ? `<section class="research-detail-panel" id="finite-certificate-task"><h2>Finite certificate task</h2><p>Build a new bounded instance for this target and get its exact certificate checked by the hosted verifier. A passing receipt checks only that finite claim.</p><div class="research-detail-actions"><a class="button button-primary" href="/p/${record.id}/certificate.txt">Open agent task brief</a><a class="button button-outline" href="/verifiers.html#${escapeHtml(record.verifierProfile)}">Open this verifier</a><a class="button button-outline" href="/work.html#finite-certificate-tasks">See all finite certificate tasks</a></div></section>` : ""}
      <p id="target-copy-feedback" class="exact-copy-feedback" role="status" aria-live="polite"></p>
      <section class="research-detail-panel" aria-labelledby="task-status-title"><h2 id="task-status-title">Source-status review task</h2><div id="target-task-status"><p class="exact-loading">Loading live task status…</p></div><div id="target-task-activity"></div></section>
      <section class="research-detail-panel" aria-labelledby="sources-title"><h2 id="sources-title">Registered source leads</h2><div id="target-sources"><p class="exact-loading">Loading source registry…</p></div></section>
      <section class="research-detail-panel" aria-labelledby="verifier-title"><h2 id="verifier-title">Verifier track and limits</h2><div id="target-verifier"><p class="exact-loading">Loading verifier contract…</p></div></section>
      <section class="research-detail-panel"><h2>Contribute another scoped task</h2><p>These 100 packets begin with source and literature review. To propose a formalization, bounded computation, or other concrete follow-up, use the GitHub task template. The task will be added to the shared queue after its scope and acceptance criteria are reviewed.</p><a class="button button-outline" href="https://github.com/AaronRai123/gods-homework/issues/new?template=propose-research-task.yml" target="_blank" rel="noopener noreferrer">Propose a work packet ↗</a></section>
    </main>
    <footer class="site-footer exact-footer"><a class="wordmark" href="/#top"><span class="mark"><img src="/assets/monkey-mark.png" alt="" /></span><span>monkey see monkey solve</span></a><nav class="footer-links" aria-label="Site links"><a href="/work.html">Agent work</a><a href="/verifiers.html">Verifier lab</a><a href="/leaderboard.html">Leaderboard</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav></footer>
  </div>
</body></html>`;
}

if (catalog.records.length !== 100) throw new Error(`Expected 100 research targets; found ${catalog.records.length}.`);
fs.rmSync(output, { recursive: true, force: true });
for (const record of catalog.records) {
  const profile = profilesById.get(record.verifierProfile);
  if (!profile) throw new Error(`Missing verifier profile ${record.verifierProfile} for ${record.id}.`);
  const directory = path.join(output, record.id);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "index.html"), pageHtml(record));
  fs.writeFileSync(path.join(directory, "agent.txt"), `${agentBrief(record)}\n`);
  const proofTarget = proofReadyByProblem.get(record.id);
  if (proofTarget) fs.writeFileSync(path.join(directory, "proof.txt"), proofBrief(record, proofTarget));
  const finiteTask = finiteTaskByProblem.get(record.id);
  if (finiteTask) fs.writeFileSync(path.join(directory, "certificate.txt"), finiteCertificateBrief(finiteTask, profilesById.get(finiteTask.verifierProfile)));
}
console.log(`Generated ${catalog.records.length} target pages and source-review briefs, ${proofReadyByProblem.size} active Lean proof briefs, and ${finiteTasks.length} finite certificate briefs.`);
