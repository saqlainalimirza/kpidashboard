// Offline tests: node --test src/lib/onboarding.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import {
  validateOnboarding,
  onboardingMissing,
  readyLine,
  ACCOUNT_MANAGERS,
} from "./onboarding.ts";

const blank = {
  responsible_account_manager: null,
  retainer: null,
  pilot_amount: null,
  pilot_kpi_qualified_shows: null,
  proposal_link: null,
};

test("all blank is valid and stays null", () => {
  const r = validateOnboarding(blank);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value, blank);
});

test("full valid input", () => {
  const r = validateOnboarding({
    responsible_account_manager: "Aaman",
    retainer: 2500,
    pilot_amount: 1000.5,
    pilot_kpi_qualified_shows: 12,
    proposal_link: " https://example.com/p/1 ",
  });
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.proposal_link, "https://example.com/p/1");
    assert.equal(r.value.pilot_amount, 1000.5);
  }
});

test("account manager must be one of the constant", () => {
  assert.deepEqual([...ACCOUNT_MANAGERS], ["Aaman", "Khizar"]);
  for (const bad of ["Bakhtawar", "aaman", "Matej"]) {
    assert.equal(validateOnboarding({ ...blank, responsible_account_manager: bad }).ok, false);
  }
  assert.ok(validateOnboarding({ ...blank, responsible_account_manager: "Khizar" }).ok);
});

test("numbers: negative, NaN, string and fractional KPI are rejected", () => {
  assert.equal(validateOnboarding({ ...blank, retainer: -1 }).ok, false);
  assert.equal(validateOnboarding({ ...blank, pilot_amount: NaN }).ok, false);
  assert.equal(validateOnboarding({ ...blank, retainer: "2500" }).ok, false);
  assert.equal(validateOnboarding({ ...blank, pilot_kpi_qualified_shows: 2.5 }).ok, false);
  assert.ok(validateOnboarding({ ...blank, retainer: 0, pilot_kpi_qualified_shows: 0 }).ok);
});

test("proposal link must be http(s)", () => {
  for (const bad of ["example.com/x", "javascript:alert(1)", "ftp://x.com", "not a url"]) {
    assert.equal(validateOnboarding({ ...blank, proposal_link: bad }).ok, false, bad);
  }
  assert.ok(validateOnboarding({ ...blank, proposal_link: "http://a.co" }).ok);
  const r = validateOnboarding({ ...blank, proposal_link: "   " });
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.value.proposal_link, null);
});

test("unknown keys are rejected", () => {
  assert.equal(validateOnboarding({ ...blank, status: "won" }).ok, false);
});

test("ready line: required are AM, retainer, pilot amount, pilot KPI; link optional; 0 counts", () => {
  assert.equal(readyLine(blank), "Missing: account manager, retainer, pilot amount, pilot KPI");
  assert.equal(
    readyLine({
      responsible_account_manager: "Aaman",
      retainer: 0,
      pilot_amount: 0,
      pilot_kpi_qualified_shows: 0,
      proposal_link: null,
    }),
    "Ready to onboard: yes"
  );
  assert.deepEqual(
    onboardingMissing({ responsible_account_manager: "Aaman", retainer: 1 }),
    ["pilot amount", "pilot KPI"]
  );
});

import { withoutOnboarding } from "./onboarding.ts";

test("withoutOnboarding strips the 5 keys unless show is true", () => {
  const lead = { id: "1", retainer: 5, pilot_amount: 1, responsible_account_manager: "Aaman", pilot_kpi_qualified_shows: 3, proposal_link: "https://x.co", notes: "n" };
  const stripped = withoutOnboarding([lead], false)[0] as Record<string, unknown>;
  assert.deepEqual(Object.keys(stripped).sort(), ["id", "notes"]);
  assert.equal(withoutOnboarding([lead], true)[0], lead);
  assert.ok("retainer" in lead);
});
