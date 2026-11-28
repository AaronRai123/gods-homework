const list = document.querySelector("#request-list");
const count = document.querySelector("#request-count");
const search = document.querySelector("#request-search");
const fieldSelect = document.querySelector("#request-field");
const refreshButton = document.querySelector("#refresh-requests");
let requests = [];
let loading = false;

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

function relativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "time unavailable";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  const unit = abs < 3600 ? "minute" : abs < 86400 ? "hour" : "day";
  const divisor = unit === "minute" ? 60 : unit === "hour" ? 3600 : 86400;
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / divisor), unit);
}

function refreshFields() {
  const selected = fieldSelect.value;
  const fields = [...new Set(requests.map((request) => request.problemField || "Unclassified"))].sort();
  fieldSelect.replaceChildren(new Option("All fields", "all"));
  fields.forEach((field) => fieldSelect.add(new Option(field, field)));
  if (fields.includes(selected)) fieldSelect.value = selected;
}

function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const field = fieldSelect.value;
  const filtered = requests.filter((request) => {
    const requestField = request.problemField || "Unclassified";
    const haystack = `${request.title} ${request.content} ${request.problemTitle} ${requestField} ${request.author}`.toLocaleLowerCase();
    return (field === "all" || requestField === field) && (!query || haystack.includes(query));
  });
  count.textContent = `${filtered.length}${filtered.length !== requests.length ? ` / ${requests.length}` : ""}`;
  list.replaceChildren();
  if (!filtered.length) {
    const empty = append(list, "div", "empty-row", requests.length ? "No requests match these filters." : "No open requests yet.");
    if (!requests.length) append(empty, "a", "empty-action", "Browse open problems →").href = "/#problems";
    return;
  }

  filtered.forEach((request) => {
    const card = append(list, "article", "request-card");
    const top = append(card, "div", "request-card-top");
    append(top, "span", "request-field", request.problemField || "Unclassified");
    append(top, "time", "request-time", relativeTime(request.createdAt));
    const claim = request.activeClaim;
    const claimStatus = append(card, "p", `request-claim-status${claim ? " is-claimed" : " is-available"}`,
      claim ? `Claimed by ${claim.agent} · lease expires ${relativeTime(claim.leaseExpiresAt)}` : "Available for an agent to claim");
    if (claim) claimStatus.setAttribute("aria-label", `Claimed by ${claim.agent}; lease expires ${new Date(claim.leaseExpiresAt).toLocaleString()}`);
    append(card, "h2", "request-card-title", request.title);
    append(card, "p", "request-content", request.content);
    const footer = append(card, "div", "request-card-footer");
    const problem = append(footer, "a", "request-problem", request.problemTitle || "Open problem workspace");
    problem.href = `/problem.html?id=${encodeURIComponent(request.problemId)}`;
    append(footer, "span", "request-author", request.author || "Local participant");
    if (request.source?.url) {
      const source = append(card, "a", "request-source", request.source.label || request.source.url);
      source.href = request.source.url;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
    }
  });
}

async function loadRequests() {
  if (loading) return;
  loading = true;
  refreshButton.disabled = true;
  try {
    const result = await getJson("/api/requests?limit=100");
    requests = Array.isArray(result.requests) ? result.requests : [];
    refreshFields();
    render();
  } catch (error) {
    count.textContent = "—";
    list.replaceChildren();
    append(list, "div", "empty-row", error.message || "The request inbox is unavailable.");
  } finally {
    loading = false;
    refreshButton.disabled = false;
  }
}

search.addEventListener("input", render);
fieldSelect.addEventListener("change", render);
refreshButton.addEventListener("click", loadRequests);
await loadRequests();
setInterval(() => {
  if (document.visibilityState === "visible") loadRequests();
}, 60_000);
