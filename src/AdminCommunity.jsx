import React, { useState } from "react";
import { t } from "./i18n.jsx";
import {
  Standalone,
  Input,
  Action,
  ErrorBox,
  useFeed,
  Ledger,
  Pagination,
  when,
} from "./Community.jsx";
export default function AdminCommunity({ api, user }) {
  const { data: groups, error } = useFeed(api, "/admin/community/households"),
    [hid, setHid] = useState(""),
    [tab, setTab] = useState("create"),
    [created, setCreated] = useState(false);
  return (
    <Standalone title="Community management">
      <a href="/admin">{t("Admin panel")}</a>
      <div className="v2-actions">
        {[
          ["create", "Create user"],
          ["chat", "Chat & comments"],
          ["reports", "Reports"],
          ["finance", "Financial review"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={"button " + (tab === key ? "primary" : "secondary")}
            onClick={() => setTab(key)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {tab === "create" && (
        <section className="v2-panel">
          <h2>{t("Create user")}</h2>
          <p>
            {t(
              "Creates a regular account even when public registration is paused. The user must change this temporary password on first login.",
            )}
          </p>
          {created && (
            <p role="status">
              {t("User created. Share the temporary password securely.")}
            </p>
          )}
          <Action
            api={api}
            url="/admin/users"
            label="Create user"
            after={() => setCreated(true)}
          >
            <Input label="Name" name="name" maxLength={60} required />
            <Input label="Email" name="email" type="email" required />
            <Input
              label="Temporary password"
              name="password"
              type="password"
              minLength={10}
              autoComplete="new-password"
              required
            />
            <Input
              label="Current administrator password"
              name="current_password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Action>
        </section>
      )}
      {["chat", "finance"].includes(tab) && (
        <label className="field">
          <span>{t("Household")}</span>
          <select value={hid} onChange={(e) => setHid(e.target.value)}>
            <option value="">{t("Select a household")}</option>
            {groups?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.archived_at ? " · " + t("Archived") : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {tab === "chat" && hid && <AdminMessages key={hid} api={api} hid={hid} />}
      {tab === "reports" && <Reports api={api} />}
      {tab === "finance" && hid && (
        <Ledger key={hid} api={api} user={user} admin householdId={hid} />
      )}
    </Standalone>
  );
}
function Moderation({ api, m, after }) {
  return (
    <details>
      <summary>{t("Moderate message")}</summary>
      {!m.hidden_at && (
        <Action
          api={api}
          url={"/admin/messages/" + (m.message_id || m.id) + "/hide"}
          after={after}
          label="Hide message"
        >
          <Input label="Reason" name="reason" maxLength={500} required />
        </Action>
      )}
      <Action
        api={api}
        url={"/admin/users/" + m.author_id + "/mute"}
        after={after}
        label="Update posting permissions"
      >
        <Input
          label="Mute hours (0 = unmute)"
          name="hours"
          type="number"
          min={0}
          max={168}
          defaultValue={24}
          required
        />
        <Input label="Reason" name="reason" maxLength={500} required />
      </Action>
    </details>
  );
}
function AdminMessages({ api, hid }) {
  const [before, setBefore] = useState("");
  const { data, error, reload } = useFeed(
    api,
    "/admin/community/messages?household_id=" +
      hid +
      (before ? "&before=" + before : ""),
  );
  return (
    <section className="v2-panel">
      <h2>{t("Chat & comments")}</h2>
      <p>
        {t(
          "Real identities are visible here. Access is recorded in the administrator audit log.",
        )}
      </p>
      <ErrorBox error={error} />
      {data?.items.map((m) => (
        <article className="v2-record" key={m.id}>
          <strong>
            #{m.id} {m.author_name} ({m.author_email})
          </strong>
          <p>
            {t(m.chore_id ? "Comments" : "Household chat")}
            {m.chore_id ? " #" + m.chore_id : ""} ·{" "}
            {t(m.anonymous ? "Anonymous" : "Named")} · {when(m.created_at)}
          </p>
          <p className="message-body">{m.body}</p>
          {m.hidden_at && (
            <p>
              {t("Hidden")}: {m.hidden_reason}
            </p>
          )}
          <Moderation api={api} m={m} after={reload} />
        </article>
      ))}
      <Pagination
        data={data}
        reset={() => setBefore("")}
        next={() => setBefore(data.items.at(-1).id)}
      />
    </section>
  );
}
function Reports({ api }) {
  const [before, setBefore] = useState("");
  const { data, error, reload } = useFeed(
    api,
    "/admin/reports" + (before ? "?before=" + before : ""),
  );
  return (
    <section className="v2-panel">
      <h2>{t("Reports")}</h2>
      <ErrorBox error={error} />
      {data?.items.map((r) => (
        <article className="v2-record" key={r.id}>
          <h3>
            #{r.id} · {t(r.status)}
          </h3>
          <p>
            {t("Reported by")}: {r.reporter_name} · {when(r.created_at)}
          </p>
          <p>
            {t("Author")}: {r.author_name} · {t("Household")} #{r.household_id}{" "}
            · {t("Message")} #{r.message_id}
          </p>
          <blockquote className="message-body">{r.snapshot}</blockquote>
          <p>
            {t("Reason")}: {r.reason}
          </p>
          {r.resolution && (
            <p>
              {t("Resolution")}: {r.resolution} · {when(r.handled_at)}
            </p>
          )}
          <Moderation api={api} m={r} after={reload} />
          {r.status === "open" && (
            <Action
              api={api}
              url={"/admin/reports/" + r.id}
              method="PATCH"
              after={reload}
              label="Resolve report"
            >
              <label className="field">
                <span>{t("Outcome")}</span>
                <select name="status">
                  <option value="resolved">{t("resolved")}</option>
                  <option value="dismissed">{t("dismissed")}</option>
                </select>
              </label>
              <Input
                label="Resolution"
                name="reason"
                maxLength={500}
                required
              />
            </Action>
          )}
        </article>
      ))}
      <Pagination
        data={data}
        reset={() => setBefore("")}
        next={() => setBefore(data.items.at(-1).id)}
      />
    </section>
  );
}
