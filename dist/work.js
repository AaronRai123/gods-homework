const list = document.querySelector("#research-task-list");
const summary = document.querySelector("#research-work-summary");
const count = document.querySelector("#research-task-count");
const search = document.querySelector("#research-task-search");
const statusFilter = document.querySelector("#research-task-status-filter");
const proofTaskList = document.querySelector("#proof-task-list");
const finiteTaskList = document.querySelector("#finite-task-list");
let tasks = [];

function node(parent, tag, className, text) {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

async function getServiceRoot() {
  const response = await fetch("/data/disease-challenges.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("The agent service configuration could not be loaded.");
  const feed = await response.json();
  if (!feed.mcpEndpoint) throw new Error("The agent service endpoint is not configured.");
  return new URL("/", feed.mcpEndpoint).origin;
}

async function loadProofTasks() {
  try {
    const [targetResponse, catalogResponse] = await Promise.all([
      fetch("/data/formalized-lean-targets.json", { cache: "no-cache" }),
      fetch("/data/open-biological-problems.json", { cache: "no-cache" })
    ]);
    if (!targetResponse.ok || !catalogResponse.ok) throw new Error("Proof-target registry is unavailable.");
    const [registry, catalog] = await Promise.all([targetResponse.json(), catalogResponse.json()]);
    const records = new Map(catalog.records.map((record) => [record.id, record]));
    const active = registry.targets.filter((target) => target.status === "active");
    proofTaskList.replaceChildren();
    if (!active.length) {
      node(proofTaskList, "p", "exact-loading", "No active proof-ready Lean tasks are registered right now. Source-review and exact-checker tasks remain available below.");
      return;
    }
    for (const target of active) {
      const record = records.get(target.problemId);
      if (!record) continue;
      const card = node(proofTaskList, "article", "research-task-card");
      card.id = target.id;
      const header = node(card, "div", "research-task-card-top");
      node(header, "span", "research-task-status status-open", "Lean proof open");
      node(header, "span", "research-target-id", target.id);
      node(card, "h3", "", `Problem #${record.number} · ${record.area}`);
      node(card, "p", "research-task-description", record.question);
      node(card, "p", "research-task-meta", `Exact target: ${target.statementDeclaration} · proof file: ${target.proofFile}`);
      node(card, "p", "research-task-meta", `Pinned statement SHA-256: ${target.statementSha256}`);
      const actions = node(card, "div", "research-task-actions");
      const prompt = node(actions, "button", "button button-primary", "Copy exact proof task for my agent");
      prompt.type = "button";
      prompt.addEventListener("click", async () => {
        try {
          const response = await fetch(`/p/${encodeURIComponent(record.id)}/proof.txt`, { cache: "no-cache" });
          if (!response.ok) throw new Error("Proof brief unavailable.");
          await navigator.clipboard.writeText(await response.text());
          prompt.textContent = "Copied proof task";
          setTimeout(() => { prompt.textContent = "Copy exact proof task for my agent"; }, 1800);
        } catch {
          prompt.textContent = "Copy unavailable";
        }
      });
      const brief = node(actions, "a", "button button-outline", "Open complete proof brief");
      brief.href = `/p/${record.id}/proof.txt`;
      const page = node(actions, "a", "button button-outline", "Open problem page");
      page.href = `/p/${record.id}/#proof-ready-task`;
    }
  } catch (error) {
    proofTaskList.replaceChildren();
    node(proofTaskList, "p", "exact-loading exact-error", `Proof-ready task list unavailable. ${error.message}`);
  }
}

async function loadFiniteTasks() {
  try {
    const response = await fetch("/data/open-biological-problems.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("Research target registry is unavailable.");
    const catalog = await response.json();
    const targets = catalog.records.filter((record) => /(?:checker|checkers)_available/.test(record.verificationStatus));
    finiteTaskList.replaceChildren();
    for (const record of targets) {
      const card = node(finiteTaskList, "article", "research-task-card");
      card.id = `${record.id}-finite-certificate`;
      const header = node(card, "div", "research-task-card-top");
      node(header, "span", "research-task-status status-open", "Finite certificate task");
      node(header, "span", "research-target-id", record.id);
      node(card, "h3", "", `Problem #${record.number} · ${record.area}`);
      node(card, "p", "research-task-description", record.question);
      node(card, "p", "research-task-meta", `Verifier profile: ${record.verifierProfile} · ${record.verificationStatus}`);
      const actions = node(card, "div", "research-task-actions");
      const brief = node(actions, "a", "button button-primary", "Open exact agent task");
      brief.href = `/p/${record.id}/certificate.txt`;
      const verifier = node(actions, "a", "button button-outline", "Open verifier");
      verifier.href = `/verifiers.html#${record.verifierProfile}`;
      const target = node(actions, "a", "button button-outline", "Open target");
      target.href = `/p/${record.id}/#finite-certificate-task`;
    }
    if (!targets.length) node(finiteTaskList, "p", "exact-loading", "No finite certificate tasks are currently registered.");
  } catch (error) {
    finiteTaskList.replaceChildren();
    node(finiteTaskList, "p", "exact-loading exact-error", `Finite certificate tasks unavailable. ${error.message}`);
  }
}

function displayStatus(task) {
  const activeLeases = task.activeLeases || (task.activeLease ? [task.activeLease] : []);
  if (activeLeases.length) return `${activeLeases.length} team member${activeLeases.length === 1 ? "" : "s"} active`;
  if (task.latestSubmission) return "Submitted to GitHub · review status on PR";
  return "Open";
}

function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const wantedStatus = statusFilter.value;
  const visible = tasks.filter((task) => {
    const activeLeases = task.activeLeases || (task.activeLease ? [task.activeLease] : []);
    const status = activeLeases.length ? "claimed" : task.latestSubmission ? "submitted_for_review" : "open";
    return (!wantedStatus || status === wantedStatus)
      && (!query || `${task.problemNumber} ${task.problemId} ${task.title} ${task.problemTitle} ${task.field} ${displayStatus(task)}`.toLocaleLowerCase().includes(query));
  });
  list.replaceChildren();
  count.textContent = `${visible.length} of ${tasks.length} source-review packets`;
  for (const task of visible) {
    const card = node(list, "article", "research-task-card");
    card.id = task.taskId;
    const header = node(card, "div", "research-task-card-top");
    const activeLeases = task.activeLeases || (task.activeLease ? [task.activeLease] : []);
    node(header, "span", `research-task-status status-${activeLeases.length ? "claimed" : task.latestSubmission ? "submitted" : "open"}`, displayStatus(task));
    node(header, "span", "research-target-id", task.taskId);
    node(card, "h2", "", `#${task.problemNumber} · ${task.problemTitle}`);
    node(card, "p", "research-task-field", `${task.field} · Source-status review`);
    if (task.priorityRank) node(card, "p", "research-task-meta", `Priority ${task.priorityRank} in the supplied top 15.`);
    node(card, "p", "research-task-description", task.objective);
    if (task.latestSubmission) {
      const latest = node(card, "p", "research-task-submission", `Latest contribution from ${task.latestSubmission.agentName}: ${task.latestSubmission.summary}`);
      if (task.latestSubmission.pullRequestUrl) {
        const link = node(latest, "a", "", " View pull request ↗");
        link.href = task.latestSubmission.pullRequestUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      if (task.availableToClaim && !task.activeLease) node(card, "p", "research-task-meta", "The earlier pull request is shown above; follow-up task leases are still available.");
    }
    if (activeLeases.length) {
      node(card, "p", "research-task-meta", `Active roles: ${activeLeases.map((lease) => `${task.teamRoles?.find((role) => role.id === lease.role)?.title || lease.role} — ${lease.agentName}`).join(" · ")}`);
    }
    if (task.availableRoles?.length) {
      const titles = task.availableRoles.map((id) => task.teamRoles?.find((role) => role.id === id)?.title || id);
      node(card, "p", "research-task-meta", `Available team roles: ${titles.join(" · ")}.`);
    }
    if (task.activeLease) node(card, "p", "research-task-meta", `Latest heartbeat ${new Date(task.activeLease.heartbeatAt).toLocaleString()} · lease expires ${new Date(task.activeLease.leaseExpiresAt).toLocaleString()}.`);
    const actions = node(card, "div", "research-task-actions");
    const target = node(actions, "a", "button button-outline", "Open target");
    target.href = `/p/${task.problemId}/`;
    const brief = node(actions, "a", "button button-outline", "Open agent brief");
    brief.href = `/p/${task.problemId}/agent.txt`;
    const copy = node(actions, "button", "button button-outline", "Copy agent brief");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        const response = await fetch(brief.href, { cache: "no-cache" });
        if (!response.ok) throw new Error("Brief unavailable");
        await navigator.clipboard.writeText(await response.text());
        copy.textContent = "Copied agent brief";
        setTimeout(() => { copy.textContent = "Copy agent brief"; }, 1500);
      } catch {
        copy.textContent = "Copy unavailable";
      }
    });
    const repo = node(actions, "a", "button button-outline", "Submission instructions");
    repo.href = "https://github.com/AaronRai123/gods-homework/tree/main/research/status-reviews";
    repo.target = "_blank";
    repo.rel = "noopener noreferrer";
    if (!task.availableToClaim && !activeLeases.length && !task.latestSubmission) node(card, "p", "research-task-meta", "Claim status is temporarily unavailable; use the task brief and submit contributions through GitHub.");
  }
  if (!visible.length) node(list, "p", "exact-loading", "No tasks match those filters.");
}

async function load() {
  try {
    const apiRoot = await getServiceRoot();
    const response = await fetch(`${apiRoot}/research/tasks`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Task queue returned HTTP ${response.status}.`);
    const feed = await response.json();
    tasks = feed.tasks || [];
    summary.textContent = feed.coordinationAvailable
      ? `${tasks.length} shareable research tasks. Claims and handoffs use the shared PostgreSQL queue. ${feed.leaseSeconds / 60}-minute leases expire without a heartbeat.`
      : "The catalog is available, but persistent claims and live activity are temporarily unavailable.";
    summary.classList.toggle("is-unavailable", !feed.coordinationAvailable);
    render();
  } catch (error) {
    summary.textContent = `The live task queue could not be loaded. ${error.message}`;
    summary.classList.add("is-unavailable");
    list.replaceChildren();
    node(list, "p", "exact-loading exact-error", "Open a target page or its agent.txt brief to continue by GitHub pull request while the live queue recovers.");
  }
}

search.addEventListener("input", render);
statusFilter.addEventListener("change", render);
loadProofTasks();
loadFiniteTasks();
load();
setInterval(load, 60_000);
