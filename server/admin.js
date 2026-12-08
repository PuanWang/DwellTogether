import {
  leave,
  notify,
  event,
  releaseAssignments,
  sessionUser,
  tx,
  id as number,
} from "./domain.js";
import { installAdminV2 } from "./admin-v2.js";
import { Router } from "express";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import { normalizeEmail, normalizeDomains } from "./registration.js";
export function adminRouter(pool) {
  const router = Router();
  const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });
  router.use((req, res, next) => {
    if (!req.user.is_admin)
      throw fail("Administrator access is required.", 403);
    next();
  });
  router.use(
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 60,
      keyGenerator: (req) => String(req.user.id),
      skip: (req) => req.method === "GET",
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: "Too many management changes. Please try again in 15 minutes.",
      },
    }),
  );
  const text = (v, max) => {
    if (typeof v !== "string" || !v.trim() || v.trim().length > max)
      throw fail(`Enter a name up to ${max} characters.`);
    return v.trim();
  };
  async function change(req, action, type, fn) {
    return tx(pool, async (c) => {
      const actor = await sessionUser(c, req);
      if (!actor.is_admin) throw fail("Administrator access is required.", 403);
      const result = await fn(c, number(req.params.id ?? 1));
      await c.query(
        "INSERT INTO admin_audit(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)",
        [
          req.user.id,
          action,
          type,
          result.targetId ?? number(req.params.id ?? 1),
          JSON.stringify(result.audit),
        ],
      );
      return result.value;
    });
  }
  router.get("/overview", async (req, res) => {
    const {
      rows: [counts],
    } = await pool.query(
      `SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM users WHERE disabled) AS disabled_users,(SELECT count(*)::int FROM users WHERE is_admin AND NOT disabled) AS administrators,(SELECT count(*)::int FROM households) AS households,(SELECT count(*)::int FROM chores c JOIN households h ON h.id=c.household_id WHERE c.completed_at IS NULL AND c.deleted_at IS NULL AND h.archived_at IS NULL) AS open_chores,(SELECT count(*)::int FROM expenses) AS expenses`,
    );
    res.json(counts);
  });
  router.get("/users", async (req, res) => {
    const q = String(req.query.q || "").slice(0, 100);
    const page = Math.max(
      1,
      Math.min(Number.parseInt(req.query.page) || 1, 100000),
    );
    const pattern = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
    const { rows } = await pool.query(
      `SELECT u.id,u.name,u.email,u.is_admin,u.disabled,u.deleted_at,u.created_at,h.name AS household_name FROM users u LEFT JOIN households h ON h.id=u.household_id WHERE u.name ILIKE $1 OR u.email ILIKE $1 ORDER BY u.id LIMIT 26 OFFSET $2`,
      [pattern, (page - 1) * 25],
    );
    res.json({ items: rows.slice(0, 25), hasMore: rows.length > 25, page });
  });
  router.patch("/users/:id", async (req, res) => {
    const keys = Object.keys(req.body || {});
    if (
      keys.length !== 1 ||
      !["disabled", "is_admin"].includes(keys[0]) ||
      typeof req.body[keys[0]] !== "boolean"
    )
      throw fail("Change one account status or role at a time.");
    const field = keys[0],
      value = req.body[field];
    res.json(
      await change(
        req,
        field === "disabled"
          ? value
            ? "user.disable"
            : "user.enable"
          : value
            ? "user.promote"
            : "user.demote",
        "user",
        async (c, uid) => {
          if (uid === req.user.id)
            throw fail("You cannot change your own role or account status.");
          const {
            rows: [u],
          } = await c.query(
            "SELECT id,is_admin,disabled,household_id FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",
            [uid],
          );
          if (!u) throw fail("User not found.", 404);
          if (
            u.is_admin &&
            !u.disabled &&
            ((field === "disabled" && value) ||
              (field === "is_admin" && !value))
          ) {
            const {
              rows: [count],
            } = await c.query(
              "SELECT count(*)::int AS n FROM users WHERE is_admin AND NOT disabled",
            );
            if (count.n <= 1)
              throw fail("Keep at least one active administrator.", 409);
          }
          const {
            rows: [updated],
          } = await c.query(
            `UPDATE users SET ${field}=$1 WHERE id=$2 RETURNING id,name,email,is_admin,disabled`,
            [value, uid],
          );
          if (field === "disabled" && value) {
            await releaseAssignments(c, u.household_id, uid);
            await c.query(
              "UPDATE users SET session_version=session_version+1 WHERE id=$1",
              [uid],
            );
            await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
              String(uid),
            ]);
          }
          return {
            value: updated,
            audit: { field, before: u[field], after: value },
          };
        },
      ),
    );
  });
  router.get("/households", async (req, res) => {
    const q = String(req.query.q || "").slice(0, 100),
      page = Math.max(
        1,
        Math.min(Number.parseInt(req.query.page) || 1, 100000),
      );
    const pattern = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
    const { rows } = await pool.query(
      `SELECT h.id,h.name,h.archived_at,(SELECT count(*)::int FROM users u WHERE u.household_id=h.id) AS members,(SELECT count(*)::int FROM chores c WHERE c.household_id=h.id) AS chores,(SELECT count(*)::int FROM expenses e WHERE e.household_id=h.id) AS expenses FROM households h WHERE h.name ILIKE $1 ORDER BY h.id LIMIT 26 OFFSET $2`,
      [pattern, (page - 1) * 25],
    );
    res.json({ items: rows.slice(0, 25), hasMore: rows.length > 25, page });
  });
  router.patch("/households/:id", async (req, res) => {
    const name = text(req.body.name, 60);
    res.json(
      await change(req, "household.rename", "household", async (c, hid) => {
        const {
          rows: [old],
        } = await c.query(
          "SELECT name FROM households WHERE id=$1 FOR UPDATE",
          [hid],
        );
        if (!old) throw fail("Household not found.", 404);
        await c.query("UPDATE households SET name=$1 WHERE id=$2", [name, hid]);
        return {
          value: { id: hid, name },
          audit: { before: old.name, after: name },
        };
      }),
    );
  });
  router.post("/households/:id/rotate-invite", async (req, res) => {
    res.json(
      await change(
        req,
        "household.rotate_invite",
        "household",
        async (c, hid) => {
          const result = await c.query(
            "SELECT id FROM households WHERE id=$1",
            [hid],
          );
          if (!result.rowCount) throw fail("Household not found.", 404);
          await c.query(
            "UPDATE invitations SET revoked_at=now() WHERE household_id=$1 AND used_at IS NULL AND revoked_at IS NULL",
            [hid],
          );
          return { value: { ok: true }, audit: {} };
        },
      ),
    );
  });
  async function reauthenticate(c, req) {
    const password = req.body?.current_password;
    if (typeof password !== "string" || Buffer.byteLength(password) > 72)
      throw fail("Enter your current administrator password.", 403);
    const {
      rows: [actor],
    } = await c.query("SELECT password_hash FROM users WHERE id=$1", [
      req.user.id,
    ]);
    if (!actor || !(await bcrypt.compare(password, actor.password_hash)))
      throw fail("Your administrator password is incorrect.", 403);
  }
  async function targetUser(c, uid) {
    const {
      rows: [u],
    } = await c.query(
      "SELECT * FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",
      [uid],
    );
    if (!u) throw fail("User not found.", 404);
    return u;
  }
  const userPredicates = {
    chores: "assignee_id=$1 OR created_by=$1 OR completed_by=$1",
    expenses:
      "payer_id=$1 OR created_by=$1 OR id IN (SELECT expense_id FROM expense_shares WHERE user_id=$1)",
    repayments: "from_id=$1 OR to_id=$1 OR created_by=$1",
  };
  async function impact(c, type, target) {
    const result = {};
    for (const table of ["chores", "expenses", "repayments"]) {
      const {
        rows: [row],
      } = await c.query(
        `SELECT count(*)::int AS count FROM ${table} WHERE ${type === "user" ? userPredicates[table] : "household_id=$1"}`,
        [target],
      );
      result[table] = row.count;
    }
    if (type === "household") {
      const {
        rows: [row],
      } = await c.query(
        "SELECT count(*)::int AS count FROM users WHERE household_id=$1",
        [target],
      );
      result.members = row.count;
    }
    return result;
  }
  router.get("/settings", async (req, res) => {
    const {
      rows: [s],
    } = await pool.query(
      "SELECT registration_enabled,allowed_email_domains FROM site_settings WHERE id=1",
    );
    res.json(s);
  });
  router.patch("/settings", async (req, res) => {
    if (typeof req.body?.registration_enabled !== "boolean")
      throw fail("Choose whether registration is enabled.");
    const domains = normalizeDomains(req.body.allowed_email_domains);
    res.json(
      await change(req, "settings.registration", "settings", async (c) => {
        const {
          rows: [old],
        } = await c.query(
          "SELECT registration_enabled,allowed_email_domains FROM site_settings WHERE id=1 FOR UPDATE",
        );
        const next = {
          registration_enabled: req.body.registration_enabled,
          allowed_email_domains: domains,
        };
        await c.query(
          "UPDATE site_settings SET registration_enabled=$1,allowed_email_domains=$2 WHERE id=1",
          [next.registration_enabled, domains],
        );
        return { value: next, audit: { before: old, after: next } };
      }),
    );
  });
  router.get("/users/:id/impact", async (req, res) => {
    const uid = number(req.params.id);
    const {
      rows: [u],
    } = await pool.query("SELECT id,name,email FROM users WHERE id=$1", [uid]);
    if (!u) throw fail("User not found.", 404);
    res.json({ target: u, counts: await impact(pool, "user", uid) });
  });
  router.patch("/users/:id/profile", async (req, res) => {
    const name = text(req.body?.name, 60),
      email = normalizeEmail(req.body?.email);
    try {
      res.json(
        await change(req, "user.profile", "user", async (c, uid) => {
          await reauthenticate(c, req);
          const u = await targetUser(c, uid);
          const emailChanged = u.email !== email;
          await c.query(
            "UPDATE users SET name=$1,email=$2,session_version=session_version+$3 WHERE id=$4",
            [name, email, emailChanged ? 1 : 0, uid],
          );
          if (emailChanged)
            await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
              String(uid),
            ]);
          return {
            value: { ok: true, sign_out: uid === req.user.id && emailChanged },
            audit: {
              name_changed: u.name !== name,
              email_changed: emailChanged,
            },
          };
        }),
      );
    } catch (e) {
      if (e.code === "23505")
        throw fail(
          "An account already uses this email. Please choose another.",
          409,
        );
      throw e;
    }
  });
  router.post("/users/:id/password", async (req, res) => {
    const password = req.body?.password;
    if (
      typeof password !== "string" ||
      password.length < 10 ||
      Buffer.byteLength(password) > 72
    )
      throw fail(
        "Use a password of at least 10 characters and at most 72 bytes.",
      );
    const hash = await bcrypt.hash(password, 12);
    res.json(
      await change(req, "user.password_reset", "user", async (c, uid) => {
        await reauthenticate(c, req);
        await targetUser(c, uid);
        await c.query(
          "UPDATE users SET password_hash=$1,must_change_password=true,session_version=session_version+1 WHERE id=$2",
          [hash, uid],
        );
        await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
          String(uid),
        ]);
        return {
          value: { ok: true, sign_out: uid === req.user.id },
          audit: { sessions_revoked: true },
        };
      }),
    );
  });
  router.post("/users/:id/revoke-sessions", async (req, res) => {
    res.json(
      await change(req, "user.revoke_sessions", "user", async (c, uid) => {
        await reauthenticate(c, req);
        await targetUser(c, uid);
        await c.query(
          "UPDATE users SET session_version=session_version+1 WHERE id=$1",
          [uid],
        );
        await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
          String(uid),
        ]);
        return {
          value: { ok: true, sign_out: uid === req.user.id },
          audit: { sessions_revoked: true },
        };
      }),
    );
  });
  router.delete("/users/:id", async (req, res) => {
    res.json(
      await change(req, "user.delete", "user", async (c, uid) => {
        await reauthenticate(c, req);
        if (uid === req.user.id)
          throw fail("You cannot delete your own administrator account.");
        const u = await targetUser(c, uid);
        if (req.body?.confirmation !== u.email)
          throw fail("The confirmation text does not match.");
        if (u.is_admin && !u.disabled) {
          const {
            rows: [row],
          } = await c.query(
            "SELECT count(*)::int AS count FROM users WHERE is_admin AND NOT disabled",
          );
          if (row.count <= 1)
            throw fail("Keep at least one active administrator.", 409);
        }
        const counts = await impact(c, "user", uid);
        // A closed account cannot approve or collect a new debt. Keep every
        // existing decision and payment, withdrawing only undecided shares.
        const { rows: withdrawn } = await c.query(
          `UPDATE expense_shares s SET status='withdrawn', decided_at=now()
           FROM expenses e WHERE s.expense_id=e.id AND e.voided_at IS NULL
             AND s.status='pending' AND (e.payer_id=$1 OR s.user_id=$1)
           RETURNING e.id,e.household_id,e.title,e.payer_id,s.user_id`,
          [uid],
        );
        for (const share of withdrawn) {
          await event(
            c,
            share.household_id,
            req.user.id,
            "expense.account_closed",
            share.id,
            null,
            { closed_account: uid, user_id: share.user_id, title: share.title },
          );
          await notify(
            c,
            share.household_id,
            "expense.account_closed",
            {
              title: share.title,
              expense_id: share.id,
            },
            [share.payer_id === uid ? share.user_id : share.payer_id],
          );
        }
        await leave(c, u);
        await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
          String(uid),
        ]);
        await c.query(
          "UPDATE users SET name=$1,email=$2,password_hash='closed',disabled=true,is_admin=false,deleted_at=now(),session_version=session_version+1 WHERE id=$3",
          [
            "Former member #" + uid,
            randomBytes(20).toString("hex") + "@deleted.invalid",
            uid,
          ],
        );
        return {
          value: { ok: true, counts },
          audit: { preserved_records: counts },
        };
      }),
    );
  });
  router.get("/households/:id/impact", async (req, res) => {
    const hid = number(req.params.id);
    const {
      rows: [h],
    } = await pool.query("SELECT id,name FROM households WHERE id=$1", [hid]);
    if (!h) throw fail("Household not found.", 404);
    res.json({ target: h, counts: await impact(pool, "household", hid) });
  });
  router.delete("/households/:id", async (req, res) => {
    res.json(
      await change(req, "household.dissolve", "household", async (c, hid) => {
        await reauthenticate(c, req);
        const {
          rows: [h],
        } = await c.query(
          "SELECT id,name FROM households WHERE id=$1 FOR UPDATE",
          [hid],
        );
        if (!h) throw fail("Household not found.", 404);
        if (req.body?.confirmation !== h.name)
          throw fail("The confirmation text does not match.");
        const counts = await impact(c, "household", hid);
        await notify(c, hid, "household.archived", { name: h.name });
        await c.query(
          "UPDATE memberships SET left_at=now() WHERE household_id=$1 AND left_at IS NULL",
          [hid],
        );
        await c.query(
          "UPDATE users SET household_id=NULL WHERE household_id=$1",
          [hid],
        );
        await c.query(
          "UPDATE invitations SET revoked_at=now() WHERE household_id=$1 AND used_at IS NULL AND revoked_at IS NULL",
          [hid],
        );
        await c.query(
          "UPDATE chore_series SET active=false WHERE household_id=$1",
          [hid],
        );
        await c.query("UPDATE households SET archived_at=now() WHERE id=$1", [
          hid,
        ]);
        return {
          value: { ok: true, counts },
          audit: { preserved_records: counts },
        };
      }),
    );
  });

  router.get("/audit", async (req, res) => {
    const page = Math.max(
      1,
      Math.min(Number.parseInt(req.query.page) || 1, 100000),
    );
    const { rows } = await pool.query(
      "SELECT a.*,u.name AS actor_name FROM admin_audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 26 OFFSET $1",
      [(page - 1) * 25],
    );
    res.json({ items: rows.slice(0, 25), hasMore: rows.length > 25, page });
  });
  installAdminV2(router, pool, {
    change,
    reauthenticate,
    targetUser,
    fail,
    number,
    text,
  });
  return router;
}
