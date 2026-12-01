import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import pg from "pg";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));
const challengeFeedFile = resolve(projectRoot, "dist/data/disease-challenges.json");
const exactVerifierIds = new Set(existsSync(challengeFeedFile)
  ? JSON.parse(readFileSync(challengeFeedFile, "utf8")).records.map((challenge) => challenge.id)
  : []);
const dataFile = resolve(projectRoot, "data/research.json");
const problemsFile = resolve(projectRoot, "data/problems.json");
const recentResultsFile = resolve(projectRoot, "data/recent-results.json");
const broadCatalogFile = resolve(projectRoot, "data/lefttosolve-catalog.ndjson");
const broadCatalogManifestFile = resolve(projectRoot, "data/lefttosolve-catalog-manifest.json");
const schemaFile = resolve(projectRoot, "db/schema.sql");
const databaseUrl = process.env.DATABASE_URL || "postgres://godshomework:local-dev-only@127.0.0.1:55432/godshomework";
const databasePool = new pg.Pool({ connectionString: databaseUrl, max: 8, connectionTimeoutMillis: 3_000 });
const databaseSchema = readFileSync(schemaFile, "utf8");
const leanRoot = resolve(projectRoot, "lean");
const leanManifestFile = resolve(leanRoot, "lake-manifest.json");
const leanVersion = readFileSync(resolve(leanRoot, "lean-toolchain"), "utf8").trim().split(":").at(-1);
const leanManifest = JSON.parse(readFileSync(leanManifestFile, "utf8"));
const mathlibRevision = leanManifest.packages.find((item) => item.name === "mathlib")?.rev || null;
const leanCacheFile = resolve(leanRoot, ".lake/packages/mathlib/.lake/build/lib/lean/Mathlib.olean");
const leanMaxConcurrent = 2;
const leanMaxQueued = 8;
const leanTimeoutMs = 45_000;
const leanJobs = [];
let activeLeanJobs = 0;
let broadCatalogPromise;

function emptyStore() {
  return { investigations: [], contributions: [], links: [] };
}

function readLegacyStore() {
  if (!existsSync(dataFile)) return emptyStore();
  try {
    const value = JSON.parse(readFileSync(dataFile, "utf8"));
    return {
      investigations: Array.isArray(value.investigations) ? value.investigations : [],
      contributions: Array.isArray(value.contributions) ? value.contributions : [],
      links: Array.isArray(value.links) ? value.links : []
    };
  } catch {
    throw new Error("Local research data could not be read as JSON.");
  }
}

function readProblems() {
  const problems = JSON.parse(readFileSync(problemsFile, "utf8"));
  const recentResults = JSON.parse(readFileSync(recentResultsFile, "utf8"));
  if (!Array.isArray(problems) || !Array.isArray(recentResults)) throw new Error("Problem catalogs must be JSON arrays.");
  return [...problems, ...recentResults].filter((problem) => problem.status === "open"
    && problem.verification?.state === "exact_checker" && exactVerifierIds.has(problem.id));
}

function objectFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    problemId: row.problem_id,
    type: row.type,
    ...(row.type !== "investigation" ? { kind: row.type } : {}),
    title: row.title,
    content: row.content,
    status: row.status,
    verification: row.verification,
    proofArtifact: row.proof_artifact,
    source: row.source,
    author: row.author,
    authorId: row.author_id,
    createdAt: new Date(row.created_at).toISOString()
  };
}

function linkFromRow(row) {
  return {
    id: row.id,
    fromId: row.from_id,
    toId: row.to_id,
    relation: row.relation,
    note: row.note,
    author: row.author,
    authorId: row.author_id,
    createdAt: new Date(row.created_at).toISOString()
  };
}

async function readStore(client = databasePool) {
  const [objectResult, linkResult] = await Promise.all([
    client.query("SELECT * FROM research_objects ORDER BY created_at DESC"),
    client.query("SELECT * FROM research_links ORDER BY created_at DESC")
  ]);
  const objects = objectResult.rows.map(objectFromRow);
  return {
    investigations: objects.filter((item) => item.type === "investigation"),
    contributions: objects.filter((item) => item.type !== "investigation"),
    links: linkResult.rows.map(linkFromRow)
  };
}

async function insertResearchObject(item, client = databasePool) {
  await client.query(
    `INSERT INTO research_objects
      (id, reference, problem_id, type, title, content, status, verification, proof_artifact, source, author, author_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, $13)`,
    [item.id, item.reference, item.problemId, item.type, item.title, item.content, item.status,
      JSON.stringify(item.verification), item.proofArtifact ? JSON.stringify(item.proofArtifact) : null,
      item.source ? JSON.stringify(item.source) : null, item.author, item.authorId || null, item.createdAt]
  );
}

async function initializeDatabase() {
  await databasePool.query(databaseSchema);
  const count = await databasePool.query("SELECT count(*)::int AS total FROM research_objects");
  if (count.rows[0].total !== 0) return;
  const legacy = readLegacyStore();
  if (!legacy.investigations.length && !legacy.contributions.length && !legacy.links.length) return;
  const client = await databasePool.connect();
  try {
    await client.query("BEGIN");
    for (const item of [...legacy.investigations, ...legacy.contributions]) {
      const type = item.type || item.kind || "investigation";
      await insertResearchObject({
        ...item,
        id: item.id || randomUUID(),
        reference: item.reference || `GH-${kindCodes[type] || "OBJ"}-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
        type,
        problemId: item.problemId,
        status: item.status || (type === "investigation" ? "active" : "submitted"),
        verification: item.verification || { state: "not_checked", method: null, evidence: [] },
        proofArtifact: item.proofArtifact || null,
        source: item.source || null,
        author: item.author || "Local participant",
        createdAt: item.createdAt || new Date().toISOString()
      }, client);
    }
    for (const link of legacy.links) {
      await client.query(
        "INSERT INTO research_links (id, from_id, to_id, relation, note, author, author_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [link.id || randomUUID(), link.fromId, link.toId, link.relation, link.note || "", link.author || "Local participant", link.authorId || null, link.createdAt || new Date().toISOString()]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function readRequestBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 64_000) {
        rejectBody(new Error("Request is too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolveBody(JSON.parse(raw || "{}")); }
      catch { rejectBody(new Error("Request body must be valid JSON.")); }
    });
    req.on("error", rejectBody);
  });
}

function cleanString(value, maximum) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

async function readBroadCatalog() {
  if (!broadCatalogPromise) {
    broadCatalogPromise = readFile(broadCatalogFile, "utf8").then((text) => {
      const entries = [];
      const fields = new Set();
      const sources = new Set();
      const kinds = new Map();
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        let item;
        try { item = JSON.parse(line); }
        catch { continue; }
        if (!item?.id || !item?.title) continue;
        const normalized = {
          id: String(item.id),
          title: String(item.title),
          source: String(item.source || "Unattributed source"),
          kind: String(item.kind || "unknown"),
          fields: Array.isArray(item.fields) ? item.fields.map(String) : [],
          difficulty: item.difficulty !== null && item.difficulty !== undefined && item.difficulty !== "" && Number.isFinite(Number(item.difficulty))
            ? Number(item.difficulty)
            : null,
          prize: item.prize ?? null,
          solved: Boolean(item.solved),
          _search: `${item.id} ${item.title} ${item.excerpt || ""} ${item.source || ""} ${(item.fields || []).join(" ")}`.toLocaleLowerCase()
        };
        normalized.fields.forEach((field) => fields.add(field));
        sources.add(normalized.source);
        kinds.set(normalized.kind, (kinds.get(normalized.kind) || 0) + 1);
        entries.push(normalized);
      }
      return { entries, fields: [...fields].sort(), sources: [...sources].sort(), kinds: Object.fromEntries(kinds) };
    }).catch((error) => {
      broadCatalogPromise = null;
      throw error;
    });
  }
  return broadCatalogPromise;
}

async function queryBroadCatalog(searchParams) {
  const catalog = await readBroadCatalog();
  const query = cleanString(searchParams.get("q"), 120).toLocaleLowerCase().replace(/\s+/g, " ");
  const terms = query.split(" ").filter(Boolean);
  const kind = cleanString(searchParams.get("kind"), 32) || "open";
  const field = cleanString(searchParams.get("field"), 100);
  const source = cleanString(searchParams.get("source"), 160);
  const sort = cleanString(searchParams.get("sort"), 24) || (query ? "relevance" : "source");
  const allowedKinds = new Set(["all", "open", "unformalized", "known", "warmup"]);
  if (!allowedKinds.has(kind)) throw Object.assign(new Error("Choose a supported source catalog category."), { statusCode: 400 });
  if (!new Set(["source", "relevance", "easiest", "hardest", "prize"]).has(sort)) {
    throw Object.assign(new Error("Choose a supported catalog sort order."), { statusCode: 400 });
  }
  const page = Math.max(1, Math.min(100_000, Number.parseInt(searchParams.get("page") || "1", 10) || 1));
  const parsedLimit = Number.parseInt(searchParams.get("limit") || "40", 10);
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(100, parsedLimit)) : 40;
  const matched = [];
  for (const item of catalog.entries) {
    if (kind !== "all" && item.kind !== kind) continue;
    if (field && !item.fields.includes(field)) continue;
    if (source && item.source !== source) continue;
    if (terms.some((term) => !item._search.includes(term))) continue;
    let rank = 0;
    if (query) {
      const title = item.title.toLocaleLowerCase();
      const id = item.id.toLocaleLowerCase();
      if (title === query) rank += 100;
      else if (title.startsWith(query)) rank += 60;
      else if (title.includes(query)) rank += 35;
      if (id === query) rank += 90;
      else if (id.includes(query)) rank += 25;
      if (item.source.toLocaleLowerCase().includes(query)) rank += 12;
      if (item.fields.some((value) => value.toLocaleLowerCase().includes(query))) rank += 10;
      rank += terms.reduce((score, term) => score + (title.includes(term) ? 8 : 0), 0);
    }
    matched.push({ item, rank });
  }
  if (sort === "relevance" && query) matched.sort((a, b) => b.rank - a.rank || a.item.title.localeCompare(b.item.title));
  if (sort === "easiest") matched.sort((a, b) => (a.item.difficulty ?? Number.MAX_SAFE_INTEGER) - (b.item.difficulty ?? Number.MAX_SAFE_INTEGER) || a.item.title.localeCompare(b.item.title));
  if (sort === "hardest") matched.sort((a, b) => (b.item.difficulty ?? -1) - (a.item.difficulty ?? -1) || a.item.title.localeCompare(b.item.title));
  if (sort === "prize") matched.sort((a, b) => String(b.item.prize || "").localeCompare(String(a.item.prize || "")) || a.item.title.localeCompare(b.item.title));
  const localIds = new Set(readProblems().map((problem) => problem.id));
  const snapshot = existsSync(broadCatalogManifestFile)
    ? JSON.parse(readFileSync(broadCatalogManifestFile, "utf8"))
    : { source: "Left to Solve catalog API", fetchedAt: null, total: catalog.entries.length };
  const items = matched.slice((page - 1) * limit, page * limit).map(({ item }) => ({
    id: item.id,
    title: item.title,
    source: item.source,
    kind: item.kind,
    fields: item.fields,
    difficulty: item.difficulty,
    prize: item.prize,
    solvedAtSnapshot: item.solved,
    sourceRecordUrl: `https://lefttosolve.com/api/problems/${encodeURIComponent(item.id)}`,
    localWorkspaceUrl: localIds.has(item.id) ? `/problem.html?id=${encodeURIComponent(item.id)}` : null
  }));
  return {
    query,
    kind,
    field: field || null,
    source: source || null,
    sort,
    page,
    limit,
    total: matched.length,
    pages: Math.ceil(matched.length / limit),
    items,
    facets: { fields: catalog.fields, sources: catalog.sources, kinds: catalog.kinds },
    snapshot: {
      source: snapshot.source,
      fetchedAt: snapshot.fetchedAt,
      total: snapshot.total ?? catalog.entries.length,
      upstream: snapshot.upstream || null
    }
  };
}

async function authenticateAgent(req) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,100})$/i.exec(req.headers.authorization || "");
  if (!match) return null;
  const tokenHash = createHash("sha256").update(match[1]).digest("hex");
  const result = await databasePool.query(
    `SELECT c.id AS credential_id, c.scopes, a.id, a.actor_type, a.display_name
       FROM agent_credentials c JOIN actors a ON a.id = c.actor_id
      WHERE c.token_hash = $1 AND c.revoked_at IS NULL
        AND (c.expires_at IS NULL OR c.expires_at > now()) AND a.disabled_at IS NULL`,
    [tokenHash]
  );
  const row = result.rows[0];
  if (!row) return null;
  await databasePool.query("UPDATE agent_credentials SET last_used_at = now() WHERE id = $1", [row.credential_id]);
  return { id: row.id, type: row.actor_type, displayName: row.display_name, scopes: row.scopes };
}

function requiredScope(method, pathname) {
  if (method === "GET" && (pathname === "/v1/me" || pathname === "/v1/problems" || pathname === "/v1/catalog" || pathname === "/v1/stats" || pathname === "/v1/activity" || pathname === "/v1/requests" || pathname === "/v1/search" || pathname === "/v1/updates" || /^\/v1\/problems\/[A-Za-z0-9._-]+\/research$/.test(pathname))) return "read";
  if (method === "POST" && pathname === "/v1/lean/check") return "lean:check";
  if (/^\/v1\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/claim$/i.test(pathname) && ["POST", "PATCH", "DELETE"].includes(method)) return "contribute";
  if (method === "POST" && /^\/v1\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/resolve$/i.test(pathname)) return "contribute";
  if (method === "POST" && /^\/v1\/problems\/[A-Za-z0-9._-]+\/(investigations|contributions|links)$/.test(pathname)) return "contribute";
  return null;
}

function encodeUpdatesCursor(sequence) {
  return `ghu1.${Buffer.from(String(sequence)).toString("base64url")}`;
}

function decodeUpdatesCursor(cursor) {
  const match = /^ghu1\.([A-Za-z0-9_-]{1,64})$/.exec(cursor || "");
  if (!match) return undefined;
  const decoded = Buffer.from(match[1], "base64url").toString("utf8");
  if (!/^(0|[1-9][0-9]{0,18})$/.test(decoded)) return undefined;
  if (BigInt(decoded) > 9_223_372_036_854_775_807n) return undefined;
  if (Buffer.from(decoded).toString("base64url") !== match[1]) return undefined;
  return decoded;
}

function runLean(code) {
  return new Promise((resolveJob, rejectJob) => {
    if (activeLeanJobs >= leanMaxConcurrent && leanJobs.length >= leanMaxQueued) {
      rejectJob(Object.assign(new Error("Lean is busy. Try again shortly."), { statusCode: 429 }));
      return;
    }
    leanJobs.push({ code, resolveJob, rejectJob });
    startLeanJobs();
  });
}

function startLeanJobs() {
  while (activeLeanJobs < leanMaxConcurrent && leanJobs.length) {
    const job = leanJobs.shift();
    activeLeanJobs += 1;
    const startedAt = Date.now();
    const child = spawn("lake", ["env", "lean", "--stdin"], {
      cwd: leanRoot,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, LEAN_NUM_THREADS: "1" }
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeLeanJobs -= 1;
      job.resolveJob({ ...result, elapsedMs: Date.now() - startedAt });
      startLeanJobs();
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ success: false, timedOut: true, diagnostics: "Check exceeded the 45 second interactive limit." });
    }, leanTimeoutMs);
    const collect = (current, chunk) => `${current}${chunk}`.slice(0, 64_000);
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout = collect(stdout, chunk); });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr = collect(stderr, chunk); });
    child.on("error", (error) => finish({ success: false, diagnostics: error.message }));
    child.on("close", (code) => finish({
      success: code === 0,
      timedOut: false,
      diagnostics: [stdout.trim(), stderr.trim()].filter(Boolean).join("\n") || (code === 0 ? "Lean accepted the snippet." : "Lean could not check this snippet.")
    }));
    child.stdin.on("error", () => undefined);
    child.stdin.end(job.code);
  }
}

const contributionKinds = new Set(["note", "claim", "request", "counterexample", "proof"]);
const linkRelations = new Set(["supports", "contradicts", "answers", "depends_on", "related_to"]);
const kindCodes = { investigation: "INV", note: "NOTE", claim: "CLM", request: "REQ", counterexample: "CTR", proof: "PRF" };

function allObjects(store) {
  const problems = readProblems();
  const titles = new Map(problems.map((problem) => [problem.id, problem.title]));
  return [
    ...store.investigations.map((item) => ({ ...item, type: "investigation", kind: "investigation" })),
    ...store.contributions.map((item) => ({ ...item, type: item.kind || "note" }))
  ].map((item) => {
    item.reference ||= `GH-${kindCodes[item.type] || "OBJ"}-${item.id.replaceAll("-", "").slice(0, 10).toUpperCase()}`;
    item.status ||= item.type === "investigation" ? "active" : ({ claim: "proposed", request: "open", counterexample: "proposed", proof: "submitted" }[item.type] || "recorded");
    item.verification ||= ["claim", "counterexample", "proof"].includes(item.type)
      ? { state: "not_checked", method: null, evidence: [] }
      : { state: "not_applicable", method: null, evidence: [] };
    item.source ||= null;
    item.problemTitle = titles.get(item.problemId) || "Unknown problem";
    return item;
  });
}

function sourceFromBody(body) {
  const label = cleanString(body.sourceLabel, 180);
  const url = cleanString(body.sourceUrl, 2_048);
  if (!label && !url) return null;
  if (!label || !url) throw new Error("Add both a source title and URL, or leave both empty.");
  let parsed;
  try { parsed = new URL(url); }
  catch { throw new Error("Source URL must be a complete http or https URL."); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Source URL must use http or https.");
  return { label, url: parsed.href, attribution: "user_supplied_unverified" };
}

function makeObject({ problemId, title, content, type, source, proofArtifact = null, actor = null }) {
  const id = randomUUID();
  return {
    id,
    reference: `GH-${kindCodes[type] || "OBJ"}-${id.replaceAll("-", "").slice(0, 10).toUpperCase()}`,
    problemId,
    type,
    ...(type !== "investigation" ? { kind: type } : {}),
    title,
    content,
    status: type === "investigation" ? "active" : ({ claim: "proposed", request: "open", counterexample: "proposed", proof: "submitted" }[type] || "recorded"),
    verification: ["claim", "counterexample", "proof"].includes(type)
      ? { state: "not_checked", method: null, evidence: [] }
      : { state: "not_applicable", method: null, evidence: [] },
    ...(proofArtifact ? { proofArtifact } : {}),
    source,
    author: actor?.displayName || "Local participant",
    authorId: actor?.id || null,
    createdAt: new Date().toISOString()
  };
}

function claimFromRow(row, displayName) {
  return {
    id: row.id,
    requestId: row.request_id,
    agent: displayName,
    claimedAt: new Date(row.claimed_at).toISOString(),
    renewedAt: new Date(row.renewed_at).toISOString(),
    leaseExpiresAt: new Date(row.lease_expires_at).toISOString(),
    ...(row.released_at ? { releasedAt: new Date(row.released_at).toISOString() } : {}),
    ...(row.completed_at ? { completedAt: new Date(row.completed_at).toISOString() } : {})
  };
}

async function handleRequestWorkflow(req, res, actor, requestId, operation) {
  let body = {};
  if (operation === "resolve") {
    try { body = await readRequestBody(req); }
    catch (error) { return sendJson(res, error.message === "Request is too large." ? 413 : 400, { error: error.message }); }
  }
  const summary = operation === "resolve" ? cleanString(body.summary, 8_000) : "";
  if (operation === "resolve" && summary.length < 20) {
    return sendJson(res, 400, { error: "Add a resolution summary with at least 20 characters." });
  }

  const client = await databasePool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const found = await client.query("SELECT * FROM research_objects WHERE id = $1 FOR UPDATE", [requestId]);
    const request = found.rows[0];
    if (!request || request.type !== "request") throw Object.assign(new Error("Open request not found."), { statusCode: 404 });
    if (request.status !== "open") throw Object.assign(new Error("This request is no longer open."), { statusCode: 409 });

    if (operation === "claim") {
      await client.query(
        `UPDATE request_claims SET released_at = clock_timestamp()
          WHERE request_id = $1 AND released_at IS NULL AND completed_at IS NULL
            AND lease_expires_at <= clock_timestamp()`,
        [requestId]
      );
      const current = await client.query(
        `SELECT c.*, a.display_name
           FROM request_claims c JOIN actors a ON a.id = c.actor_id
          WHERE c.request_id = $1 AND c.released_at IS NULL AND c.completed_at IS NULL
            AND c.lease_expires_at > clock_timestamp()
          FOR UPDATE OF c`,
        [requestId]
      );
      if (current.rows.length) {
        const row = current.rows[0];
        if (row.actor_id !== actor.id) {
          throw Object.assign(new Error(`This request is claimed by ${row.display_name} until ${new Date(row.lease_expires_at).toISOString()}.`), { statusCode: 409 });
        }
        await client.query("COMMIT");
        return sendJson(res, 200, { status: "claimed", reused: true, claim: claimFromRow(row, row.display_name) });
      }
      const inserted = await client.query(
        `INSERT INTO request_claims (id, request_id, actor_id, claimed_at, renewed_at, lease_expires_at)
         VALUES ($1, $2, $3, clock_timestamp(), clock_timestamp(), clock_timestamp() + interval '30 minutes')
         RETURNING *`,
        [randomUUID(), requestId, actor.id]
      );
      await client.query("COMMIT");
      return sendJson(res, 201, { status: "claimed", reused: false, claim: claimFromRow(inserted.rows[0], actor.displayName) });
    }

    const active = await client.query(
      `SELECT * FROM request_claims
        WHERE request_id = $1 AND actor_id = $2 AND released_at IS NULL AND completed_at IS NULL
          AND lease_expires_at > clock_timestamp()
        FOR UPDATE`,
      [requestId, actor.id]
    );
    if (!active.rows.length) {
      throw Object.assign(new Error("You do not hold an active claim for this request."), { statusCode: 409 });
    }

    if (operation === "renew") {
      const renewed = await client.query(
        `UPDATE request_claims SET renewed_at = clock_timestamp(), lease_expires_at = clock_timestamp() + interval '30 minutes'
          WHERE id = $1 RETURNING *`,
        [active.rows[0].id]
      );
      await client.query("COMMIT");
      return sendJson(res, 200, { status: "claimed", claim: claimFromRow(renewed.rows[0], actor.displayName) });
    }

    if (operation === "release") {
      const released = await client.query(
        "UPDATE request_claims SET released_at = clock_timestamp() WHERE id = $1 RETURNING *",
        [active.rows[0].id]
      );
      await client.query("COMMIT");
      return sendJson(res, 200, { status: "released", claim: claimFromRow(released.rows[0], actor.displayName) });
    }

    if (operation === "resolve") {
      const answer = makeObject({
        problemId: request.problem_id,
        title: cleanString(`Resolution: ${request.title}`, 180),
        content: summary,
        type: "note",
        source: null,
        actor
      });
      await insertResearchObject(answer, client);
      const link = {
        id: randomUUID(), fromId: answer.id, toId: request.id, relation: "answers",
        note: `Resolution submitted by ${actor.displayName} under an active request claim.`,
        author: actor.displayName, authorId: actor.id, createdAt: new Date().toISOString()
      };
      await client.query(
        `INSERT INTO research_links (id, from_id, to_id, relation, note, author, author_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [link.id, link.fromId, link.toId, link.relation, link.note, link.author, link.authorId, link.createdAt]
      );
      const resolved = await client.query(
        "UPDATE research_objects SET status = 'resolved' WHERE id = $1 RETURNING *",
        [request.id]
      );
      const completed = await client.query(
        "UPDATE request_claims SET completed_at = clock_timestamp() WHERE id = $1 RETURNING *",
        [active.rows[0].id]
      );
      await client.query("COMMIT");
      return sendJson(res, 200, {
        status: "resolved",
        request: objectFromRow(resolved.rows[0]),
        answer,
        link,
        claim: claimFromRow(completed.rows[0], actor.displayName)
      });
    }

    throw Object.assign(new Error("Request action not found."), { statusCode: 404 });
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK").catch(() => undefined);
    return sendJson(res, error.statusCode || 500, { error: error.message || "Could not update this request." });
  } finally {
    client.release();
  }
}

export function localResearchApi() {
  return {
    name: "godshomework-research-api",
    configureServer(server) {
      const databaseReady = initializeDatabase();
      databaseReady.catch((error) => console.error("Monkey See Monkey Solve database could not start:", error.message));
      server.httpServer?.once("close", () => databasePool.end().catch(() => undefined));
      server.middlewares.use("/api", async (req, res, next) => {
        const requestUrl = new URL(req.url || "/", "http://localhost");
        let pathname = requestUrl.pathname;
        if (pathname.startsWith("/v1")) return sendJson(res, 410, { error: "The broad research API is retired. Use the exact economics challenge checker." });
        if (pathname === "/stats" || pathname === "/activity" || pathname === "/requests"
          || pathname.includes("/research") || pathname.endsWith("/investigations")
          || pathname.endsWith("/contributions") || pathname.endsWith("/links")) {
          return sendJson(res, 410, { error: "Research workspaces are retired. Use the exact economics challenge checker." });
        }
        if (pathname.startsWith("/v1/")) {
          if (pathname === "/v1/health" && req.method === "GET") {
            try {
              await databaseReady;
              return sendJson(res, 200, { status: "ok", apiVersion: "v1", storage: "postgres" });
            } catch {
              return sendJson(res, 503, { error: "The research API is not ready." });
            }
          }
          try {
            await databaseReady;
            const actor = await authenticateAgent(req);
            if (!actor) return sendJson(res, 401, { error: "A valid Monkey See Monkey Solve bearer token is required." });
            const scope = requiredScope(req.method, pathname);
            if (!scope) return sendJson(res, 404, { error: "Versioned API route not found." });
            if (!actor.scopes.includes(scope)) return sendJson(res, 403, { error: `This agent credential does not include the ${scope} scope.` });
            if (pathname === "/v1/me") return sendJson(res, 200, { id: actor.id, type: actor.type, displayName: actor.displayName, scopes: actor.scopes });
            if (pathname === "/v1/catalog") return sendJson(res, 410, { error: "The broad catalog is retired. Use exact economics challenges with active checkers." });
            if (pathname === "/v1/updates" && req.method === "GET") {
              const rawCursor = requestUrl.searchParams.get("cursor");
              const cursor = rawCursor === null ? null : decodeUpdatesCursor(rawCursor);
              if (rawCursor !== null && cursor === undefined) {
                return sendJson(res, 400, { error: "Updates cursor is invalid. Use the cursor returned by this endpoint." });
              }
              const problemId = cleanString(requestUrl.searchParams.get("problemId"), 100) || null;
              const problems = readProblems();
              if (problemId && !problems.some((problem) => problem.id === problemId)) {
                return sendJson(res, 404, { error: "Problem not found." });
              }
              const parsedLimit = Number.parseInt(requestUrl.searchParams.get("limit") || "20", 10);
              const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(100, parsedLimit)) : 20;
              try {
                const watermarkResult = await databasePool.query(
                  "SELECT COALESCE(MAX(sequence), 0)::text AS sequence FROM research_updates"
                );
                const watermark = watermarkResult.rows[0].sequence;
                const initialRead = cursor === null;
                const cursorValue = initialRead ? watermark : cursor;
                const comparison = initialRead ? "u.sequence <= $1::bigint" : "u.sequence > $1::bigint";
                const order = initialRead ? "DESC" : "ASC";
                const result = await databasePool.query(
                  `SELECT u.sequence::text AS sequence, u.event_type, u.problem_ids, u.created_at,
                          record.id::text AS record_id, record.reference AS record_reference,
                          record.problem_id AS record_problem_id, record.type AS record_type,
                          record.title AS record_title, left(record.content, 1200) AS record_content_excerpt,
                          length(record.content) > 1200 AS record_content_truncated,
                          record.status AS record_status, record.verification AS record_verification,
                          record.source AS record_source, record.author AS record_author,
                          record.proof_artifact IS NOT NULL AS proof_artifact_available,
                          link.id::text AS link_id, link.relation AS link_relation,
                          left(link.note, 500) AS link_note_excerpt, length(link.note) > 500 AS link_note_truncated,
                          link.author AS link_author,
                          source_record.id::text AS source_id, source_record.reference AS source_reference,
                          source_record.title AS source_title, source_record.problem_id AS source_problem_id,
                          target_record.id::text AS target_id, target_record.reference AS target_reference,
                          target_record.title AS target_title, target_record.problem_id AS target_problem_id
                     FROM research_updates u
                     LEFT JOIN research_objects record
                       ON u.event_type IN ('research_record_created', 'research_record_updated') AND record.id = u.entity_id
                     LEFT JOIN research_links link
                       ON u.event_type = 'research_link_created' AND link.id = u.entity_id
                     LEFT JOIN research_objects source_record ON source_record.id = link.from_id
                     LEFT JOIN research_objects target_record ON target_record.id = link.to_id
                    WHERE ${comparison}
                      AND ($2::text IS NULL OR u.problem_ids @> ARRAY[$2::text])
                    ORDER BY u.sequence ${order}
                    LIMIT $3::int`,
                  [cursorValue, problemId, initialRead ? limit : limit + 1]
                );
                const hasMore = !initialRead && result.rows.length > limit;
                const rows = result.rows.slice(0, limit);
                if (initialRead) rows.reverse();
                const titles = new Map(problems.map((problem) => [problem.id, problem.title]));
                const events = rows.map((row) => {
                  const problemsInEvent = (row.problem_ids || []).map((id) => ({ id, title: titles.get(id) || "Unknown problem" }));
                  const event = {
                    eventId: row.record_id || row.link_id,
                    eventType: row.event_type,
                    createdAt: new Date(row.created_at).toISOString(),
                    problems: problemsInEvent
                  };
                  if (row.event_type !== "research_link_created") {
                    const problemTitle = titles.get(row.record_problem_id) || "Unknown problem";
                    Object.assign(event, {
                      problemId: row.record_problem_id,
                      problemTitle,
                      record: {
                        id: row.record_id,
                        reference: row.record_reference,
                        type: row.record_type,
                        title: row.record_title,
                        status: row.record_status,
                        verification: row.record_verification,
                        author: row.record_author,
                        contentExcerpt: row.record_content_excerpt,
                        contentTruncated: row.record_content_truncated,
                        source: row.record_source,
                        proofArtifactAvailable: row.proof_artifact_available
                      }
                    });
                  } else {
                    Object.assign(event, {
                      link: {
                        id: row.link_id,
                        relation: row.link_relation,
                        noteExcerpt: row.link_note_excerpt,
                        noteTruncated: row.link_note_truncated,
                        author: row.link_author,
                        from: { id: row.source_id, reference: row.source_reference, title: row.source_title, problemId: row.source_problem_id },
                        to: { id: row.target_id, reference: row.target_reference, title: row.target_title, problemId: row.target_problem_id }
                      }
                    });
                  }
                  return event;
                });
                const nextSequence = rows.length ? rows.at(-1).sequence : cursorValue;
                return sendJson(res, 200, {
                  events,
                  nextCursor: encodeUpdatesCursor(initialRead ? watermark : nextSequence),
                  hasMore,
                  baseline: initialRead,
                  serverTime: new Date().toISOString()
                });
              } catch (error) {
                return sendJson(res, 500, { error: error.message || "Research updates could not be loaded." });
              }
            }
            if (pathname === "/v1/search" && req.method === "GET") {
              const query = cleanString(requestUrl.searchParams.get("q"), 160);
              if (query.length < 2) return sendJson(res, 400, { error: "Search query must contain at least two characters." });
              const problemId = cleanString(requestUrl.searchParams.get("problemId"), 100) || null;
              if (problemId && !readProblems().some((problem) => problem.id === problemId)) {
                return sendJson(res, 404, { error: "Problem not found." });
              }
              const requestedKind = cleanString(requestUrl.searchParams.get("kind"), 32);
              const kind = requestedKind || null;
              if (kind && kind !== "investigation" && !contributionKinds.has(kind)) {
                return sendJson(res, 400, { error: "Choose a supported research record type." });
              }
              const parsedLimit = Number.parseInt(requestUrl.searchParams.get("limit") || "20", 10);
              const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(50, parsedLimit)) : 20;
              const { rows } = await databasePool.query(
                `SELECT research_objects.*,
                        ts_rank(search_document, websearch_to_tsquery('simple'::regconfig, $1)) AS rank,
                        (to_tsvector('simple'::regconfig, coalesce(title, '')) @@ websearch_to_tsquery('simple'::regconfig, $1)) AS title_match,
                        (to_tsvector('simple'::regconfig, coalesce(content, '')) @@ websearch_to_tsquery('simple'::regconfig, $1)) AS content_match,
                        (to_tsvector('simple'::regconfig, coalesce(proof_artifact ->> 'code', '')) @@ websearch_to_tsquery('simple'::regconfig, $1)) AS proof_match
                   FROM research_objects
                  WHERE search_document @@ websearch_to_tsquery('simple'::regconfig, $1)
                    AND ($2::text IS NULL OR problem_id = $2)
                    AND ($3::text IS NULL OR type = $3)
                  ORDER BY rank DESC, created_at DESC
                  LIMIT $4`,
                [query, problemId, kind, limit]
              );
              const problemTitles = new Map(readProblems().map((problem) => [problem.id, problem.title]));
              const results = rows.map((row) => ({
                ...objectFromRow(row),
                problemTitle: problemTitles.get(row.problem_id) || "Unknown problem",
                rank: Number(row.rank),
                matchedIn: [row.title_match && "title", row.content_match && "content", row.proof_match && "leanCode"].filter(Boolean)
              }));
              return sendJson(res, 200, { query, results, count: results.length });
            }
            const requestWorkflow = pathname.match(/^\/v1\/requests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(claim|resolve)$/i);
            if (requestWorkflow) {
              const [, requestId, action] = requestWorkflow;
              const operation = action === "resolve"
                ? (req.method === "POST" ? "resolve" : null)
                : ({ POST: "claim", PATCH: "renew", DELETE: "release" }[req.method] || null);
              if (!operation) return sendJson(res, 405, { error: "Method not allowed." });
              return await handleRequestWorkflow(req, res, actor, requestId, operation);
            }
            req.ghActor = actor;
            pathname = pathname.slice(3);
            req.url = `${pathname}${requestUrl.search}`;
          } catch {
            return sendJson(res, 503, { error: "The research API is not ready." });
          }
        }
        if (pathname === "/lean/health" && req.method === "GET") {
          return sendJson(res, 200, {
            status: existsSync(leanCacheFile) ? "ready" : "warming",
            runtime: "local-interactive",
            authoritative: false,
            leanVersion,
            mathlibRevision,
            activeChecks: activeLeanJobs,
            queuedChecks: leanJobs.length,
            maxConcurrent: leanMaxConcurrent,
            maxQueued: leanMaxQueued,
            timeLimitMs: leanTimeoutMs
          });
        }

        if (pathname === "/lean/check" && req.method === "POST") {
          try {
            const body = await readRequestBody(req);
            if (typeof body.code !== "string" || !body.code.trim()) {
              return sendJson(res, 400, { error: "Add a Lean snippet to check." });
            }
            if (body.code.length > 32_000) {
              return sendJson(res, 413, { error: "Lean snippets are limited to 32,000 characters." });
            }
            const result = await runLean(body.code);
            return sendJson(res, 200, {
              ...result,
              mode: "interactive",
              authoritative: false,
              leanVersion,
              mathlibRevision
            });
          } catch (error) {
            return sendJson(res, error.statusCode || 500, { error: error.message || "Lean could not check this snippet." });
          }
        }

        if (pathname === "/catalog") return sendJson(res, 410, { error: "The broad catalog is retired. Use exact economics challenges with active checkers." });

        if (pathname === "/health" || pathname === "/stats" || pathname === "/activity" || pathname === "/requests" || pathname.includes("/research") || pathname.endsWith("/investigations") || pathname.endsWith("/contributions") || pathname.endsWith("/links")) {
          try {
            await databaseReady;
          } catch (error) {
            return sendJson(res, 503, { error: "The research database is unavailable. Start local PostgreSQL and reload.", detail: error.message });
          }
        }

        if (pathname === "/health" && req.method === "GET") {
          try {
            await databasePool.query("SELECT 1");
            return sendJson(res, 200, { status: "ok", storage: "postgres", shared: false });
          } catch {
            return sendJson(res, 503, { status: "unavailable", storage: "postgres", shared: false });
          }
        }

        if (pathname === "/problems" && req.method === "GET") {
          try {
            const problems = readProblems();
            return sendJson(res, 200, {
              problems: problems.filter((problem) => problem.status === "open" || problem.status === "reported"),
              outcomes: problems.filter((problem) => problem.status !== "open" && problem.status !== "reported")
            });
          } catch (error) {
            return sendJson(res, 500, { error: error.message || "Problem catalog could not be loaded." });
          }
        }

        if (pathname === "/stats" && req.method === "GET") {
          try {
            const problems = readProblems();
            const store = await readStore();
            const contributions = store.contributions;
            const researchItems = [...store.investigations, ...contributions, ...store.links];
            const contributors = new Set(researchItems.map((item) => item.authorId || item.author).filter(Boolean));
            return sendJson(res, 200, {
              totalProblems: problems.length,
              openProblems: problems.filter((problem) => problem.status === "open").length,
              verifiedOutcomes: problems.filter((problem) => problem.status === "formally_verified").length,
              reportedProblems: problems.filter((problem) => problem.status === "reported").length,
              investigations: store.investigations.length,
              contributions: contributions.length,
              openRequests: contributions.filter((item) => item.kind === "request" && (item.status || "open") === "open").length,
              researchObjects: store.investigations.length + contributions.length,
              researchLinks: store.links.length,
              proofAttempts: contributions.filter((item) => item.kind === "proof").length,
              contributors: contributors.size
            });
          } catch (error) {
            return sendJson(res, 500, { error: error.message || "Workspace statistics could not be loaded." });
          }
        }

        if (pathname === "/requests" && req.method === "GET") {
          try {
            const store = await readStore();
            const problems = readProblems();
            const problemById = new Map(problems.map((problem) => [problem.id, problem]));
            const requests = allObjects(store)
              .filter((item) => item.type === "request" && (item.status || "open") === "open")
              .map((item) => {
                const problem = problemById.get(item.problemId);
                return {
                  ...item,
                  problemTitle: problem?.title || item.problemTitle,
                  problemField: problem?.field || "Unclassified",
                  problemStatus: problem?.status || "unknown"
                };
              })
              .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
            const url = new URL(req.url || "/requests", "http://localhost");
            const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get("limit") || "30", 10) || 30));
            const selected = requests.slice(0, limit);
            const claims = selected.length ? await databasePool.query(
              `SELECT DISTINCT ON (c.request_id) c.request_id, c.id, c.claimed_at, c.renewed_at,
                      c.lease_expires_at, a.display_name
                 FROM request_claims c JOIN actors a ON a.id = c.actor_id
                WHERE c.request_id = ANY($1::uuid[]) AND c.released_at IS NULL AND c.completed_at IS NULL
                  AND c.lease_expires_at > clock_timestamp()
                ORDER BY c.request_id, c.claimed_at DESC`,
              [selected.map((item) => item.id)]
            ) : { rows: [] };
            const claimByRequest = new Map(claims.rows.map((row) => [row.request_id, claimFromRow({ ...row, request_id: row.request_id }, row.display_name)]));
            return sendJson(res, 200, {
              requests: selected.map((item) => ({ ...item, activeClaim: claimByRequest.get(item.id) || null })),
              total: requests.length
            });
          } catch (error) {
            return sendJson(res, 500, { error: error.message || "Mathematical requests could not be loaded." });
          }
        }

        if (pathname === "/activity" && req.method === "GET") {
          try {
            const store = await readStore();
            const objects = allObjects(store);
            const objectById = new Map(objects.map((item) => [item.id, item]));
            const events = [
              ...store.investigations.map((item) => ({
                ...item,
                eventType: "investigation_started",
                type: "investigation",
                problemTitle: objects.find((object) => object.id === item.id)?.problemTitle || ""
              })),
              ...store.contributions.map((item) => ({
                ...item,
                eventType: "contribution_published",
                type: item.kind || "note",
                problemTitle: objects.find((object) => object.id === item.id)?.problemTitle || ""
              })),
              ...store.links.map((link) => {
                const from = objectById.get(link.fromId);
                const to = objectById.get(link.toId);
                return {
                  ...link,
                  eventType: "link_created",
                  title: `${from?.title || "Research record"} → ${to?.title || "Research record"}`,
                  problemId: from?.problemId || to?.problemId || null,
                  problemTitle: from?.problemTitle || to?.problemTitle || "Research workspace"
                };
              })
            ].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
            const url = new URL(req.url || "/activity", "http://localhost");
            const limit = Math.max(1, Math.min(1_000, Number.parseInt(url.searchParams.get("limit") || "30", 10) || 30));
            return sendJson(res, 200, { events: events.slice(0, limit), total: events.length });
          } catch (error) {
            return sendJson(res, 500, { error: error.message || "Research activity could not be loaded." });
          }
        }

        const match = pathname.match(/^\/problems\/([A-Za-z0-9._-]+)\/(research|investigations|contributions|links)$/);
        if (!match) return next();
        const [, problemId, collection] = match;

        try {
          const problem = readProblems().find((item) => item.id === problemId);
          if (!problem) return sendJson(res, 404, { error: "Problem not found." });
          if (req.method === "GET" && collection === "research") {
            const store = await readStore();
            const investigations = store.investigations.filter((item) => item.problemId === problemId);
            const contributions = store.contributions.filter((item) => item.problemId === problemId);
            const objects = allObjects(store);
            const localIds = new Set(objects.filter((item) => item.problemId === problemId).map((item) => item.id));
            const links = store.links.filter((link) => localIds.has(link.fromId) || localIds.has(link.toId));
            return sendJson(res, 200, { problemId, status: problem.status, investigations, contributions, links, linkTargets: objects });
          }
          if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });

          const body = await readRequestBody(req);
          if (collection === "links") {
            const fromId = cleanString(body.fromId, 64);
            const toId = cleanString(body.toId, 64);
            const relation = cleanString(body.relation, 32);
            const note = cleanString(body.note, 2_000);
            if (!fromId || !toId || fromId === toId) return sendJson(res, 400, { error: "Choose two different research records." });
            if (!linkRelations.has(relation)) return sendJson(res, 400, { error: "Choose a supported mathematical relationship." });
            const found = await databasePool.query("SELECT id FROM research_objects WHERE id = ANY($1::uuid[])", [[fromId, toId]]);
            if (found.rows.length !== 2) return sendJson(res, 404, { error: "One or both research records were not found." });
            const actor = req.ghActor || null;
            const link = {
              id: randomUUID(), fromId, toId, relation, note,
              author: actor?.displayName || "Local participant", authorId: actor?.id || null,
              createdAt: new Date().toISOString()
            };
            await databasePool.query(
              "INSERT INTO research_links (id, from_id, to_id, relation, note, author, author_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
              [link.id, fromId, toId, relation, note, link.author, link.authorId, link.createdAt]
            );
            return sendJson(res, 201, link);
          }

          if (problem.status !== "open" && problem.status !== "reported") {
            return sendJson(res, 409, { error: "This outcome is closed to new research records." });
          }

          const title = cleanString(body.title, 180);
          const content = cleanString(body.content, 8_000);
          if (!title || !content) {
            return sendJson(res, 400, { error: "Add a title and some mathematical detail." });
          }

          const source = sourceFromBody(body);

          if (collection === "investigations") {
            const record = makeObject({ problemId, title, content, type: "investigation", source, actor: req.ghActor || null });
            await insertResearchObject(record);
            return sendJson(res, 201, record);
          }

          const kind = cleanString(body.kind, 32) || "note";
          if (!contributionKinds.has(kind)) return sendJson(res, 400, { error: "Choose a supported research contribution type." });
          const leanCode = kind === "proof" ? cleanString(body.leanCode, 32_000) : "";
          const proofArtifact = leanCode ? {
            language: "Lean 4",
            code: leanCode,
            toolchain: `leanprover/lean4:${leanVersion}`,
            mathlibRevision
          } : null;
          const record = makeObject({ problemId, title, content, type: kind, source, proofArtifact, actor: req.ghActor || null });
          await insertResearchObject(record);
          return sendJson(res, 201, record);
        } catch (error) {
          if (res.headersSent || res.destroyed) return;
          const tooLarge = error.message === "Request is too large.";
          return sendJson(res, tooLarge ? 413 : (error.statusCode || 400), { error: error.message || "Could not save local research." });
        }
      });
    }
  };
}

export default {
  plugins: [],
  server: { host: "127.0.0.1", port: 5173, strictPort: true }
};
