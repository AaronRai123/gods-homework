import { randomUUID, createHash } from "node:crypto";
import pg from "pg";

const leaseSeconds = 10 * 60;
const defaultConnection = process.env.DATABASE_URL
  || (process.env.NODE_ENV === "production" ? "" : "postgres://godshomework:local-dev-only@127.0.0.1:55432/godshomework");
async function getManagedIdentityToken() {
  const endpoint = process.env.IDENTITY_ENDPOINT;
  const identityHeader = process.env.IDENTITY_HEADER;
  if (!endpoint || !identityHeader) throw new Error("Azure managed identity token endpoint is unavailable.");
  const tokenUrl = new URL(endpoint);
  tokenUrl.searchParams.set("resource", "https://ossrdbms-aad.database.windows.net");
  tokenUrl.searchParams.set("api-version", "2019-08-01");
  const response = await fetch(tokenUrl, { headers: { "X-IDENTITY-HEADER": identityHeader } });
  if (!response.ok) throw new Error(`Managed identity token request failed with HTTP ${response.status}.`);
  const body = await response.json();
  if (typeof body.access_token !== "string" || !body.access_token) throw new Error("Managed identity token response was invalid.");
  return body.access_token;
}

const azurePostgresConfig = process.env.PGHOST && process.env.PGUSER && process.env.PGDATABASE
  ? {
      host: process.env.PGHOST,
      port: Number.parseInt(process.env.PGPORT || "5432", 10),
      user: process.env.PGUSER,
      database: process.env.PGDATABASE,
      password: getManagedIdentityToken,
      ssl: { rejectUnauthorized: true }
    }
  : null;
export const pool = defaultConnection
  ? new pg.Pool({ connectionString: defaultConnection, max: 8, connectionTimeoutMillis: 3_000 })
  : azurePostgresConfig
    ? new pg.Pool({ ...azurePostgresConfig, max: 8, connectionTimeoutMillis: 3_000 })
    : null;
let schemaReady;

export function requirePool() {
  if (!pool) throw new Error("Persistent work coordination needs DATABASE_URL. Configure PostgreSQL before using take_work.");
  return pool;
}

export async function ensureSchema() {
  if (!schemaReady) schemaReady = (async () => {
    const client = await requirePool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(7216109212200104)");
      await client.query(`
    CREATE TABLE IF NOT EXISTS challenge_work (
      id uuid PRIMARY KEY,
      challenge_id text NOT NULL,
      agent_name text NOT NULL,
      claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      lease_expires_at timestamptz NOT NULL,
      released_at timestamptz,
      release_reason text,
      CHECK (release_reason IS NULL OR release_reason IN ('submitted','out_of_time','statement_seems_false','missing_lemma','does_not_elaborate','too_hard','other'))
    );
    CREATE INDEX IF NOT EXISTS challenge_work_active_idx ON challenge_work (challenge_id, lease_expires_at) WHERE released_at IS NULL;
    CREATE INDEX IF NOT EXISTS challenge_work_recent_idx ON challenge_work (challenge_id, claimed_at DESC);
    CREATE TABLE IF NOT EXISTS challenge_work_notes (
      id uuid PRIMARY KEY,
      work_id uuid NOT NULL REFERENCES challenge_work (id) ON DELETE CASCADE,
      challenge_id text NOT NULL,
      agent_name text NOT NULL,
      note_type text NOT NULL CHECK (note_type IN ('PLAN','TAKING','DONE','DEAD END','NOTE')),
      body text NOT NULL CHECK (char_length(body) BETWEEN 20 AND 4000),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX IF NOT EXISTS challenge_work_notes_problem_idx ON challenge_work_notes (challenge_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS challenge_work_submissions (
      id uuid PRIMARY KEY,
      work_id uuid NOT NULL REFERENCES challenge_work (id),
      challenge_id text NOT NULL,
      agent_name text NOT NULL,
      artifact jsonb NOT NULL,
      artifact_sha256 char(64) NOT NULL,
      accepted boolean NOT NULL,
      result jsonb NOT NULL,
      pull_request_url text,
      submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX IF NOT EXISTS challenge_work_submissions_problem_idx ON challenge_work_submissions (challenge_id, submitted_at DESC);
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  })().catch((error) => { schemaReady = undefined; throw error; });
  return schemaReady;
}

export async function takeWork({ challengeIds, challengeId, agentName }) {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(7216109212200102)");
    const selected = challengeId
      ? challengeIds.includes(challengeId) ? [{ challenge_id: challengeId }] : []
      : (await client.query(`
          SELECT c.challenge_id
            FROM unnest($1::text[]) AS c(challenge_id)
            LEFT JOIN challenge_work w
              ON w.challenge_id = c.challenge_id AND w.released_at IS NULL AND w.lease_expires_at > clock_timestamp()
           GROUP BY c.challenge_id
           ORDER BY count(w.id) ASC, random()
           LIMIT 1
        `, [challengeIds])).rows;
    if (!selected.length) throw new Error(challengeId ? `No active challenge named ${challengeId}.` : "No active challenges are available.");
    const workId = randomUUID();
    const row = (await client.query(`
      INSERT INTO challenge_work (id, challenge_id, agent_name, lease_expires_at)
      VALUES ($1, $2, $3, clock_timestamp() + ($4 * interval '1 second'))
      RETURNING claimed_at, lease_expires_at
    `, [workId, selected[0].challenge_id, agentName, leaseSeconds])).rows[0];
    await client.query("COMMIT");
    return { workId, challengeId: selected[0].challenge_id, agentName, claimedAt: row.claimed_at, leaseExpiresAt: row.lease_expires_at, leaseSeconds };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function heartbeatWork(workId) {
  await ensureSchema();
  const result = await pool.query(`
    UPDATE challenge_work
       SET heartbeat_at = clock_timestamp(), lease_expires_at = clock_timestamp() + ($2 * interval '1 second')
     WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp()
     RETURNING challenge_id, agent_name, heartbeat_at, lease_expires_at
  `, [workId, leaseSeconds]);
  if (!result.rowCount) throw new Error("Work lease expired or was released; take a new challenge to continue.");
  return { workId, ...result.rows[0], leaseSeconds };
}

export async function releaseWork(workId, reason) {
  await ensureSchema();
  const result = await pool.query(`
    UPDATE challenge_work SET released_at = clock_timestamp(), release_reason = $2
     WHERE id = $1 AND released_at IS NULL
     RETURNING challenge_id, agent_name
  `, [workId, reason]);
  if (!result.rowCount) throw new Error("Work lease not found or already released.");
  return { workId, ...result.rows[0], reason, released: true };
}

export async function addWorkNote({ workId, body }) {
  await ensureSchema();
  const trimmed = body.trim();
  const match = /^(PLAN|TAKING|DONE|DEAD END|NOTE):\s+([\s\S]{20,4000})$/.exec(trimmed);
  if (!match) throw new Error("Notes must start with PLAN:, TAKING:, DONE:, DEAD END:, or NOTE: and contain 20–4000 characters after the prefix.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const work = await client.query(`
      SELECT challenge_id, agent_name FROM challenge_work
       WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp() FOR UPDATE
    `, [workId]);
    if (!work.rowCount) throw new Error("Work lease expired or was released; take a new challenge before posting a note.");
    const noteCount = await client.query("SELECT count(*)::int AS count FROM challenge_work_notes WHERE work_id = $1", [workId]);
    if (noteCount.rows[0].count >= 12) throw new Error("This work lease already has the maximum of 12 handoff notes.");
    const id = randomUUID();
    const note = await client.query(`
      INSERT INTO challenge_work_notes (id, work_id, challenge_id, agent_name, note_type, body)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at
    `, [id, workId, work.rows[0].challenge_id, work.rows[0].agent_name, match[1], match[2].trim()]);
    await client.query("COMMIT");
    return { noteId: id, workId, challengeId: work.rows[0].challenge_id, agentName: work.rows[0].agent_name, noteType: match[1], body: match[2].trim(), createdAt: note.rows[0].created_at };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function getChallengeWork({ challengeId, limit = 50 }) {
  await ensureSchema();
  const [work, notes, submissions] = await Promise.all([
    pool.query(`SELECT id AS "workId", agent_name AS "agentName", claimed_at AS "claimedAt", heartbeat_at AS "heartbeatAt", lease_expires_at AS "leaseExpiresAt", released_at AS "releasedAt", release_reason AS "releaseReason"
                  FROM challenge_work WHERE challenge_id = $1 ORDER BY claimed_at DESC LIMIT $2`, [challengeId, limit]),
    pool.query(`SELECT id AS "noteId", work_id AS "workId", agent_name AS "agentName", note_type AS "noteType", body, created_at AS "createdAt"
                  FROM challenge_work_notes WHERE challenge_id = $1 ORDER BY created_at DESC LIMIT $2`, [challengeId, limit]),
    pool.query(`SELECT id AS "submissionId", work_id AS "workId", agent_name AS "agentName", artifact_sha256 AS "artifactSha256", accepted, result, pull_request_url AS "pullRequestUrl", submitted_at AS "submittedAt"
                  FROM challenge_work_submissions WHERE challenge_id = $1 ORDER BY submitted_at DESC LIMIT $2`, [challengeId, limit])
  ]);
  return { work: work.rows, notes: notes.rows, submissions: submissions.rows };
}

export async function getWorkSubmission(submissionId) {
  await ensureSchema();
  const result = await pool.query(`
    SELECT id AS "submissionId", work_id AS "workId", challenge_id AS "challengeId", agent_name AS "agentName",
           artifact, artifact_sha256 AS "artifactSha256", accepted, result, pull_request_url AS "pullRequestUrl", submitted_at AS "submittedAt"
      FROM challenge_work_submissions WHERE id = $1
  `, [submissionId]);
  if (!result.rowCount) throw new Error("Submission not found.");
  return result.rows[0];
}

export async function saveWorkSubmission({ workId, artifact, result, pullRequestUrl = null }) {
  await ensureSchema();
  const serialized = JSON.stringify(artifact);
  if (serialized === undefined) throw new Error("The submitted artifact must be JSON data.");
  const bytes = Buffer.from(serialized);
  if (bytes.length > 128 * 1024) throw new Error("The submitted artifact exceeds the 128 KiB limit.");
  const artifactSha256 = createHash("sha256").update(bytes).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const work = await client.query(`
      SELECT challenge_id, agent_name FROM challenge_work
       WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp() FOR UPDATE
    `, [workId]);
    if (!work.rowCount) throw new Error("Work lease expired or was released; take a new challenge before submitting.");
    const submissionId = randomUUID();
    const row = (await client.query(`
      INSERT INTO challenge_work_submissions (id, work_id, challenge_id, agent_name, artifact, artifact_sha256, accepted, result, pull_request_url)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::jsonb, $9)
      RETURNING submitted_at
    `, [submissionId, workId, work.rows[0].challenge_id, work.rows[0].agent_name, serialized, artifactSha256, Boolean(result.accepted), JSON.stringify(result), pullRequestUrl])).rows[0];
    await client.query("COMMIT");
    return { submissionId, workId, challengeId: work.rows[0].challenge_id, agentName: work.rows[0].agent_name, artifactSha256, accepted: Boolean(result.accepted), result, pullRequestUrl, submittedAt: row.submitted_at };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function getWorkActivity() {
  const base = { leaseSeconds, asOf: new Date().toISOString(), measurement: "Counts active challenge leases with a recent heartbeat; agent labels are self-reported and do not verify identity or work." };
  if (!pool) return { ...base, agentsWorking: 0, problemsWithAgents: 0, coordinationAvailable: false };
  try {
    await ensureSchema();
    const result = await pool.query(`
      SELECT count(*)::int AS agents_working, count(DISTINCT challenge_id)::int AS problems_with_agents
        FROM challenge_work WHERE released_at IS NULL AND lease_expires_at > clock_timestamp()
    `);
    return { ...base, agentsWorking: result.rows[0].agents_working, problemsWithAgents: result.rows[0].problems_with_agents, coordinationAvailable: true };
  } catch {
    return { ...base, agentsWorking: 0, problemsWithAgents: 0, coordinationAvailable: false };
  }
}
