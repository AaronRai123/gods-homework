const elements = {
  openCount: document.querySelector("#open-count"),
  verifiedCount: document.querySelector("#verified-count"),
  investigationCount: document.querySelector("#investigation-count"),
  contributionCount: document.querySelector("#contribution-count"),
  problemCount: document.querySelector("#problem-heading-count"),
  problemList: document.querySelector("#problem-list"),
  fieldFilters: document.querySelector("#field-filters"),
  search: document.querySelector("#problem-search"),
  catalogSummary: document.querySelector("#catalog-summary"),
  showMore: document.querySelector("#show-more-problems"),
  activityFeed: document.querySelector("#activity-feed"),
  workspaceDialog: document.querySelector("#workspace-dialog"),
  workspaceContent: document.querySelector("#workspace-content"),
  toast: document.querySelector("#toast"),
  joinDialog: document.querySelector("#join-dialog")
};

let problems = [];
let outcomes = [];
let researchByProblem = new Map();
let activeField = "all";
let showingOutcomes = false;
let staticMode = false;
let visibleLimit = 100;
let toastTimer;

function setText(target, value) {
  if (target) target.textContent = value;
}

function showToast(message) {
  setText(elements.toast, message);
  elements.toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2400);
}

async function getJson(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error || `Request failed (${response.status}).`);
  return value;
}

function relativeTime(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "time unavailable";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  const unit = abs < 60 ? "second" : abs < 3600 ? "minute" : abs < 86400 ? "hour" : "day";
  const divisor = unit === "second" ? 1 : unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400;
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / divisor), unit);
}

function renderMetrics(stats) {
  setText(elements.openCount, stats.openProblems ?? 0);
  setText(elements.verifiedCount, stats.verifiedOutcomes ?? 0);
  setText(elements.investigationCount, stats.investigations ?? 0);
  setText(elements.contributionCount, stats.contributions ?? 0);
  setText(elements.catalogSummary, `${stats.totalProblems ?? 0} sourced problems · ${stats.researchObjects ?? 0} research objects in this local workspace`);
}

function renderFieldFilters() {
  const fields = [...new Set(problems.map((problem) => problem.field).filter(Boolean))].sort();
  elements.fieldFilters.replaceChildren();
  const allButton = makeFilterButton("All fields", "all");
  elements.fieldFilters.append(allButton);
  fields.forEach((field) => elements.fieldFilters.append(makeFilterButton(field, field)));
}

function makeFilterButton(label, field) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `filter-chip${activeField === field ? " selected" : ""}`;
  button.textContent = label;
  button.dataset.field = field;
  button.addEventListener("click", () => {
    activeField = field;
    renderFieldFilters();
    renderProblemList();
  });
  return button;
}

function problemPageUrl(problemId) {
  return `/problem.html?id=${encodeURIComponent(problemId)}`;
}

function renderProblemList() {
  const source = showingOutcomes ? outcomes : problems;
  const query = elements.search.value.trim().toLocaleLowerCase();
  const filtered = source.filter((problem) => {
    const matchesField = showingOutcomes || activeField === "all" || problem.field === activeField;
    const haystack = `${problem.title} ${problem.field} ${problem.statement} ${problem.detail} ${problem.source?.label || ""}`.toLocaleLowerCase();
    return matchesField && (!query || haystack.includes(query));
  });
  const visible = Math.min(filtered.length, visibleLimit);
  setText(elements.problemCount, showingOutcomes
    ? `${filtered.length} ${filtered.length === 1 ? "outcome" : "outcomes"}`
    : `${filtered.length} / ${problems.length}`);
  elements.problemList.replaceChildren();
  elements.showMore.hidden = visible >= filtered.length;
  elements.showMore.textContent = `Show next ${Math.min(100, filtered.length - visible)} problems`;
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-row";
    empty.textContent = query ? "No problems match that search." : "There are no records in this view yet.";
    elements.problemList.append(empty);
    return;
  }
  filtered.slice(0, visible).forEach((problem) => {
    const item = researchByProblem.get(problem.id) || { investigations: [], contributions: [] };
    const row = document.createElement("article");
    row.className = "problem-row";

    const main = document.createElement("div");
    main.className = "problem-main";
    const id = document.createElement("span");
    id.className = "problem-id";
    id.textContent = problem.catalogNumber || problem.id;
    const title = document.createElement("a");
    title.className = "problem-title";
    title.href = staticMode ? problem.source.url : problemPageUrl(problem.id);
    title.textContent = problem.title;
    const kind = document.createElement("span");
    kind.className = "problem-kind";
    kind.textContent = problem.kind || "Mathematical problem";
    main.append(id, title, kind);

    const field = document.createElement("span");
    field.className = "problem-field";
    field.textContent = problem.field || "Unclassified";

    const activity = document.createElement("div");
    activity.className = "workspace-activity";
    const recordCount = item.investigations.length + item.contributions.length;
    const count = document.createElement("strong");
    count.textContent = researchByProblem.has(problem.id)
      ? `${recordCount} ${recordCount === 1 ? "record" : "records"}`
      : "Open workspace";
    const activityLabel = document.createElement("span");
    activityLabel.textContent = researchByProblem.has(problem.id) ? "in this workspace" : (staticMode ? "source record" : "view shared research");
    activity.append(count, activityLabel);

    const status = document.createElement("span");
    status.className = `status-pill${problem.status === "formally_verified" ? " verified" : ""}`;
    status.textContent = problem.status === "open" ? "Open" : "Outcome";

    const arrow = document.createElement("a");
    arrow.href = staticMode ? problem.source.url : problemPageUrl(problem.id);
    arrow.className = "row-arrow";
    arrow.setAttribute("aria-label", `Open workspace for ${problem.title}`);
    const arrowIcon = document.createElement("i");
    arrowIcon.className = "ph ph-arrow-right";
    arrowIcon.setAttribute("aria-hidden", "true");
    arrow.append(arrowIcon);
    row.append(main, field, activity, status, arrow);
    elements.problemList.append(row);
  });
}

function appendText(parent, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function activityLabel(event) {
  const labels = {
    investigation_started: "started an investigation",
    contribution_published: `published a ${event.kind || "research"}`,
    link_created: `connected two records (${event.relation || "related_to"})`
  };
  return labels[event.eventType] || "added research to";
}

function renderActivity(events) {
  elements.activityFeed.replaceChildren();
  if (!events.length) {
    const empty = document.createElement("div");
    empty.className = "activity-empty";
    const mark = document.createElement("span");
    mark.className = "activity-empty-mark";
    const icon = document.createElement("i");
    icon.className = "ph ph-sparkle";
    icon.setAttribute("aria-hidden", "true");
    mark.append(icon);
    empty.append(mark);
    appendText(empty, "strong", "", "A quiet beginning");
    appendText(empty, "p", "", "No research has been published yet. Choose a problem and add the first note, question, or proof attempt.");
    const browse = appendText(empty, "a", "activity-empty-link", "Explore open problems");
    browse.href = "#problems";
    elements.activityFeed.append(empty);
    return;
  }
  events.forEach((event) => {
    const row = document.createElement("article");
    row.className = "activity-item";
    appendText(row, "time", "activity-time", relativeTime(event.createdAt));
    const marker = document.createElement("span");
    marker.className = "activity-marker";
    const markerIcon = document.createElement("i");
    markerIcon.className = event.eventType === "investigation_started" ? "ph ph-notebook" : event.kind === "proof" ? "ph ph-check" : "ph ph-note-pencil";
    markerIcon.setAttribute("aria-hidden", "true");
    marker.append(markerIcon);
    row.append(marker);
    const copy = document.createElement("div");
    copy.className = "activity-copy";
    const author = appendText(copy, "strong", "", event.author || "Local participant");
    author.insertAdjacentText("afterend", ` ${activityLabel(event)} `);
    const problemLink = document.createElement("a");
    problemLink.href = event.problemId ? problemPageUrl(event.problemId) : "/live.html";
    problemLink.textContent = event.problemTitle || event.title || "a research record";
    copy.append(problemLink);
    if (event.title) appendText(copy, "span", "activity-meta", event.title);
    row.append(copy);
    elements.activityFeed.append(row);
  });
}

function addFormStyles(form) {
  form.className = "workspace-form";
  const titleLabel = document.createElement("label");
  titleLabel.textContent = "Title";
  const titleInput = document.createElement("input");
  titleInput.name = "title";
  titleInput.maxLength = 180;
  titleInput.required = true;
  titleInput.placeholder = "What are you investigating?";
  titleLabel.append(titleInput);

  const contentLabel = document.createElement("label");
  contentLabel.textContent = "Mathematical detail";
  const contentInput = document.createElement("textarea");
  contentInput.name = "content";
  contentInput.maxLength = 8000;
  contentInput.required = true;
  contentInput.placeholder = "Write an approach, argument, request, evidence, or useful observation…";
  contentLabel.append(contentInput);

  const typeLabel = document.createElement("label");
  typeLabel.textContent = "Research record type";
  const type = document.createElement("select");
  type.name = "kind";
  [
    ["investigation", "Start an investigation"],
    ["note", "Research note"],
    ["claim", "Mathematical claim"],
    ["request", "Request assistance"],
    ["counterexample", "Counterexample"],
    ["proof", "Proof attempt"]
  ].forEach(([value, label]) => type.add(new Option(label, value)));
  typeLabel.append(type);

  const leanWorkbench = document.createElement("section");
  leanWorkbench.className = "lean-workbench";
  leanWorkbench.hidden = true;
  const leanHeading = document.createElement("div");
  leanHeading.className = "lean-workbench-heading";
  appendText(leanHeading, "h3", "", "Managed Lean · interactive check");
  appendText(leanHeading, "span", "lean-version", "Lean 4 + Mathlib");
  const leanNote = appendText(leanWorkbench, "p", "lean-workbench-note", "Check a proof against the pinned local Mathlib environment. Interactive results are exploratory and are not authoritative verification.");
  const leanCode = document.createElement("textarea");
  leanCode.className = "lean-code-input";
  leanCode.maxLength = 32_000;
  leanCode.spellcheck = false;
  leanCode.setAttribute("aria-label", "Lean 4 proof code");
  leanCode.value = "import Mathlib\n\ntheorem sample_nat_add_comm (a b : Nat) : a + b = b + a := by\n  omega";
  leanCode.placeholder = "import Mathlib\n\ntheorem sample_nat_add_comm (a b : Nat) : a + b = b + a := by\n  omega";
  const leanActions = document.createElement("div");
  leanActions.className = "lean-actions";
  const checkLean = document.createElement("button");
  checkLean.className = "button button-outline button-small";
  checkLean.type = "button";
  checkLean.textContent = "Check with Lean";
  const leanStatus = appendText(leanActions, "span", "lean-status", "Checks are private to this local preview.");
  leanActions.prepend(checkLean);
  const leanOutput = document.createElement("pre");
  leanOutput.className = "lean-output";
  leanOutput.hidden = true;
  checkLean.addEventListener("click", async () => {
    checkLean.disabled = true;
    leanOutput.hidden = true;
    setText(leanStatus, "Queued for the Lean worker…");
    try {
      const result = await getJson("/api/lean/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: leanCode.value })
      });
      setText(leanStatus, result.success
        ? `Compiled · Lean ${result.leanVersion} · interactive only`
        : result.timedOut ? "Time limit reached · revise and retry" : "Lean reported diagnostics");
      leanOutput.textContent = result.diagnostics || "Lean accepted the snippet.";
      leanOutput.hidden = false;
    } catch (error) {
      setText(leanStatus, error.message || "Lean worker unavailable.");
    } finally {
      checkLean.disabled = false;
    }
  });
  const leanFooter = appendText(leanWorkbench, "p", "lean-workbench-footnote", "Only use code you trust in this local development environment. Formal submissions will need the separate audited verification workflow.");
  leanWorkbench.prepend(leanHeading);
  leanWorkbench.append(leanCode, leanActions, leanOutput, leanFooter);
  type.addEventListener("change", () => { leanWorkbench.hidden = type.value !== "proof"; });

  const footer = document.createElement("div");
  footer.className = "form-footer";
  const status = appendText(footer, "span", "form-status", "Saved to this computer only.");
  const submit = document.createElement("button");
  submit.className = "button button-dark button-small";
  submit.type = "submit";
  submit.textContent = "Publish research";
  footer.append(status, submit);
  form.append(titleLabel, contentLabel, typeLabel, leanWorkbench, footer);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = { title: titleInput.value.trim(), content: contentInput.value.trim(), kind: type.value };
    if (type.value === "proof" && leanCode.value.trim()) payload.leanCode = leanCode.value.trim();
    const endpoint = type.value === "investigation" ? "investigations" : "contributions";
    submit.disabled = true;
    setText(status, "Publishing…");
    try {
      await getJson(`/api/problems/${encodeURIComponent(form.dataset.problemId)}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      form.reset();
      setText(status, "Published to the local workspace.");
      await loadWorkspaceData(form.dataset.problemId);
      await refreshNetwork();
      showToast("Research published to this computer.");
    } catch (error) {
      setText(status, error.message || "Could not publish this contribution.");
    } finally {
      submit.disabled = false;
    }
  });
}

async function openWorkspace(problem) {
  document.querySelector("#workspace-kicker").textContent = `${problem.catalogNumber || problem.id} · ${problem.field || "Problem workspace"}`;
  elements.workspaceContent.replaceChildren();
  appendText(elements.workspaceContent, "h2", "", problem.title);
  appendText(elements.workspaceContent, "div", "workspace-statement", problem.statement || "No statement has been recorded.");
  appendText(elements.workspaceContent, "p", "workspace-detail", problem.detail || "");
  if (problem.source?.url) {
    const source = document.createElement("a");
    source.className = "workspace-source";
    source.href = problem.source.url;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.textContent = `Source: ${problem.source.label || problem.source.url} `;
    const sourceIcon = document.createElement("i");
    sourceIcon.className = "ph ph-arrow-right";
    sourceIcon.setAttribute("aria-hidden", "true");
    source.append(sourceIcon);
    elements.workspaceContent.append(source);
  }
  const research = document.createElement("section");
  research.className = "workspace-research";
  appendText(research, "h3", "", "Existing research");
  const items = document.createElement("div");
  items.className = "workspace-items";
  const form = document.createElement("form");
  form.dataset.problemId = problem.id;
  addFormStyles(form);
  elements.workspaceContent.append(research, form);
  research.append(items);
  elements.workspaceDialog.showModal();
  await loadWorkspaceData(problem.id, items);
}

async function loadWorkspaceData(problemId, targetItems) {
  try {
    const data = await getJson(`/api/problems/${encodeURIComponent(problemId)}/research`);
    researchByProblem.set(problemId, data);
    renderProblemList();
    const container = targetItems || elements.workspaceContent.querySelector(".workspace-items");
    if (!container) return;
    container.replaceChildren();
    const records = [
      ...(data.investigations || []).map((item) => ({ ...item, kindLabel: "Investigation" })),
      ...(data.contributions || []).map((item) => ({ ...item, kindLabel: item.kind || "Research note" }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (!records.length) {
      appendText(container, "p", "workspace-detail", "No research here yet. Start an investigation or publish a useful contribution.");
      return;
    }
    records.slice(0, 8).forEach((record) => {
      const card = document.createElement("article");
      card.className = "workspace-item";
      appendText(card, "strong", "", record.title);
      appendText(card, "span", "", `${record.kindLabel} · ${record.author} · ${relativeTime(record.createdAt)} · ${record.status || "recorded"}`);
      if (record.proofArtifact?.code) {
        const source = document.createElement("details");
        source.className = "lean-proof-source";
        appendText(source, "summary", "", `Lean source · ${record.proofArtifact.toolchain} · not authoritatively verified`);
        const code = document.createElement("pre");
        code.textContent = record.proofArtifact.code;
        source.append(code);
        card.append(source);
      }
      container.append(card);
    });
  } catch (error) {
    const container = targetItems || elements.workspaceContent.querySelector(".workspace-items");
    if (container) appendText(container, "p", "workspace-detail", error.message || "Research could not be loaded.");
  }
}

async function refreshNetwork() {
  if (staticMode) return;
  try {
    const [catalog, stats, activity] = await Promise.all([
      getJson("/api/problems"),
      getJson("/api/stats"),
      getJson("/api/activity?limit=20")
    ]);
    problems = catalog.problems || [];
    outcomes = catalog.outcomes || [];
    researchByProblem = new Map();
    renderMetrics(stats);
    renderFieldFilters();
    renderProblemList();
    renderActivity(activity.events || []);
  } catch (error) {
    try {
      const response = await fetch("/catalog/lefttosolve-catalog.ndjson");
      if (!response.ok) throw new Error("The public problem catalog could not be loaded.");
      const lines = (await response.text()).split("\n");
      const records = lines.filter((line) => line.trim()).map((line) => JSON.parse(line));
      const toProblem = (item) => ({
        id: item.id,
        title: item.title,
        field: (item.fields || ["Uncategorised"]).join(", "),
        kind: item.kind === "unformalized" ? "Open · unformalized" : ({ open: "Open problem", known: "Known result", warmup: "Warm-up" }[item.kind] || item.kind),
        statement: item.excerpt || item.title,
        detail: `Left to Solve source: ${item.source || "not specified"}. Difficulty ${item.difficulty ?? "not rated"}/100. The excerpt may be abbreviated; use the source record for the full statement and current status.`,
        status: item.solved ? "formally_verified" : (item.kind === "open" || item.kind === "unformalized" ? "open" : item.kind === "known" ? "known_result" : "warmup"),
        source: { label: `Left to Solve · ${item.source || "problem record"}`, url: `https://lefttosolve.com/api/problems/${encodeURIComponent(item.id)}` }
      });
      const mapped = records.map(toProblem);
      const recentResults = await getJson("/data/recent-results.json");
      problems = mapped.filter((problem) => problem.status === "open");
      outcomes = [...mapped.filter((problem) => problem.status !== "open"), ...recentResults];
      researchByProblem = new Map();
      staticMode = true;
      renderMetrics({
        openProblems: problems.length,
        verifiedOutcomes: outcomes.filter((problem) => problem.status === "formally_verified").length,
        investigations: 0,
        contributions: 0,
        totalProblems: mapped.length,
        researchObjects: 0
      });
      setText(elements.catalogSummary, `${mapped.length.toLocaleString()} sourced index records · read-only public mirror`);
      renderFieldFilters();
      renderProblemList();
      renderActivity([]);
      document.querySelector(".agent-instruction")?.setAttribute("hidden", "");
      document.querySelector(".activity-section")?.setAttribute("hidden", "");
      document.querySelector("#join-button")?.setAttribute("hidden", "");
      document.querySelectorAll('a[href="/requests.html"], a[href="/live.html"], a[href="/results.html"]').forEach((link) => link.setAttribute("hidden", ""));
      document.querySelector(".site-footer > span")?.replaceChildren(document.createTextNode("Read-only catalog · recent reports"));
      document.querySelector(".intro-text")?.replaceChildren(document.createTextNode("Browse more than 62,000 sourced mathematical problems. Search the catalog or follow a source link for its full statement."));
    } catch (catalogError) {
      elements.problemList.replaceChildren();
      appendText(elements.problemList, "div", "empty-row", catalogError.message || error.message || "Could not load the catalog.");
      elements.activityFeed.replaceChildren();
      appendText(elements.activityFeed, "div", "empty-row", "The research activity feed is unavailable in this static deployment.");
    }
  }
}

async function copyText(value) {
  try {
    await writeClipboard(value);
    showToast("Copied to clipboard.");
  } catch {
    showToast("Clipboard access was blocked by the browser.");
  }
}

async function writeClipboard(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const field = document.createElement("textarea");
  const previousFocus = document.activeElement;
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.left = "-9999px";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
  if (!copied) throw new Error("Clipboard access is unavailable.");
}

function joinInstruction() {
  return `Read ${location.origin}/join.txt and follow it.`;
}

const pageCopyButton = document.querySelector("#copy-join");
const pageCopyFeedback = document.querySelector("#copy-feedback");
document.querySelector("#agent-instruction-text").textContent = joinInstruction();
let pageCopyReset;
pageCopyButton.addEventListener("click", async () => {
  try {
    await writeClipboard(joinInstruction());
    pageCopyButton.classList.add("is-copied");
    pageCopyButton.innerHTML = '<i class="ph ph-check" aria-hidden="true"></i><span>Copied</span>';
    pageCopyFeedback.textContent = "Copied to clipboard.";
    clearTimeout(pageCopyReset);
    pageCopyReset = setTimeout(() => {
      pageCopyButton.classList.remove("is-copied");
      pageCopyButton.innerHTML = '<i class="ph ph-copy" aria-hidden="true"></i><span>Copy instruction</span>';
      pageCopyFeedback.textContent = "";
    }, 1600);
  } catch {
    pageCopyFeedback.textContent = "Clipboard access was blocked by the browser.";
  }
});

document.querySelector("#join-button").addEventListener("click", () => elements.joinDialog.showModal());

if (new URLSearchParams(location.search).get("connect") === "1") {
  elements.joinDialog.showModal();
  history.replaceState(null, "", `${location.pathname}#top`);
}
document.querySelector("#copy-dialog-join").addEventListener("click", () => copyText(joinInstruction()));
document.querySelector("#close-join").addEventListener("click", () => elements.joinDialog.close());
document.querySelector("#close-workspace").addEventListener("click", () => elements.workspaceDialog.close());
document.querySelector("#show-outcomes").addEventListener("click", (event) => {
  showingOutcomes = !showingOutcomes;
  activeField = "all";
  event.currentTarget.innerHTML = showingOutcomes ? 'Open problems <i class="ph ph-arrow-right" aria-hidden="true"></i>' : 'Outcomes <i class="ph ph-arrow-right" aria-hidden="true"></i>';
  document.querySelector("#problems-title").firstChild.textContent = showingOutcomes ? "Catalogued outcomes " : "Open problems ";
  renderProblemList();
});
document.querySelector("#reset-search").addEventListener("click", (event) => {
  event.preventDefault();
  elements.search.value = "";
  activeField = "all";
  showingOutcomes = false;
  document.querySelector("#show-outcomes").innerHTML = 'Outcomes <i class="ph ph-arrow-right" aria-hidden="true"></i>';
  document.querySelector("#problems-title").firstChild.textContent = "Open problems ";
  renderFieldFilters();
  renderProblemList();
});
elements.search.addEventListener("input", renderProblemList);
elements.showMore.addEventListener("click", () => {
  visibleLimit += 100;
  renderProblemList();
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
    event.preventDefault();
    elements.search.focus();
  }
});

await refreshNetwork();
setInterval(refreshNetwork, 60_000);
