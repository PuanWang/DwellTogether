import express from "express";
import { createChatEvents } from "./chat-events.js";
import { domainRouter, generateDue, sessionUser, tx } from "./domain.js";
import { adminRouter } from "./admin.js";
import { normalizeEmail, checkRegistration } from "./registration.js";
import session from "express-session";
import {
  selectAccount,
  browserAccounts,
  addAccount,
  clearAccountCookies,
  sessionCookie,
  syncLegacyLogin,
} from "./account-sessions.js";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const legacy = await pool.query(
  "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='households' AND column_name='invite_code'",
);
if (legacy.rowCount)
  throw new Error(
    "Version 1 database detected. Use a fresh v2 database and the documented upgrade procedure.",
  );
await pool.query(await readFile(path.join(root, "server/schema.sql"), "utf8"));
const app = express();
if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is required");
app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { imgSrc: ["'self'", "data:", "https:"] },
    },
  }),
);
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
app.use("/api", selectAccount);
app.use(
  "/api",
  session({
    store: new (connectPgSimple(session))({ pool, createTableIfMissing: true }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    name: "dwell.sid",
    cookie: sessionCookie,
  }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    req.body ??= {};
    if (Array.isArray(req.body) || typeof req.body !== "object")
      return res.status(400).json({ error: "Invalid record." });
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
  if (req.accountId && req.session.userId !== req.accountId)
    return res.status(401).json({ error: "Please log in to continue." });
  next();
});
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
function str(value, label, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw fail(`${label} is required (up to ${max} characters).`);
  return value.trim();
}
const safeUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  household_id: u.household_id,
  is_admin: u.is_admin,
  must_change_password: u.must_change_password,
});
async function authenticate(req, res, next) {
  if (!req.session.userId) throw fail("Please log in to continue.", 401);
  const {
    rows: [u],
  } = await pool.query("SELECT * FROM users WHERE id=$1", [req.session.userId]);
  if (!u || (req.session.version ?? 0) !== u.session_version)
    throw fail("Please log in to continue.", 401);
  if (u.disabled || u.deleted_at)
    throw fail("Your account is disabled. Contact your administrator.", 403);
  req.user = u;
  next();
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
async function login(req, res, user) {
  if (req.body.addAccount === true) return addAccount(req, res, user);
  await new Promise((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  );
  req.session.userId = user.id;
  req.session.version = user.session_version;
  await new Promise((resolve, reject) =>
    req.session.save((e) => (e ? reject(e) : resolve())),
  );
  syncLegacyLogin(req, res, user.id);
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
    await login(req, res, u);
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
  if (u.disabled || u.deleted_at)
    throw fail("Your account is disabled. Contact your administrator.", 403);
  await login(req, res, u);
  res.json({ user: safeUser(u) });
});
app.post("/api/auth/logout", (req, res, next) => {
  req.session.destroy((e) => {
    if (e) return next(e);
    clearAccountCookies(req, res);
    res.json({ ok: true });
  });
});
app.get("/api/auth/accounts", async (req, res) =>
  res.json({ accounts: await browserAccounts(pool, req) }),
);
app.get("/api/auth/me", authenticate, (req, res) =>
  res.json({ user: safeUser(req.user) }),
);
app.use("/api", authenticate);
app.use(
  "/api/admin",
  (req, res, next) => {
    if (req.user.must_change_password)
      throw fail("Change your temporary password before continuing.", 403);
    next();
  },
  adminRouter(pool),
);
app.post("/api/auth/password", async (req, res) => {
  const { current_password, password } = req.body;
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    Buffer.byteLength(password) > 72
  )
    throw fail(
      "Use a password of at least 10 characters and at most 72 bytes.",
    );
  if (
    typeof current_password !== "string" ||
    Buffer.byteLength(current_password) > 72 ||
    !(await bcrypt.compare(current_password, req.user.password_hash))
  )
    throw fail("Your current password is incorrect.", 403);
  if (password === current_password)
    throw fail("Choose a new password different from the current password.");
  const hash = await bcrypt.hash(password, 12);
  await tx(pool, async (c) => {
    await sessionUser(c, req, true);
    await c.query(
      "UPDATE users SET password_hash=$1,must_change_password=false,session_version=session_version+1 WHERE id=$2",
      [hash, req.user.id],
    );
    await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
      String(req.user.id),
    ]);
  });
  clearAccountCookies(req, res);
  res.json({ ok: true });
});
app.use("/api", (req, res, next) => {
  if (req.user.must_change_password)
    throw fail("Change your temporary password before continuing.", 403);
  next();
});
const chatEvents = await createChatEvents(pool);
app.get("/api/chat/events", chatEvents.handler);
app.use("/api", domainRouter(pool));
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Endpoint not found." }),
);
app.use(express.static(process.env.STATIC_DIR || path.join(root, "dist")));
app.get("/{*path}", (req, res) =>
  res.sendFile(
    path.join(process.env.STATIC_DIR || path.join(root, "dist"), "index.html"),
  ),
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
let generating = false;
const recurringTimer = setInterval(async () => {
  if (generating) return;
  generating = true;
  try {
    await generateDue(pool);
  } catch (error) {
    console.error(error);
  } finally {
    generating = false;
  }
}, 60_000);
recurringTimer.unref();
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    chatEvents.close();
    server.close(() => pool.end().then(() => process.exit(0)));
  });
