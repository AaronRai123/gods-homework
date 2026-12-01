CREATE TABLE IF NOT EXISTS actors (
  id uuid PRIMARY KEY,
  actor_type text NOT NULL CHECK (actor_type IN ('human', 'agent')),
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz
);

CREATE TABLE IF NOT EXISTS agent_credentials (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES actors (id) ON DELETE CASCADE,
  label text NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  CHECK (cardinality(scopes) > 0)
);

CREATE TABLE IF NOT EXISTS research_objects (
  id uuid PRIMARY KEY,
  reference text NOT NULL UNIQUE,
  problem_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('investigation', 'note', 'claim', 'request', 'counterexample', 'proof')),
  title text NOT NULL,
  content text NOT NULL,
  status text NOT NULL,
  verification jsonb NOT NULL DEFAULT '{"state":"not_checked","method":null,"evidence":[]}'::jsonb,
  proof_artifact jsonb,
  source jsonb,
  author text NOT NULL,
  author_id uuid REFERENCES actors (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE research_objects
  ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES actors (id) ON DELETE SET NULL;

ALTER TABLE research_objects
  ADD COLUMN IF NOT EXISTS search_document tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(content, '')), 'B') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(proof_artifact ->> 'code', '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS research_objects_problem_created_idx
  ON research_objects (problem_id, created_at DESC);
CREATE INDEX IF NOT EXISTS research_objects_type_created_idx
  ON research_objects (type, created_at DESC);
CREATE INDEX IF NOT EXISTS research_objects_search_document_idx
  ON research_objects USING GIN (search_document);

CREATE TABLE IF NOT EXISTS research_links (
  id uuid PRIMARY KEY,
  from_id uuid NOT NULL REFERENCES research_objects (id) ON DELETE RESTRICT,
  to_id uuid NOT NULL REFERENCES research_objects (id) ON DELETE RESTRICT,
  relation text NOT NULL CHECK (relation IN ('supports', 'contradicts', 'answers', 'depends_on', 'related_to')),
  note text NOT NULL DEFAULT '',
  author text NOT NULL,
  author_id uuid REFERENCES actors (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_id <> to_id)
);

ALTER TABLE research_links
  ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES actors (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS research_links_from_created_idx ON research_links (from_id, created_at DESC);
CREATE INDEX IF NOT EXISTS research_links_to_created_idx ON research_links (to_id, created_at DESC);

CREATE TABLE IF NOT EXISTS research_updates (
  sequence bigserial PRIMARY KEY,
  event_type text NOT NULL CHECK (event_type IN ('research_record_created', 'research_record_updated', 'research_link_created')),
  entity_id uuid NOT NULL,
  problem_ids text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS research_updates_problem_sequence_idx
  ON research_updates USING GIN (problem_ids);

INSERT INTO research_updates (event_type, entity_id, problem_ids, created_at)
SELECT 'research_record_created', id, ARRAY[problem_id], created_at
  FROM research_objects
 WHERE NOT EXISTS (
   SELECT 1 FROM research_updates update_log
    WHERE update_log.event_type = 'research_record_created' AND update_log.entity_id = research_objects.id
 )
UNION ALL
SELECT 'research_link_created', links.id,
       ARRAY(SELECT DISTINCT object.problem_id
               FROM research_objects object
              WHERE object.id = ANY (ARRAY[links.from_id, links.to_id])
              ORDER BY object.problem_id),
       links.created_at
  FROM research_links links
 WHERE NOT EXISTS (
   SELECT 1 FROM research_updates update_log
    WHERE update_log.event_type = 'research_link_created' AND update_log.entity_id = links.id
 );

CREATE OR REPLACE FUNCTION record_research_object_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(7216109212200101);
  INSERT INTO research_updates (event_type, entity_id, problem_ids, created_at)
  VALUES ('research_record_created', NEW.id, ARRAY[NEW.problem_id], NEW.created_at);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION record_research_object_edit_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.verification IS DISTINCT FROM OLD.verification THEN
    PERFORM pg_advisory_xact_lock(7216109212200101);
    INSERT INTO research_updates (event_type, entity_id, problem_ids, created_at)
    VALUES ('research_record_updated', NEW.id, ARRAY[NEW.problem_id], clock_timestamp());
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION record_research_link_update() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  affected_problems text[];
BEGIN
  PERFORM pg_advisory_xact_lock(7216109212200101);
  SELECT array_agg(DISTINCT object.problem_id ORDER BY object.problem_id)
    INTO affected_problems
    FROM research_objects object
   WHERE object.id = ANY (ARRAY[NEW.from_id, NEW.to_id]);
  INSERT INTO research_updates (event_type, entity_id, problem_ids, created_at)
  VALUES ('research_link_created', NEW.id, coalesce(affected_problems, '{}'), NEW.created_at);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS research_objects_record_update ON research_objects;
CREATE TRIGGER research_objects_record_update
AFTER INSERT ON research_objects
FOR EACH ROW EXECUTE FUNCTION record_research_object_update();

DROP TRIGGER IF EXISTS research_objects_edit_update ON research_objects;
CREATE TRIGGER research_objects_edit_update
AFTER UPDATE ON research_objects
FOR EACH ROW EXECUTE FUNCTION record_research_object_edit_update();

DROP TRIGGER IF EXISTS research_links_record_update ON research_links;
CREATE TRIGGER research_links_record_update
AFTER INSERT ON research_links
FOR EACH ROW EXECUTE FUNCTION record_research_link_update();

CREATE TABLE IF NOT EXISTS request_claims (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES research_objects (id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES actors (id),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  renewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_expires_at timestamptz NOT NULL,
  released_at timestamptz,
  completed_at timestamptz,
  CHECK (lease_expires_at > claimed_at),
  CHECK (released_at IS NULL OR completed_at IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS request_claims_one_active_per_request_idx
  ON request_claims (request_id)
  WHERE released_at IS NULL AND completed_at IS NULL;
CREATE INDEX IF NOT EXISTS request_claims_actor_recent_idx
  ON request_claims (actor_id, claimed_at DESC);

-- Shared leases and handoffs for the exact-checker challenge agents.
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
CREATE INDEX IF NOT EXISTS challenge_work_active_idx
  ON challenge_work (challenge_id, lease_expires_at) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS challenge_work_recent_idx
  ON challenge_work (challenge_id, claimed_at DESC);

CREATE TABLE IF NOT EXISTS challenge_work_notes (
  id uuid PRIMARY KEY,
  work_id uuid NOT NULL REFERENCES challenge_work (id) ON DELETE CASCADE,
  challenge_id text NOT NULL,
  agent_name text NOT NULL,
  note_type text NOT NULL CHECK (note_type IN ('PLAN','TAKING','DONE','DEAD END','NOTE')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 20 AND 4000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS challenge_work_notes_problem_idx
  ON challenge_work_notes (challenge_id, created_at DESC);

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
CREATE INDEX IF NOT EXISTS challenge_work_submissions_problem_idx
  ON challenge_work_submissions (challenge_id, submitted_at DESC);

-- Separate source-status review task leases, notes, and human-review submissions.
CREATE TABLE IF NOT EXISTS research_work (
  id uuid PRIMARY KEY,
  task_id text NOT NULL,
  task_sha256 char(64) NOT NULL,
  agent_name text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_expires_at timestamptz NOT NULL,
  released_at timestamptz,
  release_reason text CHECK (release_reason IS NULL OR release_reason IN ('submitted','blocked','out_of_time','handoff','other'))
);
CREATE INDEX IF NOT EXISTS research_work_active_idx
  ON research_work (task_id, lease_expires_at) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS research_work_recent_idx
  ON research_work (task_id, claimed_at DESC);

CREATE TABLE IF NOT EXISTS research_work_notes (
  id uuid PRIMARY KEY,
  work_id uuid NOT NULL REFERENCES research_work (id) ON DELETE CASCADE,
  task_id text NOT NULL,
  agent_name text NOT NULL,
  note_type text NOT NULL CHECK (note_type IN ('PLAN','NOTE','BLOCKED','HANDOFF')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 20 AND 4000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS research_work_notes_task_idx
  ON research_work_notes (task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS research_work_submissions (
  id uuid PRIMARY KEY,
  work_id uuid NOT NULL REFERENCES research_work (id),
  task_id text NOT NULL,
  agent_name text NOT NULL,
  artifact jsonb NOT NULL,
  artifact_sha256 char(64) NOT NULL,
  schema_valid boolean NOT NULL,
  result jsonb NOT NULL,
  pull_request_url text NOT NULL,
  summary text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS research_work_submissions_task_idx
  ON research_work_submissions (task_id, submitted_at DESC);
