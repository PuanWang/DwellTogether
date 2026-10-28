import express from "express";
import { adminRouter } from "./admin.js";
import { normalizeEmail, checkRegistration } from "./registration.js";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cents, splitEqual, transfers } from "./money.js";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(await readFile(path.join(root, "server/schema.sql"), "utf8"));
const app = express();
const production = process.env.NODE_ENV === "production";
if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is required");
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "32kb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 180,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please wait a minute and try again.",
    },
  }),
);
app.use(
  session({
    store: new (connectPgSimple(session))({ pool, createTableIfMissing: true }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    name: "dwell.sid",
    cookie: {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.get("origin");
    if (
      origin &&
      origin !== (process.env.APP_ORIGIN || "http://localhost:5173")
    )
      return res
        .status(403)
        .json({ error: "This request came from an unrecognized origin." });
    if (req.get("X-Dwell-Request") !== "1")
      return res.status(403).json({ error: "Missing request verification." });
  }
  next();
});
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
function str(value, label, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw fail(`${label} is required (up to ${max} characters).`);
  return value.trim();
}
function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw fail("Invalid record.");
  return n;
}
function amount(value) {
  try {
    const n = cents(value);
    if (n <= 0) throw Error();
    return n;
  } catch {
    throw fail(
      "Enter an amount between $0.01 and $9,999,999.99, with no more than two decimal places.",
    );
  }
}
const safeUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  household_id: u.household_id,
  is_admin: u.is_admin,
});
async function authenticate(req, res, next) {
  if (!req.session.userId) throw fail("Please log in to continue.", 401);
  const {
    rows: [u],
  } = await pool.query("SELECT * FROM users WHERE id=$1", [req.session.userId]);
  if (!u || (req.session.version ?? 0) !== u.session_version)
    throw fail("Please log in to continue.", 401);
  if (u.disabled)
    throw fail("Your account is disabled. Contact your administrator.", 403);
  req.user = u;
  next();
}
function household(req, res, next) {
  if (!req.user.household_id)
    throw fail("Create or join a household first.", 409);
  next();
}
async function memberIds(hid, ids) {
  const { rows } = await pool.query(
    "SELECT id FROM users WHERE household_id=$1",
    [hid],
  );
  if (ids.some((i) => !rows.some((r) => r.id === i)))
    throw fail("Choose members of your household.");
}
async function transaction(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
async function login(req, user) {
  await new Promise((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  );
  req.session.userId = user.id;
  req.session.version = user.session_version;
  await new Promise((resolve, reject) =>
    req.session.save((e) => (e ? reject(e) : resolve())),
  );
}
const authLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again in 15 minutes." },
});
app.get("/api/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});
app.get("/api/auth/registration", async (req, res) => {
  const {
    rows: [settings],
  } = await pool.query(
    "SELECT registration_enabled,allowed_email_domains FROM site_settings WHERE id=1",
  );
  res.json(settings);
});
app.post("/api/auth/register", authLimit, async (req, res) => {
  const name = str(req.body.name, "Name", 60),
    email = normalizeEmail(req.body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw fail("Enter a valid email address.");
  const password = req.body.password;
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    Buffer.byteLength(password) > 72
  )
    throw fail(
      "Use a password of at least 10 characters and at most 72 bytes.",
    );
  const {
    rows: [policy],
  } = await pool.query("SELECT * FROM site_settings WHERE id=1");
  checkRegistration(policy, email);
  const hash = await bcrypt.hash(password, 12);
  try {
    const u = await transaction(async (c) => {
      const {
        rows: [settings],
      } = await c.query("SELECT * FROM site_settings WHERE id=1 FOR SHARE");
      checkRegistration(settings, email);
      const {
        rows: [created],
      } = await c.query(
        "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING *",
        [name, email, hash],
      );
      return created;
    });
    await login(req, u);
    res.status(201).json({ user: safeUser(u) });
  } catch (e) {
    if (e.code === "23505")
      throw fail("An account already uses this email. Please log in.", 409);
    throw e;
  }
});
app.post("/api/auth/login", authLimit, async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = req.body.password;
  if (typeof password !== "string" || Buffer.byteLength(password) > 72)
    throw fail("Email or password is incorrect.", 401);
  const {
    rows: [u],
  } = await pool.query("SELECT * FROM users WHERE email=$1", [email]);
  const valid = await bcrypt.compare(
    password,
    u?.password_hash ||
      "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid",
  );
  if (!u || !valid) throw fail("Email or password is incorrect.", 401);
  if (u.disabled)
    throw fail("Your account is disabled. Contact your administrator.", 403);
  await login(req, u);
  res.json({ user: safeUser(u) });
});
app.post("/api/auth/logout", (req, res, next) => {
  req.session.destroy((e) => {
    if (e) return next(e);
    res.clearCookie("dwell.sid");
    res.json({ ok: true });
  });
});
app.get("/api/auth/me", authenticate, (req, res) =>
  res.json({ user: safeUser(req.user) }),
);
app.use("/api", authenticate);
app.use("/api/admin", adminRouter(pool));
app.post("/api/households", async (req, res) => {
  const name = str(req.body.name, "Household name", 60);
  const result = await transaction(async (c) => {
    const {
      rows: [u],
    } = await c.query("SELECT household_id FROM users WHERE id=$1 FOR UPDATE", [
      req.user.id,
    ]);
    if (u.household_id) throw fail("You already belong to a household.", 409);
    const {
      rows: [h],
    } = await c.query(
      "INSERT INTO households(name,invite_code) VALUES($1,$2) RETURNING *",
      [name, randomBytes(6).toString("hex").toUpperCase()],
    );
    await c.query("UPDATE users SET household_id=$1 WHERE id=$2", [
      h.id,
      req.user.id,
    ]);
    return h;
  });
  res.status(201).json(result);
});
app.post("/api/households/join", authLimit, async (req, res) => {
  const code = str(req.body.code, "Invitation code", 30).toUpperCase();
  const h = await transaction(async (c) => {
    const {
      rows: [u],
    } = await c.query("SELECT household_id FROM users WHERE id=$1 FOR UPDATE", [
      req.user.id,
    ]);
    if (u.household_id) throw fail("You already belong to a household.", 409);
    const {
      rows: [h],
    } = await c.query("SELECT * FROM households WHERE invite_code=$1", [code]);
    if (!h)
      throw fail(
        "Invitation code not found. Check the code with your roommate.",
        404,
      );
    await c.query("UPDATE users SET household_id=$1 WHERE id=$2", [
      h.id,
      req.user.id,
    ]);
    return h;
  });
  res.json(h);
});
app.use("/api", household);
app.get("/api/household", async (req, res) => {
  const hid = req.user.household_id;
  // One snapshot keeps dashboard balances consistent with the displayed records.
  const data = await transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const {
      rows: [household],
    } = await c.query("SELECT * FROM households WHERE id=$1", [hid]);
    const { rows: members } = await c.query(
      "SELECT id,name FROM users WHERE household_id=$1 ORDER BY id",
      [hid],
    );
    const { rows: chores } = await c.query(
      "SELECT *,due_date::text FROM chores WHERE household_id=$1 ORDER BY completed_at NULLS FIRST,chores.due_date,id",
      [hid],
    );
    const { rows: expenses } = await c.query(
      "SELECT e.*,COALESCE((SELECT json_agg(json_build_object('user_id',s.user_id,'amount',s.amount) ORDER BY s.user_id) FROM expense_shares s WHERE s.expense_id=e.id),'[]') AS shares FROM expenses e WHERE household_id=$1 ORDER BY created_at DESC,id DESC",
      [hid],
    );
    const { rows: repayments } = await c.query(
      "SELECT * FROM repayments WHERE household_id=$1 ORDER BY created_at DESC,id DESC",
      [hid],
    );
    const balances = members.map((m) => ({ ...m, balance: 0 }));
    const add = (uid, n) => {
      balances.find((b) => b.id === uid).balance += n;
    };
    expenses.forEach((e) => {
      add(e.payer_id, e.amount);
      e.shares.forEach((s) => add(s.user_id, -s.amount));
    });
    repayments.forEach((r) => {
      add(r.from_id, r.amount);
      add(r.to_id, -r.amount);
    });
    return {
      household,
      members,
      chores,
      expenses,
      repayments,
      balances,
      transfers: transfers(balances),
    };
  });
  res.json(data);
});
async function choreInput(body, hid) {
  const title = str(body.title, "Title", 120);
  const notes = body.notes === undefined ? "" : body.notes;
  if (typeof notes !== "string" || notes.length > 1000)
    throw fail("Notes must be at most 1,000 characters.");
  const assignee = id(body.assignee_id);
  await memberIds(hid, [assignee]);
  const due = body.due_date;
  if (
    typeof due !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
    !Number.isFinite(Date.parse(due)) ||
    new Date(due).toISOString().slice(0, 10) !== due ||
    due < "2000-01-01" ||
    due > "2100-12-31"
  )
    throw fail("Choose a valid due date between 2000 and 2100.");
  return [title, notes, assignee, due];
}
app.post("/api/chores", async (req, res) => {
  const values = await choreInput(req.body, req.user.household_id);
  const {
    rows: [chore],
  } = await pool.query(
    "INSERT INTO chores(title,notes,assignee_id,due_date,household_id,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [...values, req.user.household_id, req.user.id],
  );
  res.status(201).json(chore);
});
app.patch("/api/chores/:id", async (req, res) => {
  const cid = id(req.params.id),
    hid = req.user.household_id;
  let result;
  if (
    Object.keys(req.body).length === 1 &&
    typeof req.body.completed === "boolean"
  )
    result = await pool.query(
      "UPDATE chores SET completed_at=$1,completed_by=$2 WHERE id=$3 AND household_id=$4 RETURNING *",
      [
        req.body.completed ? new Date() : null,
        req.body.completed ? req.user.id : null,
        cid,
        hid,
      ],
    );
  else {
    const values = await choreInput(req.body, hid);
    result = await pool.query(
      "UPDATE chores SET title=$1,notes=$2,assignee_id=$3,due_date=$4 WHERE id=$5 AND household_id=$6 RETURNING *",
      [...values, cid, hid],
    );
  }
  if (!result.rows[0]) throw fail("Chore not found.", 404);
  res.json(result.rows[0]);
});
app.delete("/api/chores/:id", async (req, res) => {
  const result = await pool.query(
    "DELETE FROM chores WHERE id=$1 AND household_id=$2 RETURNING id",
    [id(req.params.id), req.user.household_id],
  );
  if (!result.rowCount) throw fail("Chore not found.", 404);
  res.json({ ok: true });
});
app.post("/api/expenses", async (req, res) => {
  const title = str(req.body.title, "Description", 120),
    total = amount(req.body.amount),
    payer = id(req.body.payer_id);
  if (
    !Array.isArray(req.body.shares) ||
    !req.body.shares.length ||
    req.body.shares.length > 100
  )
    throw fail("Select at least one participant.");
  const ids = req.body.shares.map((s) => id(s.user_id));
  if (new Set(ids).size !== ids.length)
    throw fail("A participant can only appear once.");
  await memberIds(req.user.household_id, [payer, ...ids]);
  const mode = req.body.split_mode;
  if (!["equal", "custom"].includes(mode))
    throw fail("Choose equal or custom splitting.");
  let shares;
  if (mode === "equal") shares = splitEqual(total, ids);
  else {
    try {
      shares = req.body.shares.map((s) => ({
        user_id: id(s.user_id),
        amount: cents(s.amount),
      }));
    } catch {
      throw fail("Every share must be a valid non-negative amount.");
    }
    if (shares.reduce((n, s) => n + s.amount, 0) !== total)
      throw fail("Custom shares must add up to the expense total.");
  }
  const expense = await transaction(async (c) => {
    const {
      rows: [e],
    } = await c.query(
      "INSERT INTO expenses(title,amount,payer_id,split_mode,household_id,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
      [title, total, payer, mode, req.user.household_id, req.user.id],
    );
    for (const s of shares)
      await c.query(
        "INSERT INTO expense_shares(expense_id,user_id,amount) VALUES($1,$2,$3)",
        [e.id, s.user_id, s.amount],
      );
    return { ...e, shares };
  });
  res.status(201).json(expense);
});
app.delete("/api/expenses/:id", async (req, res) => {
  const result = await pool.query(
    "DELETE FROM expenses WHERE id=$1 AND household_id=$2 AND created_by=$3 RETURNING id",
    [id(req.params.id), req.user.household_id, req.user.id],
  );
  if (!result.rowCount)
    throw fail("Expense not found, or only its creator can delete it.", 404);
  res.json({ ok: true });
});
app.post("/api/repayments", async (req, res) => {
  const from = id(req.body.from_id),
    to = id(req.body.to_id),
    total = amount(req.body.amount);
  if (from === to) throw fail("Choose two different members.");
  if (from !== req.user.id && to !== req.user.id)
    throw fail("You can only record repayments you are part of.", 403);
  await memberIds(req.user.household_id, [from, to]);
  const {
    rows: [r],
  } = await pool.query(
    "INSERT INTO repayments(from_id,to_id,amount,household_id,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",
    [from, to, total, req.user.household_id, req.user.id],
  );
  res.status(201).json(r);
});
app.delete("/api/repayments/:id", async (req, res) => {
  const result = await pool.query(
    "DELETE FROM repayments WHERE id=$1 AND household_id=$2 AND created_by=$3 RETURNING id",
    [id(req.params.id), req.user.household_id, req.user.id],
  );
  if (!result.rowCount)
    throw fail("Repayment not found, or only its creator can delete it.", 404);
  res.json({ ok: true });
});
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Endpoint not found." }),
);
app.use(express.static(path.join(root, "dist")));
app.get("/{*path}", (req, res) =>
  res.sendFile(path.join(root, "dist/index.html")),
);
app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({
    error: err.status ? err.message : "Something went wrong. Please try again.",
  });
});
const server = app.listen(Number(process.env.PORT) || 3000, "127.0.0.1", () =>
  console.log(
    "DwellTogether listening on 127.0.0.1:" + (process.env.PORT || 3000),
  ),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () =>
    server.close(() => pool.end().then(() => process.exit(0))),
  );
