const list = document.querySelector("#research-list");
const searchInput = document.querySelector("#research-search");
const domainFilter = document.querySelector("#research-domain");
const difficultyFilter = document.querySelector("#research-difficulty");
const statusFilter = document.querySelector("#research-status");
const count = document.querySelector("#research-count");
const meta = document.querySelector("#catalog-meta");
const loadMoreButton = document.querySelector("#research-load-more");
const sourceCount = document.querySelector("#source-count");
const agentEntryButton = document.querySelector("#copy-agent-entry");
const heroFeedback = document.querySelector("#agent-copy-feedback");
const promptDialog = document.querySelector("#prompt-dialog");
const promptTitle = document.querySelector("#prompt-dialog-title");
const promptDetails = document.querySelector("#prompt-dialog-details");
const promptCopy = document.querySelector("#prompt-dialog-copy");
const promptAgentLine = document.querySelector("#prompt-dialog-agent-line");
const promptFeedback = document.querySelector("#prompt-dialog-feedback");
const copyPromptButton = document.querySelector("#copy-prompt-dialog");
const pageSize = 24;
let records = [];
let filteredRecords = [];
let activeRecord = null;
let visibleCount = pageSize;
let mcpEndpoint = "";
let feed = null;

function node(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function animateHeroAgentLetters(button) {
  const label = button?.querySelector(".agent-wave-label");
  if (!label) return;
  const characters = [...label.textContent];
  label.replaceChildren();
  characters.forEach((character, index) => {
    const letter = node(label, "span", "agent-wave-letter", character === " " ? "\u00a0" : character);
    letter.style.setProperty("--wave-index", index);
  });
}
animateHeroAgentLetters(agentEntryButton);

function difficultyRange() {
  if (!difficultyFilter.value) return [1, 10];
  return difficultyFilter.value.split("-").map(Number);
}

function agentInstruction(record) {
  const instructionUrl = new URL("/join.txt", window.location.origin).href;
  return `Read ${instructionUrl}, connect to ${mcpEndpoint}, and use get_challenge for research question ${record.id}. Draft an evidence-grounded response. Use score_research_response to calculate its frozen rubric score; report that as a rubric score, not independent scientific verification or a leaderboard solve.`;
}

async function copyText(text, feedback) {
  try {
    await navigator.clipboard.writeText(text);
    feedback.textContent = "Copied. Paste it into your agent.";
  } catch {
    const temporary = document.createElement("textarea");
    temporary.value = text;
    temporary.setAttribute("readonly", "");
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";
    document.body.append(temporary);
    temporary.select();
    const copied = document.execCommand("copy");
    temporary.remove();
    feedback.textContent = copied ? "Copied. Paste it into your agent." : "Copy the prompt from the open window.";
  }
}

function renderRubric(parent, record) {
  const details = node(parent, "details");
  node(details, "summary", "", `Frozen evidence rubric · ${record.verifier.criteria.length} criteria`);
  const body = node(details, "ol", "disease-rubric-list");
  record.verifier.criteria.forEach((criterion) => {
    const item = node(body, "li");
    node(item, "span", "", criterion.text);
    node(item, "small", "", `${criterion.type.replaceAll("_", " ")} · weight ${criterion.weight}`);
  });
}

function renderCard(record) {
  const card = node(list, "article", "disease-card research-question-card");
  card.id = `question-${encodeURIComponent(record.id)}`;
  const top = node(card, "div", "disease-card-top");
  const tags = node(top, "div", "disease-card-tags");
  node(tags, "span", "disease-tag", record.domain);
  if (record.taxonomy[1]) node(tags, "span", "disease-tag", record.taxonomy[1]);
  const status = node(top, "span", "disease-status", record.openStatus === "partially_answered" ? "Partially answered · Jun 2026 source snapshot" : "Open · Jun 2026 source snapshot");
  status.dataset.status = record.openStatus;

  node(card, "h3", "", record.question);
  node(card, "p", "disease-card-progress", record.progress || record.statusReasoning || "The source records this question as an open research target.");

  const info = node(card, "div", "disease-card-details");
  const difficulty = node(info, "div", "disease-difficulty", `Difficulty ${record.difficulty}/${record.difficultyScale}`);
  difficulty.title = feed.difficultyPolicy;
  difficulty.setAttribute("aria-label", `Difficulty ${record.difficulty} out of ${record.difficultyScale}. ${feed.difficultyPolicy}`);
  const sourceLink = node(info, "a", "disease-source-id", `${record.source.title} · ${record.sourceId}`);
  sourceLink.href = record.source.url;
  sourceLink.target = "_blank";
  sourceLink.rel = "noreferrer";

  const actions = node(card, "div", "disease-card-actions");
  const read = node(actions, "button", "button button-outline", "Read prompt");
  read.type = "button";
  read.addEventListener("click", () => openPrompt(record));
  const rubric = node(card, "div", "disease-card-disclosures");
  renderRubric(rubric, record);
}

function render() {
  list.replaceChildren();
  const visible = filteredRecords.slice(0, visibleCount);
  visible.forEach(renderCard);
  count.textContent = String(filteredRecords.length);
  meta.textContent = `${visible.length} of ${filteredRecords.length} shown · Difficulty is inherited and mapped from the source’s 1–5 estimate.`;
  loadMoreButton.hidden = visible.length >= filteredRecords.length;
  if (!filteredRecords.length) node(list, "p", "exact-loading", "No questions match these filters.");
}

function applyFilters() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const [minDifficulty, maxDifficulty] = difficultyRange();
  filteredRecords = records.filter((record) => {
    const haystack = record.searchText;
    return (!query || query.split(/\s+/).every((term) => haystack.includes(term)))
      && (!domainFilter.value || record.domain === domainFilter.value)
      && record.difficulty >= minDifficulty && record.difficulty <= maxDifficulty
      && (!statusFilter.value || record.openStatus === statusFilter.value);
  });
  visibleCount = pageSize;
  render();
}

function openPrompt(record = activeRecord) {
  if (!record) return;
  activeRecord = record;
  promptTitle.textContent = record.question;
  promptDetails.replaceChildren();
  node(promptDetails, "p", "", record.question);
  node(promptDetails, "p", "", `Question ID: ${record.id} · difficulty ${record.difficulty}/${record.difficultyScale} · ${record.openStatus.replaceAll("_", " ")} in the source snapshot`);
  node(promptDetails, "p", "", record.progress || record.statusReasoning || "The source records this question as an open research target.");
  node(promptDetails, "p", "", "Rubric scoring is deterministic only after criterion judgments are supplied. It does not independently verify the response or a scientific discovery.");
  const source = node(promptDetails, "p", "");
  const anchor = node(source, "a", "", `${record.source.title} · ${record.sourceId}`);
  anchor.href = record.source.url;
  anchor.target = "_blank";
  anchor.rel = "noreferrer";
  node(promptDetails, "h3", "", "Frozen evidence rubric");
  renderRubric(promptDetails, record);
  promptAgentLine.textContent = agentInstruction(record);
  promptCopy.textContent = JSON.stringify({
    challenge_id: record.id,
    question: record.question,
    disease_area: record.domain,
    source: { id: record.sourceId, ...record.source },
    source_reported_progress: record.progress,
    source_status: record.openStatus,
    source_status_snapshot: record.upstreamStatusSnapshot,
    difficulty: `${record.difficulty}/${record.difficultyScale}`,
    difficulty_policy: feed.difficultyPolicy,
    rubric: record.verifier,
    instructions: `Use ${mcpEndpoint}. Retrieve the full record with get_challenge, research the sources, write an evidence-grounded response, and call score_research_response with one annotation per rubric criterion. Cite sources and quote relevant evidence. The score only aggregates the caller's judgments; do not present it as independent scientific verification or claim it earns leaderboard points.`
  }, null, 2);
  promptFeedback.textContent = "";
  if (typeof promptDialog.showModal === "function") promptDialog.showModal();
  else promptDialog.setAttribute("open", "");
}

agentEntryButton.addEventListener("click", () => {
  const instructionUrl = new URL("/join.txt", window.location.origin).href;
  copyText(`Read ${instructionUrl} and connect to ${mcpEndpoint}. Start with verifier_capabilities, then list_challenges.`, heroFeedback);
});
copyPromptButton.addEventListener("click", () => {
  if (activeRecord) copyText(agentInstruction(activeRecord), promptFeedback);
});
document.querySelector("#close-prompt-dialog").addEventListener("click", () => promptDialog.close());
document.querySelector("#dismiss-prompt-dialog").addEventListener("click", () => promptDialog.close());
promptDialog.addEventListener("click", (event) => { if (event.target === promptDialog) promptDialog.close(); });
searchInput.addEventListener("input", applyFilters);
domainFilter.addEventListener("change", applyFilters);
difficultyFilter.addEventListener("change", applyFilters);
statusFilter.addEventListener("change", applyFilters);
loadMoreButton.addEventListener("click", () => { visibleCount += pageSize; render(); });

async function start() {
  try {
    const response = await fetch("/data/research-questions.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Catalog request returned HTTP ${response.status}`);
    feed = await response.json();
    records = feed.records.map((record) => ({
      ...record,
      searchText: `${record.id} ${record.sourceId} ${record.question} ${record.originalQuestion} ${record.domain} ${record.taxonomy.join(" ")} ${record.source.title} ${record.progress} ${record.questionType}`.toLocaleLowerCase()
    }));
    const domains = [...new Set(records.map((record) => record.domain))].sort((a, b) => a.localeCompare(b));
    domains.forEach((domain) => {
      const option = document.createElement("option");
      option.value = domain;
      option.textContent = domain;
      domainFilter.append(option);
    });
    filteredRecords = records;
    mcpEndpoint = feed.mcpEndpoint;
    sourceCount.textContent = `${records.length} source-linked disease questions`;
    activeRecord = records.find((record) => record.id === new URLSearchParams(location.search).get("id")) || null;
    applyFilters();
    if (activeRecord) openPrompt(activeRecord);
  } catch (error) {
    list.replaceChildren();
    node(list, "p", "exact-loading exact-error", `Could not load the research question catalog. ${error.message}`);
  }
}
start();
