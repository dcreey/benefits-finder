// Dated notices: right for each state, sourced and dated, in the prompt, and gone once past.
import test from "node:test";
import assert from "node:assert/strict";
import "../site/vendor/ai-copy.js";
import { loadAll } from "../tools/validate-programs.mjs";
import { buildPromptView } from "../site/prompt-builder.js";
import { IMMIGRATION, longDate, noticeDate, noticesFor } from "../site/notices.js";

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
    // New Mexico's page was read, but gives two dates.
    if (/don't know the last day/.test(text) && st !== "NM") assert.equal(noticeDate(noticesFor(st, "2026-12-30")[0]), "Not checked yet", st);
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
