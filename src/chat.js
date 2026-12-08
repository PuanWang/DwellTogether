import { useEffect, useRef, useState } from "react";

// Desktop/mobile badges and the open conversation share one stream per tab.
const connections = new Map();
export function useChatEvents(user, onEvent, enabled = true) {
  const callback = useRef(onEvent);
  callback.current = onEvent;
  const [status, setStatus] = useState("connecting");
  useEffect(() => {
    if (!enabled || !user.household_id) return;
    const key = `${user.id}:${user.household_id}`;
    let connection = connections.get(key);
    if (!connection) {
      const listeners = new Set();
      connection = { listeners, source: null, status: "connecting" };
      let timer,
        attempts = 0,
        closed = false;
      const emit = (event) => {
        for (const listener of listeners) listener(event);
      };
      const open = () => {
        if (closed || connection.status === "revoked") return;
        clearTimeout(timer);
        connection.source?.close();
        const source = new EventSource(
          `/api/chat/events?account=${user.id}&household_id=${user.household_id}`,
        );
        connection.source = source;
        source.addEventListener("ready", () => {
          attempts = 0;
          connection.status = "live";
          emit({ type: "sync", status: "live" });
        });
        source.addEventListener("changed", (event) => {
          emit({ type: "changed", ...JSON.parse(event.data) });
        });
        source.addEventListener("error", () => {
          source.close();
          connection.status = "reconnecting";
          emit({ type: "status", status: "reconnecting" });
          // Explicit retries also recover from HTTP 503/429, where native
          // EventSource reconnection alone is not sufficient.
          if (!closed && navigator.onLine)
            timer = setTimeout(
              open,
              Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5)) +
                Math.random() * 500,
            );
        });
        source.addEventListener("revoked", () => {
          source.close();
          clearTimeout(timer);
          connection.status = "revoked";
          emit({ type: "revoked", status: "revoked" });
        });
      };
      const resume = () => {
        if (document.hidden || connection.status === "revoked") return;
        if (connection.status !== "live") open();
        else emit({ type: "sync" });
      };
      const offline = () => {
        if (connection.status === "revoked") return;
        clearTimeout(timer);
        connection.source?.close();
        connection.status = "reconnecting";
        emit({ type: "status", status: "reconnecting" });
      };
      document.addEventListener("visibilitychange", resume);
      window.addEventListener("online", resume);
      window.addEventListener("offline", offline);
      connection.cleanup = () => {
        closed = true;
        clearTimeout(timer);
        connection.source?.close();
        document.removeEventListener("visibilitychange", resume);
        window.removeEventListener("online", resume);
        window.removeEventListener("offline", offline);
      };
      open();
      connections.set(key, connection);
    }
    const listener = (event) => {
      if (event.status) setStatus(event.status);
      callback.current?.(event);
    };
    connection.listeners.add(listener);
    setStatus(connection.status);
    return () => {
      connection.listeners.delete(listener);
      if (!connection.listeners.size) {
        connection.cleanup();
        connections.delete(key);
      }
    };
  }, [user.id, user.household_id, enabled]);
  return status;
}

export function chatReadKey(user) {
  return `dwell.chat.${user.id}.${user.household_id}`;
}
export function markChatRead(user, id) {
  try {
    const key = chatReadKey(user);
    if (id > Number(localStorage.getItem(key) || 0)) {
      localStorage.setItem(key, String(id));
      window.dispatchEvent(new Event("dwell-chat-read"));
    }
  } catch {}
}

export function useChatFeed(api, user, choreId, before) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [newMessages, setNewMessages] = useState(false);
  const request = useRef(() => {});
  const cancel = useRef(() => {});
  const status = useChatEvents(user, (event) => {
    if (event.type === "revoked") {
      cancel.current();
      setData(null);
      setError("Please log in to continue.");
    } else if (event.type === "sync") {
      request.current(true);
    } else if (
      event.type === "changed" &&
      event.chore_id === (choreId ?? null)
    ) {
      if (before && event.kind === "insert") setNewMessages(true);
      else request.current(event.kind !== "insert");
    }
  });
  useEffect(() => {
    let active = true,
      running = false,
      pending = false,
      full = false,
      snapshot = null,
      retry;
    const query = new URLSearchParams({ household_id: user.household_id });
    if (choreId) query.set("chore_id", choreId);
    if (before) query.set("before", before);
    setData(null);
    setError("");
    setNewMessages(false);
    // Serialize and coalesce refreshes. A stale request from another page or
    // household must never overwrite the current conversation.
    const load = async (reset = false) => {
      pending = true;
      full ||= reset;
      if (running || !active) return;
      running = true;
      clearTimeout(retry);
      try {
        while (pending && active) {
          pending = false;
          const replace = full || !snapshot || !!before;
          full = false;
          const params = new URLSearchParams(query);
          if (!replace) params.set("after", snapshot.items.at(-1)?.id || 0);
          const result = await api("/messages?" + params);
          if (!active) return;
          // On a forward query, hasMore means newer messages are still missing.
          // Fetch the latest page before exposing its backward cursor.
          if (!replace && result.hasMore) {
            pending = true;
            full = true;
            continue;
          }
          if (replace) snapshot = result;
          else {
            const merged = new Map(snapshot.items.map((m) => [m.id, m]));
            for (const message of result.items) merged.set(message.id, message);
            const items = [...merged.values()].sort((a, b) => a.id - b.id);
            snapshot = {
              items: items.slice(-50),
              hasMore: snapshot.hasMore || items.length > 50,
            };
          }
          setData(snapshot);
          setError("");
        }
      } catch (e) {
        if (active) {
          setError(e.message);
          if ([401, 403, 409].includes(e.status)) setData(null);
          else retry = setTimeout(() => load(true), 5000);
        }
      } finally {
        running = false;
      }
    };
    request.current = load;
    void load(true);
    cancel.current = () => {
      active = false;
      clearTimeout(retry);
      request.current = () => {};
    };
    return cancel.current;
  }, [api, user.id, user.household_id, choreId, before]);
  useEffect(() => {
    if (status !== "reconnecting") return;
    // Only fall back to polling while the push connection is unavailable.
    const timer = setInterval(() => {
      if (!document.hidden) request.current(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [status]);
  return {
    data,
    error,
    setError,
    status,
    newMessages,
    reload: (full = true) => request.current(full),
  };
}
