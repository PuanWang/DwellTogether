import React, { useState } from "react";
import { t } from "./i18n.jsx";

export default function RecurrenceFields({
  series,
  allowOnce = false,
  members = [],
  scheduleEditor = false,
}) {
  const [unit, setUnit] = useState(
    series?.every_days != null ? "days" : "weeks",
  );
  const [interval, setInterval] = useState(
    series?.every_days ?? series?.every_weeks ?? (allowOnce ? 0 : 1),
  );
  const [mode, setMode] = useState(series?.assignment_mode || "fixed");
  const rotatingMembers = members
    .filter((m) => m.active && !m.disabled)
    .sort((a, b) => a.id - b.id);
  const label =
    unit === "days"
      ? allowOnce
        ? "Repeat every (days; 0 = once)"
        : "Repeat every (days)"
      : allowOnce
        ? "Repeat every (weeks; 0 = once)"
        : "Repeat every (weeks)";
  return (
    <>
      <div className="field-pair">
        <label className="field">
          <span>{t(label)}</span>
          <input
            name={unit === "days" ? "every_days" : "every_weeks"}
            type="number"
            min={allowOnce ? 0 : 1}
            max={unit === "days" ? 365 : 52}
            step={1}
            value={interval}
            onChange={(e) => setInterval(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>{t("Repeat unit")}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="days">{t("Days")}</option>
            <option value="weeks">{t("Weeks")}</option>
          </select>
        </label>
      </div>
      {Number(interval) > 0 ? (
        <>
          <label className="field">
            <span>{t("Assignment mode")}</span>
            <select
              name="assignment_mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="fixed">{t("Fixed roommate")}</option>
              <option value="rotation">{t("Rotate among roommates")}</option>
            </select>
          </label>
          {mode === "rotation" && (
            <p className="footnote">
              {t(
                scheduleEditor
                  ? "The assigned roommate takes the next occurrence, then each active roommate takes a turn."
                  : "The assigned roommate takes this occurrence, then each active roommate takes a turn.",
              )}{" "}
              {t("Rotation order")}:{" "}
              {rotatingMembers.map((m) => m.name).join(" → ")}.{" "}
              {t(
                "The order loops. New roommates join automatically; roommates who leave or are disabled are skipped.",
              )}
            </p>
          )}
        </>
      ) : (
        <input type="hidden" name="assignment_mode" value="fixed" />
      )}
    </>
  );
}
