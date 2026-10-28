import { t, locale, auditLabel } from "./i18n.jsx";
import React, { useState, useEffect, useRef } from "react";
import { Shield, ArrowLeft, Search, RefreshCw, X } from "lucide-react";
export default function AdminPanel({ api, user }) {
  const [tab, setTab] = useState("users"),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [stats, setStats] = useState(null),
    [list, setList] = useState(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [action, setAction] = useState(null),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      api("/admin/overview"),
      api(`/admin/${tab}?q=${encodeURIComponent(search)}&page=${page}`),
    ])
      .then(([s, l]) => {
        if (active) {
          setStats(s);
          setList(l);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, search, page, revision]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = action.rename
        ? {
            name: new FormData(e.currentTarget).get("name"),
          }
        : action.body;
      await api(action.path, action.method || "PATCH", body);
      setNotice("Change saved. The action has been recorded in the audit log.");
      setAction(null);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const date = (v) => new Date(v).toLocaleString(locale());
  return (
    <div className="admin-shell">
      <header className="admin-header">
        <a className="text-button" href="/">
          <ArrowLeft size={18} />
          {t("Back to home")}
        </a>
        <span>
          <Shield size={18} />
          {t("DwellTogether \xB7 Administration")}
        </span>
        <span>{user.name}</span>
      </header>
      <main>
        <div className="page-heading">
          <div>
            <div className="eyebrow">{t("TAKE CARE OF THE COMMUNITY")}</div>
            <h1>{t("Admin panel")}</h1>
            <p>
              {t(
                "Manage accounts and households, with a clear record of every change.",
              )}
            </p>
          </div>
          <button
            className="button secondary"
            onClick={() => setRevision((n) => n + 1)}
            disabled={loading}
          >
            <RefreshCw size={16} />
            {t("Refresh")}
          </button>
        </div>
        {stats && (
          <section className="admin-stats">
            {[
              ["users", t("Users")],
              ["households", t("Households")],
              ["administrators", t("Active admins")],
              ["disabled_users", t("Disabled accounts")],
              ["open_chores", t("Open chores")],
              ["expenses", t("Expenses")],
            ].map(([key, label]) => (
              <div className="panel" key={key}>
                <span>{label}</span>
                <strong>{stats[key]}</strong>
              </div>
            ))}
          </section>
        )}
        {notice && (
          <p className="info-box" role="status">
            {t(notice)}
          </p>
        )}
        {error && !action && (
          <p className="form-error" role="alert">
            {t(error)}
          </p>
        )}
        <section className="panel">
          <div className="tabs" aria-label={t("Admin sections")}>
            {[
              ["users", t("Users")],
              ["households", t("Households")],
              ["audit", t("Audit log")],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-current={tab === key ? "page" : undefined}
                className={tab === key ? "selected" : ""}
                onClick={() => {
                  setList(null);
                  setLoading(true);
                  setTab(key);
                  setPage(1);
                  setQ("");
                  setSearch("");
                  setNotice("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {tab !== "audit" && (
            <form
              className="admin-search"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setSearch(q);
              }}
            >
              <label>
                <span className="sr-only">
                  {tab === "users" ? t("Search users") : t("Search households")}
                </span>
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={
                    tab === "users"
                      ? t("Search by name or email")
                      : t("Search by household name")
                  }
                  maxLength={100}
                />
              </label>
              <button className="button secondary">
                <Search size={16} />
                {t("Search")}
              </button>
            </form>
          )}
          {loading ? (
            <p className="admin-loading" role="status">
              {t("Loading records\u2026")}
            </p>
          ) : (
            !error &&
            list && (
              <>
                <div className="admin-records">
                  {list.items.length === 0 ? (
                    <div className="empty">
                      <h3>{t("No records found")}</h3>
                      <p>
                        {t(
                          "Try a different search or return after new activity.",
                        )}
                      </p>
                    </div>
                  ) : (
                    list.items.map((item) => (
                      <article className="admin-record" key={item.id}>
                        {tab === "users" ? (
                          <>
                            <div>
                              <h3>
                                {item.name}{" "}
                                {item.id === user.id && (
                                  <span className="badge green">
                                    {t("You")}
                                  </span>
                                )}
                              </h3>
                              <p>{item.email}</p>
                              <small>
                                {item.household_name || t("No household")}
                                {" " + t("\xB7 Joined")} {date(item.created_at)}
                              </small>
                              <div className="admin-badges">
                                <span className="badge neutral">
                                  {item.is_admin
                                    ? t("Administrator")
                                    : t("Member")}
                                </span>
                                <span
                                  className={
                                    "badge " + (item.disabled ? "red" : "green")
                                  }
                                >
                                  {item.disabled ? t("Disabled") : t("Active")}
                                </span>
                              </div>
                            </div>
                            <div className="admin-actions">
                              {item.id !== user.id && (
                                <>
                                  <button
                                    className="button secondary"
                                    onClick={() =>
                                      setAction({
                                        title: item.is_admin
                                          ? t("Remove administrator access?")
                                          : t("Grant administrator access?"),
                                        description: `${item.name} (${item.email}) ${item.is_admin ? t("will lose access to all admin tools.") : t("will be able to manage all users and households.")}`,
                                        path: "/admin/users/" + item.id,
                                        body: {
                                          is_admin: !item.is_admin,
                                        },
                                      })
                                    }
                                  >
                                    {item.is_admin
                                      ? t("Remove admin")
                                      : t("Make admin")}
                                  </button>
                                  <button
                                    className={
                                      "button " +
                                      (item.disabled
                                        ? "secondary"
                                        : "danger-outline")
                                    }
                                    onClick={() =>
                                      setAction({
                                        title: item.disabled
                                          ? t("Restore this account?")
                                          : t("Disable this account?"),
                                        description: `${item.name} (${item.email}) ${item.disabled ? t("will be able to log in again.") : t("will be signed out and unable to log in. Their household records will remain intact.")}`,
                                        path: "/admin/users/" + item.id,
                                        body: {
                                          disabled: !item.disabled,
                                        },
                                      })
                                    }
                                  >
                                    {item.disabled
                                      ? t("Enable account")
                                      : t("Disable account")}
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        ) : tab === "households" ? (
                          <>
                            <div>
                              <h3>{item.name}</h3>
                              <p>
                                {item.members}
                                {" " + t("members \xB7") + " "}
                                {item.chores}
                                {" " + t("chores \xB7")} {item.expenses}
                                {" " + t("expenses")}
                              </p>
                              <small>
                                {t("Household #")}
                                {item.id}
                              </small>
                            </div>
                            <div className="admin-actions">
                              <button
                                className="button secondary"
                                onClick={() =>
                                  setAction({
                                    title: t("Rename household"),
                                    description: t(
                                      "Update the name shown to everyone in {0}.",
                                      [item.name],
                                    ),
                                    rename: true,
                                    name: item.name,
                                    path: "/admin/households/" + item.id,
                                  })
                                }
                              >
                                {t("Rename")}
                              </button>
                              <button
                                className="button secondary"
                                onClick={() =>
                                  setAction({
                                    title: t("Reset invitation code?"),
                                    description: t(
                                      "The old code for {0} will stop working. Existing members stay in the household and can share the new code from their Household page.",
                                      [item.name],
                                    ),
                                    path: `/admin/households/${item.id}/rotate-invite`,
                                    method: "POST",
                                  })
                                }
                              >
                                {t("Reset invite code")}
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="audit-record">
                            <h3>{auditLabel(item.action)}</h3>
                            <p>
                              {item.actor_name} ·{" "}
                              {t(
                                item.target_type === "user"
                                  ? "User"
                                  : "Household",
                              )}{" "}
                              #{item.target_id}
                            </p>
                            {Object.hasOwn(item.details, "before") && (
                              <p>
                                {typeof item.details.before === "boolean"
                                  ? t(item.details.before ? "Yes" : "No")
                                  : String(item.details.before)}{" "}
                                →{" "}
                                {typeof item.details.after === "boolean"
                                  ? t(item.details.after ? "Yes" : "No")
                                  : String(item.details.after)}
                              </p>
                            )}
                            <small>{date(item.created_at)}</small>
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>
                <div className="admin-pagination">
                  <button
                    className="button secondary"
                    disabled={page === 1}
                    onClick={() => setPage((n) => n - 1)}
                  >
                    {t("Previous")}
                  </button>
                  <span>
                    {t("Page") + " "}
                    {page}
                  </span>
                  <button
                    className="button secondary"
                    disabled={!list.hasMore}
                    onClick={() => setPage((n) => n + 1)}
                  >
                    {t("Next")}
                  </button>
                </div>
              </>
            )
          )}
        </section>
        <p className="footnote">
          {t(
            "Account changes take effect immediately. You cannot disable yourself or remove your own administrator access.",
          )}
        </p>
      </main>
      {action && (
        <Confirm
          action={action}
          busy={busy}
          error={error}
          submit={submit}
          close={() => {
            if (!busy) {
              setAction(null);
              setError("");
            }
          }}
        />
      )}
    </div>
  );
}
function Confirm({ action, busy, error, submit, close }) {
  const ref = useRef();
  useEffect(() => {
    const old = document.activeElement;
    ref.current.showModal();
    ref.current.querySelector("input")?.focus();
    return () => old?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="admin-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modal-header">
        <h2 id="admin-dialog-title">{action.title}</h2>
        <button
          className="icon-button"
          onClick={close}
          aria-label={t("Close dialog")}
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <form className="modal-body" onSubmit={submit}>
        <p>{action.description}</p>
        {action.rename && (
          <label className="field">
            <span>{t("Household name")}</span>
            <input
              name="name"
              defaultValue={action.name}
              maxLength={60}
              required
            />
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="form-actions">
          <button
            className="button secondary"
            type="button"
            onClick={close}
            disabled={busy}
          >
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? t("Saving\u2026") : t("Confirm change")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
