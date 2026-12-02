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
const exampleIndices = new Map();
let lastReceipt;
let signingKey;

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function decodeBase64Url(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function verifyReceiptSignature(receipt) {
  try {
    const { receiptSignature, ...payload } = receipt;
    if (receiptSignature?.algorithm !== signingKey.algorithm || receiptSignature?.keyId !== signingKey.keyId) return false;
    const key = await crypto.subtle.importKey("raw", decodeBase64Url(signingKey.publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      decodeBase64Url(receiptSignature.value),
      new TextEncoder().encode(canonical(payload))
    );
  } catch {
    return false;
  }
}

function profileById(id) { return profiles.find((profile) => profile.id === id); }

function updateExampleButton(profileId = profileSelect.value) {
  const count = examples.filter((item) => item.profileId === profileId).length;
  const index = exampleIndices.get(profileId);
  document.querySelector("#load-example").textContent = count > 1
    ? index === undefined ? `Load passing example (${count} available)` : `Load next example (${(index + 1) % count + 1}/${count})`
    : "Load passing example";
}

function loadExample(profileId = profileSelect.value, advance = false) {
  const choices = examples.filter((item) => item.profileId === profileId);
  if (!choices.length) return;
  const previous = exampleIndices.get(profileId);
  const index = advance && previous !== undefined ? (previous + 1) % choices.length : previous ?? 0;
  exampleIndices.set(profileId, index);
  const example = choices[index];
  input.value = `${JSON.stringify(example, null, 2)}\n`;
  status.textContent = `Loaded ${example.claimType} example. Run the hosted verifier to check it.`;
  scope.textContent = "";
  lastReceipt = null;
  downloadButton.disabled = true;
  updateExampleButton(profileId);
}

function renderProfiles() {
  const list = document.querySelector("#verifier-profile-list");
  list.replaceChildren();
  for (const profile of profiles) {
    const card = document.createElement("article");
    card.className = "verifier-profile-card";
    const title = document.createElement("h3");
    card.id = profile.id;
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

function renderBackends(backends, targets) {
  const list = document.querySelector("#verifier-backend-list");
  list.replaceChildren();
  for (const backend of backends) {
    const card = document.createElement("article");
    card.className = "verifier-backend-card";
    const title = document.createElement("h3");
    title.textContent = backend.name;
    card.append(title);
    const availability = document.createElement("span");
    availability.className = "verifier-backend-status";
    availability.dataset.status = backend.status;
    availability.textContent = backend.status === "active"
      ? "Available"
      : backend.status === "active-after-target-review"
        ? "Available after statement review"
        : "Planned, not implemented";
    card.append(availability);
    const implementation = document.createElement("p");
    implementation.textContent = backend.implementation;
    card.append(implementation);
    if (backend.evidence) {
      const evidence = document.createElement("p");
      evidence.textContent = `Evidence: ${backend.evidence}`;
      card.append(evidence);
    }
    list.append(card);
  }
  const ready = targets.filter((target) => target.status === "active");
  const open = targets.filter((target) => target.status === "formalization_open");
  const availability = document.querySelector("#lean-target-status");
  availability.textContent = ready.length
    ? `${ready.length} frozen Lean target${ready.length === 1 ? " is" : "s are"} ready for proof submissions.`
    : open.length
      ? `No biological theorem is proof-ready yet. Formalization is open for ${open.map((target) => target.problemId).join(", ")}; a source-reviewed Lean statement must be merged before proof submissions are accepted.`
      : "No biological theorem is currently registered for Lean proof submissions.";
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
  if (!await verifyReceiptSignature(receipt)) {
    status.textContent = "The checker accepted this certificate, but its receipt signature could not be verified.";
    scope.textContent = "No trusted receipt was created. Check the published signing key and try again.";
    details.hidden = true;
    return;
  }
  lastReceipt = receipt;
  status.textContent = `Hosted certificate verified · signed ${receipt.receiptSignature.keyId}`;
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
    const [profileResponse, capabilityResponse, exampleResponse, serviceResponse, signingKeyResponse, targetResponse] = await Promise.all([
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-capabilities.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-examples.json", { cache: "no-cache" }),
      fetch("/api/research/verify", { cache: "no-store" }),
      fetch("/data/research-verifier-key.json", { cache: "no-cache" }),
      fetch("/data/formalized-lean-targets.json", { cache: "no-cache" })
    ]);
    if (![profileResponse, capabilityResponse, exampleResponse, serviceResponse, signingKeyResponse, targetResponse].every((response) => response.ok)) throw new Error("Could not load verifier registries, signing key, or hosted verification API.");
    const [registry, capabilityData, exampleData, serviceInfo, publishedKey, targetRegistry] = await Promise.all([profileResponse.json(), capabilityResponse.json(), exampleResponse.json(), serviceResponse.json(), signingKeyResponse.json(), targetResponse.json()]);
    if (serviceInfo.status !== "ready" || serviceInfo.verifierVersion !== capabilityData.verifierVersion) throw new Error("Hosted verifier version does not match the published capability registry.");
    if (serviceInfo.signingKey?.keyId !== publishedKey.keyId || serviceInfo.signingKey?.publicKey !== publishedKey.publicKey) throw new Error("Hosted verifier signing key does not match the published public key.");
    signingKey = publishedKey;
    profiles = registry.profiles.map((profile) => ({ ...profile, checker: { ...profile.checker, ...capabilityData.capabilities[profile.id] } }));
    examples = exampleData.examples;
    document.querySelector("#verifier-version").textContent = `${serviceInfo.verifierVersion} · hosted`;
    renderBackends(serviceInfo.backends || [], targetRegistry.targets || []);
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
    profileSelect.addEventListener("change", () => {
      updateProfileDescription();
      updateExampleButton();
    });
    updateExampleButton();
    document.querySelector("#load-example").addEventListener("click", () => loadExample(profileSelect.value, true));
    document.querySelector("#run-verifier").addEventListener("click", runCheck);
    downloadButton.addEventListener("click", downloadReceipt);
    if (location.hash) loadExample(profileSelect.value);
  } catch (error) {
    status.textContent = `Verifier lab unavailable. ${error.message}`;
  }
}

start();
