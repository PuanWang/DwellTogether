import pg from "pg";
const email = process.argv[2]?.trim().toLowerCase();
if (!email || !process.env.DATABASE_URL)
  throw Error(
    "Usage: node --env-file=/path/to/environment server/promote-admin.js registered-email",
  );
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const c = await pool.connect();
try {
  await c.query("BEGIN");
  await c.query("SELECT pg_advisory_xact_lock(4092026)");
  const {
    rows: [u],
  } = await c.query(
    "SELECT id,name,is_admin,disabled FROM users WHERE email=$1 FOR UPDATE",
    [email],
  );
  if (!u)
    throw Error(
      "This email has not registered. Register first; no automatic email-based grants are supported.",
    );
  if (u.disabled)
    throw Error("Enable this account before granting administrator access.");
  if (!u.is_admin) {
    await c.query("UPDATE users SET is_admin=true WHERE id=$1", [u.id]);
    await c.query(
      "INSERT INTO admin_audit(actor_id,action,target_type,target_id,details) VALUES($1,'user.bootstrap_admin','user',$1,$2)",
      [
        u.id,
        JSON.stringify({ source: "server CLI", before: false, after: true }),
      ],
    );
  }
  await c.query("COMMIT");
  console.log(`Administrator access enabled for ${u.name} (user #${u.id}).`);
} catch (e) {
  await c.query("ROLLBACK");
  console.error(e.message);
  process.exitCode = 1;
} finally {
  c.release();
  await pool.end();
}
