import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  House,
  LayoutDashboard,
  ListChecks,
  Wallet,
  Users,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Check,
  X,
  LogOut,
  Copy,
  ChevronRight,
  Leaf,
  Receipt,
  Clock,
  CheckCheck,
  Pencil,
  Trash2,
  Menu,
  RotateCcw,
  Heart,
  LoaderCircle,
} from "lucide-react";
import "./style.css";
import AdminPanel from "./AdminPanel.jsx";
import { t, locale, useLanguage, LanguageSwitch } from "./i18n.jsx";
const money = (n) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "USD",
  }).format(n / 100);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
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
async function api(url, method = "GET", body) {
  const r = await fetch("/api" + url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Dwell-Request": "1",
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
function App() {
  useLanguage();
  const [user, setUser] = useState(null),
    [data, setData] = useState(null),
    [boot, setBoot] = useState(true),
    [page, setPage] = useState("overview"),
    [modal, setModal] = useState(null),
    [toast, setToast] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mobile, setMobile] = useState(false),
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
  async function refresh() {
    const { user: u } = await api("/auth/me");
    setUser(u);
    if (u.household_id) setData(await api("/household"));
    else setData(null);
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
      if (!document.hidden)
        refresh().catch((e) => {
          if (e.status === 401 || e.status === 403) {
            setUser(null);
            setData(null);
            setError(e.message);
          }
        });
    };
    const refreshInterval = setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    return () => {
      clearInterval(refreshInterval);
      window.removeEventListener("focus", reload);
    };
  }, [user?.id, user?.household_id]);
  async function mutate(url, method, body, message) {
    setBusy(true);
    try {
      await api(url, method, body);
      await refresh();
      if (message) notify(message);
      return true;
    } catch (e) {
      if (e.status === 401) {
        setUser(null);
        setData(null);
      }
      throw e;
    } finally {
      setBusy(false);
    }
  }
  async function toggle(c) {
    try {
      await mutate("/chores/" + c.id, "PATCH", {
        completed: !c.completed_at,
      });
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
    ["overview", LayoutDashboard, t("Overview")],
    ["chores", ListChecks, t("Chores")],
    ["expenses", Wallet, t("Expenses")],
    ["household", Users, t("Household")],
  ];
  if (boot)
    return (
      <div className="loading">
        <Brand />
        <LoaderCircle className="spin" />
        <p>{t("Making room for you\u2026")}</p>
      </div>
    );
  if (!user) return <Auth onDone={refresh} initialError={error} />;
  if (window.location.pathname.replace(/\/$/, "") === "/admin") {
    if (!user.is_admin)
      return (
        <div className="loading">
          <Brand />
          <h1>{t("Administrator access required")}</h1>
          <p>{t("This account does not have access to the admin panel.")}</p>
          <a className="button primary" href="/">
            {t("Back to home")}
          </a>
        </div>
      );
    return <AdminPanel api={api} user={user} />;
  }
  if (!user.household_id)
    return (
      <Onboarding
        user={user}
        onDone={refresh}
        onLogout={async () => {
          await api("/auth/logout", "POST");
          setUser(null);
        }}
      />
    );
  if (!data)
    return (
      <div className="loading">
        <p role="alert">{t(error) || t("Loading your household\u2026")}</p>
        <button
          className="button"
          onClick={() => refresh().catch((e) => setError(e.message))}
        >
          {t("Try again")}
        </button>
      </div>
    );
  const name = (id) =>
    data.members.find((m) => m.id === id)?.name || t("Member");
  const mine = data.chores.filter(
      (c) => c.assignee_id === user.id && !c.completed_at,
    ),
    overdue = mine.filter((c) => c.due_date < today());
  const balance = data.balances.find((b) => b.id === user.id)?.balance || 0;
  const totalExpenses = data.expenses.reduce((n, e) => n + e.amount, 0);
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
              : c.due_date < today()
                ? "red"
                : c.due_date === today()
                  ? "amber"
                  : "neutral")
          }
        >
          {c.completed_at
            ? t("Done")
            : c.due_date < today()
              ? t("Overdue")
              : c.due_date === today()
                ? t("Today")
                : t("Upcoming")}
        </span>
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
      <aside className={"sidebar " + (mobile ? "visible" : "")}>
        <Brand />
        <button
          className="house-switch"
          onClick={() => {
            setPage("household");
            setMobile(false);
          }}
        >
          <span className="house-icon">
            <House size={19} />
          </span>
          <span>
            <strong>{data.household.name}</strong>
            <small>
              {data.members.length}{" "}
              {data.members.length === 1 ? t("roommate") : t("roommates")}
              {" " + t("\xB7 Your household")}
            </small>
          </span>
          <ChevronRight size={16} />
        </button>
        <div className="nav-label">{t("YOUR SPACE")}</div>
        <nav>
          {nav.map(([key, Icon, label]) => (
            <button
              key={key}
              aria-current={page === key ? "page" : undefined}
              className={page === key ? "active" : ""}
              onClick={() => {
                setPage(key);
                setMobile(false);
              }}
            >
              <Icon size={20} />
              {label}
              {key === "chores" && activeChores.length > 0 && (
                <span className="nav-count">{activeChores.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {user.is_admin && (
            <a className="button secondary admin-entry" href="/admin">
              {t("Admin panel")}
            </a>
          )}
          <div className="sidebar-note">
            <Leaf size={22} />
            <p>
              {t("A happy home is")}
              <br />
              {t("a team effort.")}
            </p>
            <small>
              {t("A little less coordinating.")}
              <br />
              {t("A little more living.")}
            </small>
          </div>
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
                  await api("/auth/logout", "POST");
                  setUser(null);
                  setData(null);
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
      {mobile && (
        <button
          className="scrim"
          aria-label={t("Close menu")}
          onClick={() => setMobile(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label={t("Open menu")}
            onClick={() => setMobile(!mobile)}
          >
            <Menu />
          </button>
          <span>
            {data.household.name}
            <ChevronRight size={14} />
            <strong>{nav.find((n) => n[0] === page)[2]}</strong>
          </span>
          <span className="topbar-right">
            <span className="live-dot" />
            {" " + t("All under one roof")} <Avatar name={user.name} />
          </span>
        </header>
        <main id="main-content">
          {page === "overview" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">{t("YOUR HOME, IN HARMONY")}</div>
                  <h1>
                    {t("Hey,") + " "}
                    {user.name.split(" ")[0]} <span className="wave">☀</span>
                  </h1>
                  <p>
                    {t(
                      "Make a little room for a good day. Here\u2019s what\u2019s happening at home.",
                    )}
                  </p>
                </div>
                <div className="date-chip">
                  <Clock size={16} />
                  {new Date().toLocaleDateString(locale(), {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </div>
              </div>
              <section className="hero">
                <div>
                  <span className="hero-kicker">
                    <Leaf size={16} />
                    {" " + t("A LITTLE LESS COORDINATING")}
                  </span>
                  <h2>
                    {t("Shared space.")}
                    <br />
                    {t("Lighter days.")}
                  </h2>
                  <p>
                    {t("Keep the chores clear and the costs fair.")}
                    <br />
                    {t("The rest is just living together.")}
                  </p>
                  <div className="actions">
                    <button
                      className="button light"
                      onClick={() =>
                        setModal({
                          type: "chore",
                        })
                      }
                    >
                      <Plus size={17} />
                      {t("Add a chore")}
                    </button>
                    <button
                      className="button hero-outline"
                      onClick={() =>
                        setModal({
                          type: "expense",
                        })
                      }
                    >
                      <Plus size={17} />
                      {t("Record expense")}
                    </button>
                  </div>
                </div>
                <HomeArt />
              </section>
              <section className="stats">
                <button
                  className="stat-card"
                  onClick={() => {
                    setPage("chores");
                    setFilter("mine");
                  }}
                >
                  <span className="stat-top">
                    {t("My to-dos")}{" "}
                    <span className="stat-icon sage">
                      <ListChecks size={19} />
                    </span>
                  </span>
                  <strong>
                    {mine.length}
                    <small>
                      {" "}
                      {mine.length === 1 ? t("chore") : t("chores")}
                    </small>
                  </strong>
                  <span className={overdue.length ? "warning" : "muted"}>
                    {overdue.length
                      ? t("{0} overdue \xB7 Let\u2019s catch up", [
                          overdue.length,
                        ])
                      : t("A little care goes a long way")}
                  </span>
                  <ArrowUpRight className="stat-arrow" size={17} />
                </button>
                <button
                  className="stat-card"
                  onClick={() => setPage("expenses")}
                >
                  <span className="stat-top">
                    {t("My balance")}{" "}
                    <span className="stat-icon sand">
                      <Wallet size={19} />
                    </span>
                  </span>
                  <strong>{money(Math.abs(balance))}</strong>
                  <span className={balance < 0 ? "warning" : "muted"}>
                    {balance < 0
                      ? t("You owe your household")
                      : balance > 0
                        ? t("Your household owes you")
                        : t("All settled up. Looking good!")}
                  </span>
                  <ArrowUpRight className="stat-arrow" size={17} />
                </button>
                <button
                  className="stat-card"
                  onClick={() => {
                    setPage("chores");
                    setFilter("done");
                  }}
                >
                  <span className="stat-top">
                    {t("Team effort")}{" "}
                    <span className="stat-icon lilac">
                      <CheckCheck size={19} />
                    </span>
                  </span>
                  <strong>
                    {done}
                    <small>{" " + t("completed")}</small>
                  </strong>
                  <span className="muted">
                    {t("Little things, done together")}
                  </span>
                  <ArrowUpRight className="stat-arrow" size={17} />
                </button>
              </section>
              <div className="dashboard-columns">
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>
                        {t("On your list")}{" "}
                        <span className="count">{mine.length}</span>
                      </h2>
                      <p>{t("Your next small wins.")}</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => {
                        setPage("chores");
                        setFilter("mine");
                      }}
                    >
                      {t("View all") + " "}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                  {mine.length ? (
                    mine
                      .slice(0, 4)
                      .map((c) => <ChoreRow key={c.id} chore={c} />)
                  ) : (
                    <Empty title={t("A little breathing room")}>
                      {t("You have no open chores. Enjoy your space.")}
                    </Empty>
                  )}
                  <button
                    className="panel-add"
                    onClick={() =>
                      setModal({
                        type: "chore",
                      })
                    }
                  >
                    <Plus size={16} />
                    {" " + t("Add a chore")}
                  </button>
                </section>
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>{t("Recent expenses")}</h2>
                      <p>{t("The little things you share.")}</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setPage("expenses")}
                    >
                      {t("View all") + " "}
                      <ArrowRight size={14} />
                    </button>
                  </div>
                  {data.expenses.length ? (
                    data.expenses
                      .slice(0, 3)
                      .map((e) => <ExpenseRow key={e.id} expense={e} />)
                  ) : (
                    <Empty
                      icon={Receipt}
                      title={t("Start with a shared purchase")}
                    >
                      {t(
                        "Soap, snacks, or trash bags \u2014 keep it all in one place.",
                      )}
                    </Empty>
                  )}
                  <button
                    className="panel-add"
                    onClick={() =>
                      setModal({
                        type: "expense",
                      })
                    }
                  >
                    <Plus size={16} />
                    {" " + t("Record an expense")}
                  </button>
                </section>
              </div>
              <div className="home-footer">
                <Heart size={15} />
                <span>
                  {t(
                    "Good roommates don\u2019t read minds. They stay on the same page.",
                  )}
                </span>
              </div>
            </>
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
                        (c) => !c.completed_at && c.due_date < today(),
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
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">{t("KEEP THE COSTS FAIR")}</div>
                  <h1>{t("Shared expenses")}</h1>
                  <p>
                    {t(
                      "Know who paid, what\u2019s shared, and where you stand.",
                    )}
                  </p>
                </div>
                <button
                  className="button primary"
                  aria-label={t("Record expense")}
                  onClick={() =>
                    setModal({
                      type: "expense",
                    })
                  }
                >
                  <Plus size={17} />
                  {t("Record expense")}
                </button>
              </div>
              <div className="expense-layout">
                <div>
                  <section className="panel balance-banner">
                    <span>{t("Your balance")}</span>
                    <h2>{money(Math.abs(balance))}</h2>
                    <p>
                      {balance < 0
                        ? t("You owe your household.")
                        : balance > 0
                          ? t("Your household owes you.")
                          : t("You\u2019re all settled up.")}
                    </p>
                    <button
                      className="button secondary"
                      disabled={data.members.length < 2}
                      onClick={() =>
                        setModal({
                          type: "repayment",
                        })
                      }
                    >
                      {t("Record a repayment") + " "}
                      <ArrowUpRight size={16} />
                    </button>
                    <small>
                      {t("For payments made outside DwellTogether.")}
                    </small>
                  </section>
                  <section className="panel balance-list">
                    <h2>{t("Household balances")}</h2>
                    {data.balances.map((b, i) => (
                      <div className="balance-row" key={b.id}>
                        <Avatar name={b.name} index={i} />
                        <span>
                          {b.name}
                          {b.id === user.id ? t(" (you)") : ""}
                          <small>
                            {b.balance < 0
                              ? t("Owes")
                              : b.balance > 0
                                ? t("Is owed")
                                : t("Settled up")}
                          </small>
                        </span>
                        <strong
                          className={b.balance < 0 ? "warning" : "green-text"}
                        >
                          {money(Math.abs(b.balance))}
                        </strong>
                      </div>
                    ))}
                    <p className="footnote">
                      {t(
                        "Balances include all expenses and recorded repayments.",
                      )}
                    </p>
                  </section>
                </div>
                <div>
                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>{t("Expense history")}</h2>
                        <p>
                          {money(totalExpenses)}
                          {" " + t("shared across")} {data.expenses.length}
                          {" " + t("expenses")}
                        </p>
                      </div>
                    </div>
                    {data.expenses.length ? (
                      data.expenses.map((e) => (
                        <ExpenseRow key={e.id} expense={e} />
                      ))
                    ) : (
                      <Empty
                        icon={Wallet}
                        title={t("Your shared story starts here")}
                      >
                        {t(
                          "Record your first purchase and preview everyone\u2019s share before saving.",
                        )}
                      </Empty>
                    )}
                  </section>
                  <section className="panel repayments">
                    <div className="panel-heading">
                      <div>
                        <h2>{t("Settle up")}</h2>
                        <p>
                          {t("Suggested payments to bring balances to zero.")}
                        </p>
                      </div>
                    </div>
                    {data.transfers.length ? (
                      data.transfers.map((transfer, i) => (
                        <div className="transfer" key={i}>
                          <span>
                            <strong>{name(transfer.from_id)}</strong>{" "}
                            <ArrowRight size={14} />{" "}
                            <strong>{name(transfer.to_id)}</strong>
                          </span>
                          <strong>{money(transfer.amount)}</strong>
                          {[transfer.from_id, transfer.to_id].includes(
                            user.id,
                          ) && (
                            <button
                              className="text-button"
                              onClick={() =>
                                setModal({
                                  type: "repayment",
                                  item: transfer,
                                })
                              }
                            >
                              {t("Record")}
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="footnote pad">
                        {t("Everyone is settled up. Nice teamwork.")}
                      </p>
                    )}
                    {data.repayments.length > 0 && (
                      <>
                        <h3 className="history-label">
                          {t("Recorded repayments")}
                        </h3>
                        {data.repayments.map((r) => (
                          <div className="repayment-row" key={r.id}>
                            <span>
                              <strong>
                                {name(r.from_id)} → {name(r.to_id)}
                              </strong>
                              <small>
                                {timestamp(r.created_at)}
                                {" " + t("\xB7 Recorded by")}{" "}
                                {name(r.created_by)}
                              </small>
                            </span>
                            <strong>{money(r.amount)}</strong>
                            {r.created_by === user.id && (
                              <button
                                className="icon-button"
                                aria-label={t("Delete repayment")}
                                onClick={() =>
                                  setModal({
                                    type: "delete",
                                    resource: "repayments",
                                    item: r,
                                  })
                                }
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        ))}
                      </>
                    )}
                  </section>
                </div>
              </div>
            </>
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
                    <span className="count">{data.members.length}</span>
                  </h2>
                  {data.members.map((m, i) => (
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
                              (c) => c.assignee_id === m.id && !c.completed_at,
                            ).length
                          }{" "}
                          {t("open chores")}
                        </small>
                      </span>
                      <span className="badge green">{t("Roommate")}</span>
                    </div>
                  ))}
                </section>
                <section className="invite-card">
                  <span className="stat-icon sage">
                    <Users size={23} />
                  </span>
                  <h2>{t("Make room for your roommates.")}</h2>
                  <p>
                    {t(
                      "Share this invitation code privately. Your roommates can enter it after signing up.",
                    )}
                  </p>
                  <div className="invite-code">
                    <code>{data.household.invite_code}</code>
                    <button
                      className="icon-button"
                      aria-label={t("Copy invitation code")}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            data.household.invite_code,
                          );
                          notify("Invitation code copied.");
                        } catch {
                          notify("Select the invitation code to copy it.");
                        }
                      }}
                    >
                      <Copy size={18} />
                    </button>
                  </div>
                  <small>
                    {t(
                      "Anyone with this code can join and view your household\u2019s chores and expenses.",
                    )}
                  </small>
                </section>
              </div>
              <div className="panel how-it-works">
                <h2>{t("A simple way to live together")}</h2>
                <div>
                  <article>
                    <ListChecks />
                    <h3>{t("Make responsibilities visible")}</h3>
                    <p>
                      {t(
                        "Add an assignee and a due date. Keep the plan clear for everyone.",
                      )}
                    </p>
                  </article>
                  <article>
                    <Wallet />
                    <h3>{t("Share the costs fairly")}</h3>
                    <p>
                      {t(
                        "Split equally or set individual amounts. Review every share before saving.",
                      )}
                    </p>
                  </article>
                  <article>
                    <Heart />
                    <h3>{t("Keep each other in the loop")}</h3>
                    <p>
                      {t(
                        "Mark chores complete and record repayments. A shared record means less asking.",
                      )}
                    </p>
                  </article>
                </div>
              </div>
            </>
          )}
        </main>
        <footer className="app-footer">
          <span>DwellTogether</span>
          <span>{t("Made for the place you share.")}</span>
          <span>{t("USD \xB7 No money moves through this app")}</span>
        </footer>
      </div>
      {modal && (
        <Modal
          title={
            modal.type === "chore"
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
function Auth({ onDone, initialError }) {
  const [policy, setPolicy] = useState(null);
  const [register, setRegister] = useState(false),
    [error, setError] = useState(initialError),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api("/auth/registration")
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
      await api("/auth/" + (register ? "register" : "login"), "POST", f);
      await onDone();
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
            {register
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
          <p className="auth-footnote">
            <House size={16} />
            {t("Built for roommates. Made for real life.")}
          </p>
        </div>
      </section>
    </div>
  );
}
function Onboarding({ user, onDone, onLogout }) {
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
    <div className="onboarding">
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
      <button className="text-button" onClick={onLogout}>
        <LogOut size={16} />
        {t("Log out")}
      </button>
    </div>
  );
}
function Modal({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => {
    const previous = document.activeElement;
    ref.current.showModal();
    ref.current.querySelector("input,select,textarea")?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const dialog = ref.current;
    dialog.addEventListener("cancel", onKey);
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
      dialog.removeEventListener("cancel", onKey);
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = e.target.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-header">
        <h2 id="modal-title">{title}</h2>
        <button
          className="icon-button"
          aria-label={t("Close dialog")}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function ModalContent({ modal, data, user, busy, mutate, close, setModal }) {
  const [error, setError] = useState("");
  const name = (id) =>
    data.members.find((m) => m.id === id)?.name || t("Member");
  async function save(url, method, body, message) {
    setError("");
    try {
      await mutate(url, method, body, message);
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
  if (modal.type === "delete")
    return (
      <div className="modal-body">
        <p>
          {t("This will remove the record permanently")}
          {modal.resource !== "chores"
            ? t(" and recalculate household balances")
            : ""}
          {t(". This cannot be undone.")}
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
            <strong>{money(s.amount)}</strong>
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
          {e.created_by === user.id && (
            <button
              className="button danger-outline"
              onClick={() =>
                setModal({
                  type: "delete",
                  resource: "expenses",
                  item: e,
                })
              }
            >
              <Trash2 size={16} />
              {t("Delete expense")}
            </button>
          )}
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
            Object.fromEntries(new FormData(e.currentTarget)),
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
            <select name="assignee_id" defaultValue={c?.assignee_id || user.id}>
              {data.members.map((m) => (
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
              defaultValue={c?.due_date || today()}
            />
          </Field>
        </div>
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
  if (modal.type === "repayment") {
    const r = modal.item;
    return (
      <form
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          save(
            "/repayments",
            "POST",
            Object.fromEntries(new FormData(e.currentTarget)),
            "Repayment recorded. Balances updated.",
          );
        }}
      >
        <div className="info-box">
          {t(
            "Only record money that has already been paid outside the app. This does not transfer money.",
          )}
        </div>
        <div className="field-pair">
          <Field label={t("Who paid?")}>
            <select name="from_id" defaultValue={r?.from_id || user.id}>
              {data.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Who received it?")}>
            <select
              name="to_id"
              defaultValue={
                r?.to_id || data.members.find((m) => m.id !== user.id)?.id
              }
            >
              {data.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={t("Amount (USD)")}>
          <input
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            max="9999999.99"
            placeholder="0.00"
            required
            defaultValue={r ? (r.amount / 100).toFixed(2) : ""}
          />
        </Field>
        <p className="footnote">
          {t("You must be the payer or the recipient to record a repayment.")}
        </p>
        {err}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={close}>
            {t("Cancel")}
          </button>
          <Submit busy={busy}>{t("Record repayment")}</Submit>
        </div>
      </form>
    );
  }
}
function ExpenseForm({ data, user, busy, save, error, close }) {
  const [total, setTotal] = useState(""),
    [mode, setMode] = useState("equal"),
    [selected, setSelected] = useState(data.members.map((m) => m.id)),
    [custom, setCustom] = useState({});
  const toCents = (v) =>
    /^\d+(\.\d{0,2})?$/.test(String(v)) ? Math.round(Number(v) * 100) : 0;
  const totalCents = toCents(total);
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
    totalCents > 0 && selected.length > 0 && allocated === totalCents;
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
      <p>{t("For the things that make your home work.")}</p>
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
          <select name="payer_id" defaultValue={user.id}>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === user.id ? t(" (you)") : ""}
              </option>
            ))}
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
        {data.members.map((m, i) => (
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
                          .filter((id) => id === m.id || selected.includes(id))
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
createRoot(document.getElementById("root")).render(
  <>
    <LanguageSwitch />
    <App />
  </>,
);
