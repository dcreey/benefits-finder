# Research

The research was done in December 2026. Sources are listed in [SOURCES.md](SOURCES.md).

## 1. How policyengine-us is built

[policyengine-us](https://github.com/PolicyEngine/policyengine-us) is a Python package on top of PolicyEngine Core, a fork of OpenFisca. It is AGPL-3.0. At the pinned commit (`616b95b`, version 2.243.2) it has:

| Part | Count | What it is |
| --- | --- | --- |
| Variables | 8,959 Python files | One formula each, such as `snap_net_income`. A variable is defined for an entity (person, tax unit, SPM unit, family, household) and a period (year or month). It reads other variables and parameters. |
| Parameters | 8,857 YAML files | Values that change over time, with dates, units, legal references and sometimes uprating rules. Examples: poverty guidelines, SNAP allotments, EITC rates, Medicaid income limits by state. Some are tables (`breakdown` by state, size or region). Others are bracket scales. |
| Tests | 6,618 YAML files | Each gives a period, inputs and expected outputs for one or a few variables. Many test a single variable with its inputs fixed. Others are full households ("integration"). |

How a calculation works:

- The engine resolves variables lazily. Asking for `snap` computes the variables `snap` needs, recursively, caching each one.
- Formulas are vectorised NumPy. A formula runs on all people or units at once, and uses `where`, `select` and `max_` instead of `if`.
- Values move between entities through `sum`, `any` and `project`.
- Monthly variables can be asked for over a year; the engine adds up the months.
- Inputs missing from a household take defaults. Some defaults are imputed, and this matters for matching: PolicyEngine estimates SSI, TANF (CalWORKs in CA) and state supplements itself, and puts adults 65+ on Medicare Part B. The golden runs set these to zero (see DECISIONS.md).

Uprating is a pitfall for anyone who reads the YAML directly. Many parameters have no value for the current year. Values are projected at load time from an index named in the YAML's `metadata.uprating`, such as CPI-U or chained CPI, and sometimes rounded. Reading the raw YAML would therefore give last year's numbers. This is why the port exports values through PolicyEngine's own loader (section 3).

## 2. How hard is a Swift port of the core subset?

It was done for this proof of concept, so this section reports what it took rather than a guess.

| Program | Upstream variables touched | Swift | Difficulty |
| --- | --- | --- | --- |
| SNAP | ~40 of 116 | `SNAP.swift`, ~250 lines | **Medium-high.** The arithmetic is simple. The hard parts: <ul><li>state options (broad-based categorical eligibility through TANF non-cash rules, including New York's special gross limits)</li><li>utility allowances by state and, in New York, by region</li><li>the elderly or disabled rules: medical deduction, no shelter cap, the asset limit</li><li>the ABAWD time limit with its exemptions</li><li>prorating the income of excluded members</li><li>the exact rounding: whole-dollar half-up, then cents, then ceiling</li><li>the date the poverty lines are re-based for each state group</li></ul> |
| Medicaid/CHIP (MAGI groups) | ~30 of 496 | `Medicaid.swift`, ~135 lines | **Medium** for the income-based groups: <ul><li>categories by age, pregnancy and parent status</li><li>income limits as a share of the poverty line, by state</li><li>household size counts expected babies</li><li>CHIP for children above Medicaid</li><li>New York's Essential Plan (Basic Health Program)</li><li>the 2027 work requirement (OBBBA), with SNAP compliance passing through</li></ul> **Hard, not ported:** the non-MAGI groups (aged, blind and disabled; medically needy; SSI-linked). Most of the 474 Medicaid files are these and state-specific programs. |
| ACA premium tax credit | ~20 of 85 | `ACA.swift`, ~150 lines | **Medium.** <ul><li>MAGI as a share of the poverty line, floored to whole percents</li><li>the applicable-percentage scale, interpolated and rounded</li><li>who is an enrollee: not eligible for Medicaid, CHIP or BHP, under 65, no affordable job coverage</li><li>the benchmark premium: county or rating-area age-40 cost, the age curve, only the 3 oldest children charged, New York's family tiers</li></ul> The benchmark needs data, not just rules: about 180 KB of county tables. |
| EITC, CTC, CDCC | ~45 | `TaxCredits.swift`, ~150 lines | **Medium-low** for wage earners with the standard deduction. <ul><li>2026 law after OBBBA: $2,200 CTC, $1,700 refundable cap, the senior deduction, the CDCC's new 50/35/20% structure</li><li>the CDCC is applied before the CTC's tax limit</li></ul> Not ported: itemized deductions, investment and self-employment income, state credits. |
| LIHEAP | 2 federal + state programs | not ported | Easy to add as a "may qualify" flag (income ≤ 150% of the poverty line or 60% of state median income). A dollar amount is hard: each state sets its own benefit tables, and PolicyEngine has them for only some states. Left for later; see REPORT.md. |

**Totals:**

- About 840 lines of Swift for the rules, plus a ~200-line parameter reader.
- The work concentrates in a few places: SNAP state options, rounding, and making the test households match PolicyEngine's imputed defaults.

**How the port is checked:**

- 366 made-up households (126 hand-picked across the six states, 240 random) are computed by the pinned policyengine-us. Every test run compares the Swift results with them.
- 3,660 checks, no unexplained differences. The 20 documented differences are all people PolicyEngine puts in non-MAGI senior or disability Medicaid, which isn't ported.
- A few cases come from PolicyEngine's own test YAML.

Most of PolicyEngine's test YAML can't be reused as-is. It tests single variables with intermediate inputs fixed. The port computes each program as one function, so those inputs can't be set. Golden households computed by the real package are a stronger check of what the app actually shows.

**Keeping up with upstream** is the real long-term cost. PolicyEngine releases very often: the pinned commit is version 2.243.2, while PyPI's newest release was still 2.239.25. Each upgrade needs three steps:

1. Re-export the parameters (automatic).
2. Regenerate the golden households (automatic).
3. Fix whatever logic changed (manual: read the upstream diff for the ported files; their names are in each Swift file's header).

The golden tests make the third step visible rather than silent.

## 3. Can the parameter YAML be read at build time?

Yes, through PolicyEngine's loader, not as raw YAML.

`tools/policyengine-reference/export_parameters.py` loads `policyengine-us` at the pinned commit. It evaluates the needed parameter subtrees on four dates (2026-01-01, 2026-10-01, 2026-12-01, 2027-01-01), so uprating and rounding are already applied. It writes:

- `policyengine-parameters.json`, 585 KB
- `aca-geography.json`, 179 KB: county rating areas and age-40 benchmark costs

Infinity is stored as `"inf"`. Brackets are stored as `{thresholds, amounts|rates}`.

The app reads these JSON files at launch. There's no Python on the phone and no network.

Why not parse the YAML in Swift?

- The uprating logic would have to be ported too.
- Breakdown and metadata conventions vary across the 8,857 files.
- The loader is the authoritative interpretation.

The export is a developer step, run when moving the upstream pin, not part of the Xcode build. That keeps the app build free of Python.

## 4. The PolicyEngine API

- **Endpoint:** `POST /us/calculate` with a "situation" JSON: people, tax units, SPM units, families, households. You give inputs by period and ask for outputs by giving `null`. The response is the same JSON with the nulls filled in. `PolicyEngineAPIEngine.requestBody` builds this.
- **Hosts (tested 2026-12-22):**
  - `api.policyengine.org/us/calculate` returns 403. The public app API no longer serves calculations to anonymous callers.
  - `household.api.policyengine.org/us/calculate` returns 401 without a token. It needs an OAuth client-credentials token from PolicyEngine's Auth0 tenant (audience `https://household.api.policyengine.org`). Credentials are issued on request (hello@policyengine.org). A phone app can't ship those credentials: lab rule, and the terms say keys must stay confidential.
- **Terms** (`policyengine.org/us/api/terms`), in summary:
  - keys are confidential
  - don't send personal identifiers
  - PolicyEngine may process and log request data for caching, abuse prevention, debugging and research, with no retention period stated
  - results are illustrative only
  - using the hosted API doesn't by itself bring in the AGPL; the AGPL governs the code if you run or change it
  - PolicyEngine claims no rights in the underlying laws and rates
- **Limits:** none published for the household API; access is by agreement.
- **Self-hosting:** `ghcr.io/policyengine/policyengine-household-api` (AGPL-3.0) runs with no authentication by default. It needs about 4 GB of RAM and serves on port 8080. This is how the app's comparison engine can be used without sending data to PolicyEngine. It would need a paid server to offer to the public, which the lab rules don't allow.
- **Privacy:** any use of the API sends the household's income, ages and location off the phone. The answers have no names, but they are sensitive. This is the main reason the app runs the rules on the device.

## 5. MyFriendBen

[MyFriendBen](https://github.com/MyFriendBen) is an open-source benefits screener. It started in Colorado and is now white-labelled for CO, IL, KS, MA, MO, NC, NJ, TX, WA and others.

| Part | Language | License |
| --- | --- | --- |
| `benefits-api` | Python/Django | MPL-2.0 |
| `benefits-calculator` | TypeScript/React | MPL-2.0 |
| `mfb-translations` | — | MIT |

How it uses PolicyEngine:

- Its server builds a PolicyEngine situation from the screener answers (`programs/programs/policyengine/engines.py`) and calls the authenticated household API.
- Programs PolicyEngine covers come from there: SNAP, Medicaid, ACA, tax credits, WIC, school meals, Lifeline and others.
- Local programs (CCDF, Head Start, LIHEAP, weatherization, CSFP, state programs) are its own Python.
- It stores screens in a database and uses Sentry for errors.
- It is a web app with a server, not a private on-device tool.

What we can learn from it:

- A question flow refined with benefits counselors.
- Plain-language program descriptions.
- Translations into many languages.
- Its list of programs to cover next.

Because it is MPL-2.0, its code could be reused file by file with notices kept. We didn't copy any of it.

## 6. Other screeners

| Tool | What it is | On device? | Open? |
| --- | --- | --- | --- |
| [USA.gov benefit finder](https://www.usa.gov/benefit-finder) | Federal: life-event questions that point to programs. Benefits.gov has been retired into it. | No (web) | Content public; no amounts estimated |
| mRelief | Nonprofit SNAP screener and application help, web and SMS, all states | No | No |
| SNAP Screener (snapscreener.com) | SNAP estimate calculator; claims a match with official amounts in 98.6% of 37,000 cases | No (web) | No |
| Atlanta Fed CLIFF tools and Policy Rules Database | Benefits-cliff planning for career coaches. The rules database covers all 50 states plus DC and is on GitHub (Research-Division/policy-rules-database), reported as GPL-3.0. | No (R/web) | Rules database: yes |
| State screeners (e.g. Maryland's Unified Benefits Screener) | One state's programs | No | Usually no |
| MyFriendBen | See above | No | MPL-2.0 |
| PolicyEngine's own household calculator | Full model, web | No (sends to PolicyEngine) | AGPL-3.0 |

None of these runs the rules privately on the phone while also showing dollar amounts and how each was worked out. That is the gap this app tries to fill.

The Atlanta Fed's database is a possible second source for checking the port: it is open, multi-state and independently built. The Aspen Institute's 2026 framework for judging screeners ("Bridging the Information Gap") is a useful checklist for the counselor review.
