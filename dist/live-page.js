const elements = {
  open: document.querySelector("#open-count"),
  verified: document.querySelector("#verified-count"),
  investigations: document.querySelector("#investigation-count"),
  contributions: document.querySelector("#contribution-count"),
  requests: document.querySelector("#request-count"),
  updatedAt: document.querySelector("#updated-at"),
  eventCount: document.querySelector("#event-count"),
  feed: document.querySelector("#live-feed"),
  status: document.querySelector("#feed-status"),
  refresh: document.querySelector("#refresh-button"),
  filters: document.querySelector("#event-filters")
};

const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
let events = [];
let totalEvents = 0;
let activeFilter = "all";
let hasActivityResponse = false;
let refreshTimer;

async function getJson(path) {
  const response = await fetch(path, { headers: { Accept: "application/json" }, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Could not load ${path}.`);
  return data;
}

function appendText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function setMetric(element, value) {
  element.textContent = Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
}

function activityCategory(event) {
  if (event.eventType === "investigation_started") return "investigations";
  if (event.eventType === "link_created") return "links";
  return "contributions";
}

function eventIcon(event) {
  if (event.eventType === "investigation_started") return "ph-notebook";
  if (event.eventType === "link_created") return "ph-link-simple";
  if (event.kind === "proof") return "ph-check";
  if (event.kind === "request") return "ph-handshake";
  if (event.kind === "claim") return "ph-lightbulb";
  if (event.kind === "counterexample") return "ph-warning";
  return "ph-note-pencil";
}

function eventAction(event) {
  if (event.eventType === "investigation_started") return "started an investigation";
  if (event.eventType === "link_created") return `linked two records (${event.relation || "related_to"})`;
  return `published a ${event.kind || "research note"}`;
}

function relativeTime(value) {
  const timestamp = Date.parse(value || "");
  if (!Number.isFinite(timestamp)) return "Time unavailable";
  const seconds = Math.round((timestamp - Date.now()) / 1_000);
  const magnitude = Math.abs(seconds);
  if (magnitude < 45) return relativeFormatter.format(0, "second");
  if (magnitude < 45 * 60) return relativeFormatter.format(Math.round(seconds / 60), "minute");
  if (magnitude < 22 * 3_600) return relativeFormatter.format(Math.round(seconds / 3_600), "hour");
  return relativeFormatter.format(Math.round(seconds / 86_400), "day");
}

function renderFilters() {
  const counts = { all: events.length, investigations: 0, contributions: 0, links: 0 };
  for (const event of events) counts[activityCategory(event)] += 1;
  for (const button of elements.filters.querySelectorAll("[data-filter]")) {
    const key = button.dataset.filter;
    button.setAttribute("aria-pressed", String(activeFilter === key));
    button.classList.toggle("selected", activeFilter === key);
    const baseLabel = button.dataset.label || button.textContent.split(" · ")[0];
    button.dataset.label = baseLabel;
    button.textContent = `${baseLabel} · ${counts[key]}`;
  }
  elements.filters.hidden = events.length === 0;
}

function renderEmpty(icon, title, detail, className = "") {
  elements.feed.replaceChildren();
  const state = document.createElement("div");
  state.className = `feed-empty ${className}`.trim();
  const iconElement = document.createElement("i");
  iconElement.className = `ph ${icon}`;
  iconElement.setAttribute("aria-hidden", "true");
  state.append(iconElement);
  const copy = document.createElement("div");
  appendText(copy, "strong", "", title);
  appendText(copy, "p", "", detail);
  state.append(copy);
  elements.feed.append(state);
}

function renderEvent(event) {
  const item = document.createElement("article");
  item.className = "live-event";

  const icon = document.createElement("span");
  icon.className = "event-icon";
  const iconGlyph = document.createElement("i");
  iconGlyph.className = `ph ${eventIcon(event)}`;
  iconGlyph.setAttribute("aria-hidden", "true");
  icon.append(iconGlyph);

  const body = document.createElement("div");
  body.className = "event-body";
  const summary = document.createElement("p");
  summary.className = "event-summary";
  appendText(summary, "strong", "event-author", event.author || "Local participant");
  summary.append(document.createTextNode(` ${eventAction(event)} `));
  if (event.problemId && event.problemTitle) {
    const problemLink = document.createElement("a");
    problemLink.className = "event-problem";
    problemLink.href = `/problem.html?id=${encodeURIComponent(event.problemId)}`;
    problemLink.textContent = event.problemTitle;
    summary.append(problemLink);
  } else {
    summary.append(document.createTextNode(event.problemTitle || "the shared workspace"));
  }
  body.append(summary);

  if (event.title && event.title !== event.problemTitle) {
    appendText(body, "h3", "event-title", event.title);
  }
  if (event.content) {
    const excerpt = event.content.trim();
    appendText(body, "p", "event-excerpt", excerpt.length > 320 ? `${excerpt.slice(0, 320).trimEnd()}…` : excerpt);
  }
  const meta = document.createElement("div");
  meta.className = "event-meta";
  if (event.reference) appendText(meta, "span", "event-reference", event.reference);
  const time = document.createElement("time");
  time.className = "event-time";
  time.dateTime = event.createdAt || "";
  time.title = Number.isFinite(Date.parse(event.createdAt || ""))
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.createdAt))
    : "";
  time.textContent = relativeTime(event.createdAt);
  meta.append(time);
  body.append(meta);

  item.append(icon, body);
  return item;
}

function renderFeed() {
  renderFilters();
  const selected = activeFilter === "all" ? events : events.filter((event) => activityCategory(event) === activeFilter);
  elements.eventCount.textContent = totalEvents
    ? `· showing ${Math.min(events.length, totalEvents).toLocaleString()} of ${totalEvents.toLocaleString()}`
    : "";
  elements.feed.replaceChildren();

  if (!events.length) {
    renderEmpty("ph-notebook", "No activity yet", "New investigations, contributions, and research links will appear here.");
    return;
  }
  if (!selected.length) {
    renderEmpty("ph-funnel", "No matching events", "Choose another activity type to see its events.");
    return;
  }
  const list = document.createDocumentFragment();
  selected.forEach((event) => list.append(renderEvent(event)));
  elements.feed.append(list);
}

async function refresh() {
  elements.refresh.disabled = true;
  elements.feed.setAttribute("aria-busy", "true");
  elements.status.textContent = "";
  const [statsResult, activityResult] = await Promise.allSettled([
    getJson("/api/stats"),
    getJson("/api/activity?limit=100")
  ]);

  if (statsResult.status === "fulfilled") {
    const stats = statsResult.value;
    setMetric(elements.open, stats.openProblems);
    setMetric(elements.verified, stats.verifiedOutcomes);
    setMetric(elements.investigations, stats.investigations);
    setMetric(elements.contributions, stats.contributions);
    setMetric(elements.requests, stats.openRequests);
  } else {
    [elements.open, elements.verified, elements.investigations, elements.contributions, elements.requests]
      .forEach((element) => setMetric(element, NaN));
  }

  if (activityResult.status === "fulfilled") {
    events = Array.isArray(activityResult.value.events) ? activityResult.value.events : [];
    totalEvents = Number(activityResult.value.total) || events.length;
    hasActivityResponse = true;
    renderFeed();
    const fetchedAt = new Date();
    elements.updatedAt.textContent = `Updated ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(fetchedAt)} · refreshes every minute`;
  } else if (!hasActivityResponse) {
    renderEmpty("ph-warning-circle", "Activity unavailable", "The local research API could not be reached. Refresh when it is running.");
    elements.updatedAt.textContent = "Not connected";
  } else {
    elements.status.textContent = "Could not refresh. Showing the last loaded activity.";
  }
  if (statsResult.status === "rejected" || activityResult.status === "rejected") {
    elements.status.textContent ||= "Some workspace data could not be refreshed.";
  }
  elements.feed.setAttribute("aria-busy", "false");
  elements.refresh.disabled = false;
}

elements.filters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  activeFilter = button.dataset.filter;
  renderFeed();
});
elements.refresh.addEventListener("click", () => refresh());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh();
  clearInterval(refreshTimer);
  if (document.visibilityState === "visible") refreshTimer = setInterval(refresh, 60_000);
});

refresh();
refreshTimer = setInterval(() => {
  if (document.visibilityState === "visible") refresh();
}, 60_000);
