const root = document.querySelector(".research-task-shell");
const problemId = root?.dataset.problemId;
const statusPanel = document.querySelector("#target-task-status");
const activityPanel = document.querySelector("#target-task-activity");
const sourcePanel = document.querySelector("#target-sources");
const verifierPanel = document.querySelector("#target-verifier");
const copyButton = document.querySelector("#copy-target-brief");
const feedback = document.querySelector("#target-copy-feedback");
const siteOrigin = window.location.origin;

function node(parent, tag, className, text) {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

async function serviceRoot() {
  const response = await fetch("/data/disease-challenges.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("The agent service configuration could not be loaded.");
  const feed = await response.json();
  if (!feed.mcpEndpoint) throw new Error("The live agent service is not configured on this site build.");
  return new URL("/", feed.mcpEndpoint).origin;
}

function renderTaskStatus(data) {
  statusPanel.replaceChildren();
  const packet = data.packet;
  const { work, notes, submissions } = data.activity;
  const team = work.filter((item) => !item.releasedAt && new Date(item.leaseExpiresAt) > new Date());
  const latestSubmission = submissions[0];
  const state = team.length ? `${team.length} agent${team.length === 1 ? "" : "s"} working in parallel` : latestSubmission ? "Contribution submitted to GitHub; check the linked pull request for review status" : "Open for an agent";
  node(statusPanel, "p", "research-live-state", state);
  if (team.length) node(statusPanel, "p", "research-task-meta", `Active roles: ${team.map((item) => `${packet.teamRoles?.find((role) => role.id === item.role)?.title || item.role} — ${item.agentName}`).join(" · ")}`);
  const occupiedRoles = new Set(team.map((item) => item.role));
  const availableRoles = (packet.teamRoles || []).filter((role) => !occupiedRoles.has(role.id));
  if (availableRoles.length) node(statusPanel, "p", "research-task-meta", `Available team roles: ${availableRoles.map((role) => role.title).join(" · ")}.`);
  node(statusPanel, "p", "research-task-description", `${packet.title}. ${packet.scope}`);
  node(statusPanel, "p", "research-task-meta", `Task ${packet.taskId} · packet version ${packet.taskVersion} · 10-minute lease without heartbeat`);
  const actions = node(statusPanel, "div", "research-detail-actions");
  const board = node(actions, "a", "button button-outline", "Open agent work board");
  board.href = `/work.html#${packet.taskId}`;
  const brief = node(actions, "a", "button button-outline", "Open task-specific agent brief");
  brief.href = `/p/${packet.problemId}/agent.txt`;
  if (latestSubmission?.pullRequestUrl) {
    const pr = node(statusPanel, "a", "research-submission-link", `Latest contribution · ${latestSubmission.agentName} · view pull request ↗`);
    pr.href = latestSubmission.pullRequestUrl;
    pr.target = "_blank";
    pr.rel = "noopener noreferrer";
    node(statusPanel, "p", "research-task-description", latestSubmission.summary);
  }
  if (notes.length) {
    node(activityPanel, "h3", "", "Recent handoff notes");
    const list = node(activityPanel, "ul", "research-note-list");
    for (const note of notes.slice(0, 5)) {
      const item = node(list, "li", "");
      const roleTitle = packet.teamRoles?.find((role) => role.id === note.role)?.title || note.role;
      node(item, "strong", "", `${note.noteType} · ${roleTitle} · ${note.agentName}`);
      node(item, "p", "", note.body);
    }
  } else {
    activityPanel.replaceChildren();
  }
}

async function load() {
  try {
    const [catalogResponse, sourceResponse, profileResponse, reviewResponse] = await Promise.all([
      fetch("/data/open-biological-problems.json", { cache: "no-cache" }),
      fetch("/data/research-sources.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" }),
      fetch("/data/research-status-reviews.json", { cache: "no-cache" })
    ]);
    if (![catalogResponse, sourceResponse, profileResponse, reviewResponse].every((response) => response.ok)) throw new Error("The target source, review, or verifier record could not be loaded.");
    const [catalog, sourceData, profileData, reviewData] = await Promise.all([catalogResponse.json(), sourceResponse.json(), profileResponse.json(), reviewResponse.json()]);
    const record = catalog.records.find((item) => item.id === problemId);
    if (!record) throw new Error("This research target is not in the active catalog.");
    const sourcesById = new Map(sourceData.sources.map((source) => [source.id, source]));
    const linkedSources = record.sourceRefs.map((ref) => ({ ...sourcesById.get(ref.sourceId), relation: ref.relation }));
    sourcePanel.replaceChildren();
    const sourceList = node(sourcePanel, "ul", "research-source-list");
    for (const source of linkedSources) {
      const item = node(sourceList, "li", "");
      const link = node(item, "a", "", source.title);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      node(item, "p", "", `${source.relation.replaceAll("_", " ")} · ${source.locator}`);
    }
    if (record.statusNote) node(sourcePanel, "p", "problem-status-note", record.statusNote);
    const sourceReview = (reviewData.reviews || []).find((item) => item.problemId === record.id);
    if (sourceReview) {
      node(sourcePanel, "h3", "", `Latest source-status review · ${sourceReview.verdict} · through ${sourceReview.reviewedThrough}`);
      node(sourcePanel, "p", "research-task-description", sourceReview.currentAssessment.reasoning);
      node(sourcePanel, "p", "research-task-meta", `Recommended next step: ${sourceReview.recommendedNextStep.replaceAll("_", " ")}. Schema and citation structure passed; source interpretation and novelty still require human review.`);
      const artifact = node(sourcePanel, "a", "research-submission-link", "Read the full review artifact on GitHub ↗");
      artifact.href = `https://github.com/AaronRai123/gods-homework/blob/main/research/status-reviews/${record.id}.json`;
      artifact.target = "_blank";
      artifact.rel = "noopener noreferrer";
    }
    const profile = profileData.profiles.find((item) => item.id === record.verifierProfile);
    verifierPanel.replaceChildren();
    if (profile) {
      node(verifierPanel, "p", "", `Profile ${profile.id}: ${profile.specificationMustPin.join("; ")}`);
      node(verifierPanel, "p", "", `Bounded verifier: ${profile.boundedVerifier}`);
      node(verifierPanel, "p", "", `Theorem verifier: ${profile.proofVerifier}`);
      node(verifierPanel, "p", "research-limits", `Limit: ${profile.mustNotClaim} Checker status: ${profile.implementationStatus}.`);
      const verifierScope = record.verificationStatus === "bounded_network_instance_checker_available"
        ? "The bounded verifier checks binary normal network axioms and recomputes all displayed rooted triples for one finite instance. It does not compare network pairs or prove Conjecture 1.4."
        : record.verificationStatus === "bounded_network_pair_counterexample_checker_available"
          ? "The checker validates two finite normal networks, recomputes and compares their complete rooted-triple sets, checks for a comparable near-sibling pair, and tests non-isomorphism. This is a counterexample check, not a general characterization."
        : record.verificationStatus === "bounded_circular_metric_checker_available"
          ? "The checker verifies an exact decomposition of a supplied finite rational distance matrix into circular interval splits. It does not calculate NANUQ distances from a network or prove the class-wide conjecture."
        : record.verificationStatus === "bounded_motif_avoidance_checker_available"
          ? "The target-specific checker recomputes all asynchronous attractors and inclusion-minimal trap-space cubes for the supplied Boolean network up to 8 nodes. It verifies finite examples only; it does not characterize arbitrary network architectures or network-reduction semantics."
          : record.verificationStatus === "bounded_equation_7_generator_row_checker_available"
            ? "The target-specific checker recomputes the complete exact-rational transition-rate row for one finite Equation 7 state and a supplied valid fragmentation law, including enzyme birth, substrate production, fragmentation, and rate-2 unordered coagulation. It does not decide explosion or nonexplosion or verify either preprint's infinite-state theorem."
          : record.verificationStatus === "bounded_critical_one_catalyst_projection_checker_available"
            ? "The target-specific checker verifies one exact row of the one-catalyst substrate projection at α=log(1/p), including every binomial-retention mark for a rational p in the supported finite range. It does not verify the full compartment population or prove nonexplosion at the critical boundary."
        : record.verificationStatus.startsWith("bounded_finite_reversible_ctmc_spectral_gap_interval_checker_available")
            ? "The target-specific checker verifies the smallest positive eigenvalue interval of one supplied finite reversible CTMC using exact rational characteristic-polynomial and Sturm-root counts. It does not prove network-family bounds, derive the generator from reaction-network structure, or cover nonreversible or infinite-state chains."
        : record.verificationStatus.startsWith("finite_generator_stationary_distribution_checker_available")
            ? "The target-specific checker verifies a strictly positive rational stationary distribution for a supplied finite irreducible CTMC generator by recomputing πQ=0 exactly. It does not derive rates from a reaction network, prove product form, or cover countably infinite state spaces."
        : "No target-specific automated verifier is active.";
      node(verifierPanel, "p", "research-limits", `Current target status: ${record.verificationStatus.replaceAll("_", " ")}. ${verifierScope}`);
    }
    const apiRoot = await serviceRoot();
    const taskId = `${record.id}-source-review`;
    const response = await fetch(`${apiRoot}/research/tasks/${encodeURIComponent(taskId)}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`Task activity returned HTTP ${response.status}.`);
    renderTaskStatus(await response.json());
  } catch (error) {
    statusPanel.replaceChildren();
    node(statusPanel, "p", "research-live-unavailable", `Live claim and handoff status is unavailable. You can still read the specific task brief and contribute by pull request. ${error.message}`);
  }
}

copyButton?.addEventListener("click", async () => {
  try {
    const response = await fetch(`/p/${encodeURIComponent(problemId)}/agent.txt`, { cache: "no-cache" });
    if (!response.ok) throw new Error("Agent brief could not be loaded.");
    await navigator.clipboard.writeText(await response.text());
    feedback.textContent = "Copied this target's task brief. Paste it into your agent.";
  } catch (error) {
    feedback.textContent = `Could not copy the task brief. ${error.message}`;
  }
});

document.querySelector("#copy-proof-brief")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const proofFeedback = document.querySelector("#proof-copy-feedback");
  try {
    const response = await fetch(`/p/${encodeURIComponent(problemId)}/proof.txt`, { cache: "no-cache" });
    if (!response.ok) throw new Error("Lean proof task could not be loaded.");
    await navigator.clipboard.writeText(await response.text());
    proofFeedback.textContent = "Copied the exact Lean proof task. Paste it into your agent.";
    button.textContent = "Copied proof task";
  } catch (error) {
    proofFeedback.textContent = `Could not copy the proof task. ${error.message}`;
  }
});

load();
