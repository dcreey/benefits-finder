// Checks the JavaScript port against PolicyEngine's own results for made-up households, with the same
// tolerances as the iPhone app's GoldenTests.swift:
// - BenefitsKit/Tests/BenefitsKitTests/Fixtures/golden.json and golden-random.json (the app's 366 households,
//   six states), and
// - test/fixtures/golden-states.json (every state and DC).
// All are written by tools/policyengine-reference/make_golden.py from the pinned policyengine-us.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { engine, readJSON, ROOT } from "./load.mjs";
import { subjectToWorkRules } from "../rules/snap.js";
import { computeMedicaid } from "../rules/medicaid.js";
import { adultRef, childRef } from "../rules/common.js";
import { knownDifferences, unportedMedicaidCategories, extraChecks } from "./golden-known.mjs";

export function compare(file) {
  const golden = readJSON(file);
  const E = engine();
  const failures = [];
  let checked = 0;
  let documented = 0;
  for (const c of golden.cases) {
    const allowed = new Set(knownDifferences[c.name] || []);
    // PolicyEngine itemized federal deductions (DECISIONS D32): the port always takes the standard deduction.
    if (c.expected.itemizes) for (const f of ["incomeTax", "cdcc", "ctc", "refundableCTC"]) allowed.add(f);
    const report = E.estimate(c.household);
    const d = E.details(c.household);
    const result = (prog) => report.results.find((r) => r.program === prog);
    const check = (field, got, want, tolerance = 1) => {
      checked++;
      if (Math.abs(got - want) > tolerance) {
        if (allowed.has(field)) documented++;
        else failures.push(`${c.name}: ${field} got ${got.toFixed(2)} want ${want.toFixed(2)}`);
      }
    };
    const checkPeople = (field, got, want) => {
      checked++;
      const same = got.length === want.length && got.every((g, i) => g === want[i]);
      if (same) return;
      const explained = got.every((g, i) => g === want[i] || (field !== "chip" && unportedMedicaidCategories.has(c.expected.medicaidCategory[i])));
      if (explained) { documented++; return; }
      if (allowed.has(field)) { documented++; return; }
      failures.push(`${c.name}: ${field} got ${JSON.stringify(got)} want ${JSON.stringify(want)} (PolicyEngine categories ${c.expected.medicaidCategory})`);
    };
    check("snap", (result("snap")?.annualValue ?? 0) / 12, c.expected.snapMonthly);
    const refs = [...c.household.adults.map((_, i) => adultRef(i)), ...(c.household.children || []).map((_, i) => childRef(i))];
    const med = result("medicaid")?.people ?? [];
    const chip = result("chip")?.people ?? [];
    checkPeople("medicaid", refs.map((r) => med.includes(r)), c.expected.medicaid);
    checkPeople("chip", refs.map((r) => chip.includes(r)), c.expected.chip);
    if (c.expected.acaBhp) {
      const bhp = result("basicHealthProgram")?.people ?? [];
      checkPeople("bhp", refs.map((r) => bhp.includes(r)), c.expected.acaBhp);
    }
    check("aca", result("acaPTC")?.annualValue ?? 0, c.expected.acaPTC, Math.max(5, c.expected.acaPTC * 0.005));
    check("eitc", result("eitc")?.annualValue ?? 0, c.expected.eitc);
    check("ctc", result("ctc")?.annualValue ?? 0, c.expected.ctcValue);
    check("incomeTax", d.tax.incomeTaxBeforeCredits, c.expected.incomeTaxBeforeCredits);
    check("refundableCTC", d.tax.refundableCTC, c.expected.refundableCTC);
    check("cdcc", d.tax.cdcc, c.expected.cdcc);
    const passThrough = (result("snap")?.annualValue ?? 0) > 0 ? subjectToWorkRules(d.h, d.p.snap) : new Set();
    const nextYear = computeMedicaid(d.h, d.p.aca, passThrough);
    checkPeople("acaYearMedicaid", nextYear.people.map((x) => x.medicaid !== null), c.expected.acaMedicaid);
    for (const extra of extraChecks) {
      const r = extra(c, report, d, { check, checkPeople });
      if (r) checked += 0;
    }
  }
  return { cases: golden.cases.length, checked, failures, documented };
}

const files = [
  "BenefitsKit/Tests/BenefitsKitTests/Fixtures/golden.json",
  "BenefitsKit/Tests/BenefitsKitTests/Fixtures/golden-random.json",
  "test/fixtures/golden-states.json",
  "test/fixtures/golden-state-eitc.json",
  "test/fixtures/golden-state-ctc.json",
];
for (const file of files) {
  test(`matches PolicyEngine: ${path.basename(file)}`, { skip: !fs.existsSync(path.join(ROOT, file)) && "fixture not generated" }, () => {
    const r = compare(file);
    console.log(`Golden ${path.basename(file)}: ${r.cases} households, ${r.checked} checks, ${r.failures.length} differences, ${r.documented} documented differences`);
    for (const f of r.failures.slice(0, 60)) console.log("  " + f);
    assert.equal(r.failures.length, 0, `${r.failures.length} differences from PolicyEngine`);
  });
}
