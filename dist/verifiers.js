import { verifyResearchCertificate } from "/verifiers-runtime/checkers.js";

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

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
  status.textContent = "Checking exact arithmetic…";
  scope.textContent = "";
  lastReceipt = null;
  downloadButton.disabled = true;
  const result = verifyResearchCertificate(envelope);
  if (result.state !== "certificate_verified") {
    status.textContent = `Rejected or inconclusive: ${result.error}`;
    scope.textContent = "No certificate receipt was created.";
    details.hidden = true;
    return;
  }
  const statementBody = { profileId: envelope.profileId, claimType: envelope.claimType, statement: envelope.statement.trim(), input: envelope.input };
  const receipt = {
    receiptSchemaVersion: 1,
    ...result,
    statementHash: await sha256(statementBody),
    inputHash: await sha256(envelope.input),
    certificateHash: await sha256(envelope.certificate),
    receiptNote: "Unsigned local result. Re-run against the checked-in verifier or attach this certificate to a pull request for public CI validation."
  };
  lastReceipt = receipt;
  status.textContent = `Certificate verified · ${result.verifierId} ${result.verifierVersion}`;
  scope.textContent = `${result.checkedClaim} Scope: ${result.scope}`;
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
    const [profileResponse, capabilityResponse, exampleResponse] = await Promise.all([
      fetch("/data/research-verifier-profiles.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-capabilities.json", { cache: "no-cache" }),
      fetch("/data/research-verifier-examples.json", { cache: "no-cache" })
    ]);
    if (![profileResponse, capabilityResponse, exampleResponse].every((response) => response.ok)) throw new Error("Could not load verifier registries.");
    const [registry, capabilityData, exampleData] = await Promise.all([profileResponse.json(), capabilityResponse.json(), exampleResponse.json()]);
    profiles = registry.profiles.map((profile) => ({ ...profile, checker: { ...profile.checker, ...capabilityData.capabilities[profile.id] } }));
    examples = exampleData.examples;
    document.querySelector("#verifier-version").textContent = capabilityData.verifierVersion;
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
