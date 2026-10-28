import { Router } from "express";
import { randomBytes } from "node:crypto";
export function adminRouter(pool) {
  const router = Router();
  const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });
  router.use((req, res, next) => {
    if (!req.user.is_admin)
      throw fail("Administrator access is required.", 403);
    next();
  });
  const number = (v) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 1) throw fail("Invalid record.");
    return n;
  };
  const text = (v, max) => {
    if (typeof v !== "string" || !v.trim() || v.trim().length > max)
      throw fail(`Enter a name up to ${max} characters.`);
    return v.trim();
  };
  async function change(req, action, type, fn) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      // Serialize permission changes, then recheck the actor inside the transaction.
      await c.query("SELECT pg_advisory_xact_lock(4092026)");
      const {
        rows: [actor],
      } = await c.query("SELECT is_admin,disabled FROM users WHERE id=$1", [
        req.user.id,
      ]);
      if (!actor?.is_admin || actor.disabled)
        throw fail("Administrator access is required.", 403);
      const result = await fn(c, number(req.params.id));
      await c.query(
        "INSERT INTO admin_audit(actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5)",
        [
          req.user.id,
          action,
          type,
          number(req.params.id),
          JSON.stringify(result.audit),
        ],
      );
      await c.query("COMMIT");
      return result.value;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  router.get("/overview", async (req, res) => {
    const {
      rows: [counts],
    } = await pool.query(
      `SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM users WHERE disabled) AS disabled_users,(SELECT count(*)::int FROM users WHERE is_admin AND NOT disabled) AS administrators,(SELECT count(*)::int FROM households) AS households,(SELECT count(*)::int FROM chores WHERE completed_at IS NULL) AS open_chores,(SELECT count(*)::int FROM expenses) AS expenses`,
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
      `SELECT u.id,u.name,u.email,u.is_admin,u.disabled,u.created_at,h.name AS household_name FROM users u LEFT JOIN households h ON h.id=u.household_id WHERE u.name ILIKE $1 OR u.email ILIKE $1 ORDER BY u.id LIMIT 26 OFFSET $2`,
      [pattern, (page - 1) * 25],
    );
    res.json({ items: rows.slice(0, 25), hasMore: rows.length > 25, page });
  });
  router.patch("/users/:id", async (req, res) => {
    const keys = Object.keys(req.body);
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
            "SELECT id,is_admin,disabled FROM users WHERE id=$1 FOR UPDATE",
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
          if (field === "disabled" && value)
            await c.query("DELETE FROM session WHERE sess->>'userId'=$1", [
              String(uid),
            ]);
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
      `SELECT h.id,h.name,(SELECT count(*)::int FROM users u WHERE u.household_id=h.id) AS members,(SELECT count(*)::int FROM chores c WHERE c.household_id=h.id) AS chores,(SELECT count(*)::int FROM expenses e WHERE e.household_id=h.id) AS expenses FROM households h WHERE h.name ILIKE $1 ORDER BY h.id LIMIT 26 OFFSET $2`,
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
            "UPDATE households SET invite_code=$1 WHERE id=$2 RETURNING id",
            [randomBytes(6).toString("hex").toUpperCase(), hid],
          );
          if (!result.rowCount) throw fail("Household not found.", 404);
          return { value: { ok: true }, audit: {} };
        },
      ),
    );
  });
  router.get("/audit", async (req, res) => {
    const page = Math.max(
      1,
      Math.min(Number.parseInt(req.query.page) || 1, 100000),
    );
    const { rows } = await pool.query(
      "SELECT a.*,u.name AS actor_name FROM admin_audit a JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 26 OFFSET $1",
      [(page - 1) * 25],
    );
    res.json({ items: rows.slice(0, 25), hasMore: rows.length > 25, page });
  });
  return router;
}
