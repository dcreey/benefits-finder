// Benefits Finder (web) — the rules engine: PolicyEngine US's rules, ported to JavaScript, run in the browser.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/OnDeviceEngine.swift. Nothing is sent anywhere.

import { ParameterBundle } from "./params.js";
import { normalizeHousehold, step, money, percent } from "./common.js";
import { computeSNAP, subjectToWorkRules } from "./snap.js";
import { computeMedicaid } from "./medicaid.js";
import { computeACA } from "./aca.js";
import { computeTaxCredits } from "./tax-credits.js";
import { computeStateCredits } from "./state-credits.js";

export class Engine {
  /** @param parameters parsed policyengine-parameters.json; @param geography parsed aca-geography.json */
  constructor(parameters, geography) {
    this.parameters = parameters instanceof ParameterBundle ? parameters : new ParameterBundle(parameters);
    this.geography = geography;
    this.extensions = [];
  }

  get rulesVersion() {
    const m = this.parameters.meta;
    return `policyengine-us ${m.version} (${m.commit.slice(0, 7)})`;
  }

  counties(state) { return (this.geography.counties[state] || []).map((c) => c.id); }

  /** Everything the per-program functions return, for tests and for later programs that build on them. */
  details(input) {
    const h = normalizeHousehold(input);
    const P = this.parameters;
    const periods = P.periods;
    const month = Number(periods.snap_month.split("-")[1]);
    const snapYear = periods.snap_month.slice(0, 4);
    const pSnap = P.on(periods.snap_month);
    const snap = computeSNAP(h, pSnap, P.on(periods.snap_fpg_date), P.on(`${snapYear}-01-01`), month);
    const pMed = P.on(`${periods.medicaid_year}-01-01`);
    const health = computeMedicaid(h, pMed);
    const acaP = P.on(`${periods.aca_year}-01-01`);
    const passThrough = snap.monthly > 0 ? subjectToWorkRules(h, pSnap) : new Set();
    const acaHealth = computeMedicaid(h, acaP, passThrough);
    const aca = computeACA(h, acaP, P.on(`${periods.aca_year - 1}-01-01`), acaHealth, this.geography);
    const pTax = P.on(`${periods.tax_year}-01-01`);
    const tax = computeTaxCredits(h, pTax);
    return { h, periods, snap, health, acaHealth, aca, tax, p: { snap: pSnap, medicaid: pMed, aca: acaP, tax: pTax } };
  }

  /** The report the site shows: one result per program. */
  estimate(input) {
    const d = this.details(input);
    const { h, snap, health, acaHealth, aca, tax } = d;
    const results = [];
    results.push({ program: "snap", eligibility: snap.eligible ? "likely" : "unlikely", annualValue: snap.monthly * 12, showMonthly: true,
      people: [], steps: snap.steps, notes: [...(snap.workRuleExcluded.length ? ["note.snap.workRule"] : []), "note.snap.assumptions"] });

    const medicaidSteps = [step("health.step.income", money(health.magi))];
    const chipSteps = [...medicaidSteps];
    for (const person of health.people) {
      medicaidSteps.push(step("health.step.incomeShare", percent(person.incomeRatio), person.ref));
      if (person.medicaid) medicaidSteps.push(step(`medicaid.category.${person.medicaid}`, percent(person.limit ?? 0), person.ref));
      else {
        medicaidSteps.push(step("medicaid.step.notEligible", person.limit != null ? percent(person.limit) : undefined, person.ref));
        if (person.age >= 65) medicaidSteps.push(step("medicaid.step.seniorNotEstimated", undefined, person.ref));
      }
      if (person.chip) chipSteps.push(step("chip.step.eligible", percent(person.limit ?? 0), person.ref));
    }
    const medicaidPeople = health.people.filter((x) => x.medicaid).map((x) => x.ref);
    const chipPeople = health.people.filter((x) => x.chip).map((x) => x.ref);
    const seniorNotEstimated = health.people.some((x) => !x.medicaid && x.age >= 65);
    const medicaid = { program: "medicaid", eligibility: medicaidPeople.length ? "likely" : seniorNotEstimated ? "notEstimated" : "unlikely",
      people: medicaidPeople, steps: medicaidSteps, notes: ["note.medicaid.assumptions"] };
    results.push(medicaid);
    if (h.children.length) {
      results.push({ program: "chip", eligibility: chipPeople.length ? "likely" : "unlikely", people: chipPeople, steps: chipSteps, notes: ["note.chip.assumptions"] });
    }
    // The Basic Health Program enrolls all year, so it uses the rules for the coverage year (the same as now): New York's
    // Essential Plan went back to 200% of the poverty line on July 1, 2026 (DECISIONS D34).
    const bhpPeople = acaHealth.people.filter((x) => x.basicHealthProgram);
    let bhpStates = [];
    try { bhpStates = d.p.aca.strings("gov.hhs.basic_health_program.eligibility.active_states"); } catch { /* none */ }
    if (bhpStates.includes(h.state)) {
      results.push({ program: "basicHealthProgram", eligibility: bhpPeople.length ? "likely" : "unlikely", people: bhpPeople.map((x) => x.ref),
        steps: [step("health.step.income", money(acaHealth.magi)), ...bhpPeople.map((x) => step("bhp.step.eligible", percent(x.limit ?? 0), x.ref))],
        notes: ["note.bhp.assumptions"] });
    }
    const losesNextYear = acaHealth.people.filter((x) => x.workRule && medicaidPeople.includes(x.ref));
    if (losesNextYear.length) {
      for (const x of losesNextYear) medicaid.steps.push(step("medicaid.step.workRuleNextYear", undefined, x.ref));
      medicaid.notes.unshift("note.medicaid.workRule");
    }
    results.push({ program: "acaPTC", eligibility: aca.status === "notModeled" ? "notEstimated" : aca.annualCredit > 0 ? "likely" : "unlikely",
      annualValue: aca.annualCredit, people: aca.enrollees, steps: aca.steps, notes: ["note.aca.assumptions"] });

    results.push({ program: "eitc", eligibility: tax.eitc > 0 ? "likely" : "unlikely", annualValue: tax.eitc, people: [], steps: tax.eitcSteps, notes: ["note.tax.assumptions"] });
    if (h.children.length) {
      results.push({ program: "ctc", eligibility: tax.ctcValue > 0 ? "likely" : "unlikely", annualValue: tax.ctcValue, people: [], steps: tax.ctcSteps, notes: ["note.tax.assumptions"] });
    }
    if (h.monthlyChildCare > 0 && h.children.length) {
      results.push({ program: "cdcc", eligibility: tax.cdcc > 0 ? "likely" : "unlikely", annualValue: tax.cdcc, people: [], steps: tax.cdccSteps, notes: ["note.tax.assumptions"] });
    }
    results.push(...computeStateCredits(h, d.p.tax, tax, this.parameters));
    for (const ext of this.extensions) results.push(...ext(d, results));
    const total = results.filter((r) => r.eligibility === "likely" && typeof r.annualValue === "number").reduce((a, r) => a + r.annualValue, 0);
    return { rulesVersion: this.rulesVersion, periods: d.periods, results, totalAnnualValue: total };
  }
}
