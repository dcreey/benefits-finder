// State earned income credits with their own formulas, paid in full even when no state tax is owed. Ported from
// policyengine-us at commit 616b95b01cfa824509b70574f165a1e113f53b91:
//   CA  variables/gov/states/ca/tax/income/credits/earned_income/ (ca_eitc.py, ca_eitc_eligible.py,
//       ca_eitc_earned_income.py, ca_is_qualifying_child_for_caleitc.py) and young_child/ca_yctc.py
//   CT  variables/gov/states/ct/tax/income/credits/eitc/ct_eitc.py              (match plus a bonus with a child)
//   DC  variables/gov/states/dc/tax/income/credits/eitc/ (dc_eitc.py, dc_eitc_with_qualifying_child.py,
//       dc_eitc_without_qualifying_child.py)
//   KS  variables/gov/states/ks/tax/income/credits/eitc/ks_total_eitc.py         (refundable and non-refundable parts)
//   MN  variables/gov/states/mn/tax/income/credits/ (mn_child_and_working_families_credits.py, mn_cwfc_*.py,
//       mn_wfc_eligible.py)
//   OK  variables/gov/states/ok/tax/income/credits/eitc/ok_eitc.py and federal_credit/ (federal EITC frozen at 2020)
//   DE  variables/gov/states/de/tax/income/credits/ (eitc/*.py, refundability_calculation/de_claims_refundable_eitc.py,
//       de_personal_credit*.py, de_aged_personal_credit*.py, de_cdcc*.py)
//   MD  variables/gov/states/md/tax/income/credits/eitc/ (md_eitc.py, federal_eitc_without_age_minimum.py,
//       md_qualifies_for_unmarried_childless_eitc.py, non_refundable/*.py, refundable/*.py) and cdcc/md_cdcc*.py
//   NY  variables/gov/states/ny/tax/income/credits/ (ny_eitc.py, ny_household_credit.py, ny_household_credit_potential.py)
//   VA  variables/gov/states/va/tax/income/credits/eitc/ (va_eitc.py, va_refundable_eitc_if_claimed.py,
//       va_non_refundable_eitc_if_claimed.py, refundability_calculation/va_claims_refundable_eitc.py) and
//       va_low_income_tax_credit*.py
//   WA  variables/gov/states/wa/tax/income/credits/wa_working_families_tax_credit*.py
//   policyengine_us/tools/state_eitc_helpers.py (calculate_eitc_max_agi_limit, demographic eligibility)
// and their parameters under gov/states/<st>/tax/income/credits/. Values come from policyengine-parameters.json.
//
// The household here has no investment income, self-employment, students, ITIN filers or separate returns, so the
// identification, investment-income and filing-status branches of these formulas are always met and aren't ported.
//
// Copyright (C) 2024 PolicyEngine. Licensed under the GNU Affero General Public License v3.0.
// JavaScript port: Copyright (C) 2026 Useful AI Lab contributors. AGPL-3.0.
import { step, money, percent, count, fpg } from "./common.js";
import { STATE_TAX, virginiaAGI } from "./state-income-tax.js";

const credits = (st) => `gov.states.${st}.tax.income.credits`;
const adultsAged = (h, min, max) => h.adults.some((a) => a.age >= min && Math.floor(a.age) <= max);

/** A federal-style EITC from a given set of federal parameters (state_eitc_helpers.calculate_eitc_amount_from_parameters). */
function federalStyleEITC(e, n, tax, married) {
  const maximum = e.scale("max").amount(n);
  const phasedIn = Math.min(maximum, tax.earned * e.scale("phase_in_rate").amount(n));
  const start = e.scale("phase_out.start").amount(n) + (married ? e.scale("phase_out.joint_bonus").amount(n) : 0);
  const reduction = Math.max(0, Math.max(tax.earned, tax.agi) - start) * e.scale("phase_out.rate").amount(n);
  return Math.min(phasedIn, Math.max(0, maximum - reduction));
}

/** Federal EITC parameters as of a fixed date, read from the bundle's frozen snapshot. */
function frozen(P, date) {
  const s = P.on(date);
  const base = "gov.irs.credits.eitc";
  return {
    number: (k) => s.number(`${base}.${k}`),
    scale: (k) => s.scale(`${base}.${k}`),
  };
}

export const OWN_FORMULA = {
  CT(h, p, tax) {
    const b = `${credits("ct")}.eitc`;
    const match = p.number(`${b}.match`);
    const base = tax.eitc * match;
    const bonus = p.bool(`${b}.qualifying_child_bonus.in_effect`) && base > 0 && tax.eitcChildren > 0 ? p.number(`${b}.qualifying_child_bonus.amount`) : 0;
    return { credit: base + bonus, steps: [step("stateEitc.step.rate", percent(match)), ...(bonus ? [step("stateEitc.step.childBonus", money(bonus))] : [])] };
  },

  KS(h, p, tax) {
    // Kansas splits the credit into a part that reduces Kansas tax and a refundable rest; together they are the
    // fraction of the federal credit.
    const r = p.number(`${credits("ks")}.eitc_fraction`);
    return { credit: tax.eitc * r, steps: [step("stateEitc.step.rate", percent(r))] };
  },

  OK(h, p, tax, P) {
    // 5% of the federal credit as it was computed under 2020 law. Oklahoma prorates by Oklahoma AGI over federal AGI;
    // for wages and unemployment the two are the same, so the ratio is 1.
    const e = frozen(P, "2020-01-01");
    const n = tax.eitcChildren;
    const eligible = n > 0 || adultsAged(h, e.number("eligibility.age.min"), e.number("eligibility.age.max"));
    const federal2020 = eligible ? federalStyleEITC(e, n, tax, tax.filingStatus === "JOINT") : 0;
    const r = p.number(`${credits("ok")}.earned_income.eitc_fraction`);
    return { credit: federal2020 * r, steps: [step("stateEitc.step.federal2020", money(federal2020)), step("stateEitc.step.rate", percent(r))] };
  },

  DC(h, p, tax) {
    const b = `${credits("dc")}.eitc`;
    if (tax.eitcChildren > 0) {
      const match = p.number(`${b}.with_children.match`);
      return { credit: tax.eitc * match, steps: [step("stateEitc.step.rate", percent(match))] };
    }
    // Without a qualifying child: the federal phase-in, then DC's own, later phase-out.
    const e = "gov.irs.credits.eitc";
    const ageOK = adultsAged(h, p.number(`${e}.eligibility.age.min`), p.number(`${e}.eligibility.age.max`));
    const phasedIn = ageOK ? tax.eitcPhasedIn : 0;
    const start = p.number(`${b}.without_children.phase_out.start`);
    const reduction = Math.max(0, Math.max(tax.earned, tax.agi) - start) * p.number(`${b}.without_children.phase_out.rate`);
    return { credit: Math.max(0, phasedIn - reduction), steps: [step("stateEitc.step.phasedIn", money(phasedIn)), step("stateEitc.step.phaseOutStart", money(start)), step("stateEitc.step.reduction", money(reduction))] };
  },

  CA(h, p, tax) {
    const b = `${credits("ca")}.earned_income`;
    const n = tax.eitcChildren;
    const eligible = h.adults.some((a) => a.age >= p.number(`${b}.eligibility.age.min`) && a.age <= p.number(`${b}.eligibility.age.max`))
      && tax.agi < p.number(`${b}.phase_out.final.end`);
    let credit = 0;
    const steps = [];
    if (eligible) {
      const factor = p.number(`${b}.adjustment.factor`);
      const inRate = p.scale(`${b}.phase_in.rate`).amount(n) * factor;
      const inMax = p.scale(`${b}.earned_income_amount`).amount(n);
      const outStart = p.scale(`${b}.phase_out.start`).amount(n);
      const outRate = p.scale(`${b}.phase_out.rate`).amount(n) * factor;
      const secondStartCredit = p.scale(`${b}.phase_out.final.start`).amount(n);
      const maximum = inMax * inRate;
      const firstRange = (maximum - secondStartCredit) / outRate;
      const secondStart = outStart + firstRange;
      const secondEnd = p.number(`${b}.phase_out.final.end`);
      const creditFor = (income) => {
        const after = Math.min(income, inMax) * inRate - Math.min(Math.max(0, income - outStart), firstRange) * outRate;
        return income > secondStart ? after * (1 - Math.min((income - secondStart) / (secondEnd - secondStart), 1)) : after;
      };
      credit = Math.max(0, Math.min(creditFor(tax.earned), creditFor(Math.max(tax.earned, tax.agi))));
      steps.push(step("stateEitc.step.maximum", money(maximum)));
    } else steps.push(step("stateEitc.step.notEligible"));
    return { credit, steps, caEligible: eligible };
  },

  MN(h, p, tax) {
    const b = `${credits("mn")}.cwfc`;
    const kids = h.children.filter((c) => c.age < 19);
    const eligible = kids.length > 0 || adultsAged(h, p.number(`${b}.wfc.eligible.childless_adult_age.minimum`), p.number(`${b}.wfc.eligible.childless_adult_age.maximum`));
    if (!eligible) return { credit: 0, steps: [step("stateEitc.step.notEligible")] };
    const older = kids.filter((c) => c.age >= p.number(`${b}.wfc.additional.age_threshold`)).length;
    const wfc = p.scale(`${b}.wfc.phase_in`).marginal(tax.earned) + p.scale(`${b}.wfc.additional.amount`).amount(older);
    const ctc = kids.filter((c) => c.age < p.number(`${b}.ctc.age_limit`)).length * p.number(`${b}.ctc.amount`);
    const threshold = p.number(`${b}.phase_out.threshold.${tax.filingStatus === "JOINT" ? "joint" : "other"}`);
    const rate = older > 0 && ctc === 0 ? p.number(`${b}.phase_out.rate.ctc_ineligible_with_qualifying_older_children`) : p.number(`${b}.phase_out.rate.main`);
    const reduction = Math.max(0, Math.max(tax.earned, tax.agi) - threshold) * rate;
    return { credit: Math.max(0, wfc + ctc - reduction), steps: [step("stateEitc.step.mnWorking", money(wfc)), step("stateEitc.step.mnChild", money(ctc)),
      step("stateEitc.step.phaseOutStart", money(threshold)), step("stateEitc.step.reduction", money(reduction))] };
  },

  DE(h, p, tax) {
    // 4.5% of the federal credit refundable, or 20% against Delaware tax after the personal credits and the child care
    // credit, whichever is worth more (PolicyEngine compares the tax either way).
    const b = credits("de");
    const st = STATE_TAX.DE(h, p, tax);
    const personal = (h.adults.length + h.children.length) * p.number(`${b}.personal_credits.personal`);
    const aged = h.adults.reduce((sum, a) => sum + p.scale(`${b}.personal_credits.aged`).amount(a.age), 0);
    const cdcc = tax.cdcc * p.number(`${b}.cdcc.match`);
    const room = Math.max(0, st.tax - personal - aged - cdcc);
    const nonRefundable = Math.min(tax.eitc * p.number(`${b}.eitc.non_refundable`), room);
    const refundable = tax.eitc * p.number(`${b}.eitc.refundable`);
    const credit = refundable > nonRefundable ? refundable : nonRefundable;
    return { credit, steps: [...st.steps, step("stateEitc.step.creditsBefore", money(Math.min(st.tax, personal + aged + cdcc))),
      step("stateEitc.step.againstTax", money(nonRefundable)), step("stateEitc.step.deRefundable", money(refundable))] };
  },

  MD(h, p, tax) {
    // A part that reduces Maryland tax and a refundable part. Unmarried filers without children get 100% of a federal-style
    // credit with no minimum age; others get 50% against tax, or 45% refundable beyond tax.
    const b = credits("md");
    const e = "gov.irs.credits.eitc";
    const childless = tax.eitcChildren === 0;
    let federal = tax.eitc;
    if (childless) {
      const ageOK = h.adults.some((a) => Math.floor(a.age) <= p.number(`${e}.eligibility.age.max`));
      const maximum = p.scale(`${e}.max`).amount(0);
      const phasedIn = Math.min(maximum, tax.earned * p.scale(`${e}.phase_in_rate`).amount(0));
      const start = p.scale(`${e}.phase_out.start`).amount(0) + (tax.filingStatus === "JOINT" ? p.scale(`${e}.phase_out.joint_bonus`).amount(0) : 0);
      const reduction = p.scale(`${e}.phase_out.rate`).amount(0) * Math.max(0, Math.max(tax.earned, tax.agi) - start);
      federal = ageOK ? Math.min(phasedIn, Math.max(0, maximum - reduction)) : 0;
    }
    const st = STATE_TAX.MD(h, p, tax);
    // Maryland's child care credit comes first.
    const c = `${b}.cdcc`;
    const fs = tax.filingStatus;
    const cdccCut = Math.ceil(Math.max(0, tax.agi - p.number(`${c}.phase_out.start.${fs}`)) / p.number(`${c}.phase_out.increment.${fs}`)) * p.number(`${c}.phase_out.percent`);
    const cdcc = tax.agi <= p.number(`${c}.eligibility.agi_cap.${fs}`) ? Math.max(0, p.number(`${c}.percent`) * tax.cdcc * (1 - cdccCut)) : 0;
    const room = Math.max(0, st.tax - Math.min(cdcc, st.tax));
    let nonRefundable, refundable;
    if (childless && tax.filingStatus !== "JOINT") {
      const potential = Math.min(federal * p.number(`${b}.eitc.non_refundable.unmarried_childless.match`), p.number(`${b}.eitc.non_refundable.unmarried_childless.max_amount`));
      nonRefundable = Math.min(potential, room);
      refundable = Math.max(potential - st.tax, 0);
    } else {
      nonRefundable = Math.min(Math.min(federal * p.number(`${b}.eitc.non_refundable.married_or_has_child.match`), st.tax), room);
      refundable = Math.max(federal * p.number(`${b}.eitc.refundable.married_or_has_child.match`) - st.tax, 0);
    }
    return { credit: nonRefundable + refundable, steps: [step("stateEitc.step.federalStyle", money(federal)), ...st.steps,
      ...(cdcc > 0 ? [step("stateEitc.step.creditsBefore", money(Math.min(cdcc, st.tax)))] : []),
      step("stateEitc.step.againstTax", money(nonRefundable)), step("stateEitc.step.refundablePart", money(refundable))] };
  },

  NY(h, p, tax) {
    // 30% of the federal credit, less the household credit the filer can use (it can't exceed New York tax).
    const b = credits("ny");
    const match = p.number(`${b}.eitc.match`);
    const hc = `${b}.household_credit`;
    const people = h.adults.length + h.children.length;
    const household = tax.filingStatus === "SINGLE" ? p.scale(`${hc}.single`).amount(tax.agi, true)
      : Math.max(0, p.scale(`${hc}.non_single.base`).amount(tax.agi, true) + p.scale(`${hc}.non_single.additional`).amount(tax.agi, true) * (people - 1));
    const st = STATE_TAX.NY(h, p, tax);
    const used = Math.min(st.tax, household);
    return { credit: Math.max(0, tax.eitc * match - used), steps: [step("stateEitc.step.rate", percent(match)), ...st.steps, step("stateEitc.step.nyHouseholdCredit", money(used))] };
  },

  VA(h, p, tax) {
    // Either 20% of the federal credit, refundable, or the larger of 20% and the low-income credit ($300 a person, for
    // income at or under the poverty line, not with the age deduction or the exemption for 65 and over), limited by
    // Virginia tax. PolicyEngine picks whichever leaves less tax; so does this.
    const b = credits("va");
    const refundable = tax.eitc * p.number(`${b}.eitc.match.refundable`);
    const people = h.adults.length + h.children.length;
    const lowIncomeOK = !h.adults.some((a) => a.age >= 65) && virginiaAGI(h, tax) <= fpg(people, h.state, p);
    const lowIncome = lowIncomeOK ? p.number(`${b}.eitc.low_income_tax.base`) * people : 0;
    const steps = [step("stateEitc.step.rate", percent(p.number(`${b}.eitc.match.refundable`)))];
    if (lowIncome <= tax.eitc * p.number(`${b}.eitc.match.non_refundable`) && refundable > 0) return { credit: refundable, steps };
    const st = STATE_TAX.VA(h, p, tax);
    const nonRefundable = Math.min(Math.max(tax.eitc * p.number(`${b}.eitc.match.non_refundable`), lowIncome), st.tax);
    const claimsRefundable = refundable > 0 && refundable >= nonRefundable - 0.01;
    return { credit: claimsRefundable ? refundable : nonRefundable,
      steps: [...steps, step("stateEitc.step.vaLowIncome", money(lowIncome)), ...st.steps, ...(claimsRefundable ? [] : [step("stateEitc.step.vaNonRefundable")])] };
  },

  WA(h, p, tax, P) {
    const b = `${credits("wa")}.working_families_tax_credit`;
    const e = "gov.irs.credits.eitc";
    const n = tax.eitcChildren;
    const joint = tax.filingStatus === "JOINT";
    // The income limit: where the current federal credit for this family phases out to zero.
    const federalMaxAgi = p.scale(`${e}.phase_out.start`).amount(n) + (joint ? p.scale(`${e}.phase_out.joint_bonus`).amount(n) : 0)
      + p.scale(`${e}.max`).amount(n) / p.scale(`${e}.phase_out.rate`).amount(n);
    let maxIncome = federalMaxAgi;
    if (p.bool(`${b}.maximum_qualifying_income.in_effect`)) {
      const size = Math.min(h.adults.length + h.children.length, p.number(`${b}.maximum_qualifying_income.max_assistance_unit_size`));
      maxIncome = Math.max(federalMaxAgi, p.number(`${b}.maximum_qualifying_income.cash_assistance_need_standard.${size}`) * 12);
    }
    // Ages for workers without children: federal law as of June 9, 2022.
    const f = P.on("2022-06-09");
    const ageOK = adultsAged(h, f.number(`${e}.eligibility.age.min`), f.number(`${e}.eligibility.age.max`))
      || (p.bool(`${b}.age_expansion.in_effect`) && h.adults.some((a) => a.age >= p.number(`${b}.age_expansion.min_age`)));
    const incomeOK = tax.earned > 0 && Math.max(tax.earned, tax.agi) < maxIncome;
    if (!(incomeOK && (n > 0 || ageOK))) return { credit: 0, steps: [step("stateEitc.step.incomeLimit", money(maxIncome))] };
    const maximum = p.scale(`${b}.amount`).amount(n);
    const below = p.scale(`${b}.phase_out.start_below_eitc`).amount(n);
    const start = maxIncome - below;
    const phased = maximum - Math.max(0, tax.earned - start) * (maximum / below);
    const credit = phased > 0 ? Math.max(p.number(`${b}.min_amount`), Math.round(phased)) : 0;
    return { credit, steps: [step("stateEitc.step.maximum", money(maximum)), step("stateEitc.step.phaseOutStart", money(start)), step("stateEitc.step.incomeLimit", money(maxIncome))] };
  },
};

/** California's Young Child Tax Credit (ca_yctc.py): one credit per return with a child under 6, for CalEITC filers. */
export function californiaYCTC(h, p, tax, calEitc) {
  const b = `${credits("ca")}.young_child`;
  const young = h.children.filter((c) => c.age < p.number(`${b}.ineligible_age`)).length;
  if (!young) return null;
  // With no earnings, a CalEITC-eligible filer still gets it when losses and wages are under the threshold.
  const noEarnings = tax.earned <= 0 && p.number(`${b}.loss_threshold`) > 0 && calEitc.caEligible;
  const eligible = calEitc.credit > 0 || noEarnings;
  const reduction = (Math.max(0, tax.earned - p.number(`${b}.phase_out.start`)) / p.number(`${b}.phase_out.increment`)) * p.number(`${b}.phase_out.amount`);
  const credit = eligible ? Math.max(0, p.number(`${b}.amount`) - reduction) : 0;
  const steps = [step("stateCtc.step.youngChildren", count(young)), step(eligible ? "stateCtc.step.caEitcEligible" : "stateCtc.step.caEitcNeeded"),
    step("stateCtc.step.maximum", money(p.number(`${b}.amount`))), step("stateCtc.step.reduction", money(eligible ? reduction : 0)), step("stateCtc.step.result", money(credit))];
  return { program: "stateCtc", eligibility: credit > 0 ? "likely" : "unlikely", annualValue: credit, people: [], steps, notes: ["note.stateEitc.assumptions"], nameKey: "program.stateCtc.name.CA" };
}
