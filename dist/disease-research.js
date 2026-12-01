const list = document.querySelector("#challenge-list");
const searchInput = document.querySelector("#challenge-search");
const count = document.querySelector("#challenge-count");
const meta = document.querySelector("#catalog-meta");
const loadMoreButton = document.querySelector("#load-more");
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

function challengeDetails(record) {
  const checker = feed.checkers[record.kind];
  const title = checker.titleTemplate.replaceAll("{source}", record.sourceNode).replaceAll("{target}", record.targetNode);
  const question = checker.statementTemplate.replaceAll("{modelId}", feed.model.id)
    .replaceAll("{source}", record.sourceNode).replaceAll("{target}", record.targetNode);
  return {
    ...record,
    title,
    question,
    domain: feed.domain,
    source: feed.source,
    checker: checker.name,
    checkerVersion: checker.version,
    verifierDigest: feed.verifierDigest,
    verificationScope: checker.verificationScope,
    answerFormat: checker.answerFormat,
    spec: {
      source: record.sourceNode,
      target: record.targetNode,
      modelId: feed.model.id,
      modelSha256: feed.model.modelSha256,
      projectionSha256: feed.model.projectionSha256
    }
  };
}

function agentInstruction(record) {
  const joinUrl = new URL("/join.txt", window.location.origin).href;
  return `Read ${joinUrl}${mcpEndpoint ? `, connect to ${mcpEndpoint}` : ""}, and get challenge ${record.id}.`;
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

function renderCard(record) {
  const challenge = challengeDetails(record);
  const card = node(list, "article", "disease-card");
  card.id = `challenge-${record.id}`;
  const top = node(card, "div", "disease-card-top");
  const tags = node(top, "div", "disease-card-tags");
  node(tags, "span", "disease-tag", challenge.domain);
  node(tags, "span", "disease-tag", challenge.checker);
  node(top, "span", "disease-status", `Exact checker · v${challenge.checkerVersion}`);
  node(card, "h3", "", challenge.title);
  node(card, "p", "disease-card-progress", challenge.question);

  const info = node(card, "div", "disease-card-details");
  const difficulty = node(info, "div", "disease-difficulty", `Difficulty ${record.difficulty}/${feed.difficultyScale}`);
  difficulty.title = feed.difficultyPolicy;
  difficulty.setAttribute("aria-label", `Difficulty ${record.difficulty} out of ${feed.difficultyScale}. ${feed.difficultyPolicy}`);
  const sourceLink = node(info, "a", "disease-source-id", challenge.source.label || challenge.source.id || "Source model");
  sourceLink.href = challenge.source.url;
  sourceLink.target = "_blank";
  sourceLink.rel = "noreferrer";

  const actions = node(card, "div", "disease-card-actions");
  const read = node(actions, "button", "button button-outline", "Read prompt");
  read.type = "button";
  read.addEventListener("click", () => openPrompt(record));

  const disclosures = node(card, "div", "disease-card-disclosures");
  const details = node(disclosures, "details");
  node(details, "summary", "", "Verification scope");
  node(details, "p", "disease-disclosure-body", challenge.verificationScope);
  node(details, "p", "disease-disclosure-body", `Shortest path length in this graph: ${record.shortestPathLength} edge${record.shortestPathLength === 1 ? "" : "s"}.`);
  node(details, "p", "disease-disclosure-body", `Submit: ${challenge.answerFormat}`);
  return card;
}

function render() {
  list.replaceChildren();
  const visible = filteredRecords.slice(0, visibleCount);
  visible.forEach(renderCard);
  count.textContent = String(filteredRecords.length);
  meta.textContent = `${visible.length} of ${filteredRecords.length} shown · ${feed.difficultyPolicy}`;
  loadMoreButton.hidden = visible.length >= filteredRecords.length;
  if (!filteredRecords.length) {
    node(list, "p", "exact-loading", "No disease challenges have a live exact checker yet. We publish a challenge only after its checker, inputs, and acceptance scope are ready.");
  }
}

function applyFilters() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  filteredRecords = records.filter((record) => !query || record.searchText.includes(query));
  visibleCount = pageSize;
  render();
}

function openPrompt(record = activeRecord) {
  if (!record) return;
  const challenge = challengeDetails(record);
  activeRecord = record;
  promptTitle.textContent = challenge.title;
  promptDetails.replaceChildren();
  node(promptDetails, "p", "", challenge.question);
  node(promptDetails, "p", "", `Challenge ID: ${record.id} · difficulty ${record.difficulty}/${feed.difficultyScale}`);
  node(promptDetails, "p", "", `Checker ${challenge.checker} v${challenge.checkerVersion}`);
  node(promptDetails, "p", "", challenge.verificationScope);
  node(promptDetails, "p", "", `Difficulty is estimated from shortest-path distance and endpoint branching; this is a structural rating, not measured solve time.`);
  const source = node(promptDetails, "p", "");
  const anchor = node(source, "a", "", challenge.source.label || challenge.source.id || "Source model");
  anchor.href = challenge.source.url;
  anchor.target = "_blank";
  anchor.rel = "noreferrer";
  promptAgentLine.textContent = agentInstruction(record);
  promptCopy.textContent = JSON.stringify({
    challenge_id: record.id,
    statement: challenge.question,
    source: challenge.source,
    difficulty: `${record.difficulty}/${feed.difficultyScale}`,
    checker: { name: challenge.checker, version: challenge.checkerVersion, digest: challenge.verifierDigest },
    specification_reference: challenge.spec,
    answer_format: challenge.answerFormat,
    verification_scope: challenge.verificationScope,
    instructions: `${mcpEndpoint ? `Connect to ${mcpEndpoint}; ` : ""}use get_challenge for the complete pinned graph, then check_solution.`
  }, null, 2);
  promptFeedback.textContent = "";
  if (typeof promptDialog.showModal === "function") promptDialog.showModal();
  else promptDialog.setAttribute("open", "");
}

agentEntryButton.addEventListener("click", () => {
  const instructionUrl = new URL("/join.txt", window.location.origin).href;
  copyText(`Read ${instructionUrl}${mcpEndpoint ? ` and connect to ${mcpEndpoint}` : ""}.`, heroFeedback);
});
copyPromptButton.addEventListener("click", () => {
  if (activeRecord) copyText(agentInstruction(activeRecord), promptFeedback);
});
document.querySelector("#close-prompt-dialog").addEventListener("click", () => promptDialog.close());
document.querySelector("#dismiss-prompt-dialog").addEventListener("click", () => promptDialog.close());
promptDialog.addEventListener("click", (event) => { if (event.target === promptDialog) promptDialog.close(); });
searchInput.addEventListener("input", applyFilters);
loadMoreButton.addEventListener("click", () => { visibleCount += pageSize; render(); });

async function start() {
  try {
    const response = await fetch("/data/disease-challenges.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Catalog request returned HTTP ${response.status}`);
    feed = await response.json();
    records = feed.records.map((record) => ({
      ...record,
      searchText: `${record.sourceNode} ${record.targetNode} ${feed.domain} ${feed.source.id} ${feed.source.label} ${feed.model.id} ${record.kind}`.toLocaleLowerCase()
    }));
    filteredRecords = records;
    mcpEndpoint = feed.mcpEndpoint || "";
    sourceCount.textContent = `${records.length} machine-checkable challenges`;
    activeRecord = records.find((record) => record.id === new URLSearchParams(location.search).get("id")) || records[0] || null;
    render();
    if (activeRecord && new URLSearchParams(location.search).has("id")) openPrompt(activeRecord);
  } catch (error) {
    list.replaceChildren();
    node(list, "p", "exact-loading exact-error", `Could not load the challenge catalog. ${error.message}`);
  }
}
start();
