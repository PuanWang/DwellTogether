import React, { useState } from "react";
import { t } from "./i18n.jsx";

export default function RecurrenceFields({ series, allowOnce = false }) {
  const [unit, setUnit] = useState(
    series?.every_days != null ? "days" : "weeks",
  );
  const [interval, setInterval] = useState(
    series?.every_days ?? series?.every_weeks ?? (allowOnce ? 0 : 1),
  );
  const label =
    unit === "days"
      ? allowOnce
        ? "Repeat every (days; 0 = once)"
        : "Repeat every (days)"
      : allowOnce
        ? "Repeat every (weeks; 0 = once)"
        : "Repeat every (weeks)";
  return (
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
  );
}
