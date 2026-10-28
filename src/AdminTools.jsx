import React, { useState } from "react";
import { t } from "./i18n.jsx";
export function RegistrationSettings({ settings, api, onSaved }) {
  const [enabled, setEnabled] = useState(settings.registration_enabled),
    [domains, setDomains] = useState(settings.allowed_email_domains.join("\n")),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="admin-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/admin/settings", "PATCH", {
            registration_enabled: enabled,
            allowed_email_domains: domains.split(/[\s,;]+/).filter(Boolean),
          });
          onSaved();
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>{t("Registration controls")}</h2>
      <p>
        {t(
          "These settings apply to new accounts only. Existing users can still log in.",
        )}
      </p>
      <label className="admin-checkbox">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        {t("Allow new users to register")}
      </label>
      <label className="field">
        <span>{t("Allowed email domains")}</span>
        <textarea
          rows={5}
          value={domains}
          onChange={(e) => setDomains(e.target.value)}
          placeholder="uic.edu\nillinois.edu"
          maxLength={13000}
        />
        <small>
          {t(
            "Leave empty to allow all domains. Separate domains with commas or new lines. Exact matches only; subdomains must be listed separately.",
          )}
        </small>
      </label>
      <div className="info-box">
        {t(
          "Domain restrictions check the email address entered during registration. Email ownership is not verified.",
        )}
      </div>
      {!enabled && (
        <p className="form-error">
          {t(
            "New account registration will be paused. Existing accounts remain available.",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="form-error">
          {t(error)}
        </p>
      )}
      <button className="button primary" disabled={busy}>
        {busy ? t("Saving…") : t("Save registration settings")}
      </button>
    </form>
  );
}
export function AccountTools({ item, setAction, openDelete, self, busy }) {
  if (item.deleted_at) return null;
  const description = `${item.name} (${item.email})`;
  return (
    <>
      <button
        className="button secondary"
        onClick={() =>
          setAction({
            title: t("Edit account"),
            description,
            profile: true,
            secure: true,
            item,
            path: `/admin/users/${item.id}/profile`,
          })
        }
      >
        {t("Edit account")}
      </button>
      <button
        className="button secondary"
        onClick={() =>
          setAction({
            title: t("Reset login password"),
            description:
              description +
              " — " +
              t(
                "All sessions will be signed out. Share the new password with the account owner securely.",
              ),
            password: true,
            secure: true,
            path: `/admin/users/${item.id}/password`,
            method: "POST",
          })
        }
      >
        {t("Reset password")}
      </button>
      <button
        className="button secondary"
        onClick={() =>
          setAction({
            title: t("Sign out all sessions?"),
            description:
              description +
              " — " +
              t("The user will need to log in again on every device."),
            secure: true,
            path: `/admin/users/${item.id}/revoke-sessions`,
            method: "POST",
          })
        }
      >
        {t("Sign out all sessions")}
      </button>
      {!self && (
        <button
          className="button danger-outline"
          disabled={busy}
          onClick={() => openDelete("users", item)}
        >
          {t("Close account")}
        </button>
      )}
    </>
  );
}
export function ImpactSummary({ counts }) {
  return (
    <div className="info-box">
      <strong>{t("Records preserved in history")}</strong>
      <ul>
        {Object.entries(counts).map(([key, value]) => (
          <li key={key}>
            {t(
              {
                chores: "Chores",
                expenses: "Expenses",
                repayments: "Repayments",
                members: "Members released from household",
              }[key] || key,
            )}
            : {value}
          </li>
        ))}
      </ul>
    </div>
  );
}
export function auditValue(value) {
  if (typeof value === "boolean") return t(value ? "Yes" : "No");
  if (value && typeof value === "object" && "registration_enabled" in value)
    return `${t(value.registration_enabled ? "Registration open" : "Registration paused")} · ${value.allowed_email_domains.length ? value.allowed_email_domains.join(", ") : t("All email domains")}`;
  return String(value);
}
