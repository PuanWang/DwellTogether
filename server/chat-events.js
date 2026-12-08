// Commit-time PostgreSQL notifications also reach other app instances. Only
// invalidations travel over SSE; message bodies use the authorized REST API.
export async function createChatEvents(pool) {
  const streams = new Set();
  let listener,
    disconnectListener,
    reconnect,
    stopped = false;

  async function connect() {
    const client = await pool.connect();
    let lost = false;
    const disconnect = () => {
      if (lost) return;
      lost = true;
      listener = null;
      client.release(true);
      for (const stream of streams) stream.close();
      if (!stopped) reconnect = setTimeout(() => connect().catch(retry), 2000);
    };
    client.on("error", disconnect);
    client.on("end", disconnect);
    client.on("notification", ({ payload }) => {
      const event = JSON.parse(payload);
      for (const stream of streams)
        if (stream.household === event.household_id) stream.queue(event);
    });
    try {
      await client.query("LISTEN dwell_chat");
      if (stopped) disconnect();
      else {
        listener = client;
        disconnectListener = disconnect;
      }
    } catch (error) {
      disconnect();
      throw error;
    }
  }
  function retry(error) {
    console.error("Chat listener reconnect failed:", error.message);
    clearTimeout(reconnect);
    if (!stopped) reconnect = setTimeout(() => connect().catch(retry), 2000);
  }
  await connect();

  async function handler(req, res) {
    if (!listener)
      return res.status(503).json({ error: "Chat is reconnecting." });
    if (
      req.query.household_id !== undefined &&
      req.query.household_id !== String(req.user.household_id)
    )
      return res
        .status(409)
        .json({ error: "Your household changed. Refresh before continuing." });
    if (!req.user.household_id)
      return res
        .status(409)
        .json({ error: "Create or join a household first." });
    if ([...streams].filter((s) => s.user === req.user.id).length >= 8)
      return res.status(429).json({ error: "Too many open chat connections." });
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 3000\n\n");
    let closed = false,
      running = false;
    const pending = new Map();
    const stream = {
      user: req.user.id,
      household: req.user.household_id,
      close() {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        streams.delete(stream);
        res.end();
      },
      queue(event) {
        pending.set(`${event.kind}:${event.chore_id}`, event);
        void flush();
      },
    };
    function write(event, data) {
      if (
        !closed &&
        !res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      )
        stream.close(); // A stalled browser reconnects and reconciles via REST.
    }
    async function flush() {
      if (running || closed) return;
      running = true;
      try {
        do {
          const events = [...pending.values()];
          pending.clear();
          // Revalidate before every dispatch, including expiry/logout, password
          // resets, household moves and account/household closure.
          const { rowCount } = await pool.query(
            `SELECT 1 FROM users u JOIN households h ON h.id=u.household_id
             JOIN session s ON s.sid=$3
             WHERE u.id=$1 AND u.household_id=$2 AND NOT u.disabled
             AND u.deleted_at IS NULL AND NOT u.must_change_password
             AND h.archived_at IS NULL AND u.session_version=$4
             AND s.expire>now() AND s.sess->>'userId'=$1::text
             AND COALESCE((s.sess->>'version')::int,0)=$4`,
            [
              stream.user,
              stream.household,
              req.sessionID,
              req.session.version ?? 0,
            ],
          );
          if (!rowCount) {
            write("revoked", {});
            stream.close();
            break;
          }
          for (const event of events)
            write(event.kind === "ready" ? "ready" : "changed", {
              kind: event.kind,
              chore_id: event.chore_id,
            });
          if (!events.length && !closed && !res.write(": heartbeat\n\n"))
            stream.close();
        } while (pending.size && !closed);
      } catch {
        stream.close();
      } finally {
        running = false;
      }
    }
    const heartbeat = setInterval(() => void flush(), 25000);
    heartbeat.unref();
    streams.add(stream);
    res.on("close", stream.close);
    stream.queue({ kind: "ready", chore_id: null });
  }
  function close() {
    stopped = true;
    clearTimeout(reconnect);
    for (const stream of streams) stream.close();
    if (listener) disconnectListener();
  }
  return { handler, close };
}
