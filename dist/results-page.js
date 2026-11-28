const list = document.querySelector("#result-list");
const count = document.querySelector("#outcome-count");
const search = document.querySelector("#outcome-search");
const sourceSelect = document.querySelector("#outcome-source");
let outcomes = [];

async function getJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error || `Request failed (${response.status}).`);
  return value;
}

function append(parent, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function refreshSources() {
  const selected = sourceSelect.value;
  const sources = [...new Set(outcomes.map((item) => item.source?.label).filter(Boolean))].sort();
  sourceSelect.replaceChildren(new Option("All sources", "all"));
  sources.forEach((source) => sourceSelect.add(new Option(source, source)));
  if (sources.includes(selected)) sourceSelect.value = selected;
}

function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const source = sourceSelect.value;
  const filtered = outcomes.filter((item) => {
    const sourceLabel = item.source?.label || "Unattributed source";
    const haystack = `${item.title} ${item.statement} ${item.detail} ${item.field} ${sourceLabel}`.toLocaleLowerCase();
    return (source === "all" || sourceLabel === source) && (!query || haystack.includes(query));
  }).sort((a, b) => (b.statusDate || "").localeCompare(a.statusDate || "") || a.title.localeCompare(b.title));
  count.textContent = `${filtered.length}${filtered.length !== outcomes.length ? ` / ${outcomes.length}` : ""}`;
  list.replaceChildren();
  if (!filtered.length) {
    append(list, "div", "empty-row", outcomes.length ? "No outcomes match these filters." : "No outcomes are listed in the catalog yet.");
    return;
  }

  filtered.forEach((item) => {
    const card = append(list, "article", "result-card");
    const top = append(card, "div", "result-card-top");
    const resultStatus = item.status === "reported"
      ? "Reported · review open"
      : item.status === "formally_verified"
        ? item.upstream?.solvedAtImport ? "Upstream marked solved" : "Source reports formal verification"
        : "Catalogued outcome";
    append(top, "span", "result-status", resultStatus);
    if (item.statusDate) append(top, "time", "result-date", `Reported ${new Date(`${item.statusDate}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`);
    append(top, "span", "result-field", item.field || "Unclassified");
    append(card, "h2", "result-card-title", item.title);
    if (item.statement) append(card, "p", "result-statement", item.statement);
    if (item.detail && item.detail !== item.statement) append(card, "p", "result-detail", item.detail);
    const citations = [
      ...(item.source ? [{ ...item.source, role: "Catalog source" }] : []),
      ...(item.evidence || []).map((source) => ({ ...source, role: "Evidence" }))
    ].filter((source) => safeHttpUrl(source.url));
    if (citations.length) {
      const sourceList = append(card, "div", "result-sources");
      citations.forEach((source) => {
        const row = append(sourceList, "div", "result-source-row");
        append(row, "span", "result-source-role", source.role);
        const link = append(row, "a", "result-source", source.label || source.url);
        link.href = safeHttpUrl(source.url);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      });
    } else {
      append(card, "span", "result-source", "No source links recorded");
    }
    const footer = append(card, "div", "result-card-footer");
    const workspace = append(footer, "a", "result-workspace", "Open record");
    workspace.href = `/problem.html?id=${encodeURIComponent(item.id)}`;
    const provenance = item.status === "reported"
      ? "Source-reported claim. Review is open here; this catalog has not independently checked the proof or formalization."
      : item.upstream?.site
      ? `Imported from ${item.upstream.site}; its status has not been independently rechecked here.`
      : "Catalog status and source are shown as recorded; this local preview has not issued a verification receipt.";
    append(card, "p", "result-provenance", provenance);
  });
}

async function loadOutcomes() {
  try {
    const catalog = await getJson("/api/problems");
    outcomes = Array.isArray(catalog.outcomes) ? catalog.outcomes : [];
  } catch (error) {
    try {
      outcomes = await getJson("/data/recent-results.json");
      document.querySelectorAll('a[href="/requests.html"], a[href="/live.html"]').forEach((link) => link.setAttribute("hidden", ""));
      const note = document.querySelector(".results-note span");
      if (note) note.textContent = "Read-only source snapshot. Reported claims remain open for review; the proof or formalization has not been independently checked here.";
    } catch {
      count.textContent = "—";
      list.replaceChildren();
      append(list, "div", "empty-row", error.message || "The outcome catalog is unavailable.");
      return;
    }
  }
  refreshSources();
  render();
}

search.addEventListener("input", render);
sourceSelect.addEventListener("change", render);
await loadOutcomes();
