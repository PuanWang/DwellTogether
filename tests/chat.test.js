import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import bcrypt from "bcryptjs";
process.loadEnvFile(".env.test");
if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test"))
  throw Error("Dedicated test database required");
const base = process.env.TEST_URL || "http://127.0.0.1:3001";

async function client(email, password, ip) {
  let cookie;
  const headers = () => ({
    "Content-Type": "application/json",
    "X-Dwell-Request": "1",
    "X-Forwarded-For": ip,
    cookie: cookie || "",
  });
  const call = async (path, method = "GET", body, expected = 200) => {
    const response = await fetch(base + "/api" + path, {
      method,
      headers: headers(),
      body: body && JSON.stringify(body),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  };
  await call("/auth/login", "POST", { email, password });
  const stream = async () => {
    const controller = new AbortController();
    const response = await fetch(base + "/api/chat/events", {
      headers: headers(),
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    const events = [];
    let buffer = "";
    const done = (async () => {
      try {
        for await (const chunk of response.body) {
          buffer += new TextDecoder().decode(chunk);
          let boundary;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const type = frame.match(/^event: (.+)$/m)?.[1];
            const data = frame.match(/^data: (.+)$/m)?.[1];
            if (type && data) events.push({ type, data: JSON.parse(data) });
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) throw e;
      }
    })();
    const wait = async (type) => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const index = events.findIndex((event) => event.type === type);
        if (index >= 0) return events.splice(index, 1)[0].data;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail("Missing SSE event: " + type);
    };
    await wait("ready");
    return {
      events,
      wait,
      close: async () => {
        controller.abort();
        await done;
      },
    };
  };
  return { call, stream };
}

test("chat push, incremental history, privacy, retries and session revocation", async (t) => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = randomUUID();
  const homes = [],
    users = [],
    streams = [];
  try {
    const hash = await bcrypt.hash("chat-password-123", 4);
    for (let i = 0; i < 2; i++)
      homes.push(
        (
          await pool.query(
            "INSERT INTO households(name) VALUES($1) RETURNING id",
            ["chat-test-" + suffix],
          )
        ).rows[0].id,
      );
    for (let i = 0; i < 3; i++)
      users.push(
        (
          await pool.query(
            "INSERT INTO users(name,email,password_hash,household_id) VALUES($1,$2,$3,$4) RETURNING *",
            [
              "Chat tester",
              `chat-${suffix}-${i}@test.invalid`,
              hash,
              homes[i === 2 ? 1 : 0],
            ],
          )
        ).rows[0],
      );
    const [a, b, outsider] = await Promise.all(
      users.map((u, i) =>
        client(u.email, "chat-password-123", `198.51.100.${210 + i}`),
      ),
    );
    const own = await a.stream(),
      peer = await b.stream(),
      other = await outsider.stream();
    streams.push(own, peer, other);
    let message;
    await t.test(
      "anonymous message invalidates only its household after commit",
      async () => {
        message = await a.call(
          "/messages",
          "POST",
          {
            household_id: homes[0],
            body: "Private hello",
            anonymous: true,
            client_id: randomUUID(),
          },
          201,
        );
        assert.deepEqual(await peer.wait("changed"), {
          kind: "insert",
          chore_id: null,
        });
        await own.wait("changed");
        assert.equal(other.events.length, 0);
        const result = await b.call("/messages?after=0");
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].author_id, null);
        assert.equal(result.items[0].author_name, null);
        assert.equal(result.items[0].mine, false);
        assert.deepEqual((await outsider.call("/messages?after=0")).items, []);
        assert.deepEqual(
          (await b.call("/messages?after=" + message.id)).items,
          [],
        );
      },
    );
    await t.test("rolled-back messages produce no push event", async () => {
      const transaction = await pool.connect();
      try {
        await transaction.query("BEGIN");
        await transaction.query(
          "INSERT INTO messages(household_id,author_id,body) VALUES($1,$2,'not committed')",
          [homes[0], users[0].id],
        );
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.equal(peer.events.length, 0);
        await transaction.query("ROLLBACK");
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.equal(peer.events.length, 0);
      } finally {
        transaction.release();
      }
    });
    await t.test(
      "simultaneous retries store one message and reject mismatched content",
      async () => {
        const body = {
          household_id: homes[0],
          body: "Retry me",
          client_id: randomUUID(),
        };
        const results = await Promise.all([
          a.call("/messages", "POST", body, 201),
          a.call("/messages", "POST", body, 201),
        ]);
        assert.equal(results[0].id, results[1].id);
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int AS n FROM messages WHERE client_id=$1",
              [body.client_id],
            )
          ).rows[0].n,
          1,
        );
        await a.call("/messages", "POST", { ...body, body: "Different" }, 409);
        await a.call("/messages", "POST", { ...body, client_id: "bad" }, 400);
        await peer.wait("changed");
        await own.wait("changed");
      },
    );
    await t.test(
      "moderation invalidates the conversation and removes public content",
      async () => {
        await pool.query("UPDATE messages SET hidden_at=now() WHERE id=$1", [
          message.id,
        ]);
        assert.equal((await peer.wait("changed")).kind, "update");
        await own.wait("changed");
        const hidden = (await b.call("/messages")).items.find(
          (m) => m.id === message.id,
        );
        assert.equal(hidden.body, "");
        assert.ok(hidden.hidden_at);
      },
    );
    await t.test(
      "catch-up traverses more than one page without gaps or duplicates",
      async () => {
        await pool.query(
          "INSERT INTO messages(household_id,author_id,body) SELECT $1,$2,'history '||n FROM generate_series(1,115) n",
          [homes[0], users[0].id],
        );
        const ids = [];
        let after = 0,
          result;
        do {
          result = await b.call("/messages?after=" + after);
          ids.push(...result.items.map((m) => m.id));
          after = result.items.at(-1)?.id || after;
        } while (result.hasMore);
        assert.equal(ids.length, 117);
        assert.equal(new Set(ids).size, 117);
        assert.deepEqual(
          ids,
          [...ids].sort((a, b) => a - b),
        );
        const latest = await b.call("/messages");
        assert.equal(latest.items.length, 50);
        assert.equal(latest.hasMore, true);
        const older = await b.call("/messages?before=" + latest.items[0].id);
        assert.ok(older.items.every((m) => m.id < latest.items[0].id));
        await b.call("/messages?before=10&after=0", "GET", undefined, 400);
        await b.call("/messages?after=-1", "GET", undefined, 400);
        await b.call("/messages?after=abc", "GET", undefined, 400);
      },
    );
    await t.test(
      "logout invalidates an already-open stream before the next change",
      async () => {
        await b.call("/auth/logout", "POST");
        await a.call(
          "/messages",
          "POST",
          { household_id: homes[0], body: "After logout" },
          201,
        );
        await peer.wait("revoked");
      },
    );
    await t.test(
      "disabled, expired and version-revoked sessions stop receiving events",
      async () => {
        for (const change of [
          "UPDATE users SET disabled=true WHERE id=$1",
          "UPDATE users SET session_version=session_version+1 WHERE id=$1",
          "UPDATE session SET expire=now()-interval '1 second' WHERE sess->>'userId'=$1::text",
        ]) {
          const signedIn = await client(
            users[1].email,
            "chat-password-123",
            "198.51.100.214",
          );
          const stream = await signedIn.stream();
          streams.push(stream);
          await pool.query(change, [users[1].id]);
          await a.call(
            "/messages",
            "POST",
            { household_id: homes[0], body: "Authorization changed" },
            201,
          );
          await stream.wait("revoked");
          assert.equal(
            stream.events.filter((e) => e.type === "changed").length,
            0,
          );
          await pool.query("UPDATE users SET disabled=false WHERE id=$1", [
            users[1].id,
          ]);
        }
      },
    );
    await t.test("changing households revokes the old stream", async () => {
      const fresh = await a.stream();
      streams.push(fresh);
      await pool.query("UPDATE users SET household_id=$1 WHERE id=$2", [
        homes[1],
        users[0].id,
      ]);
      await pool.query(
        "INSERT INTO messages(household_id,author_id,body) VALUES($1,$2,'old household')",
        [homes[0], users[1].id],
      );
      await fresh.wait("revoked");
      assert.deepEqual((await a.call("/messages")).items, []);
    });
  } finally {
    await Promise.all(streams.map((s) => s.close()));
    await pool.query("DELETE FROM messages WHERE household_id=ANY($1::int[])", [
      homes,
    ]);
    await pool.query(
      "DELETE FROM session WHERE sess->>'userId'=ANY($1::text[])",
      [users.map((u) => String(u.id))],
    );
    await pool.query("DELETE FROM users WHERE id=ANY($1::int[])", [
      users.map((u) => u.id),
    ]);
    await pool.query("DELETE FROM households WHERE id=ANY($1::int[])", [homes]);
    await pool.end();
  }
});
