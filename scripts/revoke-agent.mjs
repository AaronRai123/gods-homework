import pg from "pg";

const index = process.argv.indexOf("--id");
const id = index >= 0 ? process.argv[index + 1] : "";
if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Provide a credential UUID with --id.");

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgres://godshomework:local-dev-only@127.0.0.1:55432/godshomework",
  max: 1,
  connectionTimeoutMillis: 3_000
});
try {
  const result = await pool.query(
    "UPDATE agent_credentials SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id",
    [id]
  );
  if (!result.rowCount) throw new Error("Active agent credential not found.");
  process.stdout.write(`Revoked agent credential ${id}.\n`);
} finally {
  await pool.end();
}
