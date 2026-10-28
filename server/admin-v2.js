import bcrypt from "bcryptjs";
import { normalizeEmail } from "./registration.js";
import { ledger, event, notify } from "./domain.js";
export function installAdminV2(
  r,
  pool,
  { change, reauthenticate, targetUser, fail, number, text },
) {
  r.post("/users", async (req, res) => {
    const name = text(req.body.name, 60),
      email = normalizeEmail(req.body.email),
      password = req.body.password;
    if (
      typeof password !== "string" ||
      password.length < 10 ||
      Buffer.byteLength(password) > 72
    )
      throw fail(
        "Use a password of at least 10 characters and at most 72 bytes.",
      );
    const hash = await bcrypt.hash(password, 12);
    try {
      res.status(201).json(
        await change(req, "user.create", "user", async (c) => {
          await reauthenticate(c, req);
          const {
            rows: [u],
          } = await c.query(
            "INSERT INTO users(name,email,password_hash,must_change_password) VALUES($1,$2,$3,true) RETURNING id,name,email",
            [name, email, hash],
          );
          return {
            targetId: u.id,
            value: u,
            audit: { temporary_password: true },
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
  r.get("/community/households", async (req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT id,name,archived_at FROM households ORDER BY id DESC",
        )
      ).rows,
    ),
  );
  r.get("/community/messages", async (req, res) =>
    res.json(
      await change(req, "community.read", "household", async (c) => {
        const hid = number(req.query.household_id),
          before = req.query.before ? number(req.query.before) : 2147483647;
        const { rows } = await c.query(
          "SELECT m.*,u.name AS author_name,u.email AS author_email FROM messages m JOIN users u ON u.id=m.author_id WHERE m.household_id=$1 AND m.id<$2 ORDER BY m.id DESC LIMIT 51",
          [hid, before],
        );
        return {
          targetId: hid,
          value: { items: rows.slice(0, 50), hasMore: rows.length > 50 },
          audit: { identities_visible: true, before },
        };
      }),
    ),
  );
  r.get("/reports", async (req, res) =>
    res.json(
      await change(req, "reports.read", "report", async (c) => {
        const before = req.query.before ? number(req.query.before) : 2147483647;
        const { rows } = await c.query(
          "SELECT r.*,m.household_id,m.author_id,m.anonymous,m.hidden_at,u.name AS author_name,v.name AS reporter_name FROM reports r JOIN messages m ON m.id=r.message_id JOIN users u ON u.id=m.author_id JOIN users v ON v.id=r.reporter_id WHERE r.id<$1 ORDER BY r.id DESC LIMIT 51",
          [before],
        );
        return {
          value: { items: rows.slice(0, 50), hasMore: rows.length > 50 },
          audit: { before },
        };
      }),
    ),
  );
  r.patch("/reports/:id", async (req, res) =>
    res.json(
      await change(req, "report.handle", "report", async (c, rid) => {
        if (!["resolved", "dismissed"].includes(req.body.status))
          throw fail("Invalid record.");
        const reason = text(req.body.reason, 500);
        const {
          rows: [report],
        } = await c.query(
          "UPDATE reports SET status=$1,resolution=$2,handled_by=$3,handled_at=now() WHERE id=$4 AND status='open' RETURNING *",
          [req.body.status, reason, req.user.id, rid],
        );
        if (!report) throw fail("This request cannot be changed.", 409);
        await notify(
          c,
          null,
          "report.handled",
          { status: req.body.status, reason },
          [report.reporter_id],
        );
        return {
          value: { ok: true },
          audit: { status: req.body.status, reason },
        };
      }),
    ),
  );
  r.post("/messages/:id/hide", async (req, res) =>
    res.json(
      await change(req, "message.hide", "message", async (c, mid) => {
        const reason = text(req.body.reason, 500);
        const {
          rows: [m],
        } = await c.query(
          "UPDATE messages SET hidden_at=now(),hidden_reason=$1 WHERE id=$2 AND hidden_at IS NULL RETURNING *",
          [reason, mid],
        );
        if (!m) throw fail("This request cannot be changed.", 409);
        await notify(c, m.household_id, "message.hidden", { reason }, [
          m.author_id,
        ]);
        return { value: { ok: true }, audit: { reason } };
      }),
    ),
  );
  r.post("/users/:id/mute", async (req, res) =>
    res.json(
      await change(req, "user.mute", "user", async (c, uid) => {
        await targetUser(c, uid);
        const hours = Number(req.body.hours);
        if (!Number.isInteger(hours) || hours < 0 || hours > 168)
          throw fail("Choose 0 to 168 hours.");
        const reason = text(req.body.reason, 500);
        await c.query(
          "UPDATE users SET muted_until=CASE WHEN $1=0 THEN NULL ELSE now()+$1*interval '1 hour' END WHERE id=$2",
          [hours, uid],
        );
        await notify(c, null, "account.muted", { hours, reason }, [uid]);
        return { value: { ok: true }, audit: { hours, reason } };
      }),
    ),
  );
  r.get("/finance", async (req, res) =>
    res.json(
      await change(req, "finance.read", "household", async (c) => {
        const hid = number(req.query.household_id);
        return {
          targetId: hid,
          value: {
            household_id: hid,
            ...(await ledger(c, hid)),
            events: (
              await c.query(
                "SELECT e.*,u.name AS actor_name FROM ledger_events e JOIN users u ON u.id=e.actor_id WHERE e.household_id=$1 ORDER BY e.id DESC",
                [hid],
              )
            ).rows,
          },
          audit: {},
        };
      }),
    ),
  );
  for (const type of ["expenses", "repayments"])
    r.post("/finance/" + type + "/:id/void", async (req, res) =>
      res.json(
        await change(req, "finance.void", type, async (c, rid) => {
          await reauthenticate(c, req);
          const reason = text(req.body.reason, 500),
            e = (await c.query(`SELECT * FROM ${type} WHERE id=$1`, [rid]))
              .rows[0];
          if (!e || e.voided_at || e.status === "void")
            throw fail("This request cannot be changed.", 409);
          const exp = type === "expenses";
          if (exp)
            await c.query(
              "UPDATE expenses SET voided_at=now(),void_reason=$1 WHERE id=$2",
              [reason, rid],
            );
          else
            await c.query(
              "UPDATE repayments SET status='void',decided_at=now(),reason=$1 WHERE id=$2",
              [reason, rid],
            );
          await event(
            c,
            e.household_id,
            req.user.id,
            exp ? "expense.void" : "payment.void",
            exp ? rid : null,
            exp ? null : rid,
            { reason, before: e },
          );
          const recipients = exp
            ? [
                e.payer_id,
                ...(
                  await c.query(
                    "SELECT user_id FROM expense_shares WHERE expense_id=$1",
                    [rid],
                  )
                ).rows.map((s) => s.user_id),
              ]
            : [e.from_id, e.to_id];
          await notify(
            c,
            e.household_id,
            exp ? "expense.void" : "payment.void",
            { title: e.title, amount: e.amount, reason },
            [...new Set(recipients)],
          );
          return {
            value: { ok: true },
            audit: { reason, previous_status: e.status },
          };
        }),
      ),
    );
}
