const profileSelect = document.querySelector("#verifier-profile");
const description = document.querySelector("#profile-description");
const input = document.querySelector("#certificate-input");
const status = document.querySelector("#result-status");
const scope = document.querySelector("#result-scope");
const details = document.querySelector("#receipt-details");
const receiptOutput = document.querySelector("#receipt-output");
const downloadButton = document.querySelector("#download-receipt");
let profiles = [];
let examples = [];
let lastReceipt;

function profileById(id) { return profiles.find((profile) => profile.id === id); }

function loadExample(profileId = profileSelect.value) {
  const example = examples.find((item) => item.profileId === profileId);
  if (!example) return;
  input.value = `${JSON.stringify(example, null, 2)}\n`;
  status.textContent = "Example loaded. Run the checker to verify it.";
  scope.textContent = "";
  lastReceipt = null;
  downloadButton.disabled = true;
}

function renderProfiles() {
  const list = document.querySelector("#verifier-profile-list");
  list.replaceChildren();
  for (const profile of profiles) {
    const card = document.createElement("article");
    card.className = "verifier-profile-card";
    const title = document.createElement("h3");
    title.textContent = profile.id.replaceAll("-", " ");
    card.append(title);
    const area = document.createElement("p");
    area.className = "verifier-profile-area";
    area.textContent = profile.areas.join(" · ");
    card.append(area);
    const available = document.createElement("p");
    available.className = "verifier-profile-available";
    available.textContent = `Runnable claim: ${profile.checker.claimTypes.join(", ")}`;
    card.append(available);
    const scopeText = document.createElement("p");
    scopeText.textContent = profile.checker.boundedScope;
    card.append(scopeText);
    const limit = document.createElement("p");
    limit.className = "verifier-profile-limit";
    limit.textContent = `General limit: ${profile.mustNotClaim}`;
    card.append(limit);
    list.append(card);
  }
}

function updateProfileDescription() {
  const profile = profileById(profileSelect.value);
  description.textContent = profile ? `${profile.checker.boundedScope} ${profile.mustNotClaim}` : "";
}

async function runCheck() {
  let envelope;
  try { envelope = JSON.parse(input.value); }
  catch { status.textContent = "Rejected: input is not valid JSON."; scope.textContent = ""; return; }
  if (new TextEncoder().encode(input.value).length > 128_000) {
    status.textContent = "Rejected: certificate exceeds the 128 KB limit.";
    scope.textContent = "";
    return;
  }
  scope.textContent = "";
  lastReceipt = null;
  downloadButton.disabled = true;
  status.textContent = "Sending certificate to the hosted verifier…";
  let response;
  try {
    response = await fetch("/api/research/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: input.value,
      cache: "no-store"
    });
  } catch {
    status.textContent = "Hosted verifier unavailable. Try again later or use the repository CLI.";
    scope.textContent = "The browser does not run a fallback checker.";
    details.hidden = true;
    return;
  }
  let receipt;
  try { receipt = await response.json(); }
  catch {
    status.textContent = "Hosted verifier returned an unreadable response.";
    scope.textContent = "No receipt was created.";
    details.hidden = true;
    return;
  }
  if (!response.ok || receipt.state !== "certificate_verified") {
    status.textContent = `Rejected or inconclusive: ${receipt.error || "The verifier could not accept this certificate."}`;
    scope.textContent = "No certificate receipt was created.";
    details.hidden = true;
    return;
  }
  lastReceipt = receipt;
  status.textContent = `Hosted certificate verified · ${receipt.verifierId} ${receipt.verifierVersion}`;
  scope.textContent = `${receipt.checkedClaim} Scope: ${receipt.scope}`;
  receiptOutput.textContent = JSON.stringify(receipt, null, 2);
  details.hidden = false;
  downloadButton.disabled = false;
}

function downloadReceipt() {
  if (!lastReceipt) return;
  const blob = new Blob([`${JSON.stringify(lastReceipt, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `msss-${lastReceipt.verifierId}-receipt.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function start() {
  try {
    const [profileResponse, capabilityResponse, exampleResponse, serviceResponse] = await Promise.all([
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-capabilities.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-examples.json", { cache: "no-cache" }),
      fetch("/api/research/verify", { cache: "no-store" })
    ]);
    if (![profileResponse, capabilityResponse, exampleResponse, serviceResponse].every((response) => response.ok)) throw new Error("Could not load verifier registries or reach the hosted verification API.");
    const [registry, capabilityData, exampleData, serviceInfo] = await Promise.all([profileResponse.json(), capabilityResponse.json(), exampleResponse.json(), serviceResponse.json()]);
    if (serviceInfo.status !== "ready" || serviceInfo.verifierVersion !== capabilityData.verifierVersion) throw new Error("Hosted verifier version does not match the published capability registry.");
    profiles = registry.profiles.map((profile) => ({ ...profile, checker: { ...profile.checker, ...capabilityData.capabilities[profile.id] } }));
    examples = exampleData.examples;
    document.querySelector("#verifier-version").textContent = `${serviceInfo.verifierVersion} · hosted`;
    for (const profile of profiles) {
      const option = document.createElement("option");
      option.value = profile.id;
      option.textContent = profile.id.replaceAll("-", " ");
      profileSelect.append(option);
    }
    renderProfiles();
    updateProfileDescription();
    if (location.hash) profileSelect.value = decodeURIComponent(location.hash.slice(1));
    if (!profileById(profileSelect.value)) profileSelect.selectedIndex = 0;
    updateProfileDescription();
    profileSelect.addEventListener("change", updateProfileDescription);
    document.querySelector("#load-example").addEventListener("click", () => loadExample());
    document.querySelector("#run-verifier").addEventListener("click", runCheck);
    downloadButton.addEventListener("click", downloadReceipt);
    if (location.hash) loadExample(profileSelect.value);
  } catch (error) {
    status.textContent = `Verifier lab unavailable. ${error.message}`;
  }
}

start();
