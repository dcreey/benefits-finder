// State earned income tax credits that are a share of the federal EITC and paid in full even when no state tax is
// owed (refundable). Ported from policyengine-us at commit 616b95b01cfa824509b70574f165a1e113f53b91:
//   variables/gov/states/co/tax/income/credits/eitc/co_eitc.py          (match × federal EITC)
//   variables/gov/states/hi/tax/income/credits/hi_eitc.py
//   variables/gov/states/ia/tax/income/credits/earned_income/ia_eitc.py
//   variables/gov/states/il/tax/income/credits/il_eitc.py
//   variables/gov/states/in/tax/income/credits/in_eitc.py
//   variables/gov/states/la/tax/income/credits/la_eitc.py
//   variables/gov/states/ma/tax/income/credits/ma_eitc.py
//   variables/gov/states/me/tax/income/credits/me_eitc.py               (rate with / without a qualifying child)
//   variables/gov/states/mi/tax/income/credits/mi_eitc.py
//   variables/gov/states/mt/tax/income/credits/mt_eitc.py
//   variables/gov/states/ne/tax/income/credits/ne_eitc.py
//   variables/gov/states/nj/tax/income/credits/eitc/nj_eitc.py
//   variables/gov/states/nm/tax/income/credits/nm_eitc.py
//   variables/gov/states/or/tax/income/credits/eitc/or_eitc.py          (higher match with a child under 3)
//   variables/gov/states/pa/tax/income/credits/pa_eitc.py
//   variables/gov/states/ri/tax/income/credits/ri_refundable_eitc.py
//   variables/gov/states/va/tax/income/credits/va_refundable_eitc.py
//   variables/gov/states/vt/tax/income/credits/vt_eitc.py               (enhanced structure: rate by number of children)
//   variables/gov/states/wi/tax/income/credits/wi_earned_income_credit.py (fraction by number of children)
// and their parameters under gov/states/<st>/tax/income/credits/. Values come from policyengine-parameters.json.
//
// Where a state also pays workers the federal credit leaves out (childless adults under 25, or over 64), this port
// doesn't estimate it for them: the result is "check with the agency" (PolicyEngine computes a separate federal-style
// credit for them, not ported). Indiana computes its credit under federal law as of a fixed date (decoupled); for the
// households here that equals 10% of the current federal credit, which the golden tests check.
//
// Copyright (C) 2024 PolicyEngine. Licensed under the GNU Affero General Public License v3.0.
// JavaScript port: Copyright (C) 2026 Useful AI Lab contributors. AGPL-3.0.
import { step, money, percent, count } from "./common.js";
import { OWN_FORMULA, californiaYCTC } from "./state-eitc-formulas.js";
import { STATE_TAX } from "./state-income-tax.js";
import { computeStateCTC } from "./state-ctc.js";

/** Credits limited by state income tax: the credit before the limit, and the credits the state applies before it.
 * Sources: oh_eitc.py, oh_eitc_potential.py; ut_eitc.py, ut_eitc_potential.py; sc_eitc.py, sc_eitc_potential.py,
 * sc_cdcc.py, sc_cdcc_potential.py; mo_wftc.py, mo_wftc_potential.py, mo_wftc_eligible.py, mo_wftc_liability_cap.py;
 * and the ordered lists gov.states.<st>.tax.income.credits.non_refundable
 * (variables/gov/states/tax/income/non_refundable_credit_cap.py). */
const CAPPED = {
  OH: (h, p, tax) => ({ rate: p.number("gov.states.oh.tax.income.credits.eitc.rate") }),
  UT: (h, p, tax) => ({ rate: p.number("gov.states.ut.tax.income.credits.earned_income.rate"), cap: tax.earned }),
  SC: (h, p, tax) => {
    const c = "gov.states.sc.tax.income.credits";
    // South Carolina's child care credit comes first: 7% of care costs, up to the federal limits.
    const cd = "gov.irs.credits.cdcc";
    const kids = Math.min(h.children.filter((k) => k.age < p.numberOr(`${cd}.eligibility.child_age`, 13)).length, p.number(`${cd}.eligibility.max`));
    const earningsLimit = h.adults.length === 2 ? Math.min(h.adults[0].annualEarnings, h.adults[1].annualEarnings) : tax.earned;
    const care = Math.min(h.monthlyChildCare * 12, p.number(`${cd}.max`) * kids, earningsLimit);
    return { rate: p.number(`${c}.eitc.rate`), max: p.number(`${c}.eitc.max`), round: 10, before: care * p.number(`${c}.cdcc.rate`) };
  },
  MO: (h, p, tax) => ({ rate: p.number("gov.states.mo.tax.income.credits.wftc.match"),
    // Missouri's property tax credit (for renters and owners 65 and over) comes first; it isn't ported.
    unknownBefore: h.adults.some((a) => a.age >= 65) }),
};

const base = (st) => `gov.states.${st}.tax.income.credits`;

/** Each state's share of the federal EITC for this household, from PolicyEngine's parameters. */
const RATE = {
  CO: (p) => p.number(`${base("co")}.eitc.match`),
  HI: (p) => p.number(`${base("hi")}.eitc.match`),
  IA: (p) => p.number(`${base("ia")}.earned_income.fraction`),
  IL: (p) => p.number(`${base("il")}.eitc.match`),
  IN: (p) => p.number(`${base("in")}.earned_income.match_rate`),
  LA: (p) => p.number(`${base("la")}.eitc.match`),
  MA: (p) => p.number(`${base("ma")}.eitc.match`),
  ME: (p, k) => p.number(`${base("me")}.eitc.rate.${k.children > 0 ? "with_qualifying_child" : "no_qualifying_child"}`),
  MI: (p) => p.number(`${base("mi")}.eitc.match`),
  MT: (p) => p.number(`${base("mt")}.eitc.match`),
  NE: (p) => p.number(`${base("ne")}.eitc.fraction`),
  NJ: (p) => p.number(`${base("nj")}.eitc.match`),
  NM: (p) => p.number(`${base("nm")}.eitc.match`),
  OR: (p, k) => p.number(`${base("or")}.eitc.match.${k.youngestAge < p.number(`${base("or")}.eitc.old_child_age`) ? "has_young_child" : "no_young_child"}`),
  PA: (p) => p.number(`${base("pa")}.eitc.match`),
  RI: (p) => p.number(`${base("ri")}.eitc.match`) * p.number(`${base("ri")}.eitc.refundable_percent`),
  VT: (p, k) => (p.bool(`${base("vt")}.eitc.enhanced_structure.in_effect`) ? p.scale(`${base("vt")}.eitc.enhanced_structure.rate`).amount(k.children) : p.number(`${base("vt")}.eitc.match`)),
  WI: (p, k) => p.scale(`${base("wi")}.earned_income.fraction`).amount(k.children),
};

/** The ages a state's own rules add for workers without a qualifying child, where PolicyEngine models them. */
function ageExpansion(st, p) {
  const b = base(st.toLowerCase());
  switch (st) {
    case "CO": return { min: p.number(`${b}.eitc.under_25_expansion.min_age`), max: p.number(`${b}.eitc.under_25_expansion.max_age`) };
    case "IL": return p.bool(`${b}.eitc.expansion_in_effect`) ? { min: p.number(`${b}.eitc.childless_min_age`), max: Infinity } : null;
    case "ME": return { min: p.number(`${b}.eitc.eligibility.age.min`), max: p.number(`${b}.eitc.eligibility.age.max`) };
    case "NJ": return { min: p.number(`${b}.eitc.eligibility.age.min`), max: p.number(`${b}.eitc.eligibility.age.max`) };
    case "NM": return { min: p.number(`${b}.eitc.eligibility.age.min`), max: Infinity };
    default: return null;
  }
}

export const STATE_EITC_STATES = [...Object.keys(RATE), ...Object.keys(OWN_FORMULA), ...Object.keys(CAPPED)].sort();

/** Names for credits that aren't called an EITC in their state (program.stateEitc.name.<ST> in the strings). */
const OWN_NAME = new Set(["CA", "MN", "WA"]);

/** State credit results (EITC and, where ported, the child credit), or [] if the state's credits aren't estimated.
 * `tax` is computeTaxCredits'; `P` is the whole parameter bundle (some states freeze federal rules at a past date). */
export function computeStateCredits(h, p, tax, P) {
  const out = computeStateEITCs(h, p, tax, P);
  const ctc = computeStateCTC(h, p, tax, out.find((r) => r.program === "stateEitc"));
  if (ctc) out.push(ctc);
  return out;
}

function computeStateEITCs(h, p, tax, P) {
  const out = [];
  const own = OWN_FORMULA[h.state];
  if (own) {
    const r = own(h, p, tax, P);
    const credit = Math.max(0, r.credit);
    const steps = [step("stateEitc.step.federal", money(tax.eitc)), step("stateEitc.step.children", count(tax.eitcChildren)), ...r.steps, step("stateEitc.step.result", money(credit))];
    out.push({ program: "stateEitc", eligibility: credit > 0 ? "likely" : "unlikely", annualValue: credit, people: [], steps, notes: ["note.stateEitc.assumptions"],
      summaryKey: "program.stateEitc.summaryOwn", ...(OWN_NAME.has(h.state) ? { nameKey: `program.stateEitc.name.${h.state}` } : {}) });
    if (h.state === "CA") { const y = californiaYCTC(h, p, tax, { ...r, credit }); if (y) out.push(y); }
    return out;
  }
  if (CAPPED[h.state]) {
    out.push(cappedEITC(h, p, tax));
    return out;
  }
  const simple = computeStateEITC(h, p, tax);
  if (simple) out.push(simple);
  return out;
}

/** A state EITC that only reduces state income tax (non-refundable). */
function cappedEITC(h, p, tax) {
  const c = CAPPED[h.state](h, p, tax);
  let potential = tax.eitc * c.rate;
  if (c.round) potential = Math.round(potential * c.round) / c.round;
  potential = Math.min(potential, c.max ?? Infinity, c.cap ?? Infinity);
  const st = STATE_TAX[h.state](h, p, tax);
  const before = Math.min(c.before ?? 0, st.tax);
  const room = Math.max(0, st.tax - before);
  const credit = Math.max(0, Math.min(potential, room));
  const steps = [step("stateEitc.step.federal", money(tax.eitc)), step("stateEitc.step.rate", percent(c.rate)), step("stateEitc.step.potential", money(potential)),
    ...st.steps, ...(before > 0 ? [step("stateEitc.step.creditsBefore", money(before))] : []), step("stateEitc.step.result", money(credit))];
  const base = { program: "stateEitc", people: [], steps, notes: ["note.stateEitc.capped", "note.stateEitc.assumptions"], summaryKey: "program.stateEitc.summaryCapped",
    ...(h.state === "MO" ? { nameKey: "program.stateEitc.name.MO" } : {}) };
  if (c.unknownBefore && potential > 0) return { ...base, eligibility: "notEstimated", annualValue: null, steps: [...steps.slice(0, -1), step("stateEitc.step.seniorCreditFirst")] };
  return { ...base, eligibility: credit > 0 ? "likely" : "unlikely", annualValue: credit };
}

/** A state EITC that is a refundable share of the federal credit, or null. */
export function computeStateEITC(h, p, tax) {
  const rate = RATE[h.state];
  if (!rate) return null;
  const k = { children: tax.eitcChildren, youngestAge: Math.min(...h.children.map((c) => c.age), Infinity) };
  const steps = [step("stateEitc.step.federal", money(tax.eitc))];
  const notes = ["note.stateEitc.assumptions"];
  if (tax.eitc <= 0 && tax.eitcChildren === 0) {
    // Federal EITC zero for a worker without children: a state that covers other ages may still pay.
    const ex = ageExpansion(h.state, p);
    const outsideFederalAges = h.adults.some((a) => a.age < 25 || a.age > 64);
    if (ex && tax.earned > 0 && outsideFederalAges && h.adults.some((a) => a.age >= ex.min && a.age <= ex.max)) {
      steps.push(step("stateEitc.step.ageExpansion"));
      return { program: "stateEitc", eligibility: "notEstimated", annualValue: null, people: [], steps, notes };
    }
  }
  const r = rate(p, k);
  const credit = Math.max(0, tax.eitc * r);
  steps.push(step("stateEitc.step.children", count(tax.eitcChildren)), step("stateEitc.step.rate", percent(r)), step("stateEitc.step.result", money(credit)));
  return { program: "stateEitc", eligibility: credit > 0 ? "likely" : "unlikely", annualValue: credit, people: [], steps, notes };
}
