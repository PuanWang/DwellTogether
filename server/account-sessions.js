import { randomBytes } from "node:crypto";
import cookie from "cookie";
import signature from "cookie-signature";
import session from "express-session";

const primary = "dwell.sid";
const accountCookie = (id) => `dwell.account.${id}`;
const secret = process.env.SESSION_SECRET;
export const sessionCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function signedId(value) {
  return value?.startsWith("s:") && signature.unsign(value.slice(2), secret);
}

// Select one signed session for the existing authentication and SSE middleware.
// An account number only selects a cookie. It never authenticates a request.
export function selectAccount(req, res, next) {
  req.browserCookies = cookie.parse(req.headers.cookie || "");
  req.accountCookie = primary;
  if (["/auth/login", "/auth/register", "/auth/accounts"].includes(req.path))
    return next();
  const id =
    req.get("X-Dwell-Account") ??
    (req.path === "/chat/events" ? req.query.account : undefined);
  if (
    id !== undefined &&
    (typeof id !== "string" || !/^[1-9]\d{0,9}$/.test(id))
  )
    return res.status(400).json({ error: "Invalid account." });
  req.accountId = id && Number(id);
  if (id && req.browserCookies[accountCookie(id)]) {
    req.accountCookie = accountCookie(id);
    req.headers.cookie = cookie.serialize(
      primary,
      req.browserCookies[req.accountCookie],
    );
  }
  next();
}

export async function browserAccounts(pool, req) {
  const ids = [];
  const owners = [];
  for (const [name, value] of Object.entries(req.browserCookies)) {
    const match = /^dwell\.account\.([1-9]\d{0,9})$/.exec(name);
    if (name !== primary && !match) continue;
    const sid = signedId(value);
    if (!sid) continue;
    ids.push(sid);
    owners.push(match?.[1] ?? null);
  }
  if (!ids.length) return [];
  const { rows } = await pool.query(
    `SELECT u.id,u.name,u.email FROM unnest($1::text[], $2::text[]) c(sid,owner)
     JOIN session s ON s.sid=c.sid AND s.expire>now()
     JOIN users u ON u.id=(s.sess->>'userId')::int
     WHERE (c.owner IS NULL OR c.owner=u.id::text)
       AND u.session_version=COALESCE((s.sess->>'version')::int,0)
       AND NOT u.disabled AND u.deleted_at IS NULL
     ORDER BY c.owner IS NOT NULL, u.id`,
    [ids, owners],
  );
  return [...new Map(rows.map((user) => [user.id, user])).values()];
}

export async function addAccount(req, res, user) {
  const name = accountCookie(user.id);
  if (
    req.session.userId === user.id &&
    (req.session.version ?? 0) === user.session_version
  ) {
    // Keep a legacy sign-in selectable even if another tab signs in concurrently.
    res.cookie(name, req.browserCookies[primary], {
      ...sessionCookie,
      maxAge: req.session.cookie.maxAge,
    });
    return;
  }
  const previous = signedId(req.browserCookies[name]);
  if (previous) {
    const existing = await new Promise((resolve, reject) =>
      req.sessionStore.get(previous, (err, data) =>
        err ? reject(err) : resolve(data),
      ),
    );
    if (
      existing?.userId === user.id &&
      existing.version === user.session_version
    )
      return;
  }
  const sid = randomBytes(32).toString("base64url");
  const data = {
    cookie: new session.Cookie(sessionCookie),
    userId: user.id,
    version: user.session_version,
  };
  await new Promise((resolve, reject) =>
    req.sessionStore.set(sid, data, (err) => (err ? reject(err) : resolve())),
  );
  const value = "s:" + signature.sign(sid, secret);
  res.cookie(name, value, sessionCookie);
  if (!req.session.userId) res.cookie(primary, value, sessionCookie);
}

export function clearAccountCookies(req, res) {
  res.clearCookie(req.accountCookie);
  const selected = req.browserCookies[req.accountCookie];
  if (!selected) return;
  for (const [name, value] of Object.entries(req.browserCookies)) {
    if (
      name !== req.accountCookie &&
      value === selected &&
      (name === primary || /^dwell\.account\.\d+$/.test(name))
    )
      res.clearCookie(name);
  }
}

// An older client can still replace its default session through the original API.
export function syncLegacyLogin(req, res, id) {
  const name = accountCookie(id);
  if (req.browserCookies[name]) {
    res.cookie(
      name,
      "s:" + signature.sign(req.sessionID, secret),
      sessionCookie,
    );
  }
}
