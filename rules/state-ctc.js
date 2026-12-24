// State child tax credits paid even when no state tax is owed (refundable). Ported from policyengine-us at commit
// 616b95b01cfa824509b70574f165a1e113f53b91:
//   CO  variables/gov/states/co/tax/income/credits/ctc/co_ctc.py           (per child under 6, by AGI, from 2024)
//   IL  variables/gov/states/il/tax/income/credits/il_ctc.py               (a share of Illinois's EITC, child under 12)
//   MA  variables/gov/states/ma/tax/income/credits/ma_child_and_family_credit.py (per dependent under 13)
//   MD  variables/gov/states/md/tax/income/credits/ctc/md_ctc.py, md_ctc_eligible.py (child under 6, low income)
//   ME  variables/gov/states/me/tax/income/credits/me_dependent_exemption_credit*.py (per dependent, double under 6)
//   NE  variables/gov/states/ne/tax/income/credits/ctc/ne_refundable_ctc*.py (child 5 or under)
//   NM  variables/gov/states/nm/tax/income/credits/nm_ctc.py, nm_ctc_qualifying_children.py
//   NY  variables/gov/states/ny/tax/income/credits/ctc/ny_ctc_post_2024*.py, ny_escc_qualifying_child.py
//   OR  variables/gov/states/or/tax/income/credits/ctc/or_ctc.py           (Oregon Kids Credit, child under 6)
//   VT  variables/gov/states/vt/tax/income/credits/vt_ctc.py               (child under 6)
// and their parameters under gov/states/<st>/tax/income/credits/. Values come from policyengine-parameters.json.
// The children here are all the household's dependents; none is disabled, and every child has an SSN.
//
// Copyright (C) 2024 PolicyEngine. Licensed under the GNU Affero General Public License v3.0.
// JavaScript port: Copyright (C) 2026 Useful AI Lab contributors. AGPL-3.0.
import { step, money, count, fpg } from "./common.js";

const c = (st) => `gov.states.${st}.tax.income.credits`;
const kidsUnder = (h, age) => h.children.filter((k) => k.age < age).length;
const SCHEDULE = { SINGLE: "single", JOINT: "joint", HEAD_OF_HOUSEHOLD: "head_of_household" };

/** Each returns { credit, children, steps } or null if the state's credit isn't one this port estimates. */
export const STATE_CTC = {
  CO(h, p, tax) {
    const b = `${c("co")}.ctc`;
    if (p.bool(`${b}.ctc_matched_federal_credit`)) return null;
    const n = kidsUnder(h, p.number(`${b}.age_threshold`));
    const each = p.scale(`${b}.amount.${SCHEDULE[tax.filingStatus]}`).amount(tax.agi, true);
    return { credit: n * each, children: n, steps: [step("stateCtc.step.perChild", money(each))] };
  },
  IL(h, p, tax, stateEitc) {
    const b = `${c("il")}.ctc`;
    const n = kidsUnder(h, p.number(`${b}.age_limit`));
    if (stateEitc?.eligibility === "notEstimated") return null;
    const rate = p.number(`${b}.rate`);
    return { credit: n > 0 ? (stateEitc?.annualValue ?? 0) * rate : 0, children: n, steps: [step("stateCtc.step.shareOfStateEitc", money(stateEitc?.annualValue ?? 0))] };
  },
  MA(h, p) {
    // Massachusetts pays the larger of this and its dependent care credit; with child care costs, not estimated.
    const b = `${c("ma")}.child_and_family`;
    if (h.monthlyChildCare > 0) return { notEstimated: true, children: kidsUnder(h, p.number(`${b}.child_age_limit`)), steps: [step("stateCtc.step.maCareChoice")] };
    const n = Math.min(kidsUnder(h, p.number(`${b}.child_age_limit`)), p.number(`${b}.dependent_cap`));
    return { credit: n * p.number(`${b}.amount`), children: n, steps: [step("stateCtc.step.perChild", money(p.number(`${b}.amount`)))] };
  },
  MD(h, p, tax) {
    const b = `${c("md")}.ctc`;
    const n = kidsUnder(h, p.number(`${b}.age_threshold.main`));
    let credit = 0;
    if (p.bool(`${b}.phase_out.applies`)) {
      if (n > 0 && tax.agi < p.number(`${b}.phase_out.max_agi`)) {
        const increments = Math.ceil(Math.max(0, tax.agi - p.number(`${b}.phase_out.threshold`)) / p.number(`${b}.phase_out.increment`));
        credit = Math.max(0, n * p.number(`${b}.amount`) - increments * p.number(`${b}.phase_out.rate`) * n);
      }
    } else if (tax.agi <= p.number(`${b}.agi_cap`)) credit = n * p.number(`${b}.amount`);
    if (p.bool(`${b}.reduced_by_federal_credit`)) return null;
    return { credit, children: n, steps: [step("stateCtc.step.perChild", money(p.number(`${b}.amount`)))] };
  },
  ME(h, p, tax) {
    // Each child the federal credit counts (under 17, or 17 and 18 as other dependents); twice as much under 6.
    const b = `${c("me")}.dependent_exemption`;
    const max = h.children.filter((k) => k.age < 19).reduce((sum, k) => sum + p.scale(`${b}.multiplier`).amount(k.age) * p.number(`${b}.amount`), 0);
    const increments = Math.ceil(Math.max(0, tax.agi - p.number(`${b}.phase_out.start.${tax.filingStatus}`)) / p.number(`${b}.phase_out.increment`));
    return { credit: Math.max(0, max - increments * p.number(`${b}.phase_out.step`)), children: h.children.length, steps: [step("stateCtc.step.maximum", money(max))] };
  },
  NE(h, p, tax) {
    // Children 5 and under, if the family paid for child care or its income is at or under the poverty line.
    const b = `${c("ne")}.ctc.refundable`;
    const young = h.children.filter((k) => k.age <= p.number(`${b}.age_threshold`)).length;
    const incomeOK = tax.agi <= fpg(h.adults.length + h.children.length, h.state, p) * p.number(`${b}.fpg_fraction`);
    const n = h.monthlyChildCare > 0 || incomeOK ? young : 0;
    const each = p.scale(`${b}.amount`).amount(tax.agi, true);
    return { credit: n * each, children: n, steps: [step("stateCtc.step.perChild", money(each))] };
  },
  NM(h, p, tax) {
    const oldest = Math.max(...h.adults.map((a) => a.age));
    const n = h.children.filter((k) => k.age < 19 && k.age < oldest).length;
    const each = p.scale(`${c("nm")}.ctc.amount`).amount(tax.agi, true);
    return { credit: n * each, children: n, steps: [step("stateCtc.step.perChild", money(each))] };
  },
  NY(h, p, tax) {
    const b = `${c("ny")}.ctc`;
    if (!p.bool(`${b}.post_2024.in_effect`)) return null;
    const byAge = p.scale(`${b}.post_2024.amount`);
    const kids = h.children.filter((k) => k.age >= p.number(`${b}.minimum_age`) && byAge.amount(k.age) > 0);
    const base = kids.reduce((sum, k) => sum + byAge.amount(k.age), 0);
    const po = `${b}.post_2024.phase_out`;
    const reduction = base > 0 ? Math.floor(Math.max(0, tax.agi - p.number(`${po}.threshold.${tax.filingStatus}`)) / p.number(`${po}.increment`)) * p.number(`${po}.rate`) : 0;
    return { credit: Math.max(0, base - reduction), children: kids.length, steps: [step("stateCtc.step.maximum", money(base)), step("stateCtc.step.reduction", money(reduction))] };
  },
  OR(h, p, tax) {
    const b = `${c("or")}.ctc`;
    if (!p.bool(`${b}.in_effect`)) return null;
    const n = Math.min(kidsUnder(h, p.number(`${b}.ineligible_age`)), p.number(`${b}.child_limit`));
    const cut = Math.min(Math.max(0, tax.agi - p.number(`${b}.reduction.start`)) / p.number(`${b}.reduction.width`), 1);
    return { credit: p.number(`${b}.amount`) * n * (1 - cut), children: n, steps: [step("stateCtc.step.perChild", money(p.number(`${b}.amount`))), step("stateCtc.step.reduction", money(p.number(`${b}.amount`) * n * cut))] };
  },
  VT(h, p, tax) {
    const b = `${c("vt")}.ctc`;
    const n = h.children.filter((k) => k.age <= p.number(`${b}.age_limit`)).length;
    const increments = Math.ceil(Math.max(0, tax.agi - p.number(`${b}.reduction.start`)) / p.number(`${b}.reduction.increment`));
    const each = Math.max(0, p.number(`${b}.amount`) - p.number(`${b}.reduction.amount`) * increments);
    return { credit: n * each, children: n, steps: [step("stateCtc.step.perChild", money(each))] };
  },
};

/** The state child credit result, or null when the household has no children or the state's credit isn't ported. */
export function computeStateCTC(h, p, tax, stateEitc) {
  const f = STATE_CTC[h.state];
  if (!f || !h.children.length) return null;
  const r = f(h, p, tax, stateEitc);
  if (!r) return null;
  const nameKey = NAME.has(h.state) ? { nameKey: `program.stateCtc.name.${h.state}` } : {};
  if (r.notEstimated) return { program: "stateCtc", eligibility: "notEstimated", annualValue: null, people: [],
    steps: [step("stateCtc.step.children", count(r.children)), ...r.steps], notes: ["note.stateEitc.assumptions"], ...nameKey };
  const credit = Math.max(0, r.credit);
  return { program: "stateCtc", eligibility: credit > 0 ? "likely" : "unlikely", annualValue: credit, people: [],
    steps: [step("stateCtc.step.children", count(r.children)), ...r.steps, step("stateCtc.step.result", money(credit))],
    notes: ["note.stateEitc.assumptions"], ...nameKey };
}
const NAME = new Set(["MA", "ME", "OR", "NY"]);
