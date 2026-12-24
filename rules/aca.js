// Benefits Finder (web) — the Marketplace premium tax credit (ACA PTC).
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/aca/ptc/aca_ptc_before_filing_gate.py, aca_required_contribution_percentage.py,
// variables/gov/aca/eligibility/aca_magi_fraction.py, aca_ptc_income_eligible.py, aca_fpg.py,
// variables/gov/aca/slspc/slcsp_age_0.py, slcsp_age_curve_multiplier.py, aca_ptc_slcsp.py,
// slcsp_family_tier_category.py, slcsp_family_tier_multiplier.py, and the county benchmark data in
// parameters/gov/hhs/medicaid/geography/*.csv.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/ACA.swift.
//
// Not ported: Vermont's family tiers (New York's are ported), Los Angeles County's ZIP-based rating areas, the
// below-poverty exception for some immigrants, job-based coverage offered to only some family members,
// the cost of the plan actually chosen (the estimate assumes the benchmark silver plan).

import { fpg, alaskaDividend, step, money, percent, householdSize, totalEarnings } from "./common.js";

export function geographyCounty(geo, id, state) {
  if (!id) return null;
  return (geo.counties[state] || []).find((c) => c.id === id) || null;
}

function ageFactor(state, age, p) {
  const curves = ["AL", "DC", "MA", "MN", "MS", "NY", "OR", "UT", "VT"];
  const key = curves.includes(state) ? state.toLowerCase() : "default";
  return p.scale(`gov.aca.age_curves.${key}`).amount(age);
}

/** status: eligible | incomeTooLow | incomeTooHigh | noEnrollees | jobInsurance | notModeled */
export function computeACA(h, p, pPrior, coverage, geo) {
  const state = h.state;
  const steps = [];
  const familyTier = p.bool(`gov.aca.family_tier_states.${state}`);
  if (familyTier && state !== "NY" && state !== "VT") return { status: "notModeled", annualCredit: 0, enrollees: [], steps: [step("aca.step.familyTierState")] };
  if (h.offeredAffordableJobInsurance) return { status: "jobInsurance", annualCredit: 0, enrollees: [], steps: [step("aca.step.jobInsurance")] };
  const magi = totalEarnings(h) + h.annualUnemployment + alaskaDividend(h, p);
  const line = fpg(householdSize(h), state, pPrior);
  const fraction = Math.floor((100 * Math.max(0, magi)) / line) / 100;
  steps.push(step("aca.step.income", money(magi)));
  steps.push(step("aca.step.povertyShare", percent(fraction)));

  const eligibility = p.scale("gov.aca.ptc_income_eligibility");
  const atWhole = Math.max(0, magi) / line <= fraction;
  const incomeEligible = eligibility.amount(fraction) !== 0 || (atWhole && eligibility.amount(fraction, true) !== 0);
  const r = "gov.aca.required_contribution_percentage";
  const thresholds = p.numbers(`${r}.threshold`);
  if (!incomeEligible) {
    const tooLow = fraction < 1;
    steps.push(step(tooLow ? "aca.step.belowPoverty" : "aca.step.abovePoverty", percent(tooLow ? 1 : thresholds[thresholds.length - 1] ?? 4)));
    return { status: tooLow ? "incomeTooLow" : "incomeTooHigh", annualCredit: 0, enrollees: [], steps };
  }
  const initial = p.numbers(`${r}.initial`);
  const final = p.numbers(`${r}.final`);
  let index = 0;
  thresholds.forEach((t, i) => { if (fraction >= t) index = i; });
  index = Math.min(Math.max(index, 0), initial.length - 1);
  const start = thresholds[index];
  const end = index < thresholds.length - 1 ? thresholds[index + 1] : start + 1;
  const position = Math.min(Math.max(end > start ? (fraction - start) / (end - start) : 0, 0), 1);
  const interpolated = initial[index] + position * (final[index] - initial[index]);
  const applicable = Math.floor(interpolated * 10000 + 0.5 + 1e-4) / 10000;
  steps.push(step("aca.step.applicablePercentage", percent(applicable)));
  const expectedContribution = magi * applicable;
  steps.push(step("aca.step.expectedContribution", money(expectedContribution)));

  const enrollees = coverage.people.filter((x) => x.medicaid === null && !x.chip && !x.basicHealthProgram && x.age < 65);
  if (!enrollees.length) return { status: "noEnrollees", annualCredit: 0, enrollees: [], steps: [...steps, step("aca.step.allCovered")] };

  const county = geographyCounty(geo, h.county, state);
  const area = county?.ratingArea ?? 1;
  const year = Number(p.date.slice(0, 4));
  let base;
  if (county?.age40Cents != null && geo.sourceYear <= year) {
    base = county.age40Cents / 100 / ageFactor(state, 40, p);
    if (year > geo.sourceYear) steps.push(step("aca.step.premiumUprated"));
  } else {
    base = p.number(`gov.aca.state_rating_area_cost.${state}.${area}`);
    steps.push(step("aca.step.premiumEstimated"));
  }
  let monthly = 0;
  const childAge = p.number("gov.aca.slcsp.max_child_age");
  if (familyTier) {
    const adults = enrollees.filter((x) => x.age > childAge).length;
    const kids = enrollees.length - adults;
    let tier;
    if (adults === 0) tier = "CHILD_ONLY";
    else if (adults === 1 && kids === 0) tier = "ONE_ADULT";
    else if (kids === 0) tier = "TWO_ADULTS";
    else if (adults === 1) tier = "ONE_ADULT_AND_ONE_OR_MORE_CHILDREN";
    else tier = "TWO_ADULTS_AND_ONE_OR_MORE_CHILDREN";
    // Vermont charges the single rate for each child in child-only coverage (slcsp_family_tier_multiplier.py).
    const key = state.toLowerCase();
    monthly = base * p.number(`gov.aca.family_tier_ratings.${key}.${tier}`) * (state === "VT" && tier === "CHILD_ONLY" ? enrollees.length : 1);
    steps.push(step("aca.step.familyTier"));
  } else {
    const maxChildren = Math.trunc(p.number("gov.aca.max_child_count"));
    // Stable sort, oldest first, as Swift's sorted(by:) on these small arrays (ties keep no particular order but
    // have the same age, so the same price).
    const kids = enrollees.filter((x) => x.age <= childAge).sort((a, b) => b.age - a.age);
    const charged = [...enrollees.filter((x) => x.age > childAge), ...kids.slice(0, maxChildren)];
    for (const person of charged) monthly += base * ageFactor(state, person.age, p);
  }
  const annualBenchmark = monthly * 12;
  steps.push(step("aca.step.benchmark", money(annualBenchmark)));
  const credit = Math.max(0, annualBenchmark - expectedContribution);
  steps.push(step("aca.step.result", money(credit)));
  return { status: credit > 0 ? "eligible" : "incomeTooHigh", annualCredit: credit, enrollees: enrollees.map((x) => x.ref), steps };
}
