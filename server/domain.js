import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { cents, splitEqual } from "./money.js";
export const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
export function text(v, max = 1000) {
  if (typeof v !== "string" || !v.trim() || [...v.trim()].length > max)
    throw fail("Enter valid text within the character limit.");
  return v.trim();
}
function integer(v, min) {
  if (typeof v !== "number" && !(typeof v === "string" && /^\d+$/.test(v)))
    throw fail("Invalid record.");
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > 2147483647)
    throw fail("Invalid record.");
  return n;
}
export const id = (v) => integer(v, 1);
function clientIdOf(value) {
  if (value == null) return null;
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw fail("Invalid record.");
  return value;
}
export async function tx(
  pool,
  fn,
  householdId = null,
  { skipBusy = false } = {},
) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Membership and administrative changes take the exclusive barrier.
    // Ordinary household operations share it and serialize only within one home.
    if (householdId == null) {
      await c.query("SELECT pg_advisory_xact_lock(4092026)");
    } else {
      await c.query("SELECT pg_advisory_xact_lock_shared(4092026)");
      if (skipBusy) {
        const {
          rows: [lock],
        } = await c.query(
          "SELECT pg_try_advisory_xact_lock(4092026, $1) AS acquired",
          [householdId],
        );
        if (!lock.acquired) {
          await c.query("ROLLBACK");
          return;
        }
      } else {
        await c.query("SELECT pg_advisory_xact_lock(4092026, $1)", [
          householdId,
        ]);
      }
    }
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
// Lock the original session until commit. A logout that won the race has
// already deleted this row, even if other sessions still have the same version.
export async function sessionUser(c, req, allowTemporary = false) {
  const {
    rows: [user],
  } = await c.query(
    `SELECT u.* FROM users u JOIN session s ON s.sid=$2
     WHERE u.id=$1 AND NOT u.disabled AND u.deleted_at IS NULL
       AND s.expire > clock_timestamp() AND s.sess->>'userId'=u.id::text
       AND u.session_version=$3 AND COALESCE((s.sess->>'version')::int,0)=$3
     FOR SHARE OF s`,
    [req.user.id, req.sessionID, req.session.version ?? 0],
  );
  if (!user || (user.must_change_password && !allowTemporary))
    throw fail("Please log in to continue.", 401);
  return user;
}
function checkHousehold(u, expected) {
  if (id(expected) !== u.household_id)
    throw fail("Your household changed. Refresh before continuing.", 409);
}
export async function active(c, uid) {
  const {
    rows: [u],
  } = await c.query("SELECT * FROM users WHERE id=$1", [uid]);
  if (!u || u.disabled || u.deleted_at)
    throw fail("Please log in to continue.", 401);
  if (!u.household_id) throw fail("Create or join a household first.", 409);
  return u;
}
export async function member(c, hid, uid) {
  const {
    rows: [u],
  } = await c.query(
    "SELECT id FROM users WHERE id=$1 AND household_id=$2 AND deleted_at IS NULL AND NOT disabled",
    [uid, hid],
  );
  if (!u) throw fail("Choose members of your household.");
}
export async function notify(c, hid, kind, data, ids) {
  if (!ids) {
    ids = (
      await c.query(
        "SELECT id FROM users WHERE household_id=$1 AND deleted_at IS NULL",
        [hid],
      )
    ).rows.map((u) => u.id);
  }
  for (const uid of [...new Set(ids)])
    await c.query(
      "INSERT INTO notifications(user_id,household_id,kind,data) VALUES($1,$2,$3,$4)",
      [uid, hid, kind, JSON.stringify(data)],
    );
}
export async function event(
  c,
  hid,
  actor,
  kind,
  expense,
  repayment,
  data = {},
) {
  await c.query(
    "INSERT INTO ledger_events(household_id,actor_id,kind,expense_id,repayment_id,data) VALUES($1,$2,$3,$4,$5,$6)",
    [hid, actor, kind, expense, repayment, JSON.stringify(data)],
  );
}
export async function leave(c, u) {
  const hid = u.household_id;
  if (!hid) return;
  await c.query(
    "UPDATE invitations SET revoked_at=now() WHERE created_by=$1 AND used_at IS NULL AND revoked_at IS NULL",
    [u.id],
  );
  await c.query(
    "UPDATE memberships SET left_at=now() WHERE user_id=$1 AND left_at IS NULL",
    [u.id],
  );
  await c.query("UPDATE users SET household_id=NULL WHERE id=$1", [u.id]);
  await releaseAssignments(c, hid, u.id);
  await notify(c, hid, "member.left", { name: u.name });
  const count = (
    await c.query("SELECT id FROM users WHERE household_id=$1", [hid])
  ).rowCount;
  if (!count)
    await c.query("UPDATE households SET archived_at=now() WHERE id=$1", [hid]);
}
export async function releaseAssignments(c, hid, uid) {
  if (!hid) return;
  await c.query(
    "UPDATE chores SET assignee_id=NULL WHERE household_id=$1 AND assignee_id=$2 AND completed_at IS NULL AND deleted_at IS NULL",
    [hid, uid],
  );
  await c.query(
    "UPDATE chore_series SET active=false,assignee_id=NULL WHERE household_id=$1 AND assignee_id=$2 AND assignment_mode='fixed'",
    [hid, uid],
  );
  const rotation = await rotationMembers(c, hid);
  const next = rotationTurn(rotation, uid, true);
  await c.query(
    "UPDATE chore_series SET assignee_id=$3,active=active AND $3::integer IS NOT NULL WHERE household_id=$1 AND assignee_id=$2 AND assignment_mode='rotation'",
    [hid, uid, next],
  );
}
export async function ledger(c, hid) {
  const expenses = (
    await c.query(
      "SELECT e.*,COALESCE((SELECT json_agg(s ORDER BY s.user_id) FROM expense_shares s WHERE s.expense_id=e.id),'[]') AS shares FROM expenses e WHERE household_id=$1 ORDER BY e.id DESC",
      [hid],
    )
  ).rows;
  const repayments = (
    await c.query(
      "SELECT * FROM repayments WHERE household_id=$1 ORDER BY id DESC",
      [hid],
    )
  ).rows;
  const members = (
    await c.query(
      "SELECT DISTINCT u.id,u.name,u.household_id=$1 AS active,u.deleted_at IS NOT NULL AS deleted,u.disabled FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.household_id=$1 ORDER BY u.id",
      [hid],
    )
  ).rows;
  const balances = members.map((m) => ({ ...m, balance: 0 })),
    pairs = new Map();
  const add = (from, to, n) => {
    if (from === to) return;
    const key = [Math.min(from, to), Math.max(from, to)].join(":");
    const p = pairs.get(key) || {
      a: Math.min(from, to),
      b: Math.max(from, to),
      net: 0,
    };
    p.net += from === p.a ? n : -n;
    pairs.set(key, p);
    balances.find((x) => x.id === from).balance -= n;
    balances.find((x) => x.id === to).balance += n;
  };
  for (const e of expenses)
    if (!e.voided_at)
      for (const s of e.shares)
        if (s.status === "accepted") add(s.user_id, e.payer_id, s.amount);
  for (const r of repayments)
    if (r.status === "accepted") add(r.from_id, r.to_id, -r.amount);
  const transfers = [...pairs.values()]
    .filter((p) => p.net !== 0)
    .map((p) => ({
      from_id: p.net > 0 ? p.a : p.b,
      to_id: p.net > 0 ? p.b : p.a,
      amount: Math.abs(p.net),
    }));
  return { expenses, repayments, members, balances, transfers };
}

function assignmentMode(body, previous = "fixed") {
  const mode = body.assignment_mode ?? previous;
  if (!["fixed", "rotation"].includes(mode))
    throw fail("Choose a valid assignment mode.");
  return mode;
}

async function rotationMembers(c, householdId) {
  return (
    await c.query(
      "SELECT id FROM users WHERE household_id=$1 AND deleted_at IS NULL AND NOT disabled ORDER BY id",
      [householdId],
    )
  ).rows.map((m) => m.id);
}

// The stored assignee is the next turn. If they leave or are disabled, start
// with their successor in the stable member order, wrapping at the end.
function rotationTurn(members, assignee, advance = false) {
  if (!members.length) return null;
  if (!advance && members.includes(assignee)) return assignee;
  return members.find((id) => id > assignee) ?? members[0];
}

async function validateRotation(c, householdId, assignee) {
  const members = await rotationMembers(c, householdId);
  if (!members.includes(assignee))
    throw fail("Choose an active roommate to start the rotation.");
  return members;
}

export async function generateDue(pool) {
  const { rows } = await pool.query(
    `SELECT DISTINCT s.household_id FROM chore_series s JOIN households h ON h.id=s.household_id
     WHERE s.active AND h.archived_at IS NULL AND s.next_due <= (now() AT TIME ZONE h.timezone)::date
     ORDER BY s.household_id`,
  );
  for (const { household_id } of rows) {
    try {
      await tx(pool, (c) => generate(c, household_id), household_id, {
        skipBusy: true,
      });
    } catch (error) {
      // One broken schedule must not prevent other households from catching up.
      console.error(
        "Recurring generation failed for household",
        household_id,
        error,
      );
    }
  }
}
export async function generate(c, hid = null) {
  const series = (
    await c.query(
      `SELECT s.*,s.next_due::text,(now() AT TIME ZONE h.timezone)::date::text AS today,
              u.id AS available_assignee
       FROM chore_series s JOIN households h ON h.id=s.household_id
       LEFT JOIN users u ON u.id=s.assignee_id AND u.household_id=s.household_id AND NOT u.disabled AND u.deleted_at IS NULL
       WHERE ($1::int IS NULL OR s.household_id=$1) AND s.active AND h.archived_at IS NULL
         AND s.next_due <= (now() AT TIME ZONE h.timezone)::date FOR UPDATE OF s`,
      [hid],
    )
  ).rows;
  for (const s of series) {
    let due = s.next_due;
    const rotation =
      s.assignment_mode === "rotation"
        ? await rotationMembers(c, s.household_id)
        : null;
    let assignee = rotation
      ? rotationTurn(rotation, s.assignee_id)
      : s.available_assignee;
    if (!assignee) {
      await c.query(
        "UPDATE chore_series SET active=false,assignee_id=NULL WHERE id=$1",
        [s.id],
      );
      continue;
    }
    const today = s.today;
    let n = 0;
    while (due <= today && n++ < 500) {
      const r = await c.query(
        "INSERT INTO chores(household_id,title,notes,assignee_id,due_date,created_by,series_id,occurrence_date) VALUES($1,$2,$3,$4,$5,$6,$7,$5) ON CONFLICT(series_id,occurrence_date) DO NOTHING RETURNING id",
        [s.household_id, s.title, s.notes, assignee, due, s.created_by, s.id],
      );
      if (r.rowCount) {
        await notify(c, s.household_id, "chore.recurring", {
          title: s.title,
          date: due,
        });
        if (rotation) assignee = rotationTurn(rotation, assignee, true);
      }
      due = nextOccurrence(due, s.every_days ?? s.every_weeks * 7);
    }
    await c.query(
      "UPDATE chore_series SET next_due=$1,assignee_id=$3 WHERE id=$2",
      [due, s.id, assignee],
    );
  }
}
function recurrence(body, allowOnce = false) {
  const days = body.every_days != null;
  if (days && body.every_weeks != null)
    throw fail("Choose either days or weeks for the repeat interval.");
  const value = days ? body.every_days : body.every_weeks;
  const interval = Number(value ?? (allowOnce ? 0 : NaN));
  const max = days ? 365 : 52;
  if (
    (value != null && !["string", "number"].includes(typeof value)) ||
    (typeof value === "string" && !value.trim()) ||
    !Number.isInteger(interval) ||
    interval < (allowOnce ? 0 : 1) ||
    interval > max
  )
    throw fail(
      days
        ? "Repeat interval must be 1 to 365 days."
        : "Repeat interval must be 1 to 52 weeks.",
    );
  return {
    weeks: days ? null : interval,
    days: days ? interval : null,
    duration: days ? interval : interval * 7,
  };
}
function nextOccurrence(due, days) {
  return new Date(Date.parse(due + "T12:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
function dueDate(v) {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v ||
    v < "2000-01-01" ||
    v > "2100-12-31"
  )
    throw fail("Choose a valid due date between 2000 and 2100.");
  return v;
}
function amount(v) {
  try {
    const n = cents(v);
    if (n <= 0) throw Error();
    return n;
  } catch {
    throw fail("Enter a valid positive amount.");
  }
}
// Fingerprint canonical cents and participant order, not raw JSON formatting.
// Both the record and the retry key are committed by the same household transaction.
async function financialRequest(c, uid, key, type, fields) {
  const clientId = clientIdOf(key);
  if (!clientId) return { record: () => {} };
  const hash = createHash("sha256")
    .update(JSON.stringify([type, ...fields]))
    .digest("hex");
  const {
    rows: [prior],
  } = await c.query(
    "SELECT * FROM financial_requests WHERE user_id=$1 AND client_id=$2",
    [uid, clientId],
  );
  const conflict = () =>
    fail(
      "This submission ID has already been used for different details.",
      409,
    );
  if (prior) {
    if (prior.fingerprint !== hash) throw conflict();
    const previous = (
      await c.query(`SELECT * FROM ${type} WHERE id=$1`, [
        prior.expense_id ?? prior.repayment_id,
      ])
    ).rows[0];
    return { previous };
  }
  return {
    record: async (rid) => {
      const result = await c.query(
        "INSERT INTO financial_requests(user_id,client_id,fingerprint,expense_id,repayment_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        [
          uid,
          clientId,
          hash,
          type === "expenses" ? rid : null,
          type === "repayments" ? rid : null,
        ],
      );
      if (!result.rowCount) throw conflict();
    },
  };
}
export function domainRouter(pool) {
  const r = Router();
  const transact = (req, fn, lockHousehold = req.user.household_id) =>
    tx(
      pool,
      async (c) => {
        const fresh = await sessionUser(c, req);
        if (fresh.household_id !== req.user.household_id)
          throw fail("Your household changed. Refresh before continuing.", 409);
        req.user = fresh;
        return fn(c);
      },
      lockHousehold,
    );
  // A membership change affects the household and invitations in one operation.
  const membership = (req, fn) => transact(req, fn, null);
  // Ledger history can belong to a different home. Financial record IDs and
  // their household IDs are immutable, so the lock target is stable.
  const forRecord = (table) => async (req, fn) => {
    const {
      rows: [row],
    } = await pool.query(`SELECT household_id FROM ${table} WHERE id=$1`, [
      id(req.params.id),
    ]);
    return transact(req, fn, row?.household_id ?? req.user.household_id);
  };
  const expenseChange = forRecord("expenses");
  const paymentChange = forRecord("repayments");
  const submitPayment = (req, fn) =>
    transact(req, fn, id(req.body.household_id));
  const readLedger = (req, fn) =>
    transact(
      req,
      fn,
      req.query.household_id !== undefined
        ? id(req.query.household_id)
        : req.user.household_id,
    );
  r.get("/notifications", async (req, res) => {
    const before =
      req.query.before !== undefined ? id(req.query.before) : 2147483647;
    const { rows } = await pool.query(
      "SELECT n.*,h.name AS household_name FROM notifications n LEFT JOIN households h ON h.id=n.household_id WHERE user_id=$1 AND n.id<$2 ORDER BY n.id DESC LIMIT 51",
      [req.user.id, before],
    );
    const {
      rows: [count],
    } = await pool.query(
      "SELECT count(*)::int AS unread FROM notifications WHERE user_id=$1 AND read_at IS NULL",
      [req.user.id],
    );
    res.json({ items: rows.slice(0, 50), hasMore: rows.length > 50, ...count });
  });
  r.post("/notifications/read", async (req, res) => {
    await transact(req, async (c) => {
      if (req.body.id !== undefined)
        await c.query(
          "UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id=$2",
          [req.user.id, id(req.body.id)],
        );
      else
        await c.query(
          "UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL",
          [req.user.id],
        );
    });
    res.json({ ok: true });
  });
  r.post("/households", async (req, res) => {
    res.status(201).json(
      await membership(req, async (c) => {
        const u = (
          await c.query("SELECT * FROM users WHERE id=$1", [req.user.id])
        ).rows[0];
        if (u.household_id)
          throw fail("You already belong to a household.", 409);
        const {
          rows: [h],
        } = await c.query(
          "INSERT INTO households(name) VALUES($1) RETURNING *",
          [text(req.body.name, 60)],
        );
        await c.query("UPDATE users SET household_id=$1 WHERE id=$2", [
          h.id,
          u.id,
        ]);
        await c.query(
          "INSERT INTO memberships(user_id,household_id) VALUES($1,$2)",
          [u.id, h.id],
        );
        return h;
      }),
    );
  });
  r.post("/households/join", async (req, res) => {
    res.json(
      await membership(req, async (c) => {
        const u = (
          await c.query("SELECT * FROM users WHERE id=$1", [req.user.id])
        ).rows[0];
        if (u.household_id)
          throw fail("You already belong to a household.", 409);
        const {
          rows: [inv],
        } = await c.query(
          "SELECT i.*,h.name,h.archived_at,u.household_id AS creator_household,u.name AS creator_name,u.disabled AS creator_disabled FROM invitations i JOIN households h ON h.id=i.household_id JOIN users u ON u.id=i.created_by WHERE code=$1 FOR UPDATE OF i",
          [text(req.body.code, 64).toUpperCase()],
        );
        if (
          !inv ||
          inv.used_at ||
          inv.revoked_at ||
          inv.archived_at ||
          inv.creator_disabled ||
          new Date(inv.expires_at) <= new Date() ||
          inv.creator_household !== inv.household_id
        )
          throw fail("Invitation is invalid, expired or already used.", 409);
        await c.query(
          "UPDATE invitations SET used_by=$1,used_at=now() WHERE id=$2",
          [u.id, inv.id],
        );
        await c.query("UPDATE users SET household_id=$1 WHERE id=$2", [
          inv.household_id,
          u.id,
        ]);
        await c.query(
          "INSERT INTO memberships(user_id,household_id) VALUES($1,$2)",
          [u.id, inv.household_id],
        );
        await notify(c, inv.household_id, "member.joined", {
          name: u.name,
          inviter: inv.creator_name,
        });
        return { id: inv.household_id, name: inv.name };
      }),
    );
  });
  r.post("/household/leave", async (req, res) => {
    await membership(req, async (c) => {
      const u = await active(c, req.user.id);
      if (req.body.household_id !== undefined)
        checkHousehold(u, req.body.household_id);
      await leave(c, u);
    });
    res.json({ ok: true });
  });
  r.get("/invitations", async (req, res) => {
    const { rows } = await pool.query(
      "SELECT i.*,u.name AS used_by_name,h.name AS household_name FROM invitations i JOIN households h ON h.id=i.household_id LEFT JOIN users u ON u.id=i.used_by WHERE i.created_by=$1 AND i.id<$2 ORDER BY i.id DESC LIMIT 50",
      [
        req.user.id,
        req.query.before !== undefined ? id(req.query.before) : 2147483647,
      ],
    );
    res.json(rows);
  });
  r.post("/invitations", async (req, res) => {
    const hours = Number(req.body.hours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168)
      throw fail("Choose an invitation lifetime from 1 to 168 hours.");
    res.status(201).json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id);
        if (req.body.household_id !== undefined)
          checkHousehold(u, req.body.household_id);
        const {
          rows: [count],
        } = await c.query(
          "SELECT count(*)::int AS n FROM invitations WHERE created_by=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now()",
          [u.id],
        );
        if (count.n >= 20)
          throw fail("Revoke an unused invitation before creating more.");
        const {
          rows: [i],
        } = await c.query(
          "INSERT INTO invitations(household_id,created_by,code,expires_at) VALUES($1,$2,$3,now()+$4*interval '1 hour') RETURNING *",
          [
            u.household_id,
            u.id,
            randomBytes(10).toString("hex").toUpperCase(),
            hours,
          ],
        );
        return i;
      }),
    );
  });
  r.delete("/invitations/:id", async (req, res) => {
    const result = await transact(req, (c) =>
      c.query(
        "UPDATE invitations SET revoked_at=now() WHERE id=$1 AND created_by=$2 AND used_at IS NULL AND revoked_at IS NULL RETURNING id",
        [id(req.params.id), req.user.id],
      ),
    );
    if (!result.rowCount) throw fail("Invitation cannot be revoked.", 409);
    res.json({ ok: true });
  });
  r.get("/household", async (req, res) =>
    res.json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id);
        if (req.query.household_id !== undefined)
          checkHousehold(u, req.query.household_id);
        await generate(c, u.household_id);
        const {
          rows: [household],
        } = await c.query("SELECT * FROM households WHERE id=$1", [
          u.household_id,
        ]);
        const data = await ledger(c, u.household_id);
        const chores = (
          await c.query(
            "SELECT *,due_date::text FROM chores WHERE household_id=$1 AND deleted_at IS NULL ORDER BY completed_at NULLS FIRST,chores.due_date,id",
            [u.household_id],
          )
        ).rows;
        const series = (
          await c.query(
            "SELECT *,next_due::text FROM chore_series WHERE household_id=$1 ORDER BY id DESC",
            [u.household_id],
          )
        ).rows;
        return { household, ...data, chores, series };
      }),
    ),
  );
  r.get("/ledger", async (req, res) =>
    res.json(
      await readLedger(req, async (c) => {
        const groups = (
          await c.query(
            "SELECT DISTINCT h.id,h.name,h.archived_at FROM households h JOIN memberships m ON m.household_id=h.id WHERE m.user_id=$1 ORDER BY h.id",
            [req.user.id],
          )
        ).rows;
        const hid = req.query.household_id
          ? id(req.query.household_id)
          : req.user.household_id || groups[0]?.id;
        if (!hid)
          return {
            groups,
            expenses: [],
            repayments: [],
            members: [],
            balances: [],
            transfers: [],
            events: [],
          };
        if (!groups.some((h) => h.id === hid))
          throw fail("Household not found.", 404);
        const data = await ledger(c, hid);
        const mine = (e) =>
          e.payer_id === req.user.id ||
          e.shares.some((s) => s.user_id === req.user.id);
        data.expenses = data.expenses.filter(mine);
        data.repayments = data.repayments.filter(
          (p) => p.from_id === req.user.id || p.to_id === req.user.id,
        );
        data.transfers = data.transfers.filter(
          (p) => p.from_id === req.user.id || p.to_id === req.user.id,
        );
        const ids = new Set([
          req.user.id,
          ...data.expenses.flatMap((e) => [
            e.payer_id,
            ...e.shares.map((s) => s.user_id),
          ]),
          ...data.repayments.flatMap((p) => [p.from_id, p.to_id]),
        ]);
        if (req.user.household_id !== hid)
          data.members = data.members.filter((m) => ids.has(m.id));
        if (req.user.household_id !== hid)
          data.balances = data.balances.filter((b) => b.id === req.user.id);
        const events = (
          await c.query(
            "SELECT v.*,u.name AS actor_name FROM ledger_events v JOIN users u ON u.id=v.actor_id WHERE v.household_id=$1 AND (v.expense_id=ANY($2::int[]) OR v.repayment_id=ANY($3::int[])) ORDER BY v.id DESC",
            [
              hid,
              data.expenses.map((e) => e.id),
              data.repayments.map((p) => p.id),
            ],
          )
        ).rows;
        return { groups, household_id: hid, ...data, events };
      }),
    ),
  );
  async function choreBody(c, body, hid) {
    const title = text(body.title, 120),
      notes = body.notes ? text(body.notes) : "",
      assignee = body.assignee_id ? id(body.assignee_id) : null,
      due = dueDate(body.due_date);
    if (assignee) await member(c, hid, assignee);
    return [title, notes, assignee, due];
  }
  r.post("/chores", async (req, res) =>
    res.status(201).json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id),
          values = await choreBody(c, req.body, u.household_id);
        if (req.body.household_id !== undefined)
          checkHousehold(u, req.body.household_id);
        let sid = null;
        const repeat = recurrence(req.body, true);
        const mode = assignmentMode(req.body);
        let nextAssignee = values[2];
        if (mode === "rotation") {
          if (!repeat.duration)
            throw fail("Rotation requires a recurring chore.");
          const members = await validateRotation(c, u.household_id, values[2]);
          nextAssignee = rotationTurn(members, values[2], true);
        }
        if (repeat.duration) {
          const next = nextOccurrence(values[3], repeat.duration);
          sid = (
            await c.query(
              "INSERT INTO chore_series(household_id,title,notes,assignee_id,every_weeks,every_days,next_due,created_by,assignment_mode,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$4::integer IS NOT NULL) RETURNING id",
              [
                u.household_id,
                ...values.slice(0, 2),
                nextAssignee,
                repeat.weeks,
                repeat.days,
                next,
                u.id,
                mode,
              ],
            )
          ).rows[0].id;
        }
        const {
          rows: [chore],
        } = await c.query(
          "INSERT INTO chores(title,notes,assignee_id,due_date,household_id,created_by,series_id,occurrence_date) VALUES($1,$2,$3,$4,$5,$6,$7,$4) RETURNING *",
          [...values, u.household_id, u.id, sid],
        );
        await notify(c, u.household_id, "chore.created", {
          name: u.name,
          title: chore.title,
          chore_id: chore.id,
        });
        return chore;
      }),
    ),
  );
  r.patch("/chores/:id", async (req, res) =>
    res.json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id),
          cid = id(req.params.id);
        const {
          rows: [old],
        } = await c.query(
          "SELECT *,due_date::text FROM chores WHERE id=$1 AND household_id=$2 AND deleted_at IS NULL",
          [cid, u.household_id],
        );
        if (!old) throw fail("Chore not found.", 404);
        let kind,
          changes = {};
        if (typeof req.body.completed === "boolean") {
          const { completed, completion_version: version } = req.body;
          if (
            completed === !!old.completed_at ||
            (version !== undefined &&
              integer(version, 0) !== old.completion_version)
          )
            throw fail(
              "This chore has already changed. Refresh and try again.",
              409,
            );
          kind = completed ? "chore.completed" : "chore.reopened";
          await c.query(
            `UPDATE chores SET completed_at=CASE WHEN $1 THEN now() END,
              completed_by=CASE WHEN $1 THEN $2::int END,
              completion_version=completion_version+1,
              assignee_id=CASE WHEN $1 OR EXISTS (
                SELECT 1 FROM users u WHERE u.id=chores.assignee_id AND u.household_id=chores.household_id
                 AND NOT u.disabled AND u.deleted_at IS NULL
              ) THEN assignee_id END WHERE id=$3`,
            [completed, u.id, cid],
          );
        } else {
          const values = await choreBody(c, req.body, u.household_id);
          kind = "chore.updated";
          const names = (
            await c.query("SELECT id,name FROM users WHERE id=ANY($1::int[])", [
              [old.assignee_id, values[2]].filter(Boolean),
            ])
          ).rows;
          changes = {
            before: {
              assignee_name:
                names.find((m) => m.id === old.assignee_id)?.name || null,
              title: old.title,
              notes: old.notes,
              assignee_id: old.assignee_id,
              due_date: old.due_date,
            },
            after: {
              assignee_name:
                names.find((m) => m.id === values[2])?.name || null,
              title: values[0],
              notes: values[1],
              assignee_id: values[2],
              due_date: values[3],
            },
          };
          await c.query(
            "UPDATE chores SET title=$1,notes=$2,assignee_id=$3,due_date=$4 WHERE id=$5",
            [...values, cid],
          );
          if (req.body.scope === "future" && old.series_id) {
            const {
              rows: [series],
            } = await c.query("SELECT * FROM chore_series WHERE id=$1", [
              old.series_id,
            ]);
            const mode = assignmentMode(req.body, series.assignment_mode);
            let nextAssignee = values[2];
            if (mode === "rotation") {
              const members = await validateRotation(
                c,
                u.household_id,
                values[2],
              );
              nextAssignee = rotationTurn(members, values[2], true);
            }
            const repeat = recurrence(req.body);
            const next = nextOccurrence(values[3], repeat.duration);
            await c.query(
              "UPDATE chore_series SET title=$1,notes=$2,assignee_id=$3,every_weeks=$4,every_days=$5,next_due=$6,active=$7,assignment_mode=$9 WHERE id=$8",
              [
                ...values.slice(0, 2),
                nextAssignee,
                repeat.weeks,
                repeat.days,
                next,
                !!values[2],
                old.series_id,
                mode,
              ],
            );
          }
        }
        await notify(c, u.household_id, kind, {
          name: u.name,
          title: old.title,
          chore_id: cid,
          ...changes,
        });
        return { ok: true };
      }),
    ),
  );
  r.delete("/chores/:id", async (req, res) => {
    await transact(req, async (c) => {
      const u = await active(c, req.user.id);
      const {
        rows: [chore],
      } = await c.query(
        "UPDATE chores SET deleted_at=now() WHERE id=$1 AND household_id=$2 AND deleted_at IS NULL RETURNING *",
        [id(req.params.id), u.household_id],
      );
      if (!chore) throw fail("Chore not found.", 404);
      if (req.query.scope === "future" && chore.series_id)
        await c.query("UPDATE chore_series SET active=false WHERE id=$1", [
          chore.series_id,
        ]);
      await notify(c, u.household_id, "chore.deleted", {
        name: u.name,
        title: chore.title,
        chore_id: chore.id,
      });
    });
    res.json({ ok: true });
  });
  r.patch("/series/:id", async (req, res) => {
    await transact(req, async (c) => {
      const u = await active(c, req.user.id),
        sid = id(req.params.id);
      const s = (
        await c.query(
          "SELECT * FROM chore_series WHERE id=$1 AND household_id=$2",
          [sid, u.household_id],
        )
      ).rows[0];
      if (!s) throw fail("Chore not found.", 404);
      if (req.body.title !== undefined) {
        const values = await choreBody(
          c,
          { ...req.body, due_date: req.body.next_due },
          u.household_id,
        );
        const mode = assignmentMode(req.body, s.assignment_mode);
        if (mode === "rotation")
          await validateRotation(c, u.household_id, values[2]);
        const repeat = recurrence(req.body);
        await c.query(
          "UPDATE chore_series SET title=$1,notes=$2,assignee_id=$3,next_due=$4,every_weeks=$5,every_days=$6,assignment_mode=$8,active=CASE WHEN $3::integer IS NULL THEN false ELSE active END WHERE id=$7",
          [...values, repeat.weeks, repeat.days, sid, mode],
        );
      } else {
        if (typeof req.body.active !== "boolean") throw fail("Invalid record.");
        if (req.body.active) {
          if (s.assignment_mode === "rotation") {
            s.assignee_id = rotationTurn(
              await rotationMembers(c, u.household_id),
              s.assignee_id,
            );
          }
          if (!s.assignee_id)
            throw fail("Assign a member before resuming this schedule.");
          await member(c, u.household_id, s.assignee_id);
        }
        await c.query(
          "UPDATE chore_series SET active=$1,assignee_id=$3 WHERE id=$2",
          [req.body.active, sid, s.assignee_id],
        );
      }
      await notify(c, u.household_id, "chore.schedule", {
        name: u.name,
        title: s.title,
      });
    });
    res.json({ ok: true });
  });
  r.post("/expenses", async (req, res) =>
    res.status(201).json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id),
          total = amount(req.body.amount),
          title = text(req.body.title, 120);
        if (id(req.body.payer_id) !== u.id)
          throw fail("Only record expenses that you paid yourself.");
        if (
          !Array.isArray(req.body.shares) ||
          !req.body.shares.length ||
          req.body.shares.length > 100
        )
          throw fail("Select at least one participant.");
        const ids = req.body.shares.map((s) => id(s?.user_id));
        if (new Set(ids).size !== ids.length)
          throw fail("A participant can only appear once.");
        checkHousehold(u, req.body.household_id);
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
          if (shares.reduce((a, s) => a + s.amount, 0) !== total)
            throw fail("Custom shares must add up to the expense total.");
        }
        const submission = await financialRequest(
          c,
          u.id,
          req.body.client_id,
          "expenses",
          [u.household_id, title, total, mode, shares],
        );
        if (submission.previous) return submission.previous;
        for (const uid of ids) await member(c, u.household_id, uid);
        const {
          rows: [e],
        } = await c.query(
          "INSERT INTO expenses(household_id,title,amount,payer_id,split_mode,created_by) VALUES($1,$2,$3,$4,$5,$4) RETURNING *",
          [u.household_id, title, total, u.id, mode],
        );
        for (const s of shares)
          await c.query(
            "INSERT INTO expense_shares(expense_id,user_id,amount,status) VALUES($1,$2,$3,$4)",
            [
              e.id,
              s.user_id,
              s.amount,
              s.user_id === u.id || s.amount === 0 ? "accepted" : "pending",
            ],
          );
        await submission.record(e.id);
        await event(c, u.household_id, u.id, "expense.created", e.id, null);
        await notify(
          c,
          u.household_id,
          "expense.request",
          { name: u.name, title, expense_id: e.id },
          ids.filter((uid) => uid !== u.id),
        );
        return e;
      }),
    ),
  );
  r.post("/expenses/:id/decision", async (req, res) => {
    await expenseChange(req, async (c) => {
      const eid = id(req.params.id),
        accept = req.body.accept;
      if (typeof accept !== "boolean") throw fail("Choose accept or reject.");
      const reason = accept ? "" : text(req.body.reason, 500);
      const e = (
        await c.query(
          "SELECT e.*,u.deleted_at AS payer_closed FROM expenses e JOIN users u ON u.id=e.payer_id WHERE e.id=$1",
          [eid],
        )
      ).rows[0];
      if (!e || e.voided_at || e.payer_id === req.user.id)
        throw fail("This request cannot be changed.", 409);
      if (accept && e.payer_closed)
        throw fail("This account is closed. Contact an administrator.", 409);
      const { rowCount } = await c.query(
        "UPDATE expense_shares SET status=$1,decided_at=now(),reason=$2 WHERE expense_id=$3 AND user_id=$4 AND status='pending'",
        [accept ? "accepted" : "rejected", reason, eid, req.user.id],
      );
      if (!rowCount) throw fail("This request cannot be changed.", 409);
      await event(
        c,
        e.household_id,
        req.user.id,
        accept ? "expense.accepted" : "expense.rejected",
        eid,
        null,
        { reason },
      );
      await notify(
        c,
        e.household_id,
        accept ? "expense.accepted" : "expense.rejected",
        { name: req.user.name, title: e.title, reason, expense_id: eid },
        [e.payer_id],
      );
    });
    res.json({ ok: true });
  });
  r.post("/expenses/:id/withdraw", async (req, res) => {
    await expenseChange(req, async (c) => {
      const e = (
        await c.query(
          "SELECT * FROM expenses WHERE id=$1 AND payer_id=$2 AND voided_at IS NULL",
          [id(req.params.id), req.user.id],
        )
      ).rows[0];
      if (!e) throw fail("Expense not found.", 404);
      const { rows } = await c.query(
        "UPDATE expense_shares SET status='withdrawn',decided_at=now() WHERE expense_id=$1 AND status='pending' RETURNING user_id",
        [e.id],
      );
      if (!rows.length) throw fail("This request cannot be changed.", 409);
      await event(
        c,
        e.household_id,
        req.user.id,
        "expense.withdrawn",
        e.id,
        null,
      );
      await notify(
        c,
        e.household_id,
        "expense.withdrawn",
        { name: req.user.name, title: e.title },
        rows.map((x) => x.user_id),
      );
    });
    res.json({ ok: true });
  });
  r.post("/repayments", async (req, res) =>
    res.status(201).json(
      await submitPayment(req, async (c) => {
        const from = req.user.id,
          to = id(req.body.to_id),
          hid = id(req.body.household_id),
          total = amount(req.body.amount);
        if (id(req.body.from_id) !== from || to === from)
          throw fail("Only the payer can submit a payment.");
        const m = await c.query(
          "SELECT id FROM memberships WHERE household_id=$1 AND user_id=$2",
          [hid, from],
        );
        if (!m.rowCount) throw fail("Household not found.", 404);
        const submission = await financialRequest(
          c,
          from,
          req.body.client_id,
          "repayments",
          [hid, to, total],
        );
        if (submission.previous) return submission.previous;
        const receiver = (
          await c.query(
            "SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL AND NOT disabled",
            [to],
          )
        ).rows[0];
        if (!receiver)
          throw fail("This account is closed. Contact an administrator.");
        const l = await ledger(c, hid),
          owed =
            l.transfers.find((p) => p.from_id === from && p.to_id === to)
              ?.amount || 0;
        const {
          rows: [reserved],
        } = await c.query(
          "SELECT COALESCE(sum(amount),0)::bigint AS amount FROM repayments WHERE household_id=$1 AND from_id=$2 AND to_id=$3 AND status='pending'",
          [hid, from, to],
        );
        if (total > owed - Number(reserved.amount))
          throw fail(
            "Payment exceeds the confirmed debt available for repayment.",
          );
        const {
          rows: [p],
        } = await c.query(
          "INSERT INTO repayments(household_id,from_id,to_id,amount,created_by) VALUES($1,$2,$3,$4,$2) RETURNING *",
          [hid, from, to, total],
        );
        await submission.record(p.id);
        await event(c, hid, from, "payment.created", null, p.id);
        await notify(
          c,
          hid,
          "payment.request",
          { name: req.user.name, amount: total, repayment_id: p.id },
          [to],
        );
        return p;
      }),
    ),
  );
  r.post("/repayments/:id/decision", async (req, res) => {
    await paymentChange(req, async (c) => {
      const accept = req.body.accept;
      if (typeof accept !== "boolean") throw fail("Choose accept or reject.");
      const p = (
        await c.query(
          "SELECT * FROM repayments WHERE id=$1 AND to_id=$2 AND status='pending'",
          [id(req.params.id), req.user.id],
        )
      ).rows[0];
      if (!p) throw fail("This request cannot be changed.", 409);
      const reason = accept ? "" : text(req.body.reason, 500);
      if (accept) {
        const l = await ledger(c, p.household_id),
          owed =
            l.transfers.find(
              (t) => t.from_id === p.from_id && t.to_id === p.to_id,
            )?.amount || 0;
        if (p.amount > owed)
          throw fail(
            "The debt changed. Reject this payment or ask an administrator to review it.",
            409,
          );
      }
      await c.query(
        "UPDATE repayments SET status=$1,reason=$2,decided_at=now() WHERE id=$3",
        [accept ? "accepted" : "rejected", reason, p.id],
      );
      await event(
        c,
        p.household_id,
        req.user.id,
        accept ? "payment.accepted" : "payment.rejected",
        null,
        p.id,
        { reason },
      );
      await notify(
        c,
        p.household_id,
        accept ? "payment.accepted" : "payment.rejected",
        { name: req.user.name, amount: p.amount, reason },
        [p.from_id],
      );
    });
    res.json({ ok: true });
  });
  r.delete(["/expenses/:id", "/repayments/:id"], (req, res) => {
    throw fail(
      "Financial history cannot be deleted. Ask an administrator to void a record.",
      403,
    );
  });
  const speechLimit = rateLimit({
    windowMs: 60_000,
    limit: 20,
    keyGenerator: (req) => String(req.user.id),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Please slow down and try again shortly." },
  });
  r.get("/messages", async (req, res) => {
    const u = await active(pool, req.user.id),
      chore = req.query.chore_id ? id(req.query.chore_id) : null,
      before =
        req.query.before !== undefined ? id(req.query.before) : 2147483647,
      after =
        req.query.after === undefined ? null : integer(req.query.after, 0);
    if (req.query.household_id !== undefined)
      checkHousehold(u, req.query.household_id);
    if (after !== null && req.query.before !== undefined)
      throw fail("Invalid record.");
    if (chore) {
      const exists = await pool.query(
        "SELECT id FROM chores WHERE id=$1 AND household_id=$2",
        [chore, u.household_id],
      );
      if (!exists.rowCount) throw fail("Chore not found.", 404);
    }
    const { rows } = await pool.query(
      "SELECT m.id,m.chore_id,CASE WHEN m.hidden_at IS NULL THEN m.body ELSE '' END AS body,m.anonymous,m.created_at,m.hidden_at,CASE WHEN m.anonymous THEN NULL ELSE m.author_id END AS author_id,CASE WHEN m.anonymous THEN NULL ELSE u.name END AS author_name,m.author_id=$4 AS mine FROM messages m JOIN users u ON u.id=m.author_id WHERE m.household_id=$1 AND m.chore_id IS NOT DISTINCT FROM $2 AND " +
        (after === null
          ? "m.id<$3 ORDER BY m.id DESC"
          : "m.id>$3 ORDER BY m.id ASC") +
        " LIMIT 51",
      [u.household_id, chore, after ?? before, u.id],
    );
    res.json({
      items: after === null ? rows.slice(0, 50).reverse() : rows.slice(0, 50),
      hasMore: rows.length > 50,
    });
  });
  r.post("/messages", speechLimit, async (req, res) =>
    res.status(201).json(
      await transact(req, async (c) => {
        const u = await active(c, req.user.id);
        if (u.muted_until && new Date(u.muted_until) > new Date())
          throw fail("Your posting access is temporarily restricted.", 403);
        checkHousehold(u, req.body.household_id);
        const clientId = clientIdOf(req.body.client_id);
        const body = text(req.body.body, 1000),
          chore = req.body.chore_id ? id(req.body.chore_id) : null;
        if (chore) {
          const x = (
            await c.query(
              "SELECT * FROM chores WHERE id=$1 AND household_id=$2",
              [chore, u.household_id],
            )
          ).rows[0];
          if (!x || !x.completed_at || x.deleted_at)
            throw fail("Comments can only be added to completed chores.");
        }
        if (
          req.body.anonymous !== undefined &&
          typeof req.body.anonymous !== "boolean"
        )
          throw fail("Invalid record.");
        if (clientId) {
          const {
            rows: [existing],
          } = await c.query(
            "SELECT * FROM messages WHERE author_id=$1 AND client_id=$2",
            [u.id, clientId],
          );
          if (existing) {
            if (
              existing.household_id !== u.household_id ||
              existing.chore_id !== chore ||
              existing.body !== body ||
              existing.anonymous !== !!req.body.anonymous
            )
              throw fail(
                "This message has already been sent with different content.",
                409,
              );
            return { id: existing.id };
          }
        }
        const {
          rows: [m],
        } = await c.query(
          "INSERT INTO messages(household_id,author_id,chore_id,body,anonymous,client_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
          [u.household_id, u.id, chore, body, !!req.body.anonymous, clientId],
        );
        return m;
      }),
    ),
  );
  r.post("/messages/:id/report", speechLimit, async (req, res) => {
    await transact(req, async (c) => {
      const u = await active(c, req.user.id),
        m = (
          await c.query(
            "SELECT * FROM messages WHERE id=$1 AND household_id=$2",
            [id(req.params.id), u.household_id],
          )
        ).rows[0];
      if (!m) throw fail("Message not found.", 404);
      try {
        await c.query(
          "INSERT INTO reports(message_id,reporter_id,reason,snapshot) VALUES($1,$2,$3,$4)",
          [m.id, u.id, text(req.body.reason, 500), m.body],
        );
      } catch (e) {
        if (e.code === "23505")
          throw fail("You already reported this message.", 409);
        throw e;
      }
      const admins = (
        await c.query("SELECT id FROM users WHERE is_admin AND NOT disabled")
      ).rows.map((x) => x.id);
      await notify(
        c,
        u.household_id,
        "report.created",
        { message_id: m.id },
        admins,
      );
    });
    res.status(201).json({ ok: true });
  });
  r.get("/chat/unread", async (req, res) => {
    const u = await active(pool, req.user.id),
      after = integer(req.query.after ?? 0, 0);
    if (req.query.household_id !== undefined)
      checkHousehold(u, req.query.household_id);
    const {
      rows: [count],
    } = await pool.query(
      "SELECT count(*)::int AS count,COALESCE(max(id),0) AS latest FROM messages WHERE household_id=$1 AND chore_id IS NULL AND id>$2 AND author_id<>$3",
      [u.household_id, after, u.id],
    );
    res.json(count);
  });
  return r;
}
