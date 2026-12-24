// Benefits Finder (web) — shared pieces of the rules.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2):
// variables/gov/hhs/tax_unit_fpg.py (fpg), variables/household/.../state_group.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/Common.swift.

/** Poverty-guideline geography: Alaska and Hawaii have their own guidelines. */
export function stateGroup(state) {
  return state === "AK" || state === "HI" ? state : "CONTIGUOUS_US";
}

/** Annual federal poverty guideline for a household size. */
export function fpg(size, state, p) {
  const g = stateGroup(state);
  return p.number(`gov.hhs.fpg.first_person.${g}`) + p.number(`gov.hhs.fpg.additional_person.${g}`) * (size - 1);
}

/** Swift's `.rounded()`: to the nearest whole number, halves away from zero. */
export function round(x) {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}
export function roundCents(x) { return round(x * 100) / 100; }
/** Round half up to whole dollars after rounding to cents (SNAP net income). */
export function roundHalfUp(x) { return Math.floor(roundCents(x) + 0.5); }
/** Ceiling after rounding to cents, so float noise doesn't add a dollar. */
export function ceilCents(x) { return Math.ceil(roundCents(x)); }

/** A step of "how it was worked out". `value`: {money}|{percent}|{count}|{yes}|{text}|undefined. */
export function step(key, value, person) {
  const s = { key };
  if (value !== undefined) s.value = value;
  if (person !== undefined) s.person = person;
  return s;
}
export const money = (v) => ({ money: v });
export const percent = (v) => ({ percent: v });
export const count = (v) => ({ count: v });
export const yes = (v) => ({ yes: v });

/** People are referred to as "adult0", "child1" (index within adults or children). */
export const adultRef = (i) => `adult${i}`;
export const childRef = (i) => `child${i}`;
export const isAdultRef = (r) => r.startsWith("adult");
export const refIndex = (r) => Number(r.replace(/^\D+/, ""));

/**
 * Alaska's Permanent Fund Dividend for the adults (ak_permanent_fund_dividend.py): PolicyEngine pays it to every
 * Alaska resident by default. It is taxable income for the adults' return, so it counts in AGI and MAGI for tax
 * credits, Marketplace credits and Medicaid, but not for SNAP. A child's dividend isn't on the parents' return.
 */
export function alaskaDividend(h, p) {
  if (h.state !== "AK") return 0;
  return h.adults.length * p.numberOr("gov.states.ak.dor.permanent_fund_dividend", 0);
}

export function householdSize(h) { return h.adults.length + (h.children || []).length; }
export function totalEarnings(h) { return h.adults.reduce((a, x) => a + (x.annualEarnings || 0), 0); }
export function isMarriedCouple(h) { return h.adults.length === 2; }

/** Fills in defaults the way the Swift decoder does. */
export function normalizeHousehold(h) {
  return {
    state: h.state,
    county: h.county ?? null,
    adults: (h.adults || []).map((a) => ({
      age: a.age, annualEarnings: a.annualEarnings ?? 0, isPregnant: a.isPregnant ?? false, weeklyHours: a.weeklyHours ?? 0,
    })),
    children: (h.children || []).map((c) => ({ age: c.age })),
    annualUnemployment: h.annualUnemployment ?? 0,
    monthlyRent: h.monthlyRent ?? 0,
    paysHeatingOrCooling: h.paysHeatingOrCooling ?? false,
    monthlyChildCare: h.monthlyChildCare ?? 0,
    savings: h.savings ?? 0,
    offeredAffordableJobInsurance: h.offeredAffordableJobInsurance ?? false,
    monthlyMedicalCostsOlder: h.monthlyMedicalCostsOlder ?? 0,
  };
}
