// Benefits Finder (web) — SNAP (food assistance), monthly.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified to the households the site asks
// about. Source files: variables/gov/usda/snap/ (snap_federal_allotment_before_eligibility.py,
// snap_max_allotment.py, snap_min_allotment.py, snap_expected_contribution.py, snap_region.py,
// snap_utility_region.py, income/snap_net_income.py, income/snap_income_standard_helpers.py,
// income/deductions/*.py, income/deductions/shelter/*.py, eligibility/is_snap_eligible.py,
// eligibility/meets_snap_*_test.py, eligibility/work_requirements/*.py) and variables/gov/hhs/tanf/non_cash/
// (broad-based categorical eligibility).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/PolicyEngine/SNAP.swift, extended to every state
// (Alaska's regions; see DECISIONS.md).
//
// Not ported (the site doesn't ask, or assumes): immigration and student rules, exemptions from the ABAWD time
// limit other than age, pregnancy, unemployment benefits and work, disability (only age 60+ makes a household
// "elderly or disabled"), medical costs of people with disabilities, child support and homeless deductions,
// limited and individual utility allowances, SSI and TANF cash assistance (and their categorical eligibility).

import { stateGroup, roundHalfUp, roundCents, ceilCents, round, step, money, count, yes, adultRef, childRef, householdSize } from "./common.js";

/** SNAP's benefit region (snap_region.py): Alaska is priced as urban Alaska. */
export function snapRegion(state) {
  const g = stateGroup(state);
  return g === "AK" ? "AK_URBAN" : g;
}

const AK_REGIONS = {
  AK_C: ["ANCHORAGE_MUNICIPALITY_AK", "MATANUSKA_SUSITNA_BOROUGH_AK"],
  AK_N: ["COPPER_RIVER_CENSUS_AREA_AK", "DENALI_BOROUGH_AK", "FAIRBANKS_NORTH_STAR_BOROUGH_AK", "NORTH_SLOPE_BOROUGH_AK",
    "SOUTHEAST_FAIRBANKS_CENSUS_AREA_AK", "YUKON_KOYUKUK_CENSUS_AREA_AK"],
  AK_NW: ["NOME_CENSUS_AREA_AK", "NORTHWEST_ARCTIC_BOROUGH_AK"],
  AK_SC: ["ALEUTIANS_EAST_BOROUGH_AK", "ALEUTIANS_WEST_CENSUS_AREA_AK", "CHUGACH_CENSUS_AREA_AK", "KENAI_PENINSULA_BOROUGH_AK",
    "KODIAK_ISLAND_BOROUGH_AK"],
  AK_SE: ["HAINES_BOROUGH_AK", "JUNEAU_CITY_AND_BOROUGH_AK", "KETCHIKAN_GATEWAY_BOROUGH_AK", "PETERSBURG_BOROUGH_AK",
    "SITKA_CITY_AND_BOROUGH_AK", "HOONAH_ANGOON_CENSUS_AREA_AK", "PRINCE_OF_WALES_HYDER_CENSUS_AREA_AK",
    "SKAGWAY_MUNICIPALITY_AK", "WRANGELL_CITY_AND_BOROUGH_AK", "YAKUTAT_CITY_AND_BOROUGH_AK"],
  AK_SW: ["BETHEL_CENSUS_AREA_AK", "BRISTOL_BAY_BOROUGH_AK", "DILLINGHAM_CENSUS_AREA_AK", "KUSILVAK_CENSUS_AREA_AK",
    "LAKE_AND_PENINSULA_BOROUGH_AK"],
};

/** SNAP utility region (snap_utility_region.py): the state, except Alaska (6 regions) and New York (3). */
export function utilityRegion(h) {
  if (h.state === "AK") {
    for (const [r, list] of Object.entries(AK_REGIONS)) if (list.includes(h.county)) return r;
    return "AK_C";
  }
  if (h.state !== "NY") return h.state;
  if (["NEW_YORK_COUNTY_NY", "KINGS_COUNTY_NY", "QUEENS_COUNTY_NY", "BRONX_COUNTY_NY", "RICHMOND_COUNTY_NY"].includes(h.county)) return "NY_NYC";
  if (["NASSAU_COUNTY_NY", "SUFFOLK_COUNTY_NY"].includes(h.county)) return "NY_NAS";
  return "NY_ONY";
}

/** Adults (and 18-year-olds) left out of the SNAP household by the ABAWD time limit. */
export function workRuleExcluded(h, p) {
  const a = "gov.usda.snap.work_requirements.abawd";
  if (!p.bool(`${a}.in_effect`)) return [];
  const state = h.state;
  const waivedStates = p.strings(`${a}.waived_states`);
  const countyKey = `${a}.waived_counties.${state.toLowerCase()}`;
  const waivedCounties = p.has(countyKey) ? p.strings(countyKey) : [];
  if (waivedStates.includes(state) || (h.county != null && waivedCounties.includes(h.county))) return [];
  const childAge = p.number(`${a}.age_threshold.dependent`);
  const ages = [...h.adults.map((x) => x.age), ...h.children.map((x) => x.age)];
  if (ages.some((x) => x < childAge)) return [];
  const exemptAge = p.scale(`${a}.age_threshold.exempted`);
  const monthlyHours = p.number(`${a}.monthly_hours_threshold`);
  const g = "gov.usda.snap.work_requirements.general";
  const weeklyHoursThreshold = p.number(`${g}.weekly_hours_threshold`);
  const weeklyEarningsThreshold = p.number("gov.dol.minimum_wage") * weeklyHoursThreshold;
  const out = [];
  h.adults.forEach((adult, i) => {
    const receivesUI = i === 0 && h.annualUnemployment > 0;
    const employedExempt = adult.weeklyHours >= weeklyHoursThreshold || adult.annualEarnings / 52 >= weeklyEarningsThreshold;
    const exempt = exemptAge.amount(adult.age) !== 0 || adult.isPregnant || receivesUI || employedExempt;
    const working = (adult.weeklyHours * 52) / 12 >= monthlyHours;
    if (!exempt && !working) out.push(adultRef(i));
  });
  h.children.forEach((child, i) => { if (exemptAge.amount(child.age) === 0) out.push(childRef(i)); });
  return out;
}

/** Adults subject to SNAP's general work rules or the ABAWD time limit (Medicaid work-requirement pass-through). */
export function subjectToWorkRules(h, p) {
  const g = "gov.usda.snap.work_requirements.general";
  const a = "gov.usda.snap.work_requirements.abawd";
  const generalAge = p.scale(`${g}.age_threshold.exempted`);
  const youngChild = p.number(`${g}.age_threshold.caring_dependent_child`);
  const hasYoungChild = h.children.some((c) => c.age < youngChild);
  const weeklyHoursThreshold = p.number(`${g}.weekly_hours_threshold`);
  const weeklyEarningsThreshold = p.number("gov.dol.minimum_wage") * weeklyHoursThreshold;
  const abawdChild = p.number(`${a}.age_threshold.dependent`);
  const hasABAWDChild = [...h.adults.map((x) => x.age), ...h.children.map((x) => x.age)].some((x) => x < abawdChild);
  const abawdAge = p.scale(`${a}.age_threshold.exempted`);
  const out = new Set();
  h.adults.forEach((adult, i) => {
    const receivesUI = i === 0 && h.annualUnemployment > 0;
    const employed = adult.weeklyHours >= weeklyHoursThreshold || adult.annualEarnings / 52 >= weeklyEarningsThreshold;
    const nonAgeExempt = hasYoungChild || receivesUI || employed;
    const subjectGeneral = generalAge.amount(adult.age) === 0 && !nonAgeExempt;
    const abawdExempt = abawdAge.amount(adult.age) !== 0 || adult.isPregnant || nonAgeExempt;
    const subjectABAWD = !hasABAWDChild && !abawdExempt;
    if (subjectGeneral || subjectABAWD) out.add(adultRef(i));
  });
  return out;
}

/**
 * @param p parameters in the SNAP month; pF on the date the poverty lines are re-based; pJ on January 1 of that year.
 * @returns {{eligible, monthly, steps, workRuleExcluded, grossIncome}}
 */
export function computeSNAP(h, p, pF, pJ, monthNumber) {
  const state = h.state;
  const group = stateGroup(state);
  const region = snapRegion(state);
  const excluded = workRuleExcluded(h, p);
  const size = householdSize(h);
  const n = size - excluded.length;
  const steps = excluded.map((ref) => step("snap.step.workRule", undefined, ref));
  steps.push(step("snap.step.size", count(n)));
  if (n === 0) {
    steps.push(step("snap.step.result", yes(false)));
    return { eligible: false, monthly: 0, steps, workRuleExcluded: excluded, grossIncome: 0 };
  }

  const fraction = n / size;
  const share = (ref) => (excluded.includes(ref) ? fraction : 1);
  const earned = h.adults.reduce((acc, a, i) => acc + a.annualEarnings * share(adultRef(i)), 0) / 12;
  const unearned = (h.annualUnemployment * share(adultRef(0))) / 12;
  const expenseShare = Math.max(1 - (excluded.length * (1 - fraction)) / size, 0);
  const gross = earned + unearned;
  steps.push(step("snap.step.grossIncome", money(gross)));

  const elderlyAge = p.number("gov.usda.elderly_age_threshold");
  const elderlyOrDisabled = h.adults.some((a, i) => !excluded.includes(adultRef(i)) && a.age >= elderlyAge);

  const d = "gov.usda.snap.income.deductions";
  const standard = p.number(`${d}.standard.${group}.${Math.min(Math.max(n, 1), 6)}`);
  const earnedDeduction = earned * p.number(`${d}.earned_income`);
  const careDeduction = h.monthlyChildCare * expenseShare;
  let medicalDeduction = 0;
  if (elderlyOrDisabled && h.monthlyMedicalCostsOlder > 0) {
    const m = `${d}.excess_medical_expense`;
    const excess = Math.max(h.monthlyMedicalCostsOlder - p.number(`${m}.disregard`), 0);
    const standardMedical = excess > 0 ? p.numberOr(`${m}.standard.${state}`, 0) : 0;
    medicalDeduction = Math.max(excess, standardMedical);
  }
  const preShelter = Math.max(gross - standard - earnedDeduction - careDeduction - medicalDeduction, 0);

  const alwaysStandard = p.boolOr(`${d}.utility.always_standard.${state}`, false);
  const heatAndEatNeedsElderly = p.bool(`${d}.utility.heat_and_eat_requires_elderly_disabled`);
  const deemed = alwaysStandard && (!heatAndEatNeedsElderly || elderlyOrDisabled);
  let utility = 0;
  if (h.paysHeatingOrCooling || deemed) {
    const sizeStates = p.strings(`${d}.utility.standard.by_household_size.states`);
    if (sizeStates.includes(state)) {
      utility = p.number(`${d}.utility.standard.by_household_size.amount.${state}.${Math.max(1, Math.min(10, n))}`);
    } else {
      utility = p.number(`${d}.utility.standard.main.${utilityRegion(h)}`);
    }
  }
  const s = `${d}.excess_shelter_expense`;
  const housing = h.monthlyRent * expenseShare + utility;
  const uncappedShelter = Math.max(housing - p.number(`${s}.income_share_disregard`) * preShelter, 0);
  const shelterCap = p.number(`${s}.cap.${region}`);
  const shelter = elderlyOrDisabled ? uncappedShelter : Math.min(uncappedShelter, shelterCap);

  steps.push(step("snap.step.standardDeduction", money(standard)));
  if (earnedDeduction > 0) steps.push(step("snap.step.earnedDeduction", money(earnedDeduction)));
  if (careDeduction > 0) steps.push(step("snap.step.childCareDeduction", money(careDeduction)));
  if (medicalDeduction > 0) steps.push(step("snap.step.medicalDeduction", money(medicalDeduction)));
  if (utility > 0) steps.push(step("snap.step.utilityAllowance", money(utility)));
  if (shelter > 0) steps.push(step("snap.step.shelterDeduction", money(shelter)));

  const net = roundHalfUp(Math.max(0, gross - (standard + earnedDeduction + careDeduction + medicalDeduction + shelter)));
  steps.push(step("snap.step.netIncome", money(net)));

  const l = "gov.usda.snap.income.limit";
  const first = pF.number(`gov.hhs.fpg.first_person.${group}`) / 12;
  const increment = pF.number(`gov.hhs.fpg.additional_person.${group}`) / 12;
  const threshold = Math.trunc(p.number(`${l}.increment_household_size_threshold`));
  const standardFor = (rate) => {
    const extra = Math.max(n - threshold, 0);
    const thresholdSizeFPG = first + increment * (n - 1) - extra * increment;
    return ceilCents(rate * thresholdSizeFPG) + extra * ceilCents(rate * increment);
  };
  const grossLimit = standardFor(p.number(`${l}.gross`));
  const netLimit = standardFor(p.number(`${l}.net`));
  const meetsGross = elderlyOrDisabled || gross <= grossLimit;
  const meetsNet = net <= netLimit;
  const assetLimit = p.number(`gov.usda.snap.asset_test.limit.${elderlyOrDisabled ? "elderly_disabled" : "standard"}`);
  const meetsAssets = h.savings <= assetLimit;

  // Broad-based categorical eligibility (the "TANF non-cash" route most states use).
  const t = "gov.hhs.tanf.non_cash";
  const startMonth = p.number(`${t}.income_limit.fpg_year_start_month.${state}`);
  if (monthNumber < startMonth) throw new Error(`previous-year guidelines needed for ${state}`);
  const tanfFPG = (pJ.number(`gov.hhs.fpg.first_person.${group}`) + pJ.number(`gov.hhs.fpg.additional_person.${group}`) * (n - 1)) / 12;
  let bbceRate = p.number(`${t}.income_limit.${elderlyOrDisabled ? "gross_hheod" : "gross"}.${state}`);
  if (state === "NY") {
    if (careDeduction > 0 || elderlyOrDisabled) bbceRate = p.number(`${t}.income_limit.ny.dependent_care`);
    else if (earned > 0) bbceRate = p.number(`${t}.income_limit.ny.earned_income`);
  }
  const bbceGrossLimit = bbceRate * tanfFPG;
  const netApplies = p.bool(`${t}.income_limit.net_applies.${elderlyOrDisabled ? "hheod" : "non_hheod"}.${state}`);
  const bbceAssetLimit = p.number(`${t}.asset_limit.${state}`);
  const bbce = gross <= bbceGrossLimit && (!netApplies || meetsNet) && h.savings <= bbceAssetLimit;

  if (bbceRate > 0 && Number.isFinite(bbceRate)) steps.push(step("snap.step.bbceGrossLimit", money(bbceGrossLimit)));
  else if (!elderlyOrDisabled) steps.push(step("snap.step.grossLimit", money(grossLimit)));
  steps.push(step("snap.step.netLimit", money(netLimit)));

  const m = "gov.usda.snap.max_allotment";
  let maxAllotment = p.number(`${m}.main.${region}.${Math.min(n, 8)}`) + Math.max(0, n - 8) * p.number(`${m}.additional.${region}`);
  if (p.has(`${m}.cap.${region}`)) maxAllotment = Math.min(maxAllotment, p.number(`${m}.cap.${region}`));
  const expected = Math.ceil(roundCents(net * p.number("gov.usda.snap.expected_contribution")));
  const mn = "gov.usda.snap.min_allotment";
  let minimum = 0;
  if (n <= Math.trunc(p.number(`${mn}.maximum_household_size`))) {
    const refSize = Math.trunc(p.number(`${mn}.relevant_max_allotment_household_size`));
    minimum = round(p.number(`${mn}.rate`) * p.number(`${m}.main.${region}.${refSize}`)) + p.number(`${mn}.published_adjustment.${region}`);
  }
  const federal = Math.max(minimum, maxAllotment - expected);
  steps.push(step("snap.step.maxAllotment", money(maxAllotment)));
  steps.push(step("snap.step.expectedContribution", money(expected)));
  if (minimum > 0 && federal === minimum) steps.push(step("snap.step.minimum", money(minimum)));

  // Maryland, DC and New Jersey raise a federal benefit of at least $1 to their own minimum
  // (snap_allotment_before_eligibility.py); Maryland only for households with a member 60 or older.
  let allotment = federal;
  const ea = (st) => p.boolOr("gov.usda.snap.emergency_allotment.allowed", false) && p.boolOr(`gov.usda.snap.emergency_allotment.in_effect.${st}`, false);
  if (federal >= 1) {
    let stateMinimum = 0;
    if (state === "MD") {
      const m2 = "gov.states.md.usda.snap.min_allotment";
      const paid = p.bool(`${m2}.in_effect`) && !(ea("MD") && p.bool(`${m2}.suspended_with_emergency_allotments`));
      const elderly = [...h.adults.map((a, i) => [a.age, adultRef(i)]), ...h.children.map((c, i) => [c.age, childRef(i)])]
        .some(([age, ref]) => age >= p.number(`${m2}.age_threshold`) && !excluded.includes(ref));
      if (paid && elderly) stateMinimum = p.number(`${m2}.amount`);
    } else if (state === "DC" && p.bool("gov.states.dc.dhs.snap.min_allotment.in_effect") && !ea("DC")) {
      stateMinimum = p.number("gov.states.dc.dhs.snap.min_allotment.amount");
    } else if (state === "NJ" && p.bool("gov.states.nj.snap.in_effect") && !ea("NJ")) {
      stateMinimum = p.number("gov.states.nj.snap.amount");
    }
    if (stateMinimum > allotment) {
      allotment = stateMinimum;
      steps.push(step("snap.step.stateMinimum", money(stateMinimum)));
    }
  }

  const eligible = ((meetsNet && meetsGross && meetsAssets) || bbce) && federal >= 1;
  // DC's temporary local benefit: a share of the maximum allotment for eligible households, when funded.
  let local = 0;
  if (state === "DC" && eligible) local = maxAllotment * p.numberOr("gov.states.dc.tax.income.snap.temporary_local_benefit.rate", 0);
  if (local > 0) steps.push(step("snap.step.localBenefit", money(local)));
  steps.push(step("snap.step.result", yes(eligible)));
  return { eligible, monthly: eligible ? allotment + local : 0, steps, workRuleExcluded: excluded, grossIncome: gross, net, netLimit, grossLimit };
}
