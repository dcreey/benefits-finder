// Known, documented differences from PolicyEngine (see REPORT.md). Key: case name; value: fields allowed to differ.
export const knownDifferences = {};

// Medicaid pathways the port leaves out on purpose (non-MAGI groups). A Medicaid difference is allowed only for a
// person PolicyEngine puts in one of these.
export const unportedMedicaidCategories = new Set(["SENIOR_OR_DISABLED", "MEDICALLY_NEEDY", "SSI_RECIPIENT"]);

// Checks added by later programs: (case, report, details, {check, checkPeople}) => void.
export const extraChecks = [];

// Phase 2: state EITCs that are a share of the federal credit (rules/state-credits.js), against PolicyEngine's
// refundable state EITC variable. A "check with the agency" result (a worker outside the federal ages) isn't compared.
const STATE_EITC_VARIABLE = {
  CO: "co_eitc", HI: "hi_eitc", IA: "ia_eitc", IL: "il_eitc", IN: "in_eitc", LA: "la_eitc", MA: "ma_eitc", ME: "me_eitc", MI: "mi_eitc",
  MT: "mt_eitc", NE: "ne_eitc", NJ: "nj_eitc", NM: "nm_eitc", OR: "or_eitc", PA: "pa_eitc", RI: "ri_refundable_eitc", VA: "va_refundable_eitc",
  VT: "vt_eitc", WI: "wi_earned_income_credit",
};
extraChecks.push((c, report, d, { check }) => {
  const v = STATE_EITC_VARIABLE[c.household.state];
  const want = c.expected.stateCredits?.[v];
  if (!v || want === undefined) return;
  const r = report.results.find((x) => x.program === "stateEitc");
  if (!r || r.eligibility === "notEstimated") return;
  check("stateEitc", r.annualValue, want);
});

// PolicyEngine itemizes this household's federal deductions because that raises Maryland's credit, which is a
// share of the federal care credit (tax_unit_itemizes compares federal plus state tax). Real filers rarely do this,
// and the site doesn't model state income tax.
knownDifferences["MD single parent, kids 3 and 8, earning 14000"] = new Set(["incomeTax", "cdcc"]);
