// Run explicitly with the production environment. Does not switch the live DB.
import pg from "pg";
import { readFile } from "node:fs/promises";
const email = process.argv[2];
if (!email)
  throw Error(
    "Usage: node --env-file=/etc/dwelltogether.env deploy/prepare-v2.mjs ADMIN_EMAIL",
  );
const sourceUrl = new URL(process.env.DATABASE_URL);
if (sourceUrl.pathname !== "/dwelltogether")
  throw Error("Expected the stage 1 production database");
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = "/dwelltogether_v2";
const source = new pg.Pool({ connectionString: sourceUrl.href }),
  target = new pg.Pool({ connectionString: targetUrl.href });
try {
  const {
    rows: [admin],
  } = await source.query(
    "SELECT id,name,email,password_hash,created_at FROM users WHERE email=$1 AND is_admin AND NOT disabled",
    [email],
  );
  if (!admin) throw Error("Authorized active administrator not found");
  const old = await source.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name='households' AND column_name='invite_code'",
  );
  if (!old.rowCount) throw Error("Source is not stage 1");
  await target.query(
    await readFile(new URL("../server/schema.sql", import.meta.url), "utf8"),
  );
  await target.query("BEGIN");
  const count = (await target.query("SELECT count(*)::int AS n FROM users"))
    .rows[0].n;
  if (count) throw Error("Target is not empty; refusing to overwrite data");
  await target.query(
    "INSERT INTO users(id,name,email,password_hash,created_at,is_admin) VALUES($1,$2,$3,$4,$5,true)",
    [admin.id, admin.name, admin.email, admin.password_hash, admin.created_at],
  );
  await target.query(
    "SELECT setval(pg_get_serial_sequence('users','id'),$1,true)",
    [admin.id],
  );
  await target.query("COMMIT");
  console.log(
    "Prepared v2 database with one administrator; existing password preserved. Live database unchanged.",
  );
} catch (e) {
  await target.query("ROLLBACK").catch(() => {});
  throw e;
} finally {
  await source.end();
  await target.end();
}
