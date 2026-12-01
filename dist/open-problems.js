const list = document.querySelector("#open-problem-list");
const search = document.querySelector("#open-problem-search");
const typeFilter = document.querySelector("#open-problem-type");
const count = document.querySelector("#open-problem-count");
const meta = document.querySelector("#open-problem-meta");
const more = document.querySelector("#open-problem-more");
const pageSize = 20;
let records = [];
let filtered = [];
let shown = pageSize;

function element(parent, tag, className, text) {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

function promptFor(record, catalog) {
  const sources = record.sources.map((source) => `- ${source.label}: ${source.url}`).join("\n") || "No direct source URL was present in the supplied catalogue; find and cite the primary source before treating this as a conjecture.";
  return `Research target #${record.number}: ${record.question}\n\nField: ${record.area}\nCategory ${record.type}: ${catalog.categories[record.type]}\n${record.priorityRank ? `Priority in supplied top 15: ${record.priorityRank}\n` : ""}\nStart by locating the primary source and checking current literature for proofs, counterexamples, or revised formulations. State the exact assumptions and conclusion before attempting a result. Separate established facts from new work. Explore finite cases computationally where useful, but do not present numerical evidence as a general proof. Aim for a machine-checkable proof or a rigorously certified counterexample when feasible. Report source links, formal statement, methods, limitations, and unresolved steps. Do not claim novelty or a verified discovery without independent review.\n\nSource leads:\n${sources}\n\nSuggested verification methods: ${record.verifiers || "formal proof, exact symbolic computation, or certified finite search"}`;
}

async function copyBrief(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied research brief";
    setTimeout(() => { button.textContent = "Copy research brief"; }, 1600);
  } catch {
    button.textContent = "Copy unavailable";
  }
}

function renderCard(record, catalog) {
  const card = element(list, "article", "open-problem-card");
  const header = element(card, "div", "open-problem-card-top");
  const tags = element(header, "div", "open-problem-tags");
  element(tags, "span", "problem-domain", record.area);
  element(tags, "span", `problem-type type-${record.type.toLowerCase()}`, `Type ${record.type}`);
  if (record.priorityRank) element(header, "span", "problem-rank", `Priority ${record.priorityRank} / 15`);
  element(card, "h3", "", `#${record.number} · ${record.question}`);
  const verifier = element(card, "p", "problem-verifiers", "Potential methods: ");
  verifier.append(document.createTextNode(record.verifiers || "formal proof and certified computation"));
  const links = element(card, "div", "problem-source-links");
  if (record.sources.length) {
    for (const source of record.sources.slice(0, 2)) {
      const link = element(links, "a", "", source.label);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  } else {
    element(links, "span", "source-review-needed", "Primary source link needs review");
  }
  const footer = element(card, "div", "open-problem-card-bottom");
  element(footer, "p", "problem-category-description", catalog.categories[record.type]);
  const button = element(footer, "button", "button button-outline", "Copy research brief");
  button.type = "button";
  button.addEventListener("click", () => copyBrief(promptFor(record, catalog), button));
}

function render(catalog) {
  list.replaceChildren();
  filtered.slice(0, shown).forEach((record) => renderCard(record, catalog));
  count.textContent = String(records.length);
  meta.textContent = `${Math.min(shown, filtered.length)} of ${filtered.length} shown · Priority targets appear first`;
  more.hidden = shown >= filtered.length;
  if (!filtered.length) element(list, "p", "exact-loading", "No targets match those filters.");
}

function filter(catalog) {
  const query = search.value.trim().toLocaleLowerCase();
  const type = typeFilter.value;
  filtered = records.filter((record) => (!type || record.type === type) && (!query || `${record.number} ${record.area} ${record.question} ${record.type} ${record.verifiers}`.toLocaleLowerCase().includes(query)));
  shown = pageSize;
  render(catalog);
}

async function start() {
  try {
    const response = await fetch("/data/open-biological-problems.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Catalog request returned HTTP ${response.status}`);
    const catalog = await response.json();
    records = catalog.records;
    filtered = records;
    search.addEventListener("input", () => filter(catalog));
    typeFilter.addEventListener("change", () => filter(catalog));
    more.addEventListener("click", () => { shown += pageSize; render(catalog); });
    render(catalog);
  } catch (error) {
    list.replaceChildren();
    element(list, "p", "exact-loading exact-error", `Could not load research targets. ${error.message}`);
  }
}

start();
