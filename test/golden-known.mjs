// Known, documented differences from PolicyEngine (see REPORT.md). Key: case name; value: fields allowed to differ.
export const knownDifferences = {};

// Medicaid pathways the port leaves out on purpose (non-MAGI groups). A Medicaid difference is allowed only for a
// person PolicyEngine puts in one of these.
export const unportedMedicaidCategories = new Set(["SENIOR_OR_DISABLED", "MEDICALLY_NEEDY", "SSI_RECIPIENT"]);

// Checks added by later programs: (case, report, details, {check, checkPeople}) => void.
export const extraChecks = [];

// PolicyEngine itemizes this household's federal deductions because that raises Maryland's credit, which is a
// share of the federal care credit (tax_unit_itemizes compares federal plus state tax). Real filers rarely do this,
// and the site doesn't model state income tax.
knownDifferences["MD single parent, kids 3 and 8, earning 14000"] = new Set(["incomeTax", "cdcc"]);
