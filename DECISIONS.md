# Decisions

These are choices I would normally have asked about. Each one says what was decided and why. Most can be changed.

**D1. License: AGPL-3.0, porting policyengine-us.**
- The brief first said not to port PolicyEngine's code and not to add a LICENSE.
- The coordinator then passed on the lab owner's approval of AGPL-3.0, including porting the rules to Swift and reading the parameter YAML.
- The repository is AGPL-3.0 (full text in LICENSE). Ported files keep PolicyEngine's copyright notice and name their source files.
- Lab rule 3 allows this exception for projects that build on copyleft work. See LICENSE-OPTIONS.md.

**D2. Upstream pinned by git commit, not PyPI.**
- The pin is commit `616b95b01cfa824509b70574f165a1e113f53b91` (version 2.243.2). That version wasn't on PyPI, whose newest release was 2.239.25.
- The newest code has the 2026–2027 law changes (OBBBA: CTC, CDCC, senior deduction, Medicaid work requirement, SNAP work rules).
- uv locks it by commit.

**D3. Parameters exported by PolicyEngine's loader, at fixed dates.** Raw YAML lacks uprated current values (RESEARCH.md §3).

**D4. Estimate periods.**

| Program | Period | Why |
| --- | --- | --- |
| SNAP | December 2026, with the fiscal-2027 poverty lines re-based on 2026-10-01 | Today's benefit |
| Medicaid and CHIP | 2026 | |
| Marketplace credit | 2027 coverage, with 2026 poverty lines | It is open enrollment |
| Tax credits | Tax year 2026 | The return people file in early 2027 |

These are fixed in the parameter bundle's `periods`. They move when the bundle is re-exported.

**D5. Six states: CA, FL, IL, NY, PA, TX.**
- They are the largest by population, and they mix expansion and non-expansion Medicaid (FL, TX), a Basic Health Program (NY), state-run marketplaces (CA, IL, NY, PA) and HealthCare.gov (FL, TX).
- Tax credits are federal and work for any state, but the app asks for one of the six because SNAP and health need state rules.

**D6. Household shape.**
- One adult, or a married couple filing jointly, plus children: one household = one SPM unit = one tax unit.
- Other adults (roommates, grandparents) and other filing statuses aren't asked. The data model can grow to them.
- Single parents get head-of-household status, as PolicyEngine assigns it.

**D7. Questions asked, and what is assumed.**
- Asked: wages and weekly hours per adult, unemployment benefits, rent, paying utilities, child care, medical costs for people 60+, savings, and an offer of affordable job insurance.
- Not asked, and assumed: self-employment, investment income, child support, disability, student status, immigration status (assumed citizens), and other insurance.
- The assumptions are shown as notes on each result.

**D8. In the golden runs, PolicyEngine's imputations are turned off.**
- `make_golden.py` sets SSI, TANF and state aged cash supplements to 0, and Medicare Part B enrollment to false.
- Otherwise PolicyEngine imputes them for the made-up households, and they change SNAP and Medicaid. The app doesn't ask about them or model them.

**D9. SNAP work rule (ABAWD).**
- Adults 18–64 who must meet it and don't work 80 hours a month are treated as having used their 3 months, as PolicyEngine does by default.
- That is a conservative estimate. A note on the result says many people are exempt.

**D10. Senior and disability Medicaid not ported.** These non-MAGI groups depend on assets, disability and Medicare, which the app doesn't ask about. The golden tests allow a difference only when PolicyEngine puts that person in one of these groups, and the app says people 65+ may qualify in other ways.

**D11. Senior Medicaid shown as "check with the agency", not "probably not".**
- For anyone 65 or older outside the income-based groups, the Medicaid result is "not estimated", with a step saying that senior or disability Medicaid may apply and pointing to the official link.
- Telling them "probably not" would be wrong for many of them: 20 of the 366 golden households are such cases.
- A family-tier difference found in testing (a 20-year-old head of household in New York) was a port bug, not upstream. Enrollees aged 20 or under count as children for New York's tiers. It is fixed and covered by a unit test.

**D12. The API engine ships without credentials and is off by default.**
- The hosted API's keys must stay confidential, and the lab allows no secrets in the repository and no running server.
- The comparison takes a server address and token typed in at run time, kept in memory.

**D13. No dollar value for health coverage.** Medicaid, CHIP and the Essential Plan show who may qualify, not a dollar amount. Values of insurance are debatable and could mislead. The total adds SNAP, the Marketplace credit and the tax credits.

**D14. LIHEAP not included yet.** Each state sets its own benefit tables (RESEARCH.md §2). A "may qualify" flag is easy to add next.

**D15. Testing without the simulator test runner.**
- Xcode's first-launch setup hadn't been run on this Mac, so `xcrun simctl` hangs and `xcodebuild test` on a simulator fails.
- The rules engine is a Swift package tested on macOS (`swift test`).
- The app is built with `xcodebuild build` and run on a dedicated `benefits-finder` simulator through the system's own `simctl` binary.
- Screens are reached with launch arguments (README) rather than UI tests.

**D16. Spanish.**
- Spanish is written in neutral US Spanish, using "usted" and terms that agencies use (e.g. "Crédito Tributario por Ingreso del Trabajo", "Mercado de seguros").
- "Essential Plan" is kept in English, since it is the program's name.
- A native-speaking benefits counselor should review it (REPORT.md).

**D17. Bundle identifier `org.usefulailab.benefitsfinder`, iOS 17+.** It matches the lab's domain. iOS 17 covers most phones in use.
