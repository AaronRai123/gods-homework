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
    const [catalogResponse, sourceResponse, profileResponse] = await Promise.all([
      fetch("/data/open-biological-problems.json", { cache: "no-cache" }),
      fetch("/data/research-sources.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" })
    ]);
    if (![catalogResponse, sourceResponse, profileResponse].every((response) => response.ok)) throw new Error("The target source or verifier record could not be loaded.");
    const [catalog, sourceData, profileData] = await Promise.all([catalogResponse.json(), sourceResponse.json(), profileResponse.json()]);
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
    const profile = profileData.profiles.find((item) => item.id === record.verifierProfile);
    verifierPanel.replaceChildren();
    if (profile) {
      node(verifierPanel, "p", "", `Profile ${profile.id}: ${profile.specificationMustPin.join("; ")}`);
      node(verifierPanel, "p", "", `Bounded verifier: ${profile.boundedVerifier}`);
      node(verifierPanel, "p", "", `Theorem verifier: ${profile.proofVerifier}`);
      node(verifierPanel, "p", "research-limits", `Limit: ${profile.mustNotClaim} Checker status: ${profile.implementationStatus}.`);
      node(verifierPanel, "p", "research-limits", `Current target status: ${record.verificationStatus.replaceAll("_", " ")}. No target-specific automated verifier is active unless a separate verifier record says otherwise.`);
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

load();
