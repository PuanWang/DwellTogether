import Modal from "./Modal.jsx";
import { useSubmission } from "./submission.js";
import RecurrenceFields from "./RecurrenceFields.jsx";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  House,
  ListChecks,
  Wallet,
  Users,
  ArrowRight,
  Plus,
  Check,
  X,
  LogOut,
  ChevronRight,
  ChevronsUpDown,
  Leaf,
  Receipt,
  CheckCheck,
  Pencil,
  Trash2,
  Bell,
  MessageCircle,
  Settings,
  LoaderCircle,
} from "lucide-react";
import "./style.css";
import {
  Standalone,
  PasswordChange,
  Notifications,
  Badges,
  Invitations,
  Chat,
  Schedules,
  Ledger,
} from "./Community.jsx";
import AdminCommunity from "./AdminCommunity.jsx";
import AdminPanel from "./AdminPanel.jsx";
import Dashboard from "./Dashboard.jsx";
import "./design.css";
import { t, locale, useLanguage, LanguageSwitch } from "./i18n.jsx";
const money = (n) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "USD",
  }).format(n / 100);
const householdDate = (timeZone) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const dateLabel = (d) =>
  new Date(d + "T12:00:00").toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
  });
const timestamp = (d) =>
  new Date(d).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
  });
const initials = (n) =>
  n
    .split(" ")
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
async function request(url, method = "GET", body, accountId, signal) {
  const r = await fetch("/api" + url, {
    method,
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Dwell-Request": "1",
      ...(accountId && { "X-Dwell-Account": String(accountId) }),
    },
    ...(body
      ? {
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) {
    const e = new Error(data.error || "Please try again.");
    e.status = r.status;
    throw e;
  }
  return data;
}
function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <House size={23} />
      </span>
      <span>
        Dwell<span className="brand-light">Together</span>
        <small>{t("SHARED HOME. SHARED CARE.")}</small>
      </span>
    </div>
  );
}
function Avatar({ name, index = 0 }) {
  return (
    <span className={"avatar color-" + (index % 5)} aria-label={name}>
      {initials(name)}
    </span>
  );
}
function Empty({ icon: Icon = Leaf, title, children, action }) {
  return (
    <div className="empty">
      <span>
        <Icon size={28} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
function Submit({ busy, children, disabled = false }) {
  return (
    <button className="button primary" disabled={busy || disabled}>
      {busy ? (
        <>
          <LoaderCircle size={17} className="spin" />
          {t("Saving\u2026")}
        </>
      ) : (
        children
      )}
    </button>
  );
}
const activeAccountKey = "dwell.activeAccount";

function AccountHost() {
  useLanguage();
  const [active, setActive] = useState(undefined);
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const revision = useRef(0);

  function select(id, home = false) {
    revision.current++;
    if (home && location.pathname !== "/") history.replaceState(null, "", "/");
    try {
      if (id) sessionStorage.setItem(activeAccountKey, String(id));
      else sessionStorage.removeItem(activeAccountKey);
    } catch {}
    setError("");
    setView(null);
    setActive(id);
  }

  async function restore(home = false) {
    const current = ++revision.current;
    setActive(undefined);
    setError("");
    setView(null);
    try {
      const { accounts } = await request("/auth/accounts");
      if (current !== revision.current) return;
      let saved;
      try {
        saved = Number(sessionStorage.getItem(activeAccountKey));
      } catch {}
      const remembered = accounts.find((a) => a.id === saved);
      select(
        remembered?.id ?? accounts[0]?.id ?? null,
        home || (saved && !remembered),
      );
    } catch (e) {
      if (current === revision.current) setError(e.message);
    }
  }
  useEffect(() => {
    restore();
  }, []);

  if (active === undefined)
    return (
      <div className="loading">
        <Brand />
        {error ? (
          <>
            <p role="alert">{t(error)}</p>
            <button className="button secondary" onClick={() => restore()}>
              {t("Try again")}
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </div>
    );
  if (!active || view === "add")
    return (
      <>
        <LanguageSwitch />
        <Auth
          adding={!!active}
          onCancel={() => setView(null)}
          onDone={(user) => select(user.id, !!active)}
        />
      </>
    );
  // Ignore session failures from a workspace that was already switched away.
  const current = revision.current;
  const onSessionEnd = () => current === revision.current && restore(true);
  const switchButton = (user) => (
    <button
      className="account-switch"
      onClick={() => setView("accounts")}
      aria-haspopup="dialog"
      aria-label={t("Switch account")}
    >
      <Avatar name={user.name} />
      <span>{t("Switch account")}</span>
      <ChevronsUpDown size={15} />
    </button>
  );
  return (
    <>
      <App
        key={active}
        accountId={active}
        switchButton={switchButton}
        onSessionEnd={onSessionEnd}
      />
      {view === "accounts" && (
        <AccountPicker
          active={active}
          onSelect={(id) => select(id, true)}
          onAdd={() => setView("add")}
          onClose={() => setView(null)}
        />
      )}
    </>
  );
}

function AccountPicker({ active, onSelect, onAdd, onClose }) {
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let open = true;
    request("/auth/accounts")
      .then((data) => {
        if (open) setAccounts(data.accounts);
      })
      .catch((e) => {
        if (open) setError(e.message);
      });
    return () => {
      open = false;
    };
  }, []);
  return (
    <Modal title={t("Switch account")} onClose={onClose}>
      <div className="modal-body account-list">
        {error && (
          <p className="form-error" role="alert">
            {t(error)}
          </p>
        )}
        {!accounts && !error && <p role="status">{t("Loading…")}</p>}
        {accounts?.map((account) => (
          <button
            key={account.id}
            className="account-row"
            aria-current={account.id === active ? "true" : undefined}
            onClick={() =>
              account.id === active ? onClose() : onSelect(account.id)
            }
          >
            <Avatar name={account.name} />
            <span>
              <strong>{account.name}</strong>
              <small>{account.email}</small>
            </span>
            {account.id === active && (
              <Check size={18} aria-label={t("Current account")} />
            )}
          </button>
        ))}
        <button className="button secondary" onClick={onAdd}>
          <Plus size={16} />
          {t("Add account")}
        </button>
      </div>
    </Modal>
  );
}

function App({ accountId, switchButton, onSessionEnd }) {
  // Each mounted workspace owns its API client, including in-flight callbacks.
  const [api] = useState(() => async (url, method, body, signal) => {
    try {
      return await request(url, method, body, accountId, signal);
    } catch (e) {
      if (e.status === 401 || (url === "/auth/me" && e.status === 403))
        onSessionEnd();
      throw e;
    }
  });
  const [user, setUser] = useState(null),
    [data, setData] = useState(null),
    [boot, setBoot] = useState(true),
    [page, setPage] = useState("overview"),
    [modal, setModal] = useState(null),
    [toast, setToast] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [ledgerView, setLedgerView] = useState("all"),
    [filter, setFilter] = useState("open");
  const timer = useRef();
  function notify(message, undo) {
    setToast({
      message,
      undo,
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), undo ? 10000 : 5000);
  }
  const refreshId = useRef(0);
  const lastHousehold = useRef(null);
  const drafts = useRef(new Map());
  async function refresh() {
    const current = ++refreshId.current;
    const { user: u } = await api("/auth/me");
    if (current !== refreshId.current) return;
    const next =
      u.household_id && !u.must_change_password
        ? await api("/household?household_id=" + u.household_id)
        : null;
    if (current !== refreshId.current) return;
    if (lastHousehold.current !== u.household_id) {
      lastHousehold.current = u.household_id;
      setModal(null);
      setToast(null);
      setPage("overview");
    }
    setUser(u);
    setData(next);
    setError("");
  }
  async function refreshAfterSave() {
    try {
      await refresh();
      return true;
    } catch {
      notify("Saved. Refresh the page to see the latest changes.");
      return false;
    }
  }
  useEffect(() => {
    refresh()
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
      })
      .finally(() => setBoot(false));
    return () => clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (!user) return;
    const reload = () => {
      if (!document.hidden) refresh().catch((e) => setError(e.message));
    };
    const refreshInterval = setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(refreshInterval);
      window.removeEventListener("focus", reload);
    };
  }, [user?.id, user?.household_id]);
  async function mutate(url, method, body, message, submit) {
    setBusy(true);
    try {
      if (submit) await submit(api, url, body);
      else await api(url, method, body);
      const refreshed = await refreshAfterSave();
      if (refreshed && message) notify(message);
      return refreshed;
    } finally {
      setBusy(false);
    }
  }
  async function toggle(c) {
    try {
      const updated = await mutate("/chores/" + c.id, "PATCH", {
        completed: !c.completed_at,
        completion_version: c.completion_version,
      });
      if (!updated) return;
      notify(
        c.completed_at
          ? "Chore moved back to to-do."
          : "One less thing to do. Chore completed!",
        async () => {
          try {
            await mutate(
              "/chores/" + c.id,
              "PATCH",
              {
                completed: !!c.completed_at,
                completion_version: c.completion_version + 1,
              },
              "Change undone.",
            );
          } catch (e) {
            notify(e.message);
          }
        },
      );
    } catch (e) {
      notify(e.message);
    }
  }
  const nav = [
    ["overview", House, t("Today")],
    ["chores", ListChecks, t("Chores")],
    ["expenses", Wallet, t("Ledger")],
    ["chat", MessageCircle, t("Chat")],
    ["household", Users, t("Our home")],
  ];
  function navigate(next, view = "all") {
    setPage(next);
    if (next === "chores") setFilter(view === "all" ? "open" : view);
    if (next === "expenses") setLedgerView(view);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  if (boot)
    return (
      <div className="loading">
        <Brand />
        <LoaderCircle className="spin" />
        <p>{t("Making room for you\u2026")}</p>
      </div>
    );
  async function logout() {
    await api("/auth/logout", "POST");
    await onSessionEnd();
  }
  const standalone = (content) => (
    <>
      <div className="account-toolbar">{switchButton(user)}</div>
      {content}
    </>
  );
  if (!user)
    return (
      <div className="loading">
        <p role="alert">{t(error)}</p>
        <button
          className="button secondary"
          onClick={() => refresh().catch((e) => setError(e.message))}
        >
          {t("Try again")}
        </button>
      </div>
    );
  if (user.must_change_password || location.pathname === "/account")
    return standalone(
      <PasswordChange api={api} forced={user.must_change_password} />,
    );
  if (location.pathname === "/settlements")
    return standalone(
      <Standalone title="Settlements">
        <Ledger api={api} user={user} />
      </Standalone>,
    );
  if (location.pathname === "/notifications")
    return standalone(
      <Standalone title="Notifications">
        <Notifications api={api} />
      </Standalone>,
    );
  if (location.pathname === "/admin/community" && user.is_admin)
    return standalone(<AdminCommunity api={api} user={user} />);
  if (window.location.pathname.replace(/\/$/, "") === "/admin") {
    if (!user.is_admin)
      return standalone(
        <div className="loading">
          <Brand />
          <h1>{t("Administrator access required")}</h1>
          <p>{t("This account does not have access to the admin panel.")}</p>
          <a className="button primary" href="/">
            {t("Back to home")}
          </a>
        </div>,
      );
    return standalone(<AdminPanel api={api} user={user} />);
  }
  if (!user.household_id)
    return standalone(
      <Onboarding api={api} user={user} onDone={refresh} onLogout={logout} />,
    );
  if (!data)
    return standalone(
      <div className="loading">
        <p role="alert">{t(error) || t("Loading your household…")}</p>
        <button
          className="button"
          onClick={() => refresh().catch((e) => setError(e.message))}
        >
          {t("Try again")}
        </button>
      </div>,
    );
  const name = (id) =>
    data.members.find((m) => m.id === id)?.name || t("Unassigned");
  const today = householdDate(data.household.timezone);
  const activeChores = data.chores.filter((c) => !c.completed_at),
    done = data.chores.length - activeChores.length;
  function ChoreRow({ chore: c }) {
    return (
      <div className={"chore-row " + (c.completed_at ? "is-done" : "")}>
        <button
          className="check-button"
          aria-label={
            (c.completed_at ? t("Reopen ") : t("Complete ")) + c.title
          }
          disabled={busy}
          onClick={() => toggle(c)}
        >
          {c.completed_at && <Check size={16} />}
        </button>
        <button
          className="row-main"
          onClick={() =>
            setModal({
              type: "chore",
              item: c,
            })
          }
        >
          <strong>{c.title}</strong>
          <span>
            {name(c.assignee_id)}
            {c.assignee_id === user.id ? t(" (you)") : ""}
            <span className="dot">·</span>
            {c.completed_at
              ? t("Completed {0} by {1}", [
                  timestamp(c.completed_at),
                  name(c.completed_by),
                ])
              : t("Due {0}", [dateLabel(c.due_date)])}
          </span>
        </button>
        <span
          className={
            "badge " +
            (c.completed_at
              ? "green"
              : c.due_date < today
                ? "red"
                : c.due_date === today
                  ? "amber"
                  : "neutral")
          }
        >
          {c.completed_at
            ? t("Done")
            : c.due_date < today
              ? t("Overdue")
              : c.due_date === today
                ? t("Today")
                : t("Upcoming")}
        </span>
        <button
          className="text-button"
          onClick={() => setModal({ type: "comments", item: c })}
        >
          {t("Comments")}
        </button>
        <button
          className="icon-button edit"
          aria-label={t("Edit ") + c.title}
          onClick={() =>
            setModal({
              type: "chore",
              item: c,
            })
          }
        >
          <Pencil size={16} />
        </button>
      </div>
    );
  }
  function ExpenseRow({ expense: e }) {
    return (
      <button
        className="expense-row"
        onClick={() =>
          setModal({
            type: "expense-detail",
            item: e,
          })
        }
      >
        <span className="expense-icon">
          <Receipt size={19} />
        </span>
        <span className="row-main">
          <strong>{e.title}</strong>
          <span>
            {name(e.payer_id)}
            {" " + t("paid \xB7") + " "}
            {timestamp(e.created_at)} · {e.shares.length}{" "}
            {e.shares.length === 1 ? t("person") : t("people")}
          </span>
        </span>
        <span className="amount">
          {money(e.amount)}
          <small>
            {e.split_mode === "equal" ? t("Split equally") : t("Custom split")}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
    );
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <button
          className="house-switch"
          onClick={() => {
            navigate("household");
          }}
        >
          <span className="house-icon">
            <House size={19} />
          </span>
          <span>
            <strong>{data.household.name}</strong>
            <small>
              {data.members.filter((m) => m.active).length}{" "}
              {data.members.filter((m) => m.active).length === 1
                ? t("roommate")
                : t("roommates")}
              {" " + t("\xB7 Your household")}
            </small>
          </span>
          <ChevronRight size={16} />
        </button>
        <div className="nav-label">{t("YOUR SPACE")}</div>
        <nav aria-label={t("Main navigation")}>
          {nav.map(([key, Icon, label]) => (
            <button
              key={key}
              aria-current={page === key ? "page" : undefined}
              className={page === key ? "active" : ""}
              onClick={() => {
                navigate(key);
              }}
            >
              <Icon size={20} />
              {label}
              {key === "chat" && <Badges api={api} user={user} chat />}
              {key === "chores" && activeChores.length > 0 && (
                <span className="nav-count">{activeChores.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <a href="/account">{t("Account")}</a>
          <a href="/settlements">{t("Financial history")}</a>
          {user.is_admin && (
            <a className="button secondary admin-entry" href="/admin">
              {t("Admin panel")}
            </a>
          )}
          <LanguageSwitch />
          <div className="profile">
            <Avatar name={user.name} />
            <span>
              <strong>{user.name}</strong>
              <small>{t("Roommate")}</small>
            </span>
            <button
              className="icon-button"
              aria-label={t("Log out")}
              onClick={async () => {
                try {
                  await logout();
                } catch (e) {
                  notify(e.message);
                }
              }}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className={"workspace " + (page === "chat" ? "chat-workspace" : "")}>
        <header className="topbar">
          <div className="topbar-location">
            <span className="house-icon">
              <House size={18} />
            </span>
            <span>
              <strong>{data.household.name}</strong>
              <small>{t("A little more living, together.")}</small>
            </span>
          </div>
          <div className="topbar-tools">
            <button
              className={
                "icon-button notification-button " +
                (page === "notifications" ? "active" : "")
              }
              aria-label={t("Notifications")}
              onClick={() => navigate("notifications")}
            >
              <Bell size={21} />
              <Badges api={api} user={user} />
            </button>
            {switchButton(user)}
          </div>
        </header>
        <main id="main-content">
          {page === "overview" && (
            <Dashboard
              data={data}
              user={user}
              ChoreRow={ChoreRow}
              ExpenseRow={ExpenseRow}
              navigate={navigate}
              onAdd={(type) => setModal({ type })}
            />
          )}
          {page === "chores" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">{t("A LITTLE CARE, SHARED")}</div>
                  <h1>{t("Chores")}</h1>
                  <p>{t("A clear plan for a home that feels good.")}</p>
                </div>
                <button
                  className="button primary"
                  aria-label={t("Add a chore")}
                  onClick={() =>
                    setModal({
                      type: "chore",
                    })
                  }
                >
                  <Plus size={17} />
                  {t("Add a chore")}
                </button>
              </div>
              <div className="summary-strip">
                <span>
                  <strong>{activeChores.length}</strong>
                  {" " + t("open chores")}
                </span>
                <span>
                  <strong>
                    {
                      data.chores.filter(
                        (c) => !c.completed_at && c.due_date < today,
                      ).length
                    }
                  </strong>{" "}
                  {t("overdue")}
                </span>
                <span>
                  <strong>{done}</strong>
                  {" " + t("completed together")}
                </span>
              </div>
              <section className="panel">
                <div className="tabs" aria-label={t("Filter chores")}>
                  {[
                    ["open", t("To do")],
                    ["mine", t("Assigned to me")],
                    ["done", t("Completed")],
                    ["all", t("All chores")],
                  ].map(([k, l]) => (
                    <button
                      key={k}
                      className={filter === k ? "selected" : ""}
                      onClick={() => setFilter(k)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {(() => {
                  const list = data.chores.filter(
                    (c) =>
                      filter === "all" ||
                      (filter === "done" && c.completed_at) ||
                      (filter === "open" && !c.completed_at) ||
                      (filter === "mine" &&
                        c.assignee_id === user.id &&
                        !c.completed_at),
                  );
                  return list.length ? (
                    list.map((c) => <ChoreRow key={c.id} chore={c} />)
                  ) : (
                    <Empty
                      icon={ListChecks}
                      title={
                        filter === "done"
                          ? t("Small wins will live here")
                          : t("Nothing on this list")
                      }
                    >
                      {t(
                        "Assign a chore with a due date so everyone knows the plan.",
                      )}
                    </Empty>
                  );
                })()}
              </section>
            </>
          )}
          {page === "expenses" && (
            <Ledger
              api={api}
              user={user}
              onAdd={() => setModal({ type: "expense" })}
              initialView={ledgerView}
              afterChange={refreshAfterSave}
              latestExpense={data.expenses[0]?.id}
            />
          )}
          {page === "chat" && (
            <Chat
              key={`${user.id}:${user.household_id}`}
              drafts={drafts}
              api={api}
              user={user}
            />
          )}
          {page === "notifications" && <Notifications api={api} />}
          {page === "chores" && (
            <Schedules
              api={api}
              series={data.series}
              members={data.members}
              after={refresh}
            />
          )}
          {page === "household" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">{t("YOUR PEOPLE, YOUR PLACE")}</div>
                  <h1>{data.household.name}</h1>
                  <p>{t("Everyone has a part in making this place home.")}</p>
                </div>
              </div>
              <div className="household-grid">
                <section className="panel members-panel">
                  <h2>
                    {t("The roommates")}{" "}
                    <span className="count">
                      {data.members.filter((m) => m.active).length}
                    </span>
                  </h2>
                  {data.members
                    .filter((m) => m.active)
                    .map((m, i) => (
                      <div className="member-row" key={m.id}>
                        <Avatar name={m.name} index={i} />
                        <span>
                          <strong>
                            {m.name}
                            {m.id === user.id ? t(" (you)") : ""}
                          </strong>
                          <small>
                            {
                              data.chores.filter(
                                (c) =>
                                  c.assignee_id === m.id && !c.completed_at,
                              ).length
                            }{" "}
                            {t("open chores")}
                          </small>
                        </span>
                        <span
                          className={
                            m.disabled ? "badge neutral" : "badge green"
                          }
                        >
                          {t(m.disabled ? "Disabled" : "Roommate")}
                        </span>
                      </div>
                    ))}
                </section>
                <Invitations api={api} user={user} after={refresh} />
              </div>
              <section className="panel household-preferences">
                <div className="panel-heading">
                  <div>
                    <h2>{t("Your space, your settings")}</h2>
                    <p>{user.name}</p>
                  </div>
                  <Settings size={20} />
                </div>
                <div className="settings-links">
                  <a href="/account">
                    <Settings size={18} />
                    {t("Account")}
                    <ChevronRight size={16} />
                  </a>
                  <a href="/settlements">
                    <Wallet size={18} />
                    {t("Financial history")}
                    <ChevronRight size={16} />
                  </a>
                  {user.is_admin && (
                    <a href="/admin">
                      <Users size={18} />
                      {t("Admin panel")}
                      <ChevronRight size={16} />
                    </a>
                  )}
                </div>
                <div className="mobile-preferences">
                  <LanguageSwitch />
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await logout();
                      } catch (e) {
                        notify(e.message);
                      }
                    }}
                  >
                    <LogOut size={18} />
                    {t("Log out")}
                  </button>
                </div>
              </section>
            </>
          )}
        </main>
        <footer className="app-footer">
          <span>DwellTogether</span>
          <span>{t("Made for the place you share.")}</span>
          <span>{t("USD \xB7 No money moves through this app")}</span>
        </footer>
      </div>
      <nav className="bottom-nav" aria-label={t("Main navigation")}>
        {nav.map(([key, Icon, label]) => (
          <button
            key={key}
            className={page === key ? "active" : ""}
            aria-current={page === key ? "page" : undefined}
            onClick={() => navigate(key)}
          >
            <span>
              <Icon size={22} />
              {key === "chat" && <Badges api={api} user={user} chat />}
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {modal && (
        <Modal
          title={
            modal.type === "comments"
              ? t("Comments")
              : modal.type === "chore"
                ? modal.item
                  ? t("Edit chore")
                  : t("A little care for your home")
                : modal.type === "expense"
                  ? t("Record a shared expense")
                  : modal.type === "repayment"
                    ? t("Record a repayment")
                    : modal.type === "delete"
                      ? t("Delete this record?")
                      : t("Expense details")
          }
          onClose={() => !busy && setModal(null)}
        >
          <ModalContent
            key={modal.type}
            api={api}
            modal={modal}
            data={data}
            user={user}
            busy={busy}
            mutate={mutate}
            close={() => setModal(null)}
            setModal={setModal}
          />
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          <span>{t(toast.message)}</span>
          {toast.undo && (
            <button
              onClick={() => {
                toast.undo();
                setToast(null);
              }}
            >
              {t("Undo")}
            </button>
          )}
          <button
            aria-label={t("Dismiss notification")}
            onClick={() => setToast(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
function HomeArt() {
  return (
    <div className="home-art" aria-hidden="true">
      <div className="art-orbit" />
      <div className="art-spark one">✧</div>
      <div className="art-spark two">✧</div>
      <div className="art-picture">
        <Leaf size={33} />
      </div>
      <div className="art-lamp">
        <i />
        <b />
      </div>
      <div className="art-plant">
        <i />
        <i />
        <i />
        <b />
      </div>
      <div className="art-sofa">
        <div className="cushion a" />
        <div className="cushion b" />
        <div className="sofa-seat" />
        <i />
        <b />
      </div>
      <div className="art-rug" />
      <div className="art-note">
        <Check size={14} />
        {" " + t("Better, together.")}
      </div>
    </div>
  );
}
function Auth({ onDone, adding, onCancel }) {
  const [policy, setPolicy] = useState(null);
  const [register, setRegister] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request("/auth/registration")
      .then((p) => {
        if (active) setPolicy(p);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [register]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const { user } = await request(
        "/auth/" + (register ? "register" : "login"),
        "POST",
        {
          ...f,
          addAccount: true,
        },
      );
      onDone(user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <section className="auth-story">
        <Brand />
        <div className="auth-story-main">
          <div className="eyebrow">{t("LESS COORDINATING. MORE LIVING.")}</div>
          <h1>
            {t("A shared home.")}
            <br />
            {t("A lighter everyday.")}
          </h1>
          <p>
            {t(
              "Chores, shared purchases, and the people you call roommates. All on the same page.",
            )}
          </p>
          <HomeArt />
        </div>
        <span className="auth-tag">
          <Leaf size={17} />
          {" " + t("A little care goes a long way.")}
        </span>
      </section>
      <section className="auth-form-wrap">
        <div className="auth-mobile-brand">
          <Brand />
        </div>
        <div className="auth-form">
          <span className="eyebrow">{t("WELCOME TO DWELLTOGETHER")}</span>
          <h2>
            {adding
              ? t("Add account")
              : register
                ? t("Make yourself at home.")
                : t("Good to have you home.")}
          </h2>
          <p>
            {register
              ? t(
                  "Create your account. Find your people. Share the little things.",
                )
              : t("Log in to see what\u2019s happening in your household.")}
          </p>
          <div className="auth-tabs">
            <button
              className={!register ? "selected" : ""}
              onClick={() => {
                setRegister(false);
                setError("");
              }}
            >
              {t("Log in")}
            </button>
            <button
              className={register ? "selected" : ""}
              onClick={() => {
                setRegister(true);
                setError("");
              }}
            >
              {t("Sign up")}
            </button>
          </div>
          {register && policy && (
            <div className="info-box" role="status">
              {!policy.registration_enabled
                ? t("New account registration is currently paused.")
                : policy.allowed_email_domains.length
                  ? t("Registration is limited to these email domains: {0}", [
                      policy.allowed_email_domains.join(", "),
                    ])
                  : t("Registration is open to all email domains.")}
            </div>
          )}
          <form onSubmit={submit}>
            {register && (
              <Field label={t("Your name")}>
                <input
                  name="name"
                  autoComplete="name"
                  maxLength={60}
                  placeholder={t("Alex Chen")}
                  required
                />
              </Field>
            )}
            <Field label={t("Email address")}>
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="you@example.com"
                required
              />
            </Field>
            <Field
              label={t("Password")}
              hint={
                register
                  ? t("At least 10 characters.")
                  : t("Use the password you created for this account.")
              }
            >
              <input
                name="password"
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 10 : undefined}
                maxLength={72}
                required
                placeholder={
                  register ? t("Create a password") : t("Your password")
                }
              />
            </Field>
            {error && (
              <p className="form-error" role="alert">
                {t(error)}
              </p>
            )}
            <Submit
              busy={busy}
              disabled={register && policy?.registration_enabled === false}
            >
              {register ? t("Create account") : t("Log in")}
              <ArrowRight size={18} />
            </Submit>
          </form>
          {adding && (
            <button className="text-button" disabled={busy} onClick={onCancel}>
              {t("Cancel")}
            </button>
          )}
          <p className="auth-footnote">
            <House size={16} />
            {t("Built for roommates. Made for real life.")}
          </p>
        </div>
      </section>
    </div>
  );
}
function Onboarding({ api, user, onDone, onLogout }) {
  const [mode, setMode] = useState("create"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        mode === "create" ? "/households" : "/households/join",
        "POST",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      await onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <LanguageSwitch />
      <div className="onboarding">
        <div className="community-links">
          <a href="/settlements">{t("Settlements")}</a>
          <a href="/notifications">{t("Notifications")}</a>
          <a href="/account">{t("Account")}</a>
        </div>
        {user.is_admin && (
          <a className="button secondary admin-entry" href="/admin">
            {t("Admin panel")}
          </a>
        )}
        <Brand />
        <section className="panel">
          <span className="stat-icon sage">
            <House size={26} />
          </span>
          <h1>{t("Find your shared space.")}</h1>
          <p>
            {t("Hi") + " "}
            {user.name.split(" ")[0]}
            {t(", start a household or join your roommates.")}
          </p>
          <div className="auth-tabs">
            <button
              className={mode === "create" ? "selected" : ""}
              onClick={() => {
                setMode("create");
                setError("");
              }}
            >
              {t("Create a household")}
            </button>
            <button
              className={mode === "join" ? "selected" : ""}
              onClick={() => {
                setMode("join");
                setError("");
              }}
            >
              {t("Join a household")}
            </button>
          </div>
          <form onSubmit={submit} key={mode}>
            {mode === "create" ? (
              <Field
                label={t("Household name")}
                hint={t(
                  "Something everyone recognizes. You\u2019ll get a code to invite roommates.",
                )}
              >
                <input
                  name="name"
                  required
                  maxLength={60}
                  placeholder={t("e.g. SSR \xB7 Apartment 402")}
                />
              </Field>
            ) : (
              <Field
                label={t("Invitation code")}
                hint={t("Ask a roommate for the code on their Household page.")}
              >
                <input
                  name="code"
                  required
                  maxLength={30}
                  placeholder={t("Enter your invitation code")}
                  autoCapitalize="characters"
                />
              </Field>
            )}
            {error && (
              <p className="form-error" role="alert">
                {t(error)}
              </p>
            )}
            <Submit busy={busy}>
              {mode === "create" ? t("Create our home") : t("Join our home")}
              <ArrowRight size={17} />
            </Submit>
          </form>
          <p className="footnote">
            {t("One household per account keeps things simple.")}
          </p>
        </section>
        <button
          className="text-button"
          onClick={() => onLogout().catch((e) => setError(e.message))}
        >
          <LogOut size={16} />
          {t("Log out")}
        </button>
      </div>
    </>
  );
}
function ModalContent({
  api,
  modal,
  data,
  user,
  busy,
  mutate,
  close,
  setModal,
}) {
  const [error, setError] = useState("");
  const name = (id) =>
    data.members.find((m) => m.id === id)?.name || t("Unassigned");
  const submitExpense = useSubmission();
  async function save(url, method, body, message) {
    setError("");
    try {
      await mutate(
        url,
        method,
        body,
        message,
        url === "/expenses" ? submitExpense : null,
      );
      close();
    } catch (e) {
      setError(e.message);
    }
  }
  const err = error && (
    <p className="form-error" role="alert">
      {t(error)}
    </p>
  );
  if (modal.type === "comments")
    return (
      <Chat
        key={`${user.id}:${user.household_id}:${modal.item.id}`}
        api={api}
        user={user}
        chore={modal.item}
      />
    );
  if (modal.type === "delete")
    return (
      <div className="modal-body">
        <p>
          {t(
            "This hides the chore from the list. Its history and comments are preserved.",
          )}
          {modal.resource !== "chores"
            ? t(" and recalculate household balances")
            : ""}
          {t("")}
        </p>
        {err}
        <div className="form-actions">
          <button className="button secondary" onClick={close}>
            {t("Keep record")}
          </button>
          <button
            className="button danger"
            disabled={busy}
            onClick={() =>
              save(
                "/" + modal.resource + "/" + modal.item.id,
                "DELETE",
                null,
                "Record deleted.",
              )
            }
          >
            {t("Delete record")}
          </button>
          {modal.item.series_id && (
            <button
              className="button danger"
              disabled={busy}
              onClick={() =>
                save(
                  "/chores/" + modal.item.id + "?scope=future",
                  "DELETE",
                  null,
                  "Record deleted.",
                )
              }
            >
              {t("Remove and stop future occurrences")}
            </button>
          )}
        </div>
      </div>
    );
  if (modal.type === "expense-detail") {
    const e = modal.item;
    return (
      <div className="modal-body">
        <div className="detail-total">
          <span className="expense-icon">
            <Receipt />
          </span>
          <h3>{e.title}</h3>
          <strong>{money(e.amount)}</strong>
          <p>
            {name(e.payer_id)}
            {" " + t("paid \xB7") + " "}
            {timestamp(e.created_at)}
          </p>
        </div>
        <h3>
          {e.split_mode === "equal" ? t("Split equally") : t("Custom split")}
        </h3>
        {e.shares.map((s) => (
          <div className="preview-row" key={s.user_id}>
            <span>
              {name(s.user_id)}
              {s.user_id === user.id ? t(" (you)") : ""}
            </span>
            <strong>
              {money(s.amount)} · {t(s.status)}
            </strong>
          </div>
        ))}
        <p className="footnote">
          {t("Recorded by") + " "}
          {name(e.created_by)}.{" "}
          {e.split_mode === "equal"
            ? t("Any extra cents go to the first selected members.")
            : ""}
        </p>
        <div className="form-actions">
          <a className="button secondary" href="/settlements">
            {t("View financial history")}
          </a>
          <button className="button secondary" onClick={close}>
            {t("Close")}
          </button>
        </div>
      </div>
    );
  }
  if (modal.type === "chore") {
    const c = modal.item;
    return (
      <form
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            "/chores" + (c ? "/" + c.id : ""),
            c ? "PATCH" : "POST",
            {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              household_id: data.household.id,
            },
            c ? "Chore updated." : "Chore added. A clearer plan for everyone.",
          );
        }}
      >
        <p>
          {t(
            "Give it a name, a person, and a day. Everyone stays in the loop.",
          )}
        </p>
        <Field label={t("What needs doing?")}>
          <input
            name="title"
            required
            maxLength={120}
            defaultValue={c?.title}
            placeholder={t("e.g. Take out the recycling")}
            autoFocus
          />
        </Field>
        <div className="field-pair">
          <Field label={t("Assigned to")}>
            <select
              name="assignee_id"
              defaultValue={c ? (c.assignee_id ?? "") : user.id}
            >
              <option value="">{t("Unassigned")}</option>
              {data.members
                .filter((m) => m.active && !m.disabled)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.id === user.id ? t(" (you)") : ""}
                  </option>
                ))}
            </select>
          </Field>
          <Field label={t("Due date")}>
            <input
              name="due_date"
              type="date"
              required
              min="2000-01-01"
              max="2100-12-31"
              defaultValue={
                c?.due_date || householdDate(data.household.timezone)
              }
            />
          </Field>
        </div>
        {(!c || c.series_id) && (
          <RecurrenceFields
            series={data.series.find((s) => s.id === c?.series_id)}
            allowOnce={!c}
            members={data.members}
          />
        )}
        {c?.series_id && (
          <Field label={t("Apply changes to")}>
            <select name="scope">
              <option value="this">{t("This occurrence only")}</option>
              <option value="future">{t("This and future occurrences")}</option>
            </select>
          </Field>
        )}
        <Field label={t("Notes (optional)")}>
          <textarea
            name="notes"
            maxLength={1000}
            rows={3}
            defaultValue={c?.notes}
            placeholder={t("Anything your roommate should know?")}
          />
        </Field>
        {err}
        <div className="form-actions">
          {c && (
            <button
              type="button"
              className="icon-button delete-icon"
              aria-label={t("Delete chore")}
              onClick={() =>
                setModal({
                  type: "delete",
                  resource: "chores",
                  item: c,
                })
              }
            >
              <Trash2 size={18} />
            </button>
          )}
          <button type="button" className="button secondary" onClick={close}>
            {t("Cancel")}
          </button>
          <Submit busy={busy}>{c ? t("Save changes") : t("Add chore")}</Submit>
        </div>
      </form>
    );
  }
  if (modal.type === "expense")
    return (
      <ExpenseForm
        data={data}
        user={user}
        busy={busy}
        save={save}
        error={err}
        close={close}
      />
    );
  return null;
}
function ExpenseForm({ data: allData, user, busy, save, error, close }) {
  const data = {
    ...allData,
    members: allData.members.filter((m) => m.active && !m.disabled),
  };
  const [total, setTotal] = useState(""),
    [mode, setMode] = useState("equal"),
    [selected, setSelected] = useState(data.members.map((m) => m.id)),
    [custom, setCustom] = useState({});
  const toCents = (v) =>
    /^\d+(\.\d{0,2})?$/.test(String(v)) ? Math.round(Number(v) * 100) : 0;
  const totalCents = toCents(total);
  const participantsAvailable = selected.every((id) =>
    data.members.some((m) => m.id === id),
  );
  const shares = selected.map((id, i) => ({
    user_id: id,
    amount:
      mode === "equal"
        ? Math.floor(totalCents / (selected.length || 1)) +
          (i < totalCents % selected.length ? 1 : 0)
        : toCents(custom[id] || "0"),
  }));
  const allocated = shares.reduce((s, x) => s + x.amount, 0);
  const valid =
    participantsAvailable &&
    totalCents > 0 &&
    selected.length > 0 &&
    allocated === totalCents;
  return (
    <form
      className="modal-body"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        save(
          "/expenses",
          "POST",
          {
            household_id: data.household.id,
            title: f.title,
            amount: total,
            payer_id: f.payer_id,
            split_mode: mode,
            shares: shares.map((s) => ({
              ...s,
              amount: (s.amount / 100).toFixed(2),
            })),
          },
          "Expense recorded. Everyone\u2019s share is clear.",
        );
      }}
    >
      <p>
        {t("Household")} · {data.household.name}
      </p>
      {!participantsAvailable && (
        <p role="alert" className="form-error">
          {t("The member list changed. Reopen this form to review the split.")}
        </p>
      )}
      <Field label={t("What was it for?")}>
        <input
          name="title"
          required
          maxLength={120}
          placeholder={t("e.g. Hand soap & trash bags")}
          autoFocus
        />
      </Field>
      <div className="field-pair">
        <Field label={t("Total amount (USD)")}>
          <input
            type="number"
            min="0.01"
            max="9999999.99"
            step="0.01"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            required
            placeholder="0.00"
          />
        </Field>
        <Field label={t("Paid by")}>
          <select name="payer_id" value={user.id} readOnly>
            <option value={user.id}>{user.name}</option>
          </select>
        </Field>
      </div>
      <fieldset>
        <legend>{t("How should we split it?")}</legend>
        <div className="auth-tabs">
          <button
            type="button"
            className={mode === "equal" ? "selected" : ""}
            onClick={() => setMode("equal")}
          >
            {t("Split equally")}
          </button>
          <button
            type="button"
            className={mode === "custom" ? "selected" : ""}
            onClick={() => setMode("custom")}
          >
            {t("Custom amounts")}
          </button>
        </div>
        {data.members
          .filter((m) => m.active)
          .map((m, i) => (
            <div className="participant" key={m.id}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(m.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? data.members
                            .map((x) => x.id)
                            .filter(
                              (id) => id === m.id || selected.includes(id),
                            )
                        : selected.filter((id) => id !== m.id),
                    )
                  }
                />
                <Avatar name={m.name} index={i} />
                <span>
                  {m.name}
                  {m.id === user.id ? t(" (you)") : ""}
                </span>
              </label>
              {selected.includes(m.id) &&
                (mode === "custom" ? (
                  <input
                    className="share-input"
                    aria-label={t("{0}'s share in USD", [m.name])}
                    type="number"
                    min="0"
                    max="9999999.99"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={custom[m.id] || ""}
                    onChange={(e) =>
                      setCustom({
                        ...custom,
                        [m.id]: e.target.value,
                      })
                    }
                  />
                ) : (
                  <strong>
                    {money(shares.find((s) => s.user_id === m.id)?.amount || 0)}
                  </strong>
                ))}
            </div>
          ))}
      </fieldset>
      <div
        className={
          "split-preview " + (!valid && totalCents > 0 ? "needs-attention" : "")
        }
      >
        <div>
          <CheckCheck size={19} />
          <strong>{t("Review before saving")}</strong>
        </div>
        <p>
          {selected.length === 0
            ? t("Select at least one participant.")
            : mode === "custom" && allocated !== totalCents
              ? `${money(totalCents - allocated)} ${allocated > totalCents ? t("over the total \u2014 reduce individual shares.") : t("left to allocate.")}`
              : t("{0} shared by {1} {2}.", [
                  money(totalCents),
                  selected.length,
                  selected.length === 1 ? t("person") : t("people"),
                ])}
        </p>
        {mode === "equal" && (
          <small>
            {t(
              "Any extra cents go to the first selected members. Each share is shown above.",
            )}
          </small>
        )}
      </div>
      {error}
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={close}>
          {t("Cancel")}
        </button>
        <button className="button primary" disabled={busy || !valid}>
          {busy ? t("Saving\u2026") : t("Save expense")}
        </button>
      </div>
    </form>
  );
}
createRoot(document.getElementById("root")).render(<AccountHost />);
