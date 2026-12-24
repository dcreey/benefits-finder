# Benefits Finder: export the list of programs policyengine-us models, with the official sources its parameters cite.
#
# Copyright (C) 2026 Useful AI Lab contributors. The program list (programs.yaml) and the references come from
# policyengine-us, Copyright (C) PolicyEngine, licensed under the GNU AGPL v3.0. Distributed under the same license.
#
# Writes data/policyengine-coverage.json: one entry per program and per state implementation in
# policyengine_us/programs.yaml, with up to 6 official reference links found in the parameters under the
# program's parameter prefix (metadata.reference). Only government (.gov, .us, .mil, state legislature) links are
# kept: the dataset lists official sources only. tools/seed-programs.mjs reads this file.
#
# Usage (from this folder):  uv run python export_programs.py
import json
import re
from pathlib import Path
from urllib.parse import urlparse

import policyengine_us
import yaml
from policyengine_us import CountryTaxBenefitSystem

from export_parameters import UPSTREAM_COMMIT

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "data" / "policyengine-coverage.json"
STATES = {"AK", "AL", "AR", "AZ", "CA", "CO", "CT", "DC", "DE", "FL", "GA", "HI", "IA", "ID", "IL", "IN", "KS", "KY",
          "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT", "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH",
          "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA", "WI", "WV", "WY"}
STATE_NAMES = {"Wisconsin": "WI", "Maryland": "MD"}
# Programs that live in a county or city: the state they are in.
LOCAL = {"Riverside County": "CA", "Los Angeles County": "CA", "Marin County": "CA", "Orange County": "CA",
         "San Bernardino County": "CA", "Alameda County": "CA", "San Mateo County": "CA", "Santa Clara County": "CA",
         "Contra Costa County": "CA", "San Francisco County": "CA", "San Francisco": "CA", "Chicago": "IL",
         "New York City": "NY", "Yonkers, NY": "NY", "Philadelphia, PA": "PA", "Kansas City, MO": "MO",
         "St. Louis, MO": "MO", "All 92 Indiana counties": "IN", "Multnomah County, OR": "OR", "Denver, CO": "CO",
         "Glendale, CO": "CO", "Greenwood Village, CO": "CO", "Sheridan, CO": "CO",
         "Louisville/Jefferson County, KY": "KY", "Lexington/Fayette County, KY": "KY", "Wilmington, DE": "DE",
         "Montgomery County, MD": "MD", "Dallas County, TX": "TX", "Harris County, TX": "TX"}


def official(url):
    try:
        host = urlparse(url).hostname or ""
    except ValueError:
        return False
    host = host.lower()
    return (host.endswith(".gov") or host.endswith(".us") or host.endswith(".mil")
            or re.search(r"(^|\.)(legis|legislature|leg)\.", host) is not None
            or host.endswith("legislature.mi.gov") or host in {"www.ssa.gov", "secure.ssa.gov"})


def references(parameters, prefix, limit=6):
    if not prefix:
        return []
    node = parameters
    try:
        for part in prefix.split("."):
            node = getattr(node, part)
    except AttributeError:
        return []
    found, seen = [], set()
    nodes = [node] + (list(node.get_descendants()) if hasattr(node, "get_descendants") else [])
    for n in nodes:
        for ref in (getattr(n, "metadata", None) or {}).get("reference") or []:
            if not isinstance(ref, dict):
                continue
            href, title = ref.get("href") or "", ref.get("title") or ""
            if not isinstance(href, str) or not isinstance(title, str):
                continue
            href, title = href.strip(), title.strip()
            key = href.split("#")[0]
            if href.startswith("https://") and official(href) and key not in seen:
                seen.add(key)
                found.append({"title": title or href, "url": href})
                if len(found) >= limit:
                    return found
    return found


def jurisdiction(coverage):
    coverage = (coverage or "").strip()
    if coverage in STATES:
        return coverage, None
    if coverage in STATE_NAMES:
        return STATE_NAMES[coverage], None
    if coverage in LOCAL:
        return LOCAL[coverage], coverage
    return "US", None


def main():
    system = CountryTaxBenefitSystem()
    parameters = system.parameters
    registry = yaml.safe_load((Path(policyengine_us.__file__).parent / "programs.yaml").read_text())
    entries = []
    for p in registry["programs"]:
        j, locality = jurisdiction(p.get("coverage"))
        entries.append({
            "policyengine_id": p["id"], "name": p.get("name"), "full_name": p.get("full_name"),
            "jurisdiction": j, "locality": locality, "coverage": p.get("coverage"), "category": p.get("category"),
            "agency": p.get("agency"), "status": p.get("status"), "variable": p.get("variable"),
            "parameter_prefix": p.get("parameter_prefix"), "notes": p.get("notes"),
            "sources": references(parameters, p.get("parameter_prefix")),
        })
        for s in p.get("state_implementations") or []:
            prefix = s.get("parameter_prefix")
            if not prefix and s.get("variable"):
                # Most state implementations keep their parameters under gov.states.<st>; find the subtree that
                # names the program.
                key = {"tanf": "tanf", "ccdf": "", "liheap": "liheap", "ssi_state_supplement": "ssp"}.get(p["id"], p["id"])
                prefix = f"gov.states.{s['state'].lower()}"
                refs = [r for r in references(parameters, prefix, limit=400) if key and key in json.dumps(r).lower()][:6]
            else:
                refs = references(parameters, prefix)
            entries.append({
                "policyengine_id": f"{p['id']}:{s['state']}:{s.get('variable') or s.get('name')}", "parent": p["id"],
                "name": s.get("name"), "full_name": s.get("full_name") or s.get("name"), "jurisdiction": s["state"],
                "locality": None, "category": p.get("category"), "agency": None, "status": s.get("status"),
                "variable": s.get("variable"), "parameter_prefix": prefix, "notes": s.get("notes"),
                "legal_reference": s.get("reference"), "effective": str(s["effective"]) if s.get("effective") else None,
                "sources": refs,
            })
    # State EITCs and child tax credits are part of PolicyEngine's state income tax entry, not listed one by one in
    # programs.yaml: list each credit variable with its label and the references under the state's credits.
    from make_golden import ALL_STATES, state_credit_variables
    for state in ALL_STATES:
        st = state.lower()
        for name in state_credit_variables(system, state):
            if name in ("wv_sctc",):  # West Virginia's senior citizens' property tax credit, not a child credit
                continue
            var = system.variables[name]
            kind = "eitc" if re.search(r"eitc|earned_income", name) else "ctc"
            credits = f"gov.states.{st}.tax.income.credits"
            node = parameters
            try:
                for part in credits.split("."):
                    node = getattr(node, part)
                subtrees = [k for k in node.children if (kind == "eitc" and re.search(r"eitc|earned", k)) or
                            (kind == "ctc" and re.search(r"ctc|child|young_child|working_famil|family", k))]
            except AttributeError:
                subtrees = []
            own = var.reference if isinstance(var.reference, (list, tuple)) else ([var.reference] if var.reference else [])
            refs = [{"title": var.label, "url": u} for u in own if isinstance(u, str) and u.startswith("https://") and official(u)]
            for sub in subtrees:
                refs += [r for r in references(parameters, f"{credits}.{sub}") if r not in refs]
            entries.append({
                "policyengine_id": f"state_income_tax:{state}:{name}", "parent": "state_income_tax", "credit": kind,
                "name": var.label, "full_name": var.label, "jurisdiction": state, "locality": None,
                "category": "Taxes", "agency": None, "status": "complete", "variable": name,
                "parameter_prefix": f"{credits}.{subtrees[0]}" if subtrees else credits, "notes": None,
                "sources": refs[:6],
            })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "meta": {"source": "policyengine-us programs.yaml and parameter metadata", "commit": UPSTREAM_COMMIT,
                 "copyright": "Copyright (C) PolicyEngine. Licensed under the GNU Affero General Public License v3.0.",
                 "note": "Official (government) reference links only."},
        "programs": entries,
    }, indent=1) + "\n")
    print(f"Wrote {len(entries)} entries to {OUT}")


if __name__ == "__main__":
    main()
