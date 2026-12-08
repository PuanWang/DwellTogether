import { useSubmission } from "./submission.js";
import RecurrenceFields from "./RecurrenceFields.jsx";
import { InsertImageDialog, MessageBody } from "./ChatImages.jsx";
import React, {
  useState,
  useEffect,
  useCallback,
  useId,
  useRef,
  useMemo,
} from "react";
import {
  MessageCircle,
  ImagePlus,
  Send,
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCheck,
} from "lucide-react";
import { t, locale, LanguageSwitch } from "./i18n.jsx";
import "./community.css";
import {
  useChatEvents,
  useChatFeed,
  chatReadKey,
  markChatRead,
} from "./chat.js";
export const cash = (n) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "USD",
  }).format((n || 0) / 100);
export const when = (d) => (d ? new Date(d).toLocaleString(locale()) : "—");
export function useFeed(api, url, interval = 0, revision) {
  // An action can finish after its household has been switched away. Give
  // every URL its own lifetime, including manually triggered reloads.
  const scope = useMemo(() => ({ active: true, controller: null }), [api, url]);
  const [result, setResult] = useState(null);
  const reload = useCallback(async () => {
    if (!scope.active) return;
    scope.controller?.abort();
    const controller = new AbortController();
    scope.controller = controller;
    try {
      const data = await api(url, "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      setResult({ scope, data, error: "" });
      return data;
    } catch (e) {
      if (!controller.signal.aborted)
        setResult((old) => ({
          scope,
          data: old?.scope === scope ? old.data : null,
          error: e.message,
        }));
    } finally {
      if (scope.controller === controller) scope.controller = null;
    }
  }, [api, url, scope]);
  useEffect(() => {
    scope.active = true;
    reload();
    const tick = interval
      ? setInterval(() => {
          if (!document.hidden && !scope.controller) reload();
        }, interval)
      : null;
    return () => {
      clearInterval(tick);
      scope.active = false;
      scope.controller?.abort();
    };
  }, [reload, scope, interval, revision]);
  const current = result?.scope === scope ? result : null;
  return { data: current?.data ?? null, error: current?.error ?? "", reload };
}
export function ErrorBox({ error }) {
  return error ? (
    <p className="form-error" role="alert">
      {t(error)}
    </p>
  ) : null;
}
export function Input({ label, ...props }) {
  return (
    <label className="field">
      <span>{t(label)}</span>
      <input {...props} />
    </label>
  );
}
export function Action({
  api,
  url,
  method = "POST",
  body = {},
  after,
  children,
  label = "Confirm",
  danger = false,
  primary = false,
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submit = useSubmission();
  const [paymentSaved, setPaymentSaved] = useState(false);
  // Do not re-enable a confirmed payment while the balance is still stale.
  if (paymentSaved)
    return (
      <p role="status">
        {t("Payment recorded. Waiting for the ledger to refresh.")}
      </p>
    );
  return (
    <form
      className="action-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        setError("");
        try {
          const fields = { ...body, ...Object.fromEntries(new FormData(form)) };
          if (url === "/repayments") {
            await submit(api, url, fields);
            setPaymentSaved(true);
          } else await api(url, method, fields);
          form.reset();
          try {
            await after?.();
          } catch {
            setError("Saved. Refresh the page to see the latest changes.");
          }
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      <ErrorBox error={error} />
      <button
        className={
          "button " +
          (danger ? "danger-outline" : primary ? "primary" : "secondary")
        }
        disabled={busy}
      >
        {t(busy ? "Saving…" : label)}
      </button>
    </form>
  );
}
export function Standalone({ title, children }) {
  return (
    <>
      <LanguageSwitch />
      <div className="community-shell">
        <div className="community-links">
          <a href="/">{t("Back to home")}</a>
          <a href="/settlements">{t("Settlements")}</a>
          <a href="/notifications">{t("Notifications")}</a>
          <a href="/account">{t("Account")}</a>
        </div>
        <h1>{t(title)}</h1>
        {children}
      </div>
    </>
  );
}
export function PasswordChange({ api, forced = false }) {
  return (
    <Standalone title={forced ? "Change your temporary password" : "Account"}>
      <p>
        {t(
          "Changing your password signs out all sessions. Log in again with your new password.",
        )}
      </p>
      <Action
        api={api}
        url="/auth/password"
        after={() => window.location.assign("/")}
        label="Change password"
      >
        <Input
          label="Current password"
          type="password"
          name="current_password"
          required
          autoComplete="current-password"
        />
        <Input
          label="New password"
          type="password"
          name="password"
          required
          minLength={10}
          autoComplete="new-password"
        />
      </Action>
    </Standalone>
  );
}
const kinds = {
  "member.joined": "{0} joined the household.",
  "member.left": "{0} left the household.",
  "household.archived": "Household archived: {0}",
  "chore.created": "{0} created a chore: {1}",
  "chore.recurring": "Scheduled chore created: {1}",
  "chore.updated": "{0} updated a chore: {1}",
  "chore.deleted": "{0} removed a chore: {1}",
  "chore.completed": "{0} completed a chore: {1}",
  "chore.reopened": "{0} reopened a chore: {1}",
  "chore.schedule": "{0} changed the schedule: {1}",
  "expense.request": "{0} requests your confirmation: {1}",
  "expense.accepted": "{0} accepted the expense: {1}",
  "expense.rejected": "{0} rejected the expense: {1}",
  "expense.account_closed":
    "Pending share withdrawn because an account was closed: {1}",
  "expense.withdrawn": "{0} withdrew the pending request: {1}",
  "expense.created": "Expense submitted",
  "expense.void": "Expense voided: {1}",
  "payment.request": "{0} submitted a payment: {2}",
  "payment.created": "Payment submitted",
  "payment.accepted": "Payment accepted",
  "payment.rejected": "Payment rejected",
  "payment.void": "Payment voided",
  "report.created": "A message was reported.",
  "report.handled": "Your report has been reviewed.",
  "message.hidden": "Your message was hidden.",
  "account.muted": "Posting permissions updated.",
};
export function EventText({ item }) {
  const d = item.data || {};
  return (
    <>
      <strong>
        {t(kinds[item.kind] || item.kind, [
          d.name || item.actor_name || "",
          d.title || "",
          cash(d.amount),
        ])}
      </strong>
      {item.kind.startsWith("payment.") && d.amount !== undefined && (
        <p>
          {d.name} · {cash(d.amount)}
        </p>
      )}
      {d.inviter && (
        <p>
          {t("Invited by")}: {d.inviter}
        </p>
      )}
      {d.reason && (
        <p>
          {t("Reason")}: {d.reason}
        </p>
      )}
      {d.status && <p>{t(d.status)}</p>}
      {d.hours !== undefined && (
        <p>
          {t("Hours")}: {d.hours}
        </p>
      )}
      {d.before && item.kind === "chore.updated" && (
        <p>
          {d.before.title} ({d.before.due_date}) → {d.after.title} (
          {d.after.due_date})<br />
          {t("Notes")}: {d.before.notes || "—"} → {d.after.notes || "—"}
          <br />
          {t("Assigned to")}: {d.before.assignee_name || t("Unassigned")} →{" "}
          {d.after.assignee_name || t("Unassigned")}
        </p>
      )}
      <small>{when(item.created_at)}</small>
    </>
  );
}
export function Notifications({ api }) {
  const [before, setBefore] = useState("");
  const { data, error, reload } = useFeed(
    api,
    "/notifications" + (before ? "?before=" + before : ""),
    10000,
  );
  return (
    <section className="v2-panel notifications-panel">
      <h2>
        {t("Notifications")} {data && `(${data.unread})`}
      </h2>
      <ErrorBox error={error} />
      <Action
        api={api}
        url="/notifications/read"
        after={reload}
        label="Mark all read"
      />
      {data?.items.map((n) => (
        <article
          className={"v2-record " + (!n.read_at ? "unread" : "")}
          key={n.id}
        >
          <EventText item={n} />
          {n.data.expense_id ||
          n.data.repayment_id ||
          n.kind.startsWith("payment.") ||
          n.kind.startsWith("expense.") ? (
            <p>
              <a href={"/settlements?household_id=" + n.household_id}>
                {t("View financial history")}
              </a>
            </p>
          ) : null}
          {!n.read_at && (
            <Action
              api={api}
              url="/notifications/read"
              body={{ id: n.id }}
              after={reload}
              label="Mark read"
            />
          )}
        </article>
      ))}
      {data && !data.items.length && <p>{t("Nothing here yet.")}</p>}
      <Pagination
        data={data}
        reset={() => setBefore("")}
        next={() => setBefore(data.items.at(-1).id)}
      />
    </section>
  );
}
export function Pagination({ data, reset, next, latestLabel = "Latest" }) {
  return (
    <div className="v2-actions">
      <button className="button secondary" onClick={reset}>
        {t(latestLabel)}
      </button>
      {data?.hasMore && (
        <button className="button secondary" onClick={next}>
          {t("Older")}
        </button>
      )}
    </div>
  );
}
export function Badges({ api, user, chat = false }) {
  const [count, setCount] = useState(0);
  const refresh = useRef(() => {});
  const chatStatus = useChatEvents(
    user,
    (event) => {
      if (event.type === "revoked") setCount(0);
      else if (
        event.type === "sync" ||
        (event.type === "changed" && event.chore_id === null)
      )
        refresh.current();
    },
    chat,
  );
  useEffect(() => {
    let active = true,
      running = false,
      pending = false;
    const load = async () => {
      pending = true;
      if (running || !active) return;
      running = true;
      try {
        do {
          pending = false;
          const key = chatReadKey(user);
          let lastSeen = 0;
          try {
            lastSeen = Number(localStorage.getItem(key)) || 0;
          } catch {}
          const d = await api(
            chat
              ? "/chat/unread?after=" +
                  lastSeen +
                  "&household_id=" +
                  user.household_id
              : "/notifications",
          );
          if (active) setCount(chat ? d.count : d.unread);
        } while (pending && active);
      } catch {
      } finally {
        running = false;
      }
    };
    refresh.current = load;
    load();
    const timer = chat ? null : setInterval(load, 10000);
    if (chat) {
      window.addEventListener("dwell-chat-read", load);
      window.addEventListener("storage", load);
    }
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("dwell-chat-read", load);
      window.removeEventListener("storage", load);
    };
  }, [api, user.id, user.household_id, chat]);
  useEffect(() => {
    if (!chat || chatStatus !== "reconnecting") return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh.current();
    }, 15000);
    return () => clearInterval(timer);
  }, [chat, chatStatus]);
  return count > 0 ? <span className="nav-count">{count}</span> : null;
}
export function Invitations({ api, user, after }) {
  const [before, setBefore] = useState("");
  const { data, error, reload } = useFeed(
    api,
    "/invitations" + (before ? "?before=" + before : ""),
    10000,
  );
  return (
    <section className="v2-panel">
      <h2>{t("Single-use invitations")}</h2>
      <p>
        {t(
          "Generate a new code for each roommate. Only one person can use each code.",
        )}
      </p>
      <ErrorBox error={error} />
      <Action
        api={api}
        url="/invitations"
        body={{ household_id: user.household_id }}
        after={() => {
          setBefore("");
          reload();
        }}
        label="Generate invitation"
      >
        <Input
          label="Valid for (hours)"
          name="hours"
          type="number"
          min={1}
          max={168}
          defaultValue={24}
          required
        />
      </Action>
      {data?.map((i) => (
        <article className="v2-record" key={i.id}>
          <code className="invite-token">{i.code}</code>
          <p>{i.household_name}</p>
          <p>
            {t("Created by")}: {user.name} · {when(i.created_at)}
          </p>
          <p>
            {t("Expires")}: {when(i.expires_at)}
          </p>
          {i.used_at ? (
            <p>
              {t("Used by")}: {i.used_by_name} · {when(i.used_at)}
            </p>
          ) : i.revoked_at ? (
            <p>
              {t("Revoked")} · {when(i.revoked_at)}
            </p>
          ) : new Date(i.expires_at) < new Date() ? (
            <p>{t("Expired")}</p>
          ) : (
            <Action
              api={api}
              url={"/invitations/" + i.id}
              method="DELETE"
              after={reload}
              label="Revoke invitation"
              danger
            />
          )}
        </article>
      ))}
      <Pagination
        data={{ hasMore: data?.length === 50 }}
        reset={() => setBefore("")}
        next={() => setBefore(data.at(-1).id)}
      />
      <hr />
      <h3>{t("Leave household")}</h3>
      <p>
        {t(
          "Unused invitations you created will expire. Unfinished chores become unassigned. Your financial history and outstanding debts remain available in Settlements.",
        )}
      </p>
      <Action
        api={api}
        url="/household/leave"
        body={{ household_id: user.household_id }}
        after={after}
        label="Leave household"
        danger
      >
        <label>
          <input type="checkbox" required />{" "}
          {t("I understand and want to leave.")}
        </label>
      </Action>
    </section>
  );
}
export function Chat({ api, user, chore, drafts }) {
  const draft = drafts?.current.get(user.household_id);
  const [before, setBefore] = useState(""),
    [report, setReport] = useState(null),
    [body, setBody] = useState(draft?.body ?? ""),
    [anon, setAnon] = useState(draft?.anon ?? false),
    [insertingImage, setInsertingImage] = useState(false),
    [sendError, setSendError] = useState(""),
    [busy, setBusy] = useState(false);
  const feed = useRef(null);
  const messageInput = useRef(null);
  const privacyId = useId();
  const nearBottom = useRef(true);
  const send = useSubmission();
  useEffect(() => {
    if (!drafts) return;
    if (body) drafts.current.set(user.household_id, { body, anon });
    else drafts.current.delete(user.household_id);
  }, [body, anon, drafts, user.household_id]);
  const { data, error, reload, status, newMessages } = useChatFeed(
    api,
    user,
    chore?.id,
    before,
  );
  const scrollToLatest = useCallback(() => {
    if (!before && nearBottom.current && feed.current)
      feed.current.scrollTop = feed.current.scrollHeight;
  }, [before]);
  useEffect(scrollToLatest, [anon, data?.items?.at(-1)?.id, scrollToLatest]);
  useEffect(() => {
    const read = () => {
      if (
        !chore &&
        !before &&
        !document.hidden &&
        nearBottom.current &&
        data?.items.length
      )
        markChatRead(user, data.items.at(-1).id);
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [data, chore, before, user.id, user.household_id]);
  return (
    <section
      className={"v2-panel chat-panel " + (chore ? "comment-panel" : "")}
    >
      <div className="chat-heading">
        <span className="chat-symbol">
          <MessageCircle size={22} aria-hidden="true" />
        </span>
        <div className="chat-heading-copy">
          <h2>
            {chore ? t("Comments") + " · " + chore.title : t("Household chat")}
          </h2>
          <p className="chat-subtitle" data-status={status}>
            {t(
              status === "live"
                ? "Live updates"
                : status === "revoked"
                  ? "Please log in to continue."
                  : "Connecting… Messages will sync automatically.",
            )}
          </p>
        </div>
        <Pagination
          data={data}
          latestLabel={
            newMessages && before ? "New messages · Back to latest" : "Latest"
          }
          reset={() => {
            nearBottom.current = true;
            setBefore("");
            if (!before) {
              if (feed.current)
                feed.current.scrollTop = feed.current.scrollHeight;
              reload();
            }
          }}
          next={() => setBefore(data.items[0].id)}
        />
      </div>
      <ErrorBox error={sendError || error} />
      <div
        className="chat-feed"
        ref={feed}
        role="log"
        aria-label={t(chore ? "Comments" : "Household chat")}
        aria-live="polite"
        onLoadCapture={scrollToLatest}
        onScroll={() => {
          const el = feed.current;
          nearBottom.current =
            el.scrollHeight - el.clientHeight - el.scrollTop < 80;
          if (
            !chore &&
            !before &&
            nearBottom.current &&
            !document.hidden &&
            data?.items.length
          )
            markChatRead(user, data.items.at(-1).id);
        }}
      >
        {data && !data.items.length && (
          <div className="calm-empty">
            <MessageCircle size={28} />
            <div>
              <h3>{t("Make yourself heard.")}</h3>
              <p>{t("Share a thought with your roommates.")}</p>
            </div>
          </div>
        )}
        {data?.items.map((m) => (
          <article
            className={"v2-record chat-message " + (m.mine ? "mine" : "")}
            key={m.id}
          >
            <div className="v2-actions">
              <strong>
                {m.anonymous ? t("Anonymous") : m.author_name}
                {m.mine ? " · " + t("You") : ""}
              </strong>
              <small>{when(m.created_at)}</small>
            </div>
            {m.hidden_at ? (
              <p>{t("This message was hidden by an administrator.")}</p>
            ) : (
              <MessageBody body={m.body} />
            )}
            <button
              className="text-button"
              onClick={() => setReport(report === m.id ? null : m.id)}
            >
              {t("Report")}
            </button>
            {report === m.id && (
              <Action
                api={api}
                url={"/messages/" + m.id + "/report"}
                after={() => {
                  setReport(null);
                  reload();
                }}
                label="Submit report"
              >
                <Input label="Reason" name="reason" maxLength={500} required />
              </Action>
            )}
          </article>
        ))}
      </div>
      {(!chore || chore.completed_at) && (
        <form
          className="action-form chat-composer"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setSendError("");
            try {
              await send(api, "/messages", {
                household_id: user.household_id,
                body,
                anonymous: anon,
                chore_id: chore?.id,
              });
              drafts?.current.delete(user.household_id);
              nearBottom.current = true;
              if (feed.current)
                feed.current.scrollTop = feed.current.scrollHeight;
              setBody("");
              setBefore("");
              if (!before) reload(false);
            } catch (e) {
              setSendError(
                e.status
                  ? e.message
                  : "Could not confirm delivery. Your draft is saved; retry safely.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="field">
            <span className="sr-only">{t("Message")}</span>
            <textarea
              ref={messageInput}
              aria-label={t("Message")}
              value={body}
              disabled={busy}
              onChange={(e) => setBody(e.target.value)}
              required
              rows={2}
              placeholder={t("A message for your home…")}
            />
          </label>
          <div className="composer-actions">
            <button
              type="button"
              className="text-button composer-image"
              aria-haspopup="dialog"
              aria-label={t("Insert image")}
              title={t("Insert image")}
              disabled={busy || status === "revoked"}
              onClick={() => setInsertingImage(true)}
            >
              <ImagePlus size={18} aria-hidden="true" />
              <span>{t("Insert image")}</span>
            </button>
            <div className="composer-identity">
              <label>
                <input
                  type="checkbox"
                  aria-describedby={privacyId}
                  checked={anon}
                  disabled={busy}
                  onChange={(e) => setAnon(e.target.checked)}
                />
                {t("Post anonymously")}
              </label>
              <small id={privacyId} className="composer-privacy" hidden={!anon}>
                {t("Roommates won't see your name. Admins can.")}
              </small>
            </div>
            <small>{[...body].length}/1000</small>
            <button
              className="button primary"
              disabled={
                busy ||
                status === "revoked" ||
                [...body.trim()].length > 1000 ||
                !body.trim()
              }
            >
              <Send size={17} />
              {t("Send")}
            </button>
          </div>
        </form>
      )}
      {insertingImage && (
        <InsertImageDialog
          onClose={() => setInsertingImage(false)}
          onInsert={(markup) => {
            const input = messageInput.current;
            const start = input.selectionStart;
            setBody(
              body.slice(0, start) + markup + body.slice(input.selectionEnd),
            );
            setInsertingImage(false);
            requestAnimationFrame(() => {
              input.focus();
              const caret = start + markup.length;
              input.setSelectionRange(caret, caret);
            });
          }}
        />
      )}
    </section>
  );
}
export function Schedules({ api, series, after, members }) {
  return (
    <section className="v2-panel">
      <h2>{t("Recurring chores")}</h2>
      <p>
        {t(
          "Each occurrence has its own completion and comments. Dates follow the household time zone (America/Chicago), independent of when the previous chore was completed.",
        )}
      </p>
      {series?.map((s) => (
        <article className="v2-record" key={s.id}>
          <strong>{s.title}</strong>
          <p>
            {s.every_days != null
              ? t(s.every_days === 1 ? "Every day" : "Every {0} days", [
                  s.every_days,
                ])
              : t(s.every_weeks === 1 ? "Every week" : "Every {0} weeks", [
                  s.every_weeks,
                ])}{" "}
            · {t("Next due")}: {String(s.next_due).slice(0, 10)} ·{" "}
            {t(s.active ? "Active" : "Paused")}
          </p>
          <p>
            {t(
              s.assignment_mode === "rotation"
                ? "Rotate among roommates"
                : "Fixed roommate",
            )}
            {" · "}
            {t("Next roommate")}:{" "}
            {members.find((m) => m.id === s.assignee_id)?.name ||
              t("Unassigned")}
          </p>
          <details>
            <summary>{t("Edit future schedule")}</summary>
            <Action
              api={api}
              key={`${s.assignee_id}:${s.assignment_mode}`}
              url={"/series/" + s.id}
              method="PATCH"
              after={after}
              label="Save changes"
            >
              <Input
                label="Title"
                name="title"
                defaultValue={s.title}
                maxLength={120}
                required
              />
              <Input
                label="Notes"
                name="notes"
                defaultValue={s.notes}
                maxLength={1000}
              />
              <label className="field">
                <span>{t("Assigned to")}</span>
                <select name="assignee_id" defaultValue={s.assignee_id || ""}>
                  <option value="">{t("Unassigned")}</option>
                  {members
                    .filter((m) => m.active && !m.disabled)
                    .map((m) => (
                      <option value={m.id} key={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <Input
                label="Next due"
                type="date"
                name="next_due"
                defaultValue={String(s.next_due).slice(0, 10)}
                required
              />
              <RecurrenceFields
                key={`${s.every_days}:${s.every_weeks}:${s.assignment_mode}`}
                series={s}
                members={members}
                scheduleEditor
              />
            </Action>
          </details>
          <Action
            api={api}
            url={"/series/" + s.id}
            method="PATCH"
            body={{ active: !s.active }}
            after={after}
            label={s.active ? "Pause" : "Resume"}
          />
        </article>
      ))}
    </section>
  );
}
function Decision({ api, url, after }) {
  const [reject, setReject] = useState(false);
  return (
    <div>
      <div className="v2-actions decision-actions">
        <Action
          api={api}
          url={url}
          body={{ accept: true }}
          after={after}
          label="Accept"
          primary
        />
        <button className="button secondary" onClick={() => setReject(!reject)}>
          {t("Reject")}
        </button>
      </div>
      {reject && (
        <Action
          api={api}
          url={url}
          body={{ accept: false }}
          after={after}
          label="Reject"
          danger
        >
          <Input label="Reason" name="reason" required maxLength={500} />
        </Action>
      )}
    </div>
  );
}
export function Ledger({
  api,
  user,
  onAdd,
  admin = false,
  householdId,
  initialView = "all",
  afterChange,
  latestExpense,
}) {
  const [hid, setHid] = useState(
      householdId ||
        new URLSearchParams(location.search).get("household_id") ||
        "",
    ),
    [peer, setPeer] = useState(""),
    [view, setView] = useState(initialView);
  useEffect(() => setView(initialView), [initialView]);
  const {
    data: response,
    error,
    reload,
  } = useFeed(
    api,
    admin
      ? "/admin/finance?household_id=" + householdId
      : "/ledger" +
          (hid || user.household_id
            ? "?household_id=" + encodeURIComponent(hid || user.household_id)
            : ""),
    admin ? 0 : 10000,
    latestExpense,
  );
  const selected = admin ? householdId : hid || user.household_id;
  const d =
    !selected || response?.household_id === Number(selected) ? response : null;
  async function sync() {
    await reload();
    await afterChange?.();
  }
  const name = (id) => d?.members.find((m) => m.id === id)?.name || "#" + id;
  const needsReview = (e) =>
    !e.voided_at &&
    e.shares.some((s) => s.user_id === user.id && s.status === "pending");
  const pendingCount =
    (d?.expenses.filter(needsReview).length || 0) +
    (d?.repayments.filter((p) => p.to_id === user.id && p.status === "pending")
      .length || 0);
  const showExpense = (e) =>
    (view !== "review" || needsReview(e)) &&
    (!peer ||
      e.payer_id === Number(peer) ||
      e.shares.some((s) => s.user_id === Number(peer)));
  const showPayment = (p) =>
    (view !== "review" || (p.to_id === user.id && p.status === "pending")) &&
    (!peer || p.from_id === Number(peer) || p.to_id === Number(peer));
  return (
    <section className="v2-panel ledger-panel">
      <div className="page-heading ledger-heading">
        <div>
          <div className="eyebrow">{t("SHARED, FAIRLY")}</div>
          <h2>{t("Settlements")}</h2>
          <p>{t("Clear costs. Comfortable conversations.")}</p>
        </div>
        {onAdd && d && d.household_id === user.household_id && (
          <button className="button primary" onClick={onAdd}>
            {t("Add expense")}
          </button>
        )}
      </div>
      <details className="ledger-explainer">
        <summary>{t("How balances work")}</summary>
        <p>
          {t(
            "Only accepted shares create debts. Only accepted payments reduce them. Rejected shares are never reassigned. No money moves through this app.",
          )}
        </p>
      </details>
      <ErrorBox error={error} />
      {!admin && !onAdd && d?.groups.length === 1 && (
        <p className="ledger-household">{d.groups[0].name}</p>
      )}
      {!admin && d?.groups.length > 1 && (
        <label className="field">
          <span>{t("Household")}</span>
          <select
            value={hid || d.household_id}
            onChange={(e) => {
              setHid(e.target.value);
              setPeer("");
            }}
          >
            {d.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.archived_at ? " · " + t("Archived") : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {d && (
        <>
          {!admin && (
            <>
              <div className="ledger-overview">
                <div>
                  <ArrowUpRight size={20} />
                  <span>{t("You owe")}</span>
                  <strong>
                    {cash(
                      d.transfers
                        .filter((p) => p.from_id === user.id)
                        .reduce((sum, p) => sum + p.amount, 0),
                    )}
                  </strong>
                </div>
                <div>
                  <ArrowDownLeft size={20} />
                  <span>{t("You are owed")}</span>
                  <strong>
                    {cash(
                      d.transfers
                        .filter((p) => p.to_id === user.id)
                        .reduce((sum, p) => sum + p.amount, 0),
                    )}
                  </strong>
                </div>
                <div>
                  <Receipt size={20} />
                  <span>{t("Needs your review")}</span>
                  <strong>{pendingCount}</strong>
                </div>
              </div>
              <div className="ledger-tabs" aria-label={t("Filter ledger")}>
                <button
                  className={view === "all" ? "selected" : ""}
                  aria-pressed={view === "all"}
                  onClick={() => setView("all")}
                >
                  {t("All records")}
                </button>
                <button
                  className={view === "review" ? "selected" : ""}
                  aria-pressed={view === "review"}
                  onClick={() => {
                    setView("review");
                    setPeer("");
                  }}
                >
                  {t("Needs your review")}
                  <span className="count">{pendingCount}</span>
                </button>
              </div>
            </>
          )}
          {view === "all" && (
            <>
              <h3>{t("Confirmed balances")}</h3>
              <div className="v2-actions member-balances">
                {d.balances.map((b) => (
                  <button
                    className="button secondary"
                    key={b.id}
                    onClick={() =>
                      setPeer(b.id === user.id ? "" : String(b.id))
                    }
                  >
                    <span>{name(b.id)}</span>
                    <small>{b.balance < 0 ? t("Owes") : t("Is owed")}</small>
                    <strong>{cash(Math.abs(b.balance))}</strong>
                  </button>
                ))}
              </div>
              <label className="field">
                <span>{t("View relationship with")}</span>
                <select value={peer} onChange={(e) => setPeer(e.target.value)}>
                  <option value="">{t("All members")}</option>
                  {d.members
                    .filter((m) => m.id !== user.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                        {!m.active
                          ? " · " + t("Former member")
                          : m.disabled
                            ? " · " + t("Disabled")
                            : ""}
                      </option>
                    ))}
                </select>
              </label>
              {d.transfers.filter(showPayment).map((p) => {
                const payments = d.repayments.filter(
                    (x) => x.from_id === p.from_id && x.to_id === p.to_id,
                  ),
                  reserved = payments
                    .filter((x) => x.status === "pending")
                    .reduce((n, x) => n + x.amount, 0),
                  available = Math.max(0, p.amount - reserved);
                return (
                  <article
                    className="v2-record transfer-record"
                    key={p.from_id + ":" + p.to_id}
                  >
                    <button
                      className="text-button"
                      onClick={() =>
                        setPeer(
                          String(p.from_id === user.id ? p.to_id : p.from_id),
                        )
                      }
                    >
                      {name(p.from_id)} → {name(p.to_id)}: {cash(p.amount)}
                    </button>
                    {!admin &&
                      p.from_id === user.id &&
                      available > 0 &&
                      d.members.some(
                        (m) => m.id === p.to_id && !m.deleted && !m.disabled,
                      ) && (
                        <Action
                          api={api}
                          url="/repayments"
                          key={`${d.household_id}:${available}:${payments[0]?.id}`}
                          body={{
                            from_id: user.id,
                            to_id: p.to_id,
                            household_id: d.household_id,
                          }}
                          after={sync}
                          label="Submit payment"
                        >
                          <p>
                            {t(
                              "Submit only after paying outside this app. The recipient must confirm receipt.",
                            )}
                          </p>
                          <Input
                            label="Amount (USD)"
                            name="amount"
                            type="number"
                            min="0.01"
                            step="0.01"
                            max={(available / 100).toFixed(2)}
                            defaultValue={(available / 100).toFixed(2)}
                            required
                          />
                        </Action>
                      )}
                    {reserved > 0 && (
                      <p>
                        {t("Awaiting payment confirmation")}: {cash(reserved)}
                      </p>
                    )}
                  </article>
                );
              })}
              {!d.transfers.filter(showPayment).length && (
                <p className="settled-note">
                  <CheckCheck size={18} />
                  {t("No confirmed debts.")}
                </p>
              )}
            </>
          )}
          {view === "review" && pendingCount === 0 && (
            <div className="calm-empty">
              <CheckCheck size={26} />
              <div>
                <h3>{t("All caught up.")}</h3>
                <p>{t("Nothing is waiting for your confirmation.")}</p>
              </div>
            </div>
          )}
          <h3>{t("Expense requests")}</h3>
          {d.expenses
            .filter(showExpense)
            .sort((a, b) => Number(needsReview(b)) - Number(needsReview(a)))
            .map((e) => (
              <article
                className={
                  "v2-record expense-request " +
                  (needsReview(e) ? "needs-review" : "")
                }
                key={e.id}
              >
                <div className="record-heading">
                  <span className="expense-icon">
                    <Receipt size={20} />
                  </span>
                  <div>
                    <h4>{e.title}</h4>
                    <small>
                      #{e.id} · {when(e.created_at)}
                    </small>
                  </div>
                  <strong className="record-amount">{cash(e.amount)}</strong>
                </div>
                <p className="record-meta">
                  {t("Paid by")}: {name(e.payer_id)}
                </p>
                {e.voided_at && (
                  <p>
                    {t("Voided")}: {e.void_reason}
                  </p>
                )}
                {e.shares.map((s) => (
                  <div className="ledger-share" key={s.user_id}>
                    <p>
                      {name(s.user_id)} · {cash(s.amount)} ·{" "}
                      <strong className={"status-pill status-" + s.status}>
                        {t(s.status)}
                      </strong>
                      {s.reason && " · " + s.reason}
                    </p>
                    {!admin &&
                      !e.voided_at &&
                      s.user_id === user.id &&
                      s.status === "pending" && (
                        <Decision
                          api={api}
                          url={"/expenses/" + e.id + "/decision"}
                          after={sync}
                        />
                      )}
                  </div>
                ))}
                {!admin &&
                  !e.voided_at &&
                  e.payer_id === user.id &&
                  e.shares.some((s) => s.status === "pending") && (
                    <Action
                      api={api}
                      url={"/expenses/" + e.id + "/withdraw"}
                      after={sync}
                      label="Withdraw pending shares"
                    />
                  )}
                {admin && !e.voided_at && (
                  <VoidForm api={api} type="expenses" id={e.id} after={sync} />
                )}
              </article>
            ))}
          {!d.expenses.filter(showExpense).length && (
            <p className="ledger-empty">{t("No expenses to show.")}</p>
          )}
          <h3>{t("Payment records")}</h3>
          {d.repayments.filter(showPayment).map((p) => (
            <article className="v2-record payment-record" key={p.id}>
              <div className="record-heading">
                <span className="expense-icon">
                  <ArrowUpRight size={20} />
                </span>
                <div>
                  <h4>
                    {name(p.from_id)} → {name(p.to_id)}
                  </h4>
                  <small>
                    #{p.id} · {when(p.created_at)}
                  </small>
                </div>
                <strong className="record-amount">{cash(p.amount)}</strong>
              </div>
              <p>
                <span className={"status-pill status-" + p.status}>
                  {t(p.status)}
                </span>
              </p>
              {p.reason && (
                <p>
                  {t("Reason")}: {p.reason}
                </p>
              )}
              {!admin && p.to_id === user.id && p.status === "pending" && (
                <Decision
                  api={api}
                  url={"/repayments/" + p.id + "/decision"}
                  after={sync}
                />
              )}
              {admin && p.status !== "void" && (
                <VoidForm api={api} type="repayments" id={p.id} after={sync} />
              )}
            </article>
          ))}
          {!d.repayments.filter(showPayment).length && (
            <p className="ledger-empty">{t("No payments to show.")}</p>
          )}
          <details>
            <summary>{t("Permanent financial history")}</summary>
            <p>
              {t(
                "Records cannot be deleted by members. Administrators can void records with a reason; the original history remains.",
              )}
            </p>
            {d.events.map((e) => (
              <article className="v2-record" key={e.id}>
                <span>
                  {e.actor_name} ·{" "}
                  {e.expense_id
                    ? t("Expense") + " #" + e.expense_id
                    : t("Payment") + " #" + e.repayment_id}
                </span>
                <br />
                <EventText item={e} />
              </article>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
export function VoidForm({ api, type, id, after }) {
  return (
    <details>
      <summary>{t("Void record")}</summary>
      <Action
        api={api}
        url={"/admin/finance/" + type + "/" + id + "/void"}
        after={after}
        label="Void record"
        danger
      >
        <p>
          {t(
            "Voiding recalculates balances and may create a refund owed. History is preserved.",
          )}
        </p>
        <Input label="Reason" name="reason" required maxLength={500} />
        <Input
          label="Current administrator password"
          name="current_password"
          type="password"
          required
          autoComplete="current-password"
        />
      </Action>
    </details>
  );
}
