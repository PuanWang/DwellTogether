import React, { useSyncExternalStore } from "react";
import zh from "./zh.json";
const KEY = "dwell.language";
function initialLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "zh") return saved;
  } catch {}
  const primary = navigator.languages?.[0] || navigator.language || "en";
  return /^zh(?:-|$)/i.test(primary) ? "zh" : "en";
}
let language = initialLanguage();
const listeners = new Set();
export const locale = () => (language === "zh" ? "zh-CN" : "en-US");
function updateDocument() {
  document.documentElement.lang = locale();
  document.title =
    language === "zh"
      ? "DwellTogether · 轻松合租生活"
      : "DwellTogether · A little more living";
}
updateDocument();
export function setLanguage(next) {
  if (!["en", "zh"].includes(next)) return;
  language = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  updateDocument();
  listeners.forEach((fn) => fn());
}
window.addEventListener("storage", (e) => {
  if (e.key === KEY || e.key === null) {
    language = initialLanguage();
    updateDocument();
    listeners.forEach((fn) => fn());
  }
});
export function useLanguage() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => language,
  );
}
export function t(key, values = []) {
  if (key == null) return "";
  let value = language === "zh" ? (zh[key] ?? translateValidation(key)) : key;
  return String(value).replace(/\{(\d+)\}/g, (match, n) =>
    values[n] === undefined ? match : values[n],
  );
}
function translateValidation(key) {
  const required = String(key).match(
    /^(.+) is required \(up to (\d+) characters\)\.$/,
  );
  if (required)
    return `请填写${zh[required[1]] || required[1]}（最多 ${required[2]} 个字符）。`;
  const name = String(key).match(/^Enter a name up to (\d+) characters\.$/);
  if (name) return `请输入不超过 ${name[1]} 个字符的名称。`;
  return key;
}
export function LanguageSwitch() {
  const lang = useLanguage();
  return (
    <div className="language-bar">
      <span>{lang === "zh" ? "界面语言" : "Language"}</span>
      <div
        role="group"
        aria-label={lang === "zh" ? "界面语言" : "Interface language"}
      >
        <button
          type="button"
          lang="en"
          aria-pressed={lang === "en"}
          onClick={() => setLanguage("en")}
        >
          English
        </button>
        <button
          type="button"
          lang="zh-CN"
          aria-pressed={lang === "zh"}
          onClick={() => setLanguage("zh")}
        >
          中文
        </button>
      </div>
    </div>
  );
}
export function auditLabel(action) {
  const labels = {
    "user.create": "User created",
    "community.read": "Messages and identities inspected",
    "reports.read": "Reports inspected",
    "report.handle": "Report reviewed",
    "message.hide": "Message hidden",
    "user.mute": "Posting permissions updated",
    "finance.read": "Financial history inspected",
    "finance.void": "Financial record voided",
    "user.disable": "Account disabled",
    "settings.registration": "Registration settings changed",
    "user.profile": "Account profile updated",
    "user.password_reset": "Login password reset",
    "user.revoke_sessions": "All sessions signed out",
    "user.delete": "Account closed and anonymized",
    "household.dissolve": "Household dissolved",
    "user.enable": "Account enabled",
    "user.promote": "Administrator access granted",
    "user.demote": "Administrator access removed",
    "user.bootstrap_admin": "Initial administrator access granted",
    "household.rename": "Household renamed",
    "household.rotate_invite": "Unused invitations revoked",
  };
  return t(labels[action] || action);
}
