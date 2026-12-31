// Dated notices: right for each state, sourced and dated, in the prompt, and gone once past.
import test from "node:test";
import assert from "node:assert/strict";
import "../site/vendor/ai-copy.js";
import { loadAll } from "../tools/validate-programs.mjs";
import { buildPromptView } from "../site/prompt-builder.js";
import { IMMIGRATION, longDate, noticeDate, noticeText, noticesFor } from "../site/notices.js";

const docs = Object.fromEntries(loadAll().map(({ doc }) => [doc.jurisdiction, doc]));
const STATES = Object.keys(docs).filter((s) => s !== "US");
const prompt = (st, today) => globalThis.LabAiCopy.build(buildPromptView(docs[st], docs.US, { today }));

test("every state shows its sign-up deadline and the Medicaid work rules now, with source and date, also in the prompt", () => {
  for (const st of ["", ...STATES]) {
    const list = noticesFor(st, "2026-12-30");
    assert.deepEqual(list.map((n) => n.id), ["enrollment", "medicaid-work"], st);
    for (const n of list) {
      assert.match(n.source.url, /^https:/);
      assert.match(noticeDate(n), /^(Checked [A-Z][a-z]+ \d+, 2026 by an AI model|Not checked yet)$/);
      if (st) assert.ok(prompt(st, "2026-12-30").includes(n.text), `${st} prompt lacks ${n.id}`);
    }
  }
});

test("a state's deadline matches where its records say people buy insurance", () => {
  for (const st of STATES) {
    const usesFederal = docs[st].programs.find((p) => p.id === `${st.toLowerCase()}-marketplace`).apply.url.startsWith("https://www.healthcare.gov");
    const text = noticesFor(st, "2026-12-30")[0].text;
    assert.equal(/^HealthCare\.gov sign-up/.test(text), usesFederal, st);
    // New Mexico's and California's pages were read, but give no clear last day.
    if (/don't know the last day/.test(text) && st !== "NM" && st !== "CA") assert.equal(noticeDate(noticesFor(st, "2026-12-30")[0]), "Not checked yet", st);
  }
});

test("notices stop the day after their last day", () => {
  assert.equal(noticesFor("CO", "2027-01-15").length, 2);
  assert.deepEqual(noticesFor("CO", "2027-01-16").map((n) => n.id), ["medicaid-work"]);
  assert.equal(noticesFor("TX", "2027-01-31").length, 2);
  assert.deepEqual(noticesFor("TX", "2027-02-01").map((n) => n.id), ["medicaid-work"]);
  assert.deepEqual(noticesFor("TX", "2027-07-01"), []);
  assert.doesNotMatch(prompt("TX", "2027-07-01"), /Dates that matter now/);
});

test("dates are written out, and a bad date is never shown as one", () => {
  assert.equal(longDate("2026-12-30"), "December 30, 2026");
  assert.equal(longDate(undefined), "");
  assert.equal(noticeDate({ checked: null }), "Not checked yet");
});

test("the prompt tells the AI not to ask for names or numbers", () => {
  assert.match(prompt("OH", "2026-12-30"), /Don't ask for my name, Social Security number, account numbers or address/);
});

test("the immigration note is sourced and dated, points to free legal help, and tells the AI not to advise or ask", () => {
  for (const p of IMMIGRATION.points) assert.match(p.source.url, /^https:\/\/www\.(healthcare|justice)\.gov\//);
  assert.match(noticeDate(IMMIGRATION), /^Checked December 30, 2026 by an AI model$/);
  const text = prompt("CA", "2026-12-30");
  assert.match(text, /Don't ask for anyone's immigration status and don't give immigration advice/);
  assert.match(text, /justice\.gov\/eoir\/list-pro-bono-legal-service-providers/);
});

test("a date for February coverage is never called the last day to sign up", () => {
  for (const st of ["ME", "MN", "NY", "WA", "NJ"]) {
    const n = noticesFor(st, "2027-01-20")[0];
    assert.equal(n.id, "enrollment", st);
    assert.match(n.text, /for coverage that starts February 1\. We don't know if you can still sign up after that/);
  }
});

test("earlier cutoffs come first and go away by themselves on January 1 and January 16", () => {
  const CUTOFF = "Sign up by December 31, 2026 for coverage that starts January 1, 2027.";
  const text = (st, day) => noticeText(noticesFor(st, day)[0]);
  for (const st of ["IL", "NJ", "NV", "VA", "WA"]) {
    assert.ok(text(st, "2026-12-31").startsWith(CUTOFF), st);
    assert.ok(prompt(st, "2026-12-31").includes(`Health plan sign-up: ${CUTOFF}`), st);
    const rest = noticesFor(st, "2026-12-31")[0].text;
    assert.equal(text(st, "2027-01-01"), rest, st);
    assert.ok(prompt(st, "2027-01-01").includes(`Health plan sign-up: ${rest}`), st);
    assert.ok(!prompt(st, "2027-01-01").includes(CUTOFF), st);
  }
  // The cutoff is claimed only for the states whose own page says it.
  for (const st of STATES.filter((s) => !["IL", "NJ", "NV", "VA", "WA"].includes(s))) assert.ok(!text(st, "2026-12-31").includes(CUTOFF), st);
  assert.match(text("CA", "2026-12-31"), /^Covered California's home page says to apply by December 31\./);
  assert.doesNotMatch(text("CA", "2027-01-01"), /December 31/);

  // Home page.
  assert.match(text("", "2026-12-31"), /^Illinois, Nevada, New Jersey, Virginia and Washington: sign up by December 31, 2026 for coverage that starts January 1, 2027\./);
  assert.doesNotMatch(text("", "2027-01-01"), /December 31/);
  // HealthCare.gov: January 15 for February 1 coverage, January 31 as the last day.
  for (const st of ["", "TX"]) {
    assert.match(text(st, "2027-01-01"), /ign up by January 15, 2027 for coverage that starts February 1\. HealthCare\.gov sign-up for 2027 health plans ends January 31, 2027/);
    assert.doesNotMatch(text(st, "2027-01-16"), /by January 15, 2027/);
  }
  // By February 1 only the Medicaid notice is left.
  for (const st of ["", ...STATES]) assert.deepEqual(noticesFor(st, "2027-02-01").map((n) => n.id), ["medicaid-work"], st);
});

test("impossible calendar dates and bad checked dates are rejected, and lowercase state codes match", () => {
  assert.equal(longDate("2026-02-31"), "");
  assert.equal(longDate("2026-12-00"), "");
  assert.equal(longDate("2026-13-01"), "");
  assert.equal(noticeDate({ checked: "2026-02-31", by: "an AI model" }), "Not checked yet");
  assert.equal(noticeDate({ checked: "bad", by: "an AI model" }), "Not checked yet");
  assert.deepEqual(noticesFor("tx", "2026-12-30"), noticesFor("TX", "2026-12-30"));
  assert.deepEqual(noticesFor("co", "2026-12-30"), noticesFor("CO", "2026-12-30"));
});
