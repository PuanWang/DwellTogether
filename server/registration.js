import { domainToASCII } from "node:url";
// domainToASCII parses URL hosts and can silently strip paths or fragments.
function asciiDomain(value) {
  if (!value || /[\s\x00-\x1f\x7f\\/?#%:@]/u.test(value)) return "";
  return domainToASCII(value);
}
export function normalizeEmail(value) {
  if (typeof value !== "string")
    throw Object.assign(new Error("Enter a valid email address."), {
      status: 400,
    });
  const email = value.trim().toLowerCase(),
    parts = email.split("@");
  const domain = parts.length === 2 ? asciiDomain(parts[1]) : "";
  if (
    email.length > 254 ||
    !parts[0] ||
    parts[0].length + 1 + domain.length > 254 ||
    /[\s\x00-\x1f\x7f]/.test(email) ||
    !domain ||
    !domain.includes(".") ||
    !validDomain(domain)
  )
    throw Object.assign(new Error("Enter a valid email address."), {
      status: 400,
    });
  return parts[0] + "@" + domain;
}
export function validDomain(domain) {
  return (
    domain.length <= 253 &&
    domain.split(".").length >= 2 &&
    domain
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  );
}
export function normalizeDomains(values) {
  if (!Array.isArray(values) || values.length > 50)
    throw Object.assign(new Error("Enter up to 50 valid email domains."), {
      status: 400,
    });
  const result = values.map((v) =>
    typeof v === "string"
      ? asciiDomain(v.trim().toLowerCase().replace(/^@/, ""))
      : "",
  );
  if (result.some((v) => !v || !validDomain(v)))
    throw Object.assign(new Error("Enter up to 50 valid email domains."), {
      status: 400,
    });
  return [...new Set(result)].sort();
}
export function checkRegistration(settings, email) {
  if (!settings.registration_enabled)
    throw Object.assign(
      new Error("New account registration is currently paused."),
      { status: 403 },
    );
  if (
    settings.allowed_email_domains.length &&
    !settings.allowed_email_domains.includes(email.split("@")[1])
  )
    throw Object.assign(
      new Error("This email domain is not allowed to register."),
      { status: 403 },
    );
}
