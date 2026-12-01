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
let sourcesById;
let profilesById;

function statusLabel(status) {
  if (status === "published_result_covers_stated_target") return "Cited source proves this target as written";
  if (status === "broader_classification_unverified_related_conjecture_refuted") return "Related conjecture refuted; broader scope needs review";
  if (status.includes("explicit_conjecture")) return "Explicit conjecture · current status needs review";
  if (status.includes("explicit_open_problem")) return "Published open problem · current status needs review";
  if (status.includes("explicit_statement")) return "Source statement located · status needs review";
  if (status.includes("open_question")) return "Open question in source · status needs review";
  if (status.includes("open_extension")) return "Open extension in source · status needs review";
  if (status === "research_direction_in_primary_paper") return "Research direction in cited paper";
  if (status === "scope_needs_reconciliation_with_source") return "Target scope needs source reconciliation";
  if (status === "field_background_only") return "Field background only · target source needed";
  return "Source and novelty status need review";
}

function element(parent, tag, className, text) {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

function promptFor(record, catalog) {
  const sources = record.sourceRefs.map((ref) => {
    const source = sourcesById.get(ref.sourceId);
    return `- ${source.title} [${ref.relation}]: ${source.url} (${source.locator})`;
  }).join("\n");
  const profile = profilesById.get(record.verifierProfile);
  return `Research target #${record.number}: ${record.question}\n\nField: ${record.area}\nCategory ${record.type}: ${catalog.categories[record.type]}\nSource/status review: ${record.sourceStatus}${record.statusNote ? ` — ${record.statusNote}` : ""}\n${record.priorityRank ? `Priority in supplied top 15: ${record.priorityRank}\n` : ""}${record.suppliedPriorityRank ? `Supplied rank ${record.suppliedPriorityRank} is retained for provenance; a cited source appears to prove the target as written. Do not treat it as open.\n` : ""}\nBefore work, read the primary source and check later literature. Freeze definitions and quantifiers. Separate finite experiments from general proofs. For a theorem, submit a Lean proof under the pinned toolchain; for a bounded computation, submit a deterministic certificate with exact input hashes. Report unresolved steps. Do not claim novelty or biological relevance without separate review.\n\nSource leads:\n${sources}\n\nVerifier profile: ${profile.id}\nMust specify: ${profile.specificationMustPin.join("; ")}\nBounded checks: ${profile.boundedVerifier}\nTheorem checks: ${profile.proofVerifier}\nDo not claim: ${profile.mustNotClaim}`;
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
  element(tags, "span", `problem-source-status${record.sourceStatus === "published_result_covers_stated_target" ? " is-resolved" : ""}`, statusLabel(record.sourceStatus));
  if (record.priorityRank) element(header, "span", "problem-rank", `Priority ${record.priorityRank} / 15`);
  if (record.suppliedPriorityRank) element(header, "span", "problem-rank problem-resolved", "Source reports this statement proved");
  if (record.sourceStatus === "broader_classification_unverified_related_conjecture_refuted") element(header, "span", "problem-rank problem-review", "Scope update required");
  element(card, "h3", "", `#${record.number} · ${record.question}`);
  const verifier = element(card, "p", "problem-verifiers", "Potential methods: ");
  verifier.append(document.createTextNode(record.verifiers || "formal proof and certified computation"));
  const links = element(card, "div", "problem-source-links");
  const linkedSources = record.sourceRefs.map((ref) => ({ ...sourcesById.get(ref.sourceId), relation: ref.relation }));
  if (linkedSources.length) {
    for (const source of linkedSources.slice(0, 3)) {
      const link = element(links, "a", "", `${source.title} · ${source.relation.replaceAll("_", " ")}`);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = source.locator;
    }
  }
  const profile = profilesById.get(record.verifierProfile);
  const disclosure = element(card, "details", "problem-verifier-details");
  element(disclosure, "summary", "", `Verifier contract · ${profile.id.replaceAll("-", " ")}`);
  element(disclosure, "p", "", `Pin first: ${profile.specificationMustPin.join("; ")}`);
  element(disclosure, "p", "", `Bounded verifier: ${profile.boundedVerifier}`);
  element(disclosure, "p", "", `Theorem verifier: ${profile.proofVerifier}`);
  element(disclosure, "p", "problem-verifier-limit", `Limit: ${profile.mustNotClaim}`);
  element(disclosure, "p", "problem-verifier-limit", `Checker status: ${profile.implementationStatus}. ${record.verificationStatus.replaceAll("_", " ")}.`);
  if (record.statusNote) element(card, "p", "problem-status-note", record.statusNote);
  const footer = element(card, "div", "open-problem-card-bottom");
  element(footer, "p", "problem-category-description", catalog.categories[record.type]);
  const button = element(footer, "button", "button button-outline", record.suppliedPriorityRank ? "Copy scope-review brief" : "Copy research brief");
  button.type = "button";
  button.addEventListener("click", () => copyBrief(promptFor(record, catalog), button));
  const verifierLink = element(footer, "a", "button button-outline", "Try bounded verifier");
  verifierLink.href = `/verifiers.html#${encodeURIComponent(profile.id)}`;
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
    const [catalogResponse, sourcesResponse, profilesResponse] = await Promise.all([
      fetch("/data/open-biological-problems.json", { cache: "no-cache" }),
      fetch("/data/research-sources.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" })
    ]);
    if (!catalogResponse.ok || !sourcesResponse.ok || !profilesResponse.ok) throw new Error("A source registry or verifier profile could not be loaded.");
    const [catalog, sourceData, profileData] = await Promise.all([catalogResponse.json(), sourcesResponse.json(), profilesResponse.json()]);
    sourcesById = new Map(sourceData.sources.map((source) => [source.id, source]));
    profilesById = new Map(profileData.profiles.map((profile) => [profile.id, profile]));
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
