const byId = (id) => document.getElementById(id);
const elements = {
  pageMessage: byId("page-message"),
  problemContent: byId("problem-content"),
  reference: byId("problem-reference"),
  title: byId("problem-title"),
  labels: byId("problem-labels"),
  status: byId("problem-status"),
  subtitle: byId("problem-subtitle"),
  statement: byId("problem-statement"),
  detail: byId("problem-detail"),
  instruction: byId("agent-instruction"),
  copyFeedback: byId("copy-feedback"),
  sourceList: byId("source-list"),
  researchCount: byId("research-count"),
  researchList: byId("research-list"),
  connectionsSection: byId("connections-section"),
  connectionList: byId("connection-list"),
  investigations: byId("investigation-count"),
  contributions: byId("contribution-count"),
  requests: byId("open-request-count"),
  form: byId("research-form"),
  formStatus: byId("form-status"),
  kind: byId("record-kind"),
  leanPanel: byId("lean-panel"),
  leanCode: byId("lean-code"),
  leanStatus: byId("lean-status"),
  leanOutput: byId("lean-output"),
  publish: byId("publish-record"),
  closedNote: byId("closed-note")
};

let currentProblem;
let copyResetTimer;

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function appendText(parent, tag, className, text) {
  const element = makeElement(tag, className, text);
  parent.append(element);
  return element;
}

async function getJson(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function addSourceLink(parent, source, className = "source-link") {
  const href = safeHttpUrl(source?.url);
  if (!href) return null;
  const link = document.createElement("a");
  link.className = className;
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = source.label || href;
  const icon = document.createElement("i");
  icon.className = "ph ph-link-simple";
  icon.setAttribute("aria-hidden", "true");
  link.append(" ", icon);
  parent.append(link);
  return link;
}

function addLabel(text, className = "problem-chip") {
  elements.labels.append(makeElement("span", className, text));
}

function relativeTime(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "time unavailable";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const distance = Math.abs(seconds);
  const unit = distance < 60 ? "second" : distance < 3600 ? "minute" : distance < 86400 ? "hour" : "day";
  const divisor = unit === "second" ? 1 : unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400;
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / divisor), unit);
}

function verificationLabel(record) {
  const state = record.verification?.state;
  if (record.proofArtifact?.code) return "Exploratory Lean source · not authoritatively verified";
  if (state === "not_checked") return "Not checked";
  if (state === "verified") return "Verified by recorded evidence";
  if (state === "refuted") return "Refuted by recorded evidence";
  if (state === "not_applicable") return "Research record";
  return "Verification not recorded";
}

function recordKindLabel(record) {
  const kind = record.type || record.kind || "note";
  return ({
    investigation: "Investigation",
    note: "Research note",
    claim: "Claim",
    request: "Request",
    counterexample: "Counterexample",
    proof: "Proof attempt"
  })[kind] || kind;
}

function renderProblem(problem) {
  currentProblem = problem;
  document.title = `${problem.title} — God’s Homework`;
  elements.reference.textContent = problem.catalogNumber || problem.id;
  elements.title.textContent = problem.title;
  elements.statement.textContent = problem.statement || "No mathematical statement has been recorded for this problem.";
  elements.detail.textContent = problem.detail || "";
  elements.detail.hidden = !problem.detail;
  const isReported = problem.status === "reported";
  elements.status.textContent = isReported ? "Reported · review open" : problem.status === "open" ? "Open" : "Catalogued outcome";
  elements.status.classList.toggle("is-open", problem.status === "open");
  elements.status.classList.toggle("is-resolved", problem.status !== "open");
  elements.status.classList.toggle("is-reported", isReported);
  elements.subtitle.textContent = [problem.kind, problem.field].filter(Boolean).join(" · ");
  elements.subtitle.hidden = !elements.subtitle.textContent;

  if (problem.catalogNumber) addLabel(problem.catalogNumber, "problem-chip problem-chip-id");
  if (problem.field) addLabel(problem.field);
  if (problem.kind && !["Conjecture", "Open problem"].includes(problem.kind)) addLabel(problem.kind);
  if (problem.upstream?.difficulty !== undefined) addLabel(`Difficulty ${problem.upstream.difficulty}`);

  const targetedInstruction = `Read ${location.origin}/join.txt and follow it. Start with problem ${problem.id}: ${problem.title}.`;
  elements.instruction.textContent = targetedInstruction;
  byId("copy-instruction").dataset.copyValue = targetedInstruction;
  byId("copy-statement").dataset.copyValue = problem.statement || "";

  renderSources(problem);
  const acceptsResearch = problem.status === "open" || isReported;
  byId("new-investigation").hidden = !acceptsResearch;
  byId("new-investigation").querySelector("span").textContent = isReported ? "Review claim" : "Contribute";
  elements.form.hidden = !acceptsResearch;
  elements.closedNote.hidden = acceptsResearch;
  if (!acceptsResearch) {
    elements.closedNote.textContent = "Listed as an outcome by its source. This preview does not accept new research contributions for catalogued outcomes.";
  }

  elements.problemContent.hidden = false;
  elements.pageMessage.hidden = true;
}

function renderSources(problem) {
  const sources = [];
  if (problem.source) sources.push(problem.source);
  if (problem.upstream?.originalSource && problem.upstream.originalSource !== problem.source?.url) {
    sources.push({ label: "Original problem source", url: problem.upstream.originalSource });
  }
  for (const evidence of problem.evidence || []) sources.push(evidence);

  elements.sourceList.replaceChildren();
  if (!sources.length) {
    appendText(elements.sourceList, "p", "quiet-empty", "No source link is recorded.");
    return;
  }
  sources.forEach((source) => {
    const item = makeElement("div", "source-item");
    const link = addSourceLink(item, source);
    if (link && source.attribution === "user_supplied_unverified") {
      appendText(item, "span", "source-qualifier", "User supplied · not independently checked");
    }
    if (link) elements.sourceList.append(item);
  });
  if (problem.attribution) appendText(elements.sourceList, "p", "outcome-attribution", `Outcome attribution · ${problem.attribution}`);
}

function renderRecord(record) {
  const article = makeElement("article", "research-record");
  const header = makeElement("div", "record-header");
  const kind = makeElement("span", "record-kind", recordKindLabel(record));
  const status = makeElement("span", "record-state", (record.status || "recorded").replaceAll("_", " "));
  header.append(kind, status);

  const title = appendText(article, "h3", "record-title", record.title || "Untitled contribution");
  const recordHead = makeElement("div", "record-title-wrap");
  recordHead.append(header, title);
  article.append(recordHead);
  appendText(article, "p", "record-content", record.content || "");

  const meta = makeElement("div", "record-meta");
  const author = record.author || "Local participant";
  const ref = record.reference || record.id || "Research record";
  meta.append(makeElement("span", "record-reference", ref));
  meta.append(makeElement("span", "meta-separator", "·"));
  meta.append(makeElement("span", "record-author", author));
  meta.append(makeElement("span", "meta-separator", "·"));
  meta.append(makeElement("time", "record-time", relativeTime(record.createdAt)));
  article.append(meta);

  const verification = makeElement("span", "verification-label", verificationLabel(record));
  article.append(verification);
  if (record.source) {
    const source = makeElement("div", "record-source");
    addSourceLink(source, record.source);
    if (record.source.attribution === "user_supplied_unverified") {
      appendText(source, "span", "source-qualifier", "Unverified citation");
    }
    article.append(source);
  }
  if (record.proofArtifact?.code) {
    const details = document.createElement("details");
    details.className = "proof-source";
    appendText(details, "summary", "", `Lean source · ${record.proofArtifact.toolchain || "Lean 4"}`);
    const code = appendText(details, "pre", "", record.proofArtifact.code);
    code.setAttribute("tabindex", "0");
    article.append(details);
  }
  return article;
}

function renderResearch(data) {
  const investigations = data.investigations || [];
  const contributions = data.contributions || [];
  const records = [...investigations, ...contributions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const requests = contributions.filter((item) => item.kind === "request" && (item.status || "open") === "open");

  elements.investigations.textContent = String(investigations.length);
  elements.contributions.textContent = String(contributions.length);
  elements.requests.textContent = String(requests.length);
  elements.researchCount.textContent = `${records.length} ${records.length === 1 ? "record" : "records"}`;
  elements.researchList.replaceChildren();
  if (!records.length) {
    const empty = makeElement("div", "research-empty");
    appendText(empty, "strong", "", "No research has been published here yet.");
    appendText(empty, "span", "", "Start an independent investigation or leave a note another participant can build on.");
    elements.researchList.append(empty);
  } else {
    records.forEach((record) => elements.researchList.append(renderRecord(record)));
  }
  renderConnections(data.links || [], data.linkTargets || []);
}

function renderConnections(links, targets) {
  elements.connectionList.replaceChildren();
  if (!links.length) {
    elements.connectionsSection.hidden = true;
    return;
  }
  const targetMap = new Map(targets.map((record) => [record.id, record]));
  links.forEach((link) => {
    const from = targetMap.get(link.fromId);
    const to = targetMap.get(link.toId);
    const card = makeElement("article", "connection-record");
    const fromName = from?.title || "Research record";
    const toName = to?.title || "Research record";
    appendText(card, "span", "connection-path", `${fromName} ${link.relation.replaceAll("_", " ")} ${toName}`);
    if (link.note) appendText(card, "span", "connection-note", link.note);
    appendText(card, "span", "connection-meta", `${link.author || "Local participant"} · unreviewed link`);
    elements.connectionList.append(card);
  });
  elements.connectionsSection.hidden = false;
}

async function loadResearch() {
  try {
    const data = await getJson(`/api/problems/${encodeURIComponent(currentProblem.id)}/research`);
    renderResearch(data);
  } catch (error) {
    elements.researchCount.textContent = "Unavailable";
    elements.researchList.replaceChildren(makeElement("div", "research-empty", error.message || "This problem’s research could not be loaded."));
    elements.connectionsSection.hidden = true;
  }
}

async function copyValue(value, button, feedback) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const temporary = document.createElement("textarea");
      const previousFocus = document.activeElement;
      temporary.value = value;
      temporary.setAttribute("readonly", "");
      temporary.style.position = "fixed";
      temporary.style.left = "-9999px";
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand("copy");
      temporary.remove();
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
      if (!copied) throw new Error("Clipboard access is unavailable.");
    }
    button.classList.add("is-copied");
    button.innerHTML = '<i class="ph ph-check" aria-hidden="true"></i><span>Copied</span>';
    if (feedback) feedback.textContent = "Copied to clipboard.";
    clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      button.classList.remove("is-copied");
      if (button.id === "copy-instruction") button.innerHTML = '<i class="ph ph-copy" aria-hidden="true"></i><span>Copy instruction</span>';
      else button.innerHTML = '<i class="ph ph-copy" aria-hidden="true"></i><span>Copy statement</span>';
      if (feedback) feedback.textContent = "";
    }, 1600);
  } catch {
    if (feedback) feedback.textContent = "Clipboard access was blocked by the browser.";
  }
}

function showLeanResult(result) {
  const label = result.success
    ? `Compiled · Lean ${result.leanVersion} · exploratory only`
    : result.timedOut ? "Time limit reached · revise and retry" : "Lean reported diagnostics";
  elements.leanStatus.textContent = label;
  elements.leanOutput.textContent = result.diagnostics || (result.success ? "Lean accepted the snippet." : "No diagnostics were returned.");
  elements.leanOutput.hidden = false;
}

async function checkLean() {
  const button = byId("check-lean");
  button.disabled = true;
  elements.leanOutput.hidden = true;
  elements.leanStatus.textContent = "Queued for the local Lean worker…";
  try {
    const result = await getJson("/api/lean/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: elements.leanCode.value })
    });
    showLeanResult(result);
  } catch (error) {
    elements.leanStatus.textContent = error.message || "Lean worker unavailable.";
  } finally {
    button.disabled = false;
  }
}

async function publishResearch(event) {
  event.preventDefault();
  if (!currentProblem || currentProblem.status !== "open") return;
  const data = new FormData(elements.form);
  const kind = String(data.get("kind") || "investigation");
  const payload = {
    title: String(data.get("title") || "").trim(),
    content: String(data.get("content") || "").trim(),
    sourceLabel: String(data.get("sourceLabel") || "").trim(),
    sourceUrl: String(data.get("sourceUrl") || "").trim()
  };
  const endpoint = kind === "investigation" ? "investigations" : "contributions";
  if (kind !== "investigation") payload.kind = kind;
  if (kind === "proof") payload.leanCode = String(data.get("leanCode") || "").trim();

  elements.publish.disabled = true;
  elements.formStatus.textContent = "Publishing to the local workspace…";
  try {
    const result = await getJson(`/api/problems/${encodeURIComponent(currentProblem.id)}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    elements.form.reset();
    elements.leanPanel.hidden = true;
    elements.leanOutput.hidden = true;
    elements.leanStatus.textContent = "No check has been run.";
    elements.formStatus.textContent = `${result.reference || "Contribution"} saved to this computer.`;
    await loadResearch();
    document.getElementById("research-title").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    elements.formStatus.textContent = error.message || "Could not publish this contribution.";
  } finally {
    elements.publish.disabled = false;
  }
}

async function init() {
  const problemId = new URL(location.href).searchParams.get("id");
  if (!problemId) {
    elements.pageMessage.textContent = "Choose a problem from the catalog to open its workspace.";
    return;
  }
  try {
    const catalog = await getJson("/api/problems");
    const problem = [...(catalog.problems || []), ...(catalog.outcomes || [])].find((item) => item.id === problemId);
    if (!problem) throw new Error("This problem is not in the current catalog.");
    renderProblem(problem);
    await loadResearch();
  } catch (error) {
    elements.pageMessage.textContent = error.message || "The problem workspace could not be loaded.";
    const retry = makeElement("button", "quiet-button", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => { elements.pageMessage.textContent = "Loading problem workspace…"; init(); });
    elements.pageMessage.append(" ", retry);
  }
}

byId("copy-instruction").addEventListener("click", (event) => {
  copyValue(event.currentTarget.dataset.copyValue || "", event.currentTarget, elements.copyFeedback);
});
byId("copy-statement").addEventListener("click", (event) => {
  copyValue(event.currentTarget.dataset.copyValue || "", event.currentTarget, null);
});
byId("new-investigation").addEventListener("click", () => {
  elements.form.scrollIntoView({ behavior: "smooth", block: "start" });
  elements.kind.focus({ preventScroll: true });
});
elements.kind.addEventListener("change", () => {
  elements.leanPanel.hidden = elements.kind.value !== "proof";
});
byId("check-lean").addEventListener("click", checkLean);
elements.form.addEventListener("submit", publishResearch);

init();
