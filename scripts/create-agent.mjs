import { randomBytes, randomUUID, createHash } from "node:crypto";
import { existsSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
}

const name = (option("name", "Local mathematics agent") || "").trim().slice(0, 100);
const allowedScopes = new Set(["read", "contribute", "lean:check"]);
const scopes = [...new Set((option("scopes", "read,contribute,lean:check") || "").split(",").map((scope) => scope.trim()).filter(Boolean))];
const tokenFile = resolve(option("token-file", ".local-agent-token"));
if (!name) throw new Error("Provide a non-empty --name.");
if (!scopes.length || scopes.some((scope) => !allowedScopes.has(scope))) throw new Error("Scopes may include read, contribute, and lean:check.");
if (existsSync(tokenFile)) throw new Error(`${tokenFile} already exists. Choose a separate --token-file; existing credentials are never overwritten.`);

const token = `ghw_${randomBytes(32).toString("base64url")}`;
const actorId = randomUUID();
const credentialId = randomUUID();
const tokenHash = createHash("sha256").update(token).digest("hex");
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgres://godshomework:local-dev-only@127.0.0.1:55432/godshomework",
  max: 1,
  connectionTimeoutMillis: 3_000
});
const client = await pool.connect();
let fileCreated = false;
try {
  await client.query("BEGIN");
  await client.query("INSERT INTO actors (id, actor_type, display_name) VALUES ($1, 'agent', $2)", [actorId, name]);
  await client.query(
    "INSERT INTO agent_credentials (id, actor_id, label, token_hash, scopes) VALUES ($1, $2, $3, $4, $5)",
    [credentialId, actorId, name, tokenHash, scopes]
  );
  writeFileSync(tokenFile, `${token}\n`, { flag: "wx", mode: 0o600 });
  fileCreated = true;
  await client.query("COMMIT");
  process.stdout.write(`Created agent ${JSON.stringify(name)} (${actorId}).\nCredential ID: ${credentialId}\nCredential saved with owner-only file permissions at ${tokenFile}.\nScopes: ${scopes.join(", ")}\n`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  if (fileCreated) unlinkSync(tokenFile);
  throw error;
} finally {
  client.release();
  await pool.end();
}
