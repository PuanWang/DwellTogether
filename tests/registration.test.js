import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeDomains,
  normalizeEmail,
  checkRegistration,
} from "../server/registration.js";
test("registration domain policy normalizes and matches exact domains", () => {
  assert.deepEqual(
    normalizeDomains([" UIC.EDU ", "@uic.edu", "illinois.edu"]),
    ["illinois.edu", "uic.edu"],
  );
  assert.equal(normalizeEmail(" Student@UIC.EDU "), "student@uic.edu");
  const p = { registration_enabled: true, allowed_email_domains: ["uic.edu"] };
  checkRegistration(p, "student@uic.edu");
  for (const email of ["a@sub.uic.edu", "a@uic.edu.evil.com", "a@notuic.edu"])
    assert.throws(() => checkRegistration(p, email));
  checkRegistration({ ...p, allowed_email_domains: [] }, "a@any.example");
  assert.throws(() =>
    checkRegistration({ ...p, registration_enabled: false }, "a@uic.edu"),
  );
  for (const domain of [
    "*.uic.edu",
    "https://uic.edu",
    "a@uic.edu",
    "-bad.edu",
    "bad..edu",
    "",
  ])
    assert.throws(() => normalizeDomains([domain]));
});

test("reject URL delimiters before converting email and policy domains", () => {
  for (const suffix of [
    "/extra",
    "?query",
    "#fragment",
    "\\path",
    "%2F",
    ":443",
  ]) {
    assert.throws(() => normalizeEmail("name@example.com" + suffix));
    assert.throws(() => normalizeDomains(["example.com" + suffix]));
  }
  assert.equal(
    normalizeEmail("Name@例子.测试"),
    "name@xn--fsqu00a.xn--0zwm56d",
  );
});
