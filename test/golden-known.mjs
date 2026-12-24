// Known, documented differences from PolicyEngine (see REPORT.md). Key: case name; value: fields allowed to differ.
export const knownDifferences = {};
// A Delaware couple may file separately on one return; PolicyEngine does when it lowers their tax, which also lowers
// the non-refundable EITC. The port figures the joint return only (DECISIONS D32).
knownDifferences["DE sweep couple, kids 1, 6 and 12, earning 32000"] = new Set(["stateEitc"]);
// PolicyEngine itemizes federal deductions for these Maryland families even though the standard deduction is larger:
// the federal tax it then owes raises the federal child care credit, and Maryland's refundable child care credit is a
// share of that. The port always takes the standard deduction (DECISIONS D31).
for (const e of [2000, 7000, 12000, 17000, 22000]) {
  knownDifferences[`MD sweep parent, kid 2, earning ${e}`] = new Set(["incomeTax", "cdcc", "ctc", "refundableCTC"]);
}

// Medicaid pathways the port leaves out on purpose (non-MAGI groups). A Medicaid difference is allowed only for a
// person PolicyEngine puts in one of these.
export const unportedMedicaidCategories = new Set(["SENIOR_OR_DISABLED", "MEDICALLY_NEEDY", "SSI_RECIPIENT"]);

// Checks added by later programs: (case, report, details, {check, checkPeople}) => void.
export const extraChecks = [];

// State EITCs and child credits (rules/state-credits.js and the files it uses), against PolicyEngine's variable for
// the whole credit (refundable and non-refundable parts together). A "check with the agency" result isn't compared.
export const STATE_EITC_VARIABLE = {
  CO: "co_eitc", HI: "hi_eitc", IA: "ia_eitc", IL: "il_eitc", IN: "in_eitc", LA: "la_eitc", MA: "ma_eitc", ME: "me_eitc", MI: "mi_eitc",
  MT: "mt_eitc", NE: "ne_eitc", NJ: "nj_eitc", NM: "nm_eitc", OR: "or_eitc", PA: "pa_eitc", RI: "ri_eitc", VA: "va_eitc",
  VT: "vt_eitc", WI: "wi_earned_income_credit",
  CA: "ca_eitc", CT: "ct_eitc", DC: "dc_eitc", KS: "ks_total_eitc", MN: "mn_child_and_working_families_credits", OK: "ok_eitc",
  WA: "wa_working_families_tax_credit", OH: "oh_eitc", UT: "ut_eitc", SC: "sc_eitc", MO: "mo_wftc", NY: "ny_eitc", MD: "md_eitc", DE: "de_eitc",
};
export const STATE_CTC_VARIABLE = {
  CA: "ca_yctc", CO: "co_ctc", IL: "il_ctc", MA: "ma_child_and_family_credit_or_dependent_care_credit", MD: "md_ctc",
  ME: "me_dependent_exemption_credit", NE: "ne_refundable_ctc", NM: "nm_ctc", NY: "ny_ctc", OR: "or_ctc", VT: "vt_ctc",
};
extraChecks.push((c, report, d, { check }) => {
  for (const [program, table] of [["stateEitc", STATE_EITC_VARIABLE], ["stateCtc", STATE_CTC_VARIABLE]]) {
    const v = table[c.household.state];
    const want = c.expected.stateCredits?.[v];
    if (!v || want === undefined) continue;
    const r = report.results.find((x) => x.program === program);
    if (r?.eligibility === "notEstimated") continue;
    if (program === "stateCtc" && !r && c.household.children?.length) continue; // not estimated for this household
    check(program, r?.annualValue ?? 0, want);
  }
});

// PolicyEngine itemizes this household's federal deductions because that raises Maryland's credit, which is a
// share of the federal care credit (tax_unit_itemizes compares federal plus state tax). Real filers rarely do this,
// and the site doesn't model state income tax.
knownDifferences["MD single parent, kids 3 and 8, earning 14000"] = new Set(["incomeTax", "cdcc"]);
