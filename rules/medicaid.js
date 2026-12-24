// Benefits Finder (web) — Medicaid and CHIP eligibility (the income-based "MAGI" groups) and Basic Health Programs.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/hhs/medicaid/eligibility/categories/ (infant, young_child, older_child, young_adult, adult,
// parent, pregnant: the *_fc.py income tests and *_nfc.py non-financial tests), medicaid_category.py,
// variables/gov/hhs/medicaid/income/medicaid_income_level.py, medicaid_household_size.py,
// medicaid_household_pregnancies.py, medicaid_work_requirement_eligible.py,
// variables/gov/hhs/chip/is_chip_eligible_child.py, chip_household_size.py,
// variables/gov/hhs/basic_health_program/is_basic_health_program_eligible.py.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/Medicaid.swift.
//
// Not ported: immigration rules, SSI recipients, seniors and people with disabilities (non-MAGI groups),
// medically needy, state-specific schedules that override the percentage limits, special child groups,
// children with other coverage, CHIP for pregnant people where a state uses it.

import { fpg, ceilCents, alaskaDividend, stateGroup, adultRef, childRef, isAdultRef, refIndex, householdSize, totalEarnings } from "./common.js";

/**
 * @param snapPassThrough Set of adult refs exempt from Medicaid's work requirement through SNAP's work rules.
 * @returns {{people: Array, magi: number}}
 */
export function computeMedicaid(h, p, snapPassThrough = new Set()) {
  const state = h.state;
  const c = "gov.hhs.medicaid.eligibility.categories";
  const magi = totalEarnings(h) + h.annualUnemployment + alaskaDividend(h, p);
  const taxUnitSize = householdSize(h);
  const pregnancies = h.adults.filter((a) => a.isPregnant).length;
  const otherCap = Math.min(1, p.number(`gov.hhs.medicaid.household.pregnant_member_expected_children_cap.${state}`));
  const chipCap = Math.min(1, p.number(`gov.hhs.chip.household.pregnant_member_expected_children_cap.${state}`));
  const dependentChildAge = p.number(`${c}.parent.dependent_child.age_limit.${state}`);
  const hasDependentChild = h.children.some((k) => k.age < dependentChildAge);
  // States that still require "deprivation" cover only single-parent households in the parent group
  // (is_parent_for_medicaid_nfc.py).
  const requiresDeprivation = p.boolOr(`${c}.parent.requires_deprivation.${state}`, false);
  const parentGroupOpen = hasDependentChild && (!requiresDeprivation || h.adults.length === 1);

  const eligible = (limit, size) => {
    if (!Number.isFinite(limit)) return limit > 0;
    const monthly = ceilCents((fpg(size, state, p) * limit) / 12);
    return magi <= monthly * 12;
  };

  const members = [
    ...h.adults.map((a, i) => [adultRef(i), a.age, a.isPregnant]),
    ...h.children.map((k, i) => [childRef(i), k.age, false]),
  ];
  const people = [];
  for (const [ref, age, pregnant] of members) {
    const ownExpected = pregnant ? 1 : 0;
    const fromOthers = Math.trunc(otherCap) * (pregnancies - ownExpected);
    const size = taxUnitSize + ownExpected + fromOthers;
    const chipSize = taxUnitSize + ownExpected + Math.trunc(chipCap) * (pregnancies - ownExpected);
    const povertyLine = fpg(size, state, p);
    let category = null;
    let usedLimit = null;
    const test = (cat, limitPath) => {
      if (category !== null) return;
      const limit = p.number(limitPath);
      if (eligible(limit, size)) { category = cat; usedLimit = limit; } else if (usedLimit === null) usedLimit = limit;
    };
    const infantAge = p.number(`${c}.infant.age_range.${state === "CA" ? "in_ca" : "other"}`);
    if (age < infantAge) test("infant", `${c}.infant.income_limit.${state}`);
    if (p.scale(`${c}.young_child.age_range`).amount(age) !== 0) test("youngChild", `${c}.young_child.income_limit.${state}`);
    if (p.scale(`${c}.older_child.age_range`).amount(age) !== 0) test("olderChild", `${c}.older_child.income_limit.${state}`);
    if (pregnant) test("pregnant", `${c}.pregnant.income_limit.${state}`);
    if (isAdultRef(ref) && parentGroupOpen) test("parent", `${c}.parent.income_limit.${state}`);
    if (p.scale(`${c}.young_adult.age_range`).amount(age) !== 0) test("youngAdult", `${c}.young_adult.income_limit.${state}`);
    if (p.scale(`${c}.adult.age_range`).amount(age) !== 0) test("adult", `${c}.adult.income_limit.${state}`);
    // Oregon's Medicaid expansion CHIP group for children (is_or_child_for_medicaid_expansion_chip.py), after the
    // mandatory groups: the listed monthly limit and the per-person increment are rounded separately.
    const o = "gov.states.or.oha.medicaid.expansion_chip";
    if (category === null && state === "OR" && p.has(o) && age < p.number(`${o}.max_age`)) {
      const additional = p.number(`gov.hhs.fpg.additional_person.${stateGroup(state)}`);
      const extra = Math.max(size - p.number(`${o}.max_household_size`), 0);
      const rate = p.number(`${o}.income_limit`) / 12;
      const monthly = ceilCents((povertyLine - extra * additional) * rate) + extra * ceilCents(additional * rate);
      if (magi <= monthly * 12) { category = "orChild"; usedLimit = p.number(`${o}.income_limit`); }
    }

    // The community engagement (work) requirement for the adult group, from 2027.
    let workRule = false;
    const w = "gov.hhs.medicaid.eligibility.work_requirements";
    if (category === "adult" && p.has(`${w}.applies`) && p.bool(`${w}.applies`) && p.scale(`${w}.age_range`).amount(age) !== 0 && !pregnant) {
      const dependentAge = p.number(`${w}.dependent_age_limit`);
      const hasChild = h.children.some((k) => k.age <= dependentAge);
      const threshold = p.number(`${w}.monthly_hours_threshold`);
      const hours = isAdultRef(ref) ? (h.adults[refIndex(ref)].weeklyHours * 52) / 12 : 0;
      const incomeOK = magi >= p.number("gov.dol.minimum_wage") * threshold * 12;
      if (!(hasChild || hours >= threshold || incomeOK || snapPassThrough.has(ref))) { category = null; workRule = true; }
    }

    let chip = false;
    if (category === null && age < p.number("gov.hhs.chip.child.max_age")) {
      const limit = p.number(`gov.hhs.chip.child.income_limit.${state}`);
      if (limit > 0 && eligible(limit, chipSize)) { chip = true; usedLimit = limit; }
    }
    let bhp = false;
    const b = "gov.hhs.basic_health_program.eligibility";
    if (category === null && !chip && p.has(b) && p.strings(`${b}.active_states`).includes(state) && !h.offeredAffordableJobInsurance
      && age >= p.number(`${b}.min_age`) && age < p.number(`${b}.max_age`)) {
      const expanded = p.strings(`${b}.expanded_income_limit_states`).includes(state);
      const limit = p.number(`${b}.${expanded ? "expanded_income_limit" : "income_limit"}`);
      const level = magi / povertyLine;
      if (level >= p.number(`${b}.income_floor`) && level <= limit) { bhp = true; usedLimit = limit; }
    }
    people.push({ ref, age, medicaid: category, chip, incomeRatio: magi / povertyLine, limit: usedLimit, householdSize: size, workRule, basicHealthProgram: bhp });
  }
  return { people, magi };
}
