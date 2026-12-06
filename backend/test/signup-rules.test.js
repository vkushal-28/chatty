// ===== Automated tests: Signup rules stay the same on the form and the server =====
// The frontend can't import backend code (separate packages), so the rules exist twice.
// This compares them on many sample inputs and fails if someone changes only one side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emailRegex, passwordRegex } from "../src/lib/validation.js";
import { EMAIL_REGEX, PASSWORD_RULES } from "../../frontend/src/constants/index.js";

const formAcceptsPassword = (p) => PASSWORD_RULES.every((rule) => rule.test(p));

test("password rules match", () => {
  const samples = [
    "", "abc", "abcdef", "ABCDEF", "123456", "Abcdef", "abcde1", "ABCDE1", "Abcde1",
    "Testuser@123", "Aa1", "Aa1Aa1", "Aa1Aa1Aa1Aa1Aa1Aa1Aa", "Aa1Aa1Aa1Aa1Aa1Aa1Aa1",
    "Pass word1", "ÄäÖö12", "Passwort1€", "aaaaaaaaaaaaaaaaaaA1",
  ];
  for (const p of samples) {
    assert.equal(formAcceptsPassword(p), passwordRegex.test(p), `differs for ${JSON.stringify(p)}`);
  }
});

test("email rules match", () => {
  const samples = [
    "a@b.co", "testuser@example.com", "name@company.info", "x@studio.design",
    "first.last@sub.example.co.uk", "a+tag@example.com", "bad@x", "no-at.com", "a b@x.com",
    "@example.com", "a@.com", "a@example.c", "a@example.123", "a@@example.com",
  ];
  for (const e of samples) {
    assert.equal(EMAIL_REGEX.test(e), emailRegex.test(e), `differs for ${e}`);
  }
});
