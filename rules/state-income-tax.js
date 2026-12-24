// State income tax before credits, as far as the state EITCs that are limited by it need: the tax a non-refundable
// credit can reduce. Ported from policyengine-us at commit 616b95b01cfa824509b70574f165a1e113f53b91, simplified to
// the households this site asks about (wages and unemployment benefits, a single filer, a head of household or a
// married couple filing jointly, with children; no itemized deductions). Source files are named at each state.
//
// Copyright (C) 2024 PolicyEngine. Licensed under the GNU Affero General Public License v3.0.
// JavaScript port: Copyright (C) 2026 Useful AI Lab contributors. AGPL-3.0.
import { step, money } from "./common.js";

const income = (st) => `gov.states.${st}.tax.income`;

/** The federal standard deduction with the extra amount for filers 65 and over (variables/gov/irs/.../standard_deduction.py). */
export function federalStandardDeduction(h, p, tax) {
  const sd = "gov.irs.deductions.standard";
  const aged = h.adults.filter((a) => a.age >= p.number(`${sd}.aged_or_blind.age_threshold`)).length;
  return p.number(`${sd}.amount.${tax.filingStatus}`) + aged * p.number(`${sd}.aged_or_blind.amount.${tax.filingStatus}`);
}

export const STATE_TAX = {
  // Ohio: variables/gov/states/oh/tax/income/ (oh_agi.py, oh_personal_exemptions.py, oh_taxable_income.py,
  // oh_income_tax_exempt.py, oh_income_tax_before_non_refundable_credits.py). Ohio AGI is federal AGI here.
  OH(h, p, tax) {
    const b = income("oh");
    const people = h.adults.length + h.children.length;
    const exemption = p.scale(`${b}.exemptions.personal.amount`).amount(tax.agi);
    const taxable = Math.max(0, tax.agi - people * exemption);
    const exempt = taxable <= p.number(`${b}.agi_threshold`);
    const due = exempt ? 0 : p.scale(`${b}.rates`).marginal(taxable) + p.scale(`${b}.base_adjustment`).amount(taxable, true);
    return { tax: due, steps: [step("stateTax.step.exemptions", money(people * exemption)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
  },

  // Utah: variables/gov/states/ut/tax/income/ (ut_taxable_income.py, ut_income_tax_before_credits.py,
  // ut_income_tax_exempt.py, ut_income_tax_before_non_refundable_credits.py) and credits/taxpayer/ (the taxpayer
  // credit: 6% of the federal standard deduction and Utah's exemption per dependent, phased out above a threshold).
  UT(h, p, tax) {
    const b = income("ut");
    const t = `${b}.credits.taxpayer`;
    if (tax.agi <= p.number(`gov.irs.deductions.standard.amount.${tax.filingStatus}`)) {
      return { tax: 0, steps: [step("stateTax.step.belowFilingThreshold")] };
    }
    const taxable = Math.max(0, tax.agi);
    const gross = taxable * p.number(`${b}.rate`);
    const dependents = h.children.length;
    const creditMax = p.number(`${t}.rate`) * (p.number(`${t}.personal_exemption`) * dependents + federalStandardDeduction(h, p, tax));
    const reduction = Math.max(0, taxable - p.number(`${t}.phase_out.threshold.${tax.filingStatus}`)) * p.number(`${t}.phase_out.rate`);
    const taxpayerCredit = Math.max(0, creditMax - reduction);
    const due = Math.max(0, gross - taxpayerCredit);
    return { tax: due, steps: [step("stateTax.step.taxable", money(taxable)), step("stateTax.step.taxpayerCredit", money(taxpayerCredit)), step("stateTax.step.tax", money(due))] };
  },

  // South Carolina: variables/gov/states/sc/tax/income/ (sc_taxable_income.py with the SC individual deduction,
  // sc_sciad.py; sc_dependent_exemption.py, sc_young_child_deduction.py, sc_senior_exemption_person.py;
  // sc_income_tax_before_non_refundable_credits.py).
  SC(h, p, tax) {
    const b = income("sc");
    const d = `${b}.deductions`;
    const fs = tax.filingStatus;
    let sciad = 0;
    if (p.bool(`${d}.sciad.in_effect`)) {
      const base = p.number(`${d}.sciad.amount.${fs}`);
      const fraction = Math.min(1, Math.max(0, tax.agi - p.number(`${d}.sciad.phase_out.start.${fs}`)) / p.number(`${d}.sciad.phase_out.width.${fs}`));
      sciad = Math.max(0, base - Math.floor((base * fraction) / 10) * 10);
    }
    const dependents = h.children.length * p.number(`${d}.dependent_exemption.amount`);
    const young = h.children.filter((c) => c.age < p.number(`${d}.young_child.ineligible_age`)).length * p.number(`${d}.young_child.amount`);
    const seniors = h.adults.filter((a) => a.age >= p.number(`${b}.exemptions.senior.age_threshold`)).length * p.number(`${b}.exemptions.senior.amount`);
    const subtractions = sciad + dependents + young + seniors;
    const taxable = Math.max(0, tax.agi - subtractions);
    const due = p.scale(`${b}.rates`).marginal(taxable);
    return { tax: due, steps: [step("stateTax.step.deductions", money(subtractions)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
  },

  // Missouri: variables/gov/states/mo/tax/income/ (mo_adjusted_gross_income.py, mo_taxable_income.py,
  // mo_federal_income_tax_deduction.py, mo_head_of_household_exemption.py, mo_income_tax_exempt.py,
  // mo_income_tax_before_credits.py). Missouri splits taxable income between spouses by their share of income and
  // taxes each share on its own.
  MO(h, p, tax) {
    const b = income("mo");
    const fs = tax.filingStatus;
    const f = `${b}.deductions.federal_income_tax`;
    // Federal income tax after credits, adding back the refundable Child Tax Credit (ignored_credits).
    const federalTax = Math.max(0, tax.incomeTaxBeforeCredits - tax.cdcc - (tax.ctcValue - tax.refundableCTC) - tax.eitc);
    const federalDeduction = Math.min(federalTax * p.scale(`${f}.rate`).amount(Math.floor(tax.agi + 0.5)), p.number(`${f}.cap.${fs}`));
    const hoh = fs === "HEAD_OF_HOUSEHOLD" ? p.number(`${b}.exemptions.head_of_household`) : 0;
    const deductions = federalStandardDeduction(h, p, tax) + federalDeduction + hoh;
    const unitTaxable = Math.max(0, tax.agi - deductions);
    const personal = h.adults.map((a, i) => a.annualEarnings + (i === 0 ? h.annualUnemployment : 0));
    const positive = personal.reduce((x, y) => x + Math.max(0, y), 0);
    let due = 0;
    for (const agi of personal) {
      const taxable = positive > 0 ? (Math.max(0, agi) / positive) * unitTaxable : 0;
      if (taxable > p.number(`${b}.minimum_taxable_income`)) due += p.scale(`${b}.rates`).marginal(taxable);
    }
    return { tax: due, steps: [step("stateTax.step.deductions", money(deductions)), step("stateTax.step.taxable", money(unitTaxable)), step("stateTax.step.tax", money(due))] };
  },

  // New York: variables/gov/states/ny/tax/income/ (ny_agi.py, taxable_income/ny_taxable_income.py,
  // ny_standard_deduction.py, ny_exemptions.py, ny_main_income_tax.py). The supplemental tax on incomes over
  // $107,650 isn't ported: New York's EITC only needs this figure where the household credit is paid, far below that.
  NY(h, p, tax) {
    const b = income("ny");
    const fs = tax.filingStatus;
    const deductions = p.number(`${b}.deductions.standard.amount.${fs}`) + h.children.length * p.number(`${b}.exemptions.dependent`);
    const taxable = Math.max(0, tax.agi - deductions);
    const schedule = { SINGLE: "single", JOINT: "joint", HEAD_OF_HOUSEHOLD: "head_of_household" }[fs];
    const due = p.scale(`${b}.main.${schedule}`).marginal(taxable);
    return { tax: due, steps: [step("stateTax.step.deductions", money(deductions)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
  },

  // Virginia, for filers with no one 65 or over (only they can take the low-income credit this is needed for):
  // variables/gov/states/va/tax/income/ (va_agi.py, va_must_file.py, va_standard_deduction.py, va_total_exemptions.py,
  // va_child_dependent_care_expense_deduction.py, va_taxable_income.py, va_income_tax_before_non_refundable_credits.py).
  VA(h, p, tax) {
    const b = income("va");
    const fs = tax.filingStatus;
    const agi = virginiaAGI(h, tax);
    if (agi < p.number(`${b}.filing_requirement.${fs}`)) return { tax: 0, steps: [step("stateTax.step.belowFilingThreshold")] };
    const cd = "gov.irs.credits.cdcc";
    const kids = Math.min(h.children.filter((k) => k.age < p.numberOr(`${cd}.eligibility.child_age`, 13)).length, p.number(`${cd}.eligibility.max`));
    const earningsLimit = h.adults.length === 2 ? Math.min(h.adults[0].annualEarnings, h.adults[1].annualEarnings) : tax.earned;
    const care = Math.min(h.monthlyChildCare * 12, p.number(`${cd}.max`) * kids, earningsLimit);
    const deductions = p.number(`${b}.deductions.standard.${fs}`) + (h.adults.length + h.children.length) * p.number(`${b}.exemptions.personal`) + care;
    const taxable = Math.max(0, agi - deductions);
    const due = p.scale(`${b}.rates`).marginal(taxable);
    return { tax: due, steps: [step("stateTax.step.deductions", money(deductions)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
  },
};

/** Maryland: variables/gov/states/md/tax/income/ (md_agi.py with md_dependent_care_subtraction.py and
 * md_two_income_subtraction.py; md_standard_deduction.py, md_personal_exemption.py, md_aged_exemption.py,
 * md_must_file.py, md_income_tax_before_credits.py). Returns the tax and Maryland AGI. */
STATE_TAX.MD = function MD(h, p, tax) {
  const b = income("md");
  const fs = tax.filingStatus;
  if (!(tax.agi > federalStandardDeduction(h, p, tax))) return { tax: 0, steps: [step("stateTax.step.belowFilingThreshold")] };
  const cd = "gov.irs.credits.cdcc";
  const kids = Math.min(h.children.filter((k) => k.age < p.numberOr(`${cd}.eligibility.child_age`, 13)).length, p.number(`${cd}.eligibility.max`));
  const earningsLimit = h.adults.length === 2 ? Math.min(h.adults[0].annualEarnings, h.adults[1].annualEarnings) : tax.earned;
  const care = Math.min(h.monthlyChildCare * 12, p.number(`${cd}.max`) * kids, earningsLimit);
  // Two-income subtraction for a couple: the smaller spouse's income, up to a cap.
  const twoIncome = h.adults.length === 2
    ? Math.min(p.number(`${b}.agi.subtractions.max_two_income_subtraction`), Math.max(0, Math.min(h.adults[0].annualEarnings + h.annualUnemployment, h.adults[1].annualEarnings))) : 0;
  const mdAgi = Math.max(0, tax.agi - care - twoIncome);
  const sd = `${b}.deductions.standard`;
  const deduction = p.bool(`${sd}.flat_deduction.applies`) ? p.number(`${sd}.flat_deduction.amount.${fs}`)
    : Math.min(Math.max(p.number(`${sd}.rate`) * mdAgi, p.number(`${sd}.min.${fs}`)), p.number(`${sd}.max.${fs}`));
  const schedule = { SINGLE: "single", JOINT: "joint", HEAD_OF_HOUSEHOLD: "head" }[fs];
  const personal = p.scale(`${b}.exemptions.personal.${schedule}`).amount(tax.agi, true) * (h.adults.length + h.children.length);
  const aged = h.adults.filter((a) => a.age >= p.number(`${b}.exemptions.aged.age`)).length * p.number(`${b}.exemptions.aged.amount`);
  const taxable = Math.max(0, mdAgi - deduction - personal - aged);
  const rates = { SINGLE: "single", JOINT: "joint", HEAD_OF_HOUSEHOLD: "head_of_household" }[fs];
  const due = p.scale(`${b}.rates.${rates}`).marginal(taxable);
  return { tax: due, steps: [step("stateTax.step.deductions", money(deduction + personal + aged + care + twoIncome)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
};

/** Delaware, filing jointly (a couple may also file separately on one return; not ported):
 * variables/gov/states/de/tax/income/ (de_agi_joint.py, de_standard_deduction_joint.py, de_taxable_income_joint.py,
 * de_income_tax_before_non_refundable_credits_joint.py). The exclusion for people 60 and over with very low income
 * isn't ported. */
STATE_TAX.DE = function DE(h, p, tax) {
  const b = income("de");
  const sd = `${b}.deductions.standard`;
  const deduction = p.number(`${sd}.amount.${tax.filingStatus}`) + h.adults.filter((a) => a.age >= p.number(`${sd}.additional.age_threshold`)).length * p.number(`${sd}.additional.amount`);
  const taxable = Math.max(0, tax.agi - deduction);
  const due = p.scale(`${b}.rate`).marginal(taxable);
  return { tax: due, steps: [step("stateTax.step.deductions", money(deduction)), step("stateTax.step.taxable", money(taxable)), step("stateTax.step.tax", money(due))] };
};

/** Virginia AGI: federal AGI less unemployment benefits, which Virginia doesn't tax (va_subtractions). */
export function virginiaAGI(h, tax) { return tax.agi - h.annualUnemployment; }
