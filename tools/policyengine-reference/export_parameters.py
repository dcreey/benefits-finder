# Benefits Finder: export the PolicyEngine US parameters the app uses.
#
# Copyright (C) 2026 Useful AI Lab contributors.
# The exported values come from policyengine-us, Copyright (C) PolicyEngine,
# licensed under the GNU Affero General Public License v3.0. This script and
# its output are distributed under the same license (see LICENSE).
#
# Why this goes through PolicyEngine's own loader instead of reading the YAML
# files: many values for the current year are not written in the YAML. The
# model computes them when it loads, by uprating the last published value
# (for example by CPI). Reading the files directly would give stale numbers.
#
# Usage (from this folder):  uv run python export_parameters.py
import csv
import json
import math
from datetime import date
from pathlib import Path

import numpy as np
import policyengine_us
from policyengine_us import CountryTaxBenefitSystem

HERE = Path(__file__).resolve().parent
RESOURCES = HERE.parent.parent / "BenefitsKit" / "Sources" / "BenefitsKit" / "Resources"
UPSTREAM_COMMIT = "616b95b01cfa824509b70574f165a1e113f53b91"

# The periods the app estimates for. Change these and re-run to move the app
# to a new year. Each program reads its parameters on the date PolicyEngine
# would read them for that period.
PERIODS = {
    "snap_month": "2026-12-01",  # SNAP is monthly; its year starts on October 1
    "snap_fpg_date": "2026-10-01",  # SNAP uses the guidelines it adopts each October 1
    "medicaid_year": 2026,  # Medicaid and CHIP: the year's parameters, read on January 1
    "aca_year": 2027,  # Marketplace coverage year (open enrollment runs to January 15, 2027)
    "tax_year": 2026,  # EITC and CTC: the 2026 tax year, filed in early 2027
}

# Only the subtrees the Swift port reads.
SUBTREES = [
    # Phase 2: state EITCs that are a share of the federal EITC (rules/state-credits.js)
    "gov.states.co.tax.income.credits.eitc",
    "gov.states.hi.tax.income.credits.eitc",
    "gov.states.ia.tax.income.credits.earned_income",
    "gov.states.il.tax.income.credits.eitc",
    "gov.states.in.tax.income.credits.earned_income",
    "gov.states.la.tax.income.credits.eitc",
    "gov.states.ma.tax.income.credits.eitc",
    "gov.states.me.tax.income.credits.eitc",
    "gov.states.mi.tax.income.credits.eitc",
    "gov.states.mt.tax.income.credits.eitc",
    "gov.states.ne.tax.income.credits.eitc",
    "gov.states.nj.tax.income.credits.eitc",
    "gov.states.nm.tax.income.credits.eitc",
    "gov.states.or.tax.income.credits.eitc",
    "gov.states.pa.tax.income.credits.eitc",
    "gov.states.ri.tax.income.credits.eitc",
    "gov.states.va.tax.income.credits.eitc.match",
    "gov.states.va.tax.income.credits.eitc.low_income_tax.base",
    "gov.states.vt.tax.income.credits.eitc",
    "gov.states.wi.tax.income.credits.earned_income",
    "gov.hhs.fpg",
    "gov.usda.elderly_age_threshold",
    "gov.usda.snap.max_allotment",
    "gov.usda.snap.min_allotment",
    "gov.usda.snap.low_allotment_uplift",
    "gov.usda.snap.expected_contribution",
    "gov.usda.snap.income.limit",
    "gov.usda.snap.income.deductions.standard",
    "gov.usda.snap.income.deductions.earned_income",
    "gov.usda.snap.income.deductions.excess_shelter_expense",
    "gov.usda.snap.income.deductions.excess_medical_expense",
    "gov.usda.snap.income.deductions.utility.always_standard",
    "gov.usda.snap.income.deductions.utility.heat_and_eat_requires_elderly_disabled",
    "gov.usda.snap.income.deductions.utility.standard",
    "gov.usda.snap.asset_test.limit",
    "gov.usda.snap.work_requirements.abawd",
    "gov.usda.snap.work_requirements.general",
    "gov.hhs.tanf.non_cash",
    "gov.hhs.medicaid.eligibility.categories.covered",
    "gov.hhs.medicaid.eligibility.categories.infant",
    "gov.hhs.medicaid.eligibility.categories.young_child",
    "gov.hhs.medicaid.eligibility.categories.older_child",
    "gov.hhs.medicaid.eligibility.categories.young_adult",
    "gov.hhs.medicaid.eligibility.categories.adult",
    "gov.hhs.medicaid.eligibility.categories.parent",
    "gov.hhs.medicaid.eligibility.categories.pregnant",
    "gov.hhs.medicaid.household",
    "gov.hhs.medicaid.eligibility.work_requirements",
    "gov.dol.minimum_wage",
    "gov.hhs.chip.household",
    "gov.hhs.basic_health_program.eligibility",
    "gov.hhs.chip.child",
    "gov.hhs.chip.pregnant",
    "gov.irs.credits.eitc",
    "gov.irs.credits.ctc",
    "gov.irs.credits.ctc_tax_liability_limit",
    "gov.irs.credits.cdcc",
    "gov.irs.credits.refundable",
    "gov.irs.income.bracket",
    "gov.irs.deductions.standard",
    "gov.irs.deductions.senior_deduction",
    "gov.irs.payroll.social_security.rate",
    "gov.irs.payroll.medicare.rate",
    "gov.aca.required_contribution_percentage",
    "gov.aca.ptc_income_eligibility",
    "gov.aca.age_curves",
    "gov.aca.slcsp",
    "gov.aca.max_child_count",
    "gov.aca.family_tier_states",
    "gov.aca.family_tier_ratings",
    "gov.aca.benchmark_premium_uprating",
    "gov.aca.state_rating_area_cost",
    # Read only by the website (rules/*.js), for every state and DC:
    "gov.usda.snap.emergency_allotment",
    "gov.states.md.usda.snap.min_allotment",
    "gov.states.dc.dhs.snap.min_allotment",
    "gov.states.nj.snap",
    "gov.states.dc.tax.income.snap.temporary_local_benefit",
    "gov.states.ak.dor.permanent_fund_dividend",
    "gov.states.or.oha.medicaid.expansion_chip",
    "gov.aca.family_tier_dependent_child_age_threshold",
]

# Read only on the tax-year date (state credits; rules/state-credits.js, state-eitc-formulas.js, state-income-tax.js).
TAX_SUBTREES = [
    "gov.states.ca.tax.income.credits.earned_income",
    "gov.states.ca.tax.income.credits.young_child",
    "gov.states.ct.tax.income.credits.eitc",
    "gov.states.dc.tax.income.credits.eitc",
    "gov.states.ks.tax.income.credits.eitc_fraction",
    "gov.states.mn.tax.income.credits.cwfc",
    "gov.states.ok.tax.income.credits.earned_income",
    "gov.states.wa.tax.income.credits.working_families_tax_credit",
    # State child tax credits (rules/state-ctc.js)
    "gov.states.co.tax.income.credits.ctc",
    "gov.states.il.tax.income.credits.ctc",
    "gov.states.ma.tax.income.credits.child_and_family",
    "gov.states.md.tax.income.credits.ctc",
    "gov.states.me.tax.income.credits.dependent_exemption",
    "gov.states.ne.tax.income.credits.ctc",
    "gov.states.nm.tax.income.credits.ctc",
    "gov.states.ny.tax.income.credits.ctc",
    "gov.states.or.tax.income.credits.ctc",
    "gov.states.vt.tax.income.credits.ctc",
    # State income tax, for the credits it limits (rules/state-income-tax.js)
    "gov.states.oh.tax.income.rates",
    "gov.states.oh.tax.income.base_adjustment",
    "gov.states.oh.tax.income.exemptions",
    "gov.states.oh.tax.income.agi_threshold",
    "gov.states.oh.tax.income.credits.eitc",
    "gov.states.ut.tax.income.rate",
    "gov.states.ut.tax.income.credits.taxpayer",
    "gov.states.ut.tax.income.credits.earned_income",
    "gov.states.sc.tax.income.rates",
    "gov.states.sc.tax.income.deductions.sciad",
    "gov.states.sc.tax.income.deductions.dependent_exemption",
    "gov.states.sc.tax.income.deductions.young_child",
    "gov.states.sc.tax.income.exemptions.senior",
    "gov.states.sc.tax.income.credits.cdcc",
    "gov.states.sc.tax.income.credits.eitc",
    "gov.states.mo.tax.income.rates",
    "gov.states.mo.tax.income.minimum_taxable_income",
    "gov.states.mo.tax.income.deductions.federal_income_tax",
    "gov.states.mo.tax.income.exemptions",
    "gov.states.mo.tax.income.credits.wftc",
    "gov.states.ny.tax.income.main",
    "gov.states.ny.tax.income.deductions.standard",
    "gov.states.ny.tax.income.exemptions",
    "gov.states.ny.tax.income.credits.eitc",
    "gov.states.ny.tax.income.credits.household_credit",
    "gov.states.va.tax.income.rates",
    "gov.states.va.tax.income.deductions.standard",
    "gov.states.va.tax.income.exemptions",
    "gov.states.va.tax.income.filing_requirement",
    "gov.states.md.tax.income.rates",
    "gov.states.md.tax.income.deductions.standard",
    "gov.states.md.tax.income.exemptions",
    "gov.states.md.tax.income.agi.subtractions.max_two_income_subtraction",
    "gov.states.md.tax.income.credits.cdcc",
    "gov.states.md.tax.income.credits.eitc",
    "gov.states.de.tax.income.rate",
    "gov.states.de.tax.income.deductions.standard",
    "gov.states.de.tax.income.credits.eitc",
    "gov.states.de.tax.income.credits.personal_credits",
    "gov.states.de.tax.income.credits.cdcc",
]

# Federal rules some states freeze at a past date: Oklahoma's EITC uses 2020 law, Washington's age test the law of
# June 9, 2022. Each date gets a snapshot with only these subtrees.
FROZEN = {
    "2020-01-01": ["gov.irs.credits.eitc"],
    "2022-06-09": ["gov.irs.credits.eitc.eligibility"],
}


def plain(value):
    """A JSON-safe copy of a parameter value. Infinity becomes a string."""
    if isinstance(value, (np.bool_, bool)):
        return bool(value)
    if isinstance(value, (np.integer, int)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        f = float(value)
        if math.isinf(f):
            return "inf" if f > 0 else "-inf"
        if math.isnan(f):
            return None
        return f
    if isinstance(value, (list, tuple, np.ndarray)):
        return [plain(v) for v in value]
    if value is None or isinstance(value, str):
        return value
    return str(value)


def dump(node):
    children = getattr(node, "_children", None)
    if children is not None:
        return {str(k): dump(v) for k, v in children.items()}
    if hasattr(node, "thresholds"):
        out = {"_scale": True, "thresholds": plain(node.thresholds)}
        if hasattr(node, "amounts"):
            out["amounts"] = plain(node.amounts)
        if hasattr(node, "rates"):
            out["rates"] = plain(node.rates)
        return out
    return plain(node)


def get(tree, dotted):
    node = tree
    for part in dotted.split("."):
        node = getattr(node, part)
    return node


def put(target, dotted, value):
    parts = dotted.split(".")
    for part in parts[:-1]:
        target = target.setdefault(part, {})
    target[parts[-1]] = value


def snapshot(parameters, on, paths=None):
    at = parameters(on)
    out = {}
    for path in paths or (SUBTREES + (TAX_SUBTREES if on == f"{PERIODS['tax_year']}-01-01" else [])):
        put(out, path, dump(get(at, path)))
    return out


def aca_geography(package_root: Path, aca_year: int):
    """Counties, their rating areas and (where PolicyEngine has it) the county's
    age-40 benchmark premium, from the CSV files PolicyEngine ships."""
    geo = package_root / "parameters" / "gov" / "hhs" / "medicaid" / "geography"
    areas = {}
    with open(geo / "aca_rating_areas.csv") as f:
        for row in csv.DictReader(f):
            areas[row["county"]] = int(row["rating_area"])
    with open(geo / "aca_rating_area_corrections.csv") as f:
        rows = sorted(csv.DictReader(f), key=lambda r: int(r["start_year"]))
        for row in rows:
            if int(row["start_year"]) <= aca_year:
                areas[row["county"]] = int(row["rating_area"])
    source_year = min(aca_year, 2027)
    quotes = {}
    with open(geo / "aca_county_slcsp.csv") as f:
        for row in csv.DictReader(f):
            if int(row["year"]) == source_year:
                quotes[row["county"]] = (int(row["rating_area"]), int(row["age40_ehb_cents"]))
    counties = {}
    for county, area in areas.items():
        state = county[-2:]
        entry = {"id": county, "ratingArea": area}
        quote = quotes.get(county)
        # PolicyEngine uses the county's quote only when it is in the same rating area.
        if quote and quote[0] == area:
            entry["age40Cents"] = quote[1]
        counties.setdefault(state, []).append(entry)
    for state in counties:
        counties[state].sort(key=lambda e: e["id"])
    return {"sourceYear": source_year, "counties": counties}


def main():
    system = CountryTaxBenefitSystem()
    parameters = system.parameters
    dates = sorted({
        PERIODS["snap_month"],
        PERIODS["snap_fpg_date"],
        f"{PERIODS['medicaid_year']}-01-01",
        f"{PERIODS['aca_year']}-01-01",
        f"{PERIODS['aca_year'] - 1}-01-01",
        f"{PERIODS['tax_year']}-01-01",
    })
    package_root = Path(policyengine_us.__file__).resolve().parent
    try:
        from importlib.metadata import version
        pe_version = version("policyengine-us")
    except Exception:
        pe_version = "unknown"
    bundle = {
        "meta": {
            "source": "policyengine-us (https://github.com/PolicyEngine/policyengine-us)",
            "copyright": "Copyright (C) PolicyEngine. Licensed under the GNU Affero General Public License v3.0.",
            "version": pe_version,
            "commit": UPSTREAM_COMMIT,
            "exported": date.today().isoformat(),
            "note": "Values evaluated by PolicyEngine's own parameter loader (including its uprating) on each snapshot date.",
        },
        "periods": PERIODS,
        "snapshots": {**{d: snapshot(parameters, d) for d in dates}, **{d: snapshot(parameters, d, paths) for d, paths in FROZEN.items()}},
    }
    RESOURCES.mkdir(parents=True, exist_ok=True)
    out = RESOURCES / "policyengine-parameters.json"
    out.write_text(json.dumps(bundle, indent=1, sort_keys=True) + "\n")
    geo = aca_geography(package_root, PERIODS["aca_year"])
    geo["meta"] = bundle["meta"]
    (RESOURCES / "aca-geography.json").write_text(json.dumps(geo, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"Wrote {out} ({out.stat().st_size // 1024} KB) for dates {dates}")


if __name__ == "__main__":
    main()
