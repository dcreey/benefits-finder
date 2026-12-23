# Benefits Finder: compute PolicyEngine's own results for made-up households.
#
# Copyright (C) 2026 Useful AI Lab contributors. Uses policyengine-us,
# Copyright (C) PolicyEngine. Licensed under the GNU AGPL v3.0 (see LICENSE).
#
# Writes BenefitsKit/Tests/BenefitsKitTests/Fixtures/golden.json. The Swift
# tests run the on-device port on the same households and compare.
# Every household here is invented. Usage: uv run python make_golden.py
import json
import sys
from pathlib import Path

from policyengine_us import Simulation

from export_parameters import PERIODS, UPSTREAM_COMMIT

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "BenefitsKit" / "Tests" / "BenefitsKitTests" / "Fixtures" / "golden.json"

COUNTIES = {
    "CA": ["SAN_DIEGO_COUNTY_CA", "FRESNO_COUNTY_CA"],
    "FL": ["MIAMI_DADE_COUNTY_FL", "ORANGE_COUNTY_FL"],
    "IL": ["COOK_COUNTY_IL", "SANGAMON_COUNTY_IL"],
    "NY": ["KINGS_COUNTY_NY", "ERIE_COUNTY_NY"],
    "PA": ["PHILADELPHIA_COUNTY_PA", "ALLEGHENY_COUNTY_PA"],
    "TX": ["HARRIS_COUNTY_TX", "TRAVIS_COUNTY_TX"],
}


def household(state, county, adults, children=(), unemployment=0, rent=0, heating=False, childcare=0,
              savings=0, esi=False, medical=0):
    return {
        "state": state,
        "county": county,
        # Usual weekly hours: earnings at $15 an hour, up to 40.
        "adults": [{"age": a[0], "annualEarnings": a[1], "isPregnant": a[2] if len(a) > 2 else False,
                    "weeklyHours": min(40, round(a[1] / 52 / 15))} for a in adults],
        "children": [{"age": c} for c in children],
        "annualUnemployment": unemployment,
        "monthlyRent": rent,
        "paysHeatingOrCooling": heating,
        "monthlyChildCare": childcare,
        "savings": savings,
        "offeredAffordableJobInsurance": esi,
        "monthlyMedicalCostsOlder": medical,
    }


def cases():
    out = []
    for state, (c1, c2) in COUNTIES.items():
        for e in [0, 9000, 16000, 24000, 36000, 60000]:
            out.append((f"{state} single adult 30 earning {e}", household(state, c1, [(30, e)], rent=900, heating=e < 30000)))
        for e in [0, 14000, 22000, 32000, 48000]:
            out.append((f"{state} single parent, kids 3 and 8, earning {e}",
                        household(state, c2, [(28, e)], [3, 8], rent=1200, heating=True, childcare=300 if e else 0)))
        for e in [18000, 35000, 55000, 90000]:
            out.append((f"{state} married couple, 3 kids, earning {e}",
                        household(state, c1, [(36, e * 0.6), (34, e * 0.4)], [1, 6, 12], rent=1500, heating=True)))
        out.append((f"{state} pregnant woman 24 earning 21000", household(state, c2, [(24, 21000, True)], rent=800)))
        out.append((f"{state} grandparent 67 earning 12000 with teen 17",
                    household(state, c1, [(67, 12000)], [17], rent=700, heating=True, medical=185)))
        out.append((f"{state} adult 58 on unemployment 14000", household(state, c2, [(58, 0)], unemployment=14000, rent=650)))
        out.append((f"{state} couple 45/44, kid 15, job insurance, earning 52000",
                    household(state, c1, [(45, 30000), (44, 22000)], [15], rent=1300, esi=True)))
        out.append((f"{state} single adult 26, savings 9000, earning 11000",
                    household(state, c2, [(26, 11000)], rent=500, savings=9000)))
        out.append((f"{state} young adult 20 earning 13000", household(state, c1, [(20, 13000)], rent=600)))
    return out


STATE_AGED_CASH = ["ca_capi_countable_for_snap", "il_aabd_countable_for_snap", "ny_ssp", "fl_oss", "pa_ssp",
                   "ca_state_supplement_person"]

RANDOM_COUNTIES = {
    "CA": ["SAN_DIEGO_COUNTY_CA", "FRESNO_COUNTY_CA", "TULARE_COUNTY_CA", "SACRAMENTO_COUNTY_CA"],
    "FL": ["MIAMI_DADE_COUNTY_FL", "ORANGE_COUNTY_FL", "DUVAL_COUNTY_FL", "ALACHUA_COUNTY_FL"],
    "IL": ["COOK_COUNTY_IL", "SANGAMON_COUNTY_IL", "DUPAGE_COUNTY_IL", "CHAMPAIGN_COUNTY_IL"],
    "NY": ["KINGS_COUNTY_NY", "ERIE_COUNTY_NY", "NASSAU_COUNTY_NY", "ALBANY_COUNTY_NY"],
    "PA": ["PHILADELPHIA_COUNTY_PA", "ALLEGHENY_COUNTY_PA", "ERIE_COUNTY_PA", "LANCASTER_COUNTY_PA"],
    "TX": ["HARRIS_COUNTY_TX", "TRAVIS_COUNTY_TX", "EL_PASO_COUNTY_TX", "HIDALGO_COUNTY_TX"],
}


def random_cases(n, seed):
    """Made-up households drawn at random, to catch differences the hand-picked cases miss."""
    import random
    rng = random.Random(seed)
    out = []
    for i in range(n):
        state = rng.choice(sorted(RANDOM_COUNTIES))
        county = rng.choice(RANDOM_COUNTIES[state])
        couple = rng.random() < 0.4
        kids = [rng.randint(0, 18) for _ in range(rng.choice([0, 0, 1, 1, 2, 2, 3, 4]))]
        adults = []
        for _ in range(2 if couple else 1):
            age = rng.randint(19, 72)
            earnings = rng.choice([0, 0, rng.randint(1, 20) * 1000, rng.randint(10, 60) * 1000, rng.randint(40, 120) * 1000])
            pregnant = age < 44 and rng.random() < 0.08
            adults.append((age, earnings, pregnant))
        h = household(state, county, adults, kids,
                      unemployment=rng.choice([0, 0, 0, 0, rng.randint(2, 20) * 1000]),
                      rent=rng.choice([0, rng.randint(4, 30) * 100]),
                      heating=rng.random() < 0.6,
                      childcare=rng.choice([0, 0, rng.randint(1, 12) * 100]) if kids else 0,
                      savings=rng.choice([0, 0, rng.randint(1, 20) * 1000]),
                      esi=rng.random() < 0.15,
                      medical=rng.choice([0, rng.randint(1, 40) * 10]) if any(a[0] >= 60 for a in adults) else 0)
        out.append((f"random {seed}-{i} {state}", h))
    return out


def situation(h, years):
    def per_year(value):
        return {str(y): value for y in years}

    people, adults, kids = {}, [], []
    for i, a in enumerate(h["adults"]):
        name = f"adult{i + 1}"
        p = {"age": per_year(a["age"]), "employment_income": per_year(a["annualEarnings"]),
             "is_pregnant": per_year(a["isPregnant"]), "weekly_hours_worked": per_year(a["weeklyHours"]),
             # The app doesn't estimate SSI or TANF cash assistance yet, so leave them out of PolicyEngine's
             # run too (both would count as income for SNAP). See DECISIONS.md.
             "ssi": per_year(0),
             # State cash programs for older people that PolicyEngine would substitute for SSI. Not modeled.
             **{v: per_year(0) for v in STATE_AGED_CASH},
             # Medical costs come from the questionnaire, so PolicyEngine's own Medicare Part B estimate is off.
             "medicare_part_b_enrolled": per_year(False)}
        if a["age"] >= 60 and not any(b["age"] >= 60 for b in h["adults"][:i]):
            p["other_medical_expenses"] = per_year(h.get("monthlyMedicalCostsOlder", 0) * 12)
        if h["offeredAffordableJobInsurance"]:
            p["offered_aca_disqualifying_esi"] = per_year(True)
        if i == 0:
            p["unemployment_compensation"] = per_year(h["annualUnemployment"])
            p["rent"] = per_year(h["monthlyRent"] * 12)
            p["bank_account_assets"] = per_year(h["savings"])
        people[name] = p
        adults.append(name)
    for i, c in enumerate(h["children"]):
        name = f"child{i + 1}"
        p = {"age": per_year(c["age"]), "ssi": per_year(0), "medicare_part_b_enrolled": per_year(False)}
        if h["offeredAffordableJobInsurance"]:
            p["offered_aca_disqualifying_esi"] = per_year(True)
        people[name] = p
        kids.append(name)
    members = adults + kids
    marital = {"couple": {"members": adults}} if len(adults) == 2 else {"m_adult1": {"members": ["adult1"]}}
    for k in kids:
        marital[f"m_{k}"] = {"members": [k]}
    hh = {"members": members, "state_code": per_year(h["state"])}
    if h.get("county"):
        hh["county_str"] = per_year(h["county"])
    return {
        "people": people,
        "tax_units": {"tax_unit": {"members": members}},
        "families": {"family": {"members": members}},
        "spm_units": {"spm_unit": {"members": members,
                                   "childcare_expenses": per_year(h["monthlyChildCare"] * 12),
                                   "has_heating_cooling_expense": per_year(h["paysHeatingOrCooling"]),
                                   "tanf": per_year(0)}},
        "marital_units": marital,
        "households": {"household": hh},
    }


def run(h):
    med_year, aca_year, tax_year = PERIODS["medicaid_year"], PERIODS["aca_year"], PERIODS["tax_year"]
    sim = Simulation(situation=situation(h, sorted({med_year, aca_year, tax_year})))
    month = PERIODS["snap_month"][:7]

    def calc(var, period):
        return [float(x) for x in sim.calculate(var, period)]

    return {
        "snapMonthly": calc("snap", month)[0],
        "medicaid": [bool(x) for x in calc("is_medicaid_eligible", med_year)],
        "chip": [bool(x) for x in calc("is_chip_eligible", med_year)],
        "medicaidCategory": [str(x) for x in sim.calculate("medicaid_category", med_year).decode_to_str()],
        "acaMedicaid": [bool(x) for x in calc("is_medicaid_eligible", aca_year)],
        "acaPTC": calc("aca_ptc", aca_year)[0],
        "eitc": calc("eitc", tax_year)[0],
        "ctcValue": calc("ctc_value", tax_year)[0],
        "refundableCTC": calc("refundable_ctc", tax_year)[0],
        "incomeTaxBeforeCredits": calc("income_tax_before_credits", tax_year)[0],
        "cdcc": calc("capped_cdcc", tax_year)[0],
    }


def main():
    args = sys.argv[1:]
    out = OUT
    if args and args[0] == "--random":
        count, seed = int(args[1]), int(args[2])
        selected, only = random_cases(count, seed), None
        out = OUT.with_name("golden-random.json")
    else:
        only = args[0] if args else None
        selected = cases()
    results = []
    for name, h in selected:
        if only and only not in name:
            continue
        expected = run(h)
        results.append({"name": name, "household": h, "expected": expected})
        print(name, json.dumps({k: v for k, v in expected.items() if k != "medicaidCategory"}), flush=True)
    if only:
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({
        "meta": {"source": "policyengine-us", "commit": UPSTREAM_COMMIT, "periods": PERIODS,
                 "note": "Made-up households. Expected values computed by the pinned policyengine-us."},
        "cases": results,
    }, indent=1) + "\n")
    print(f"Wrote {len(results)} cases to {out}")


if __name__ == "__main__":
    main()
