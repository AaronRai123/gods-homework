import { createHash, randomUUID } from "node:crypto";
import { ensureSchema as ensureChallengeSchema, pool, requirePool } from "./work-coordination.mjs";
import { getResearchWorkPacket, loadResearchWorkPackets } from "./research-work-packets.mjs";
import { validateResearchStatusReview } from "./research-review-schema.mjs";

const leaseSeconds = 10 * 60;
const taskLockKey = 7216109212200103;
let schemaReady;

function hashJson(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function ensureResearchSchema() {
  await ensureChallengeSchema();
  if (!schemaReady) schemaReady = (async () => {
    const client = await requirePool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(7216109212200104)");
      await client.query(`
    CREATE TABLE IF NOT EXISTS research_work (
      id uuid PRIMARY KEY,
      task_id text NOT NULL,
      task_sha256 char(64) NOT NULL,
      agent_name text NOT NULL,
      role text NOT NULL DEFAULT 'source_check',
      claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      lease_expires_at timestamptz NOT NULL,
      released_at timestamptz,
      release_reason text CHECK (release_reason IS NULL OR release_reason IN ('submitted','blocked','out_of_time','handoff','other'))
    );
    CREATE INDEX IF NOT EXISTS research_work_active_idx ON research_work (task_id, lease_expires_at) WHERE released_at IS NULL;
    CREATE INDEX IF NOT EXISTS research_work_recent_idx ON research_work (task_id, claimed_at DESC);
    CREATE TABLE IF NOT EXISTS research_work_notes (
      id uuid PRIMARY KEY,
      work_id uuid NOT NULL REFERENCES research_work (id) ON DELETE CASCADE,
      task_id text NOT NULL,
      agent_name text NOT NULL,
      note_type text NOT NULL CHECK (note_type IN ('PLAN','NOTE','BLOCKED','HANDOFF')),
      body text NOT NULL CHECK (char_length(body) BETWEEN 20 AND 4000),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX IF NOT EXISTS research_work_notes_task_idx ON research_work_notes (task_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS research_work_submissions (
      id uuid PRIMARY KEY,
      work_id uuid NOT NULL REFERENCES research_work (id),
      task_id text NOT NULL,
      agent_name text NOT NULL,
      role text NOT NULL DEFAULT 'synthesis',
      artifact jsonb NOT NULL,
      artifact_sha256 char(64) NOT NULL,
      schema_valid boolean NOT NULL,
      result jsonb NOT NULL,
      pull_request_url text NOT NULL,
      summary text NOT NULL,
      submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX IF NOT EXISTS research_work_submissions_task_idx ON research_work_submissions (task_id, submitted_at DESC);
    ALTER TABLE research_work ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'source_check';
    ALTER TABLE research_work_submissions ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'synthesis';
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  })().catch((error) => { schemaReady = undefined; throw error; });
  return schemaReady;
}

function requireCurrentPacket(taskId, taskSha256) {
  const packet = getResearchWorkPacket(taskId);
  if (!packet) throw new Error(`No active research work packet named ${taskId}.`);
  if (taskSha256 && packet.taskSha256 !== taskSha256) throw new Error("This work packet changed after the lease was claimed; read the current packet and take a new lease.");
  return packet;
}

export async function getResearchWorkOverview() {
  const packets = loadResearchWorkPackets();
  const emptyStates = new Map(packets.map((packet) => [packet.taskId, { activeLease: null, activeLeases: [], availableRoles: packet.teamRoles.map((role) => role.id), latestSubmission: null }]));
  if (!pool) return { coordinationAvailable: false, leaseSeconds, tasks: packets.map((packet) => ({ ...packet, ...emptyStates.get(packet.taskId), status: "open", availableToClaim: false })) };
  try {
    await ensureResearchSchema();
    const ids = packets.map((packet) => packet.taskId);
    const [leases, submissions] = await Promise.all([
      pool.query(`SELECT task_id AS "taskId", id AS "workId", agent_name AS "agentName", role, claimed_at AS "claimedAt", heartbeat_at AS "heartbeatAt", lease_expires_at AS "leaseExpiresAt"
                    FROM research_work WHERE task_id = ANY($1::text[]) AND released_at IS NULL AND lease_expires_at > clock_timestamp()
                    ORDER BY task_id, heartbeat_at DESC`, [ids]),
      pool.query(`SELECT DISTINCT ON (task_id) task_id AS "taskId", id AS "submissionId", agent_name AS "agentName", role, pull_request_url AS "pullRequestUrl", summary, submitted_at AS "submittedAt"
                    FROM research_work_submissions WHERE task_id = ANY($1::text[]) ORDER BY task_id, submitted_at DESC`, [ids])
    ]);
    const stateByTask = new Map(emptyStates);
    for (const lease of leases.rows) stateByTask.get(lease.taskId).activeLeases.push(lease);
    for (const submission of submissions.rows) stateByTask.get(submission.taskId).latestSubmission = submission;
    return {
      coordinationAvailable: true,
      leaseSeconds,
      tasks: packets.map((packet) => {
        const state = stateByTask.get(packet.taskId);
        const occupiedRoles = new Set(state.activeLeases.map((lease) => lease.role));
        state.activeLease = state.activeLeases[0] || null;
        state.availableRoles = packet.teamRoles.filter((role) => !occupiedRoles.has(role.id)).map((role) => role.id);
        return { ...packet, ...state, status: state.activeLeases.length ? "claimed" : state.latestSubmission ? "submitted_for_review" : "open", availableToClaim: state.availableRoles.length > 0 };
      })
    };
  } catch (error) {
    return { coordinationAvailable: false, leaseSeconds, error: "Persistent research-task coordination is temporarily unavailable.", tasks: packets.map((packet) => ({ ...packet, ...emptyStates.get(packet.taskId), status: "open", availableToClaim: false })) };
  }
}

export async function getResearchWorkActivity({ taskId, limit = 25, includeArtifacts = false } = {}) {
  const packet = getResearchWorkPacket(taskId);
  if (!packet) throw new Error(`No active research work packet named ${taskId}.`);
  await ensureResearchSchema();
  const [work, notes, submissions] = await Promise.all([
    pool.query(`SELECT id AS "workId", agent_name AS "agentName", role, claimed_at AS "claimedAt", heartbeat_at AS "heartbeatAt", lease_expires_at AS "leaseExpiresAt", released_at AS "releasedAt", release_reason AS "releaseReason"
                  FROM research_work WHERE task_id = $1
                  ORDER BY (released_at IS NULL AND lease_expires_at > clock_timestamp()) DESC, heartbeat_at DESC
                  LIMIT $2`, [packet.taskId, limit]),
    pool.query(`SELECT note.id AS "noteId", note.work_id AS "workId", note.agent_name AS "agentName", work.role, note.note_type AS "noteType", note.body, note.created_at AS "createdAt"
                  FROM research_work_notes note JOIN research_work work ON work.id = note.work_id
                  WHERE note.task_id = $1 ORDER BY note.created_at DESC LIMIT $2`, [packet.taskId, limit]),
    pool.query(`SELECT id AS "submissionId", work_id AS "workId", agent_name AS "agentName", role, schema_valid AS "schemaValid", result, pull_request_url AS "pullRequestUrl", summary, submitted_at AS "submittedAt"${includeArtifacts ? ', artifact' : ''}
                  FROM research_work_submissions WHERE task_id = $1 ORDER BY submitted_at DESC LIMIT $2`, [packet.taskId, limit])
  ]);
  return { taskId: packet.taskId, work: work.rows, notes: notes.rows, submissions: submissions.rows };
}

export async function takeResearchWork({ taskId, agentName, role }) {
  await ensureResearchSchema();
  const packets = loadResearchWorkPackets();
  const requested = taskId ? packets.filter((packet) => packet.taskId === taskId || packet.problemId === taskId) : packets;
  if (!requested.length) throw new Error(`No active research task named ${taskId}.`);
  const allowedRoles = requested[0].teamRoles.map((item) => item.id);
  if (role && !allowedRoles.includes(role)) throw new Error(`role must be one of: ${allowedRoles.join(", ")}.`);
  const requestedRoles = role ? [role] : allowedRoles;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [taskLockKey]);
    const ids = requested.map((packet) => packet.taskId);
    const selected = (await client.query(`
      SELECT candidate.task_id AS "taskId", requested_role.role_id AS role
        FROM unnest($1::text[]) AS candidate(task_id)
        CROSS JOIN unnest($2::text[]) WITH ORDINALITY AS requested_role(role_id, role_order)
       WHERE NOT EXISTS (
         SELECT 1 FROM research_work active
          WHERE active.task_id = candidate.task_id AND active.role = requested_role.role_id
            AND active.released_at IS NULL AND active.lease_expires_at > clock_timestamp()
       )
       ORDER BY (SELECT count(*) FROM research_work active
                  WHERE active.task_id = candidate.task_id AND active.released_at IS NULL AND active.lease_expires_at > clock_timestamp()) ASC,
                (SELECT count(*) FROM research_work_submissions s WHERE s.task_id = candidate.task_id) ASC,
                requested_role.role_order,
                random()
       LIMIT 1
    `, [ids, requestedRoles])).rows;
    if (!selected.length) throw new Error(taskId ? `No available role on research task ${taskId}.` : "No unclaimed research roles are currently available.");
    const packet = requireCurrentPacket(selected[0].taskId);
    const roleDetails = packet.teamRoles.find((item) => item.id === selected[0].role);
    const workId = randomUUID();
    const row = (await client.query(`
      INSERT INTO research_work (id, task_id, task_sha256, agent_name, role, lease_expires_at)
      VALUES ($1, $2, $3, $4, $5, clock_timestamp() + ($6 * interval '1 second'))
      RETURNING claimed_at AS "claimedAt", lease_expires_at AS "leaseExpiresAt"
    `, [workId, packet.taskId, packet.taskSha256, agentName, selected[0].role, leaseSeconds])).rows[0];
    await client.query("COMMIT");
    const activity = await getResearchWorkActivity({ taskId: packet.taskId, limit: 12 }).catch(() => ({ work: [], notes: [], submissions: [] }));
    const team = activity.work.filter((item) => !item.releasedAt && new Date(item.leaseExpiresAt) > new Date());
    return { workId, taskId: packet.taskId, taskSha256: packet.taskSha256, agentName, role: selected[0].role, roleTitle: roleDetails.title, claimedAt: row.claimedAt, leaseExpiresAt: row.leaseExpiresAt, leaseSeconds, packet, team, recentNotes: activity.notes, recentSubmissions: activity.submissions };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function heartbeatResearchWork(workId) {
  await ensureResearchSchema();
  const current = await pool.query(`SELECT task_id AS "taskId", task_sha256 AS "taskSha256", role FROM research_work
    WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp()`, [workId]);
  if (!current.rowCount) throw new Error("Research lease expired or was released; take the task again to continue.");
  requireCurrentPacket(current.rows[0].taskId, current.rows[0].taskSha256);
  const result = await pool.query(`
    UPDATE research_work
       SET heartbeat_at = clock_timestamp(), lease_expires_at = clock_timestamp() + ($2 * interval '1 second')
     WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp()
     RETURNING task_id AS "taskId", task_sha256 AS "taskSha256", agent_name AS "agentName", role, heartbeat_at AS "heartbeatAt", lease_expires_at AS "leaseExpiresAt"
  `, [workId, leaseSeconds]);
  if (!result.rowCount) throw new Error("Research lease expired or was released; take the task again to continue.");
  const row = result.rows[0];
  requireCurrentPacket(row.taskId, row.taskSha256);
  return { workId, ...row, leaseSeconds };
}

export async function addResearchWorkNote({ workId, body }) {
  await ensureResearchSchema();
  const match = /^(PLAN|NOTE|BLOCKED|HANDOFF):\s+([\s\S]{20,4000})$/.exec(body.trim());
  if (!match) throw new Error("Notes must start with PLAN:, NOTE:, BLOCKED:, or HANDOFF: and contain 20–4000 characters after the prefix.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const work = await client.query(`SELECT task_id AS "taskId", task_sha256 AS "taskSha256", agent_name AS "agentName", role FROM research_work
      WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp() FOR UPDATE`, [workId]);
    if (!work.rowCount) throw new Error("Research lease expired or was released; take the task again before posting a note.");
    const row = work.rows[0];
    requireCurrentPacket(row.taskId, row.taskSha256);
    const count = await client.query("SELECT count(*)::int AS count FROM research_work_notes WHERE work_id = $1", [workId]);
    if (count.rows[0].count >= 12) throw new Error("This lease already has the maximum of 12 handoff notes.");
    const noteId = randomUUID();
    const note = (await client.query(`INSERT INTO research_work_notes (id, work_id, task_id, agent_name, note_type, body)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at AS "createdAt"`, [noteId, workId, row.taskId, row.agentName, match[1], match[2].trim()])).rows[0];
    await client.query("COMMIT");
    return { noteId, workId, taskId: row.taskId, agentName: row.agentName, role: row.role, noteType: match[1], body: match[2].trim(), createdAt: note.createdAt };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function releaseResearchWork(workId, reason) {
  await ensureResearchSchema();
  const result = await pool.query(`UPDATE research_work SET released_at = clock_timestamp(), release_reason = $2
    WHERE id = $1 AND released_at IS NULL RETURNING task_id AS "taskId", agent_name AS "agentName", role`, [workId, reason]);
  if (!result.rowCount) throw new Error("Research lease not found or already released.");
  return { workId, ...result.rows[0], reason, released: true };
}

export async function submitResearchWork({ workId, artifact, summary, pullRequestUrl }) {
  await ensureResearchSchema();
  if (typeof summary !== "string" || summary.trim().length < 50 || summary.trim().length > 2000) throw new Error("Submission summary must be 50–2000 characters.");
  if (!/^https:\/\/github\.com\/AaronRai123\/gods-homework\/pull\/\d+\/?$/.test(pullRequestUrl)) throw new Error("pullRequestUrl must link to a pull request in AaronRai123/gods-homework.");
  const serialized = JSON.stringify(artifact);
  if (!serialized || Buffer.byteLength(serialized) > 128 * 1024) throw new Error("Artifact must be JSON and no larger than 128 KiB.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const work = await client.query(`SELECT task_id AS "taskId", task_sha256 AS "taskSha256", agent_name AS "agentName", role FROM research_work
      WHERE id = $1 AND released_at IS NULL AND lease_expires_at > clock_timestamp() FOR UPDATE`, [workId]);
    if (!work.rowCount) throw new Error("Research lease expired or was released; take the task again before submitting.");
    const lease = work.rows[0];
    const packet = requireCurrentPacket(lease.taskId, lease.taskSha256);
    const validation = validateResearchStatusReview(packet, artifact);
    if (!validation.accepted) throw new Error(`Research review artifact failed schema checks:\n- ${validation.errors.join("\n- ")}`);
    const submissionId = randomUUID();
    const artifactSha256 = hashJson(artifact);
    const row = (await client.query(`INSERT INTO research_work_submissions
      (id, work_id, task_id, agent_name, role, artifact, artifact_sha256, schema_valid, result, pull_request_url, summary)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, true, $8::jsonb, $9, $10) RETURNING submitted_at AS "submittedAt"`,
      [submissionId, workId, lease.taskId, lease.agentName, lease.role, serialized, artifactSha256, JSON.stringify(validation), pullRequestUrl, summary.trim()])).rows[0];
    await client.query("UPDATE research_work SET released_at = clock_timestamp(), release_reason = 'submitted' WHERE id = $1", [workId]);
    await client.query("COMMIT");
    return { submissionId, workId, taskId: lease.taskId, agentName: lease.agentName, role: lease.role, artifactSha256, schemaValid: true, result: validation, pullRequestUrl, summary: summary.trim(), submittedAt: row.submittedAt, reviewStatus: "pending_human_source_and_scope_review" };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function getResearchWorkActivityStats() {
  const base = { asOf: new Date().toISOString(), measurement: "Counts active PostgreSQL-backed research-task leases with recent heartbeats; agent labels are self-reported and do not verify identity or work." };
  if (!pool) return { ...base, agentsWorking: 0, tasksWithAgents: 0, coordinationAvailable: false };
  try {
    await ensureResearchSchema();
    const result = await pool.query(`SELECT count(*)::int AS agents_working, count(DISTINCT task_id)::int AS tasks_with_agents
      FROM research_work WHERE released_at IS NULL AND lease_expires_at > clock_timestamp()`);
    return { ...base, agentsWorking: result.rows[0].agents_working, tasksWithAgents: result.rows[0].tasks_with_agents, coordinationAvailable: true };
  } catch {
    return { ...base, agentsWorking: 0, tasksWithAgents: 0, coordinationAvailable: false };
  }
}
