// Benefits Finder (web) — federal Earned Income Tax Credit, Child Tax Credit and Child and Dependent Care Credit.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/irs/credits/earned_income/ (eitc.py, eitc_phased_in.py, eitc_reduction.py, eitc_maximum.py,
// eitc_phase_out_start.py, eligibility/eitc_childless_age_eligible.py), variables/gov/irs/credits/ctc/
// (ctc.py, ctc_value.py, maximum/individual/*.py, phase_out/*.py, refundable/refundable_ctc.py,
// refundable/ctc_phase_in.py, refundable/ctc_refundable_maximum.py, refundable/ctc_limiting_tax_liability.py),
// variables/gov/irs/credits/cdcc/, and the regular income tax (variables/gov/irs/tax/, standard and senior
// deductions).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/TaxCredits.swift.
//
// Not ported: investment income, self-employment, students aged 19-23 as qualifying children, the
// identification (SSN) rules, other credits that come before the CTC, the deductions for tips, overtime and
// car-loan interest, itemized deductions.

import { alaskaDividend, step, money, percent, count, isMarriedCouple, totalEarnings } from "./common.js";

export function computeTaxCredits(h, p) {
  const qualifyingChildAge = 19;
  const married = isMarriedCouple(h);
  const eitcChildren = h.children.filter((c) => c.age < qualifyingChildAge).length;
  const filingStatus = married ? "JOINT" : eitcChildren > 0 ? "HEAD_OF_HOUSEHOLD" : "SINGLE";
  const earned = totalEarnings(h);
  const agi = earned + h.annualUnemployment + alaskaDividend(h, p);

  const sd = "gov.irs.deductions.standard";
  let deduction = p.number(`${sd}.amount.${filingStatus}`);
  const agedThreshold = p.number(`${sd}.aged_or_blind.age_threshold`);
  const aged = h.adults.filter((a) => a.age >= agedThreshold).length;
  deduction += aged * p.number(`${sd}.aged_or_blind.amount.${filingStatus}`);
  if (aged > 0 && p.has("gov.irs.deductions.senior_deduction.amount")) {
    const s = "gov.irs.deductions.senior_deduction";
    const phaseOut = p.scale(`${s}.phase_out_rate.${married ? "joint" : "other"}`).marginal(agi);
    deduction += Math.max(0, aged * p.number(`${s}.amount`) - phaseOut);
  }
  const taxable = Math.max(0, agi - deduction);
  let tax = 0;
  let lower = 0;
  for (let i = 1; i <= 7; i++) {
    const rate = p.number(`gov.irs.income.bracket.rates.${i}`);
    const upper = p.number(`gov.irs.income.bracket.thresholds.${i}.${filingStatus}`);
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }

  // CDCC
  const cd = "gov.irs.credits.cdcc";
  const childCareAge = p.numberOr(`${cd}.eligibility.child_age`, 13);
  const careKids = h.children.filter((c) => c.age < childCareAge).length;
  const cappedKids = Math.min(careKids, p.number(`${cd}.eligibility.max`));
  const careExpenses = h.monthlyChildCare * 12;
  let cdcc = 0;
  let cdccSteps = [];
  if (careKids > 0 && careExpenses > 0) {
    const limit = p.number(`${cd}.max`) * cappedKids;
    const earningsLimit = married ? Math.min(h.adults[0].annualEarnings, h.adults[1].annualEarnings) : earned;
    const relevant = Math.min(Math.min(careExpenses, limit), earningsLimit);
    const po = `${cd}.phase_out`;
    const increments = Math.ceil(Math.max(0, agi - p.number(`${po}.start`)) / p.number(`${po}.increment`));
    const firstRate = Math.max(p.number(`${po}.min`), p.number(`${po}.max`) - increments * p.number(`${po}.rate`));
    let rate;
    if (p.bool(`${po}.amended_structure.applies`)) {
      const a = `${po}.amended_structure`;
      const second = Math.ceil(Math.max(0, agi - p.number(`${a}.second_start.${filingStatus}`)) / p.number(`${a}.second_increment.${filingStatus}`));
      rate = Math.max(p.number(`${a}.second_min`), firstRate - second * p.number(`${po}.rate`));
    } else {
      const second = Math.ceil(Math.max(0, agi - p.number(`${po}.second_start`)) / p.number(`${po}.increment`));
      rate = Math.max(0, firstRate - second * p.number(`${po}.rate`));
    }
    const potential = relevant * rate;
    cdcc = Math.min(potential, Math.max(0, tax));
    cdccSteps = [step("cdcc.step.expenses", money(careExpenses)), step("cdcc.step.counted", money(relevant)),
      step("cdcc.step.rate", percent(rate)), step("cdcc.step.potential", money(potential)),
      step("cdcc.step.taxLimit", money(Math.max(0, tax))), step("cdcc.step.result", money(cdcc))];
  }

  // EITC
  const e = "gov.irs.credits.eitc";
  const eitcSteps = [step("eitc.step.children", count(eitcChildren)), step("eitc.step.earnings", money(earned))];
  const minAge = p.number(`${e}.eligibility.age.min`);
  const maxAge = p.number(`${e}.eligibility.age.max`);
  const childlessAgeOK = h.adults.some((a) => a.age >= minAge && a.age <= maxAge);
  let eitc = 0;
  let eitcMaximum = 0;
  let eitcPhasedIn = 0;
  if (eitcChildren > 0 || childlessAgeOK) {
    const n = Math.min(eitcChildren, 3);
    const maximum = p.scale(`${e}.max`).amount(n);
    const phasedIn = Math.min(maximum, earned * p.scale(`${e}.phase_in_rate`).amount(n));
    const start = p.scale(`${e}.phase_out.start`).amount(n) + (married ? p.scale(`${e}.phase_out.joint_bonus`).amount(n) : 0);
    const reduction = p.scale(`${e}.phase_out.rate`).amount(n) * Math.max(0, Math.max(earned, agi) - start);
    eitc = Math.max(0, Math.min(phasedIn, Math.max(0, maximum - reduction)));
    eitcMaximum = maximum;
    eitcPhasedIn = phasedIn;
    eitcSteps.push(step("eitc.step.maximum", money(maximum)), step("eitc.step.phasedIn", money(phasedIn)),
      step("eitc.step.phaseOutStart", money(start)), step("eitc.step.reduction", money(reduction)));
  } else {
    eitcSteps.push(step("eitc.step.ageRule"));
  }
  eitcSteps.push(step("eitc.step.result", money(eitc)));

  // CTC
  const c = "gov.irs.credits.ctc";
  const base = p.scale(`${c}.amount.base`);
  const childAmounts = [];
  let otherDependents = 0;
  for (const child of h.children) {
    if (!(child.age < qualifyingChildAge)) continue;
    const amount = base.amount(child.age);
    if (amount > 0) childAmounts.push(amount); else otherDependents += p.number(`${c}.amount.adult_dependent`);
  }
  const maximum = childAmounts.reduce((a, b) => a + b, 0) + otherDependents;
  const threshold = p.number(`${c}.phase_out.threshold.${filingStatus}`);
  const increments = Math.ceil(Math.max(0, agi - threshold) / p.number(`${c}.phase_out.increment`));
  const ctc = Math.max(0, maximum - increments * p.number(`${c}.phase_out.amount`));
  const individualMax = p.number(`${c}.refundable.individual_max`);
  const refundableMax = childAmounts.reduce((a, b) => a + Math.min(b, individualMax), 0);
  let phaseIn = p.number(`${c}.refundable.phase_in.rate`) * Math.max(0, earned - p.number(`${c}.refundable.phase_in.threshold`));
  if (childAmounts.length >= p.number(`${c}.refundable.phase_in.min_children_for_ss_taxes_minus_eitc`)) {
    const payrollRate = p.number("gov.irs.payroll.social_security.rate.employee") + p.number("gov.irs.payroll.medicare.rate.employee");
    phaseIn = Math.max(phaseIn, Math.max(0, earned * payrollRate - eitc));
  }
  const limitingTax = Math.max(0, tax - cdcc);
  const refundable = Math.min(Math.min(refundableMax, ctc), Math.min(ctc, limitingTax + phaseIn) - Math.min(ctc, limitingTax));
  const ctcValue = Math.min(ctc, limitingTax + refundable);
  const ctcSteps = [step("ctc.step.children", count(childAmounts.length)), step("ctc.step.maximum", money(maximum)),
    step("ctc.step.taxBeforeCredits", money(tax)), step("ctc.step.refundable", money(refundable)), step("ctc.step.result", money(ctcValue))];
  return {
    filingStatus, agi, earned, taxableIncome: taxable, incomeTaxBeforeCredits: tax, eitc, eitcMaximum, eitcPhasedIn, eitcChildren, eitcSteps,
    ctcValue, ctcMaximum: maximum, refundableCTC: refundable, ctcSteps, ctcChildren: childAmounts.length, cdcc, cdccSteps,
  };
}
