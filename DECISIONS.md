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

## Website and program database (December 2026)

**D18. The website runs a JavaScript port of the Swift port, in the browser.**
- The lab allows no server and no running cost, and household answers must not leave the device. So the rules have to run in the page.
- `rules/*.js` follows the Swift code line for line, including its rounding: Swift's `.rounded()` rounds halves away from zero. Both read the same exported parameter JSON. That keeps the two ports in step, and the 366 Swift golden households check the JavaScript too.
- More states need more rules. Running every state and DC through PolicyEngine (714 more households) found what the six-state port lacked. Each was ported from PolicyEngine and is now in the JavaScript:
  - Alaska's Permanent Fund Dividend, counted in tax, ACA and Medicaid income but not SNAP
  - the state SNAP minimums in Maryland (60+), DC and New Jersey, and DC's local SNAP supplement
  - Georgia's parent-group deprivation rule
  - Oregon's expansion CHIP group
  - Vermont's family-tier Marketplace pricing
- One household differs on purpose: in Maryland, PolicyEngine itemizes federal deductions to raise a state credit. It is listed in `test/golden-known.mjs`.
- The Swift app is unchanged and still covers six states.

**D19. One copy of the numbers.** The site copies `BenefitsKit/Sources/BenefitsKit/Resources/*.json` into `dist/data/` at build time. The step and note text comes from the app's `Localizable.strings`. Web-only text lives in `site/i18n/`.

**D20. State pages are static; the calculator reads only `?st=` from them.**
- `/tx/` and the others are plain HTML, built from the database, so they work without JavaScript and can be indexed.
- Their link into the calculator carries `?st=TX`, which only preselects the state, and the page removes it from the address at once.
- No answer is ever written to the address.
- The directory's filters (state, category, words, "checked only") are in the address on purpose. They describe programs, not the person.

**D21. Answers saved only on request.** "Remember my answers on this device" is off by default. When it is on, the answers go to `localStorage` only. Turning it off, or "Start over", deletes them.

**D22. Copy for AI without leaking the household.**
- The kit's Ask links can carry the copied text in the address. The general part is the same for every household: the eight calculator programs in a fixed order, with generic names and summaries.
- The state, the state's own program names, results and amounts are `mine`. They are copied only when the person ticks "Include my own numbers", and then the kit copies first and the links carry nothing.
- Tested in the browser: a Texas and a New York household produce the same text and the same links.

**D23. Program database: one JSON file per jurisdiction, with a schema and three confidence levels.**
- Files are per jurisdiction (US, 50 states, DC), so research batches and reviews touch one file at a time.
- `confidence`:
  - `confirmed`: everything checked on official pages
  - `partial`: the program and its official page were checked, but some details are ours or PolicyEngine's
  - `unconfirmed`: from PolicyEngine's model and its citations only; shown with a warning and never as fact
- Sources PolicyEngine cites, not yet opened by us, are marked `via: "policyengine"`.
- The seed covers every program PolicyEngine US models (its `programs.yaml` registry, state implementations and state tax credits) and the main federal programs. Each state's SNAP, Medicaid, CHIP and Marketplace records start from the state's official portal.
- Records whose site blocks automated checks can't be `confirmed`. The validator enforces this.

**D24. Data license: CC BY 4.0.** The code stays AGPL-3.0. For the facts and links, attribution is the only condition, so anyone (agencies, nonprofits, other screeners) can reuse them. CC0 was considered, but attribution helps people find the source to report errors. The calculator's parameters are PolicyEngine's, AGPL-3.0, and are labelled so on `/data/`.

**D25. `form-action 'self'` instead of `'none'`.** The directory's filter form submits to `/programs/` when JavaScript is off, so the list can still be filtered in the address. Everything else in the lab's policy is unchanged.

**D26. The website is English and Spanish; the database pages are English.**
- The calculator, its results and the privacy text are in both languages (`?lang=es` and a switch).
- State, directory and program pages are generated in English, with Spanish program names where the record has them. Translating 700 generated pages is left for later.

## State credits and other programs (phases 2 and 3)

**D27. State EITCs: only those that are a share of the federal credit, and refundable.**
- The calculator estimates 19 state EITCs: CO, HI, IA, IL, IN, LA, MA, ME, MI, MT, NE, NJ, NM, OR, PA, RI, VA, VT and WI. Each is a rate times the federal EITC. The rate comes from PolicyEngine's parameters; it varies by number of children in ME, VT and WI, and is higher with a child under 3 in OR.
- All are paid even when no state tax is owed, so the result doesn't depend on state income tax, which the site doesn't model.
- Each is checked against PolicyEngine's variable in every golden household of its state.
- A worker without children outside the federal ages (under 25, or over 64), in a state that covers more ages (CO, IL, ME, NJ, NM), gets "check with the agency". PolicyEngine computes a separate credit for them that isn't ported.
- Left as "check with the agency", listed per state with their PolicyEngine citations:
  - credits with their own schedules: CA CalEITC and Young Child Tax Credit, MN Child and Working Families Credits, WA Working Families Tax Credit, DC
  - credits limited by state tax or with a non-refundable part: CT, DE, KS, MD, NY, OK, SC, OH, UT, VA's non-refundable option
  - every state child tax credit
- Porting them needs state income tax for each state. That is a large job, and errors there would be costly, so it was stopped and documented.

**D28. Senior and disability Medicaid not ported.**
- It needs answers the questionnaire doesn't ask: disability, assets beyond savings, Medicare, and SSI receipt.
- Each state also has its own income and asset rules. PolicyEngine models them (`is_optional_senior_or_disabled_for_medicaid` and related variables).
- The documented golden differences remain, and those people still get "check with the agency".
- Medicare Savings Programs are listed with medicare.gov's page.

**D29. Programs the calculator doesn't estimate link to an official page, never a guessed one.**
- Where a state's own application page hasn't been confirmed, the site links to a federal page only if that page really lists each state's office or program. Those pages are:
  - ACF's state and tribal TANF contacts
  - ACF's LIHEAP state contacts
  - childcare.gov
  - the Head Start locator
  - USDA's SNAP state directory and Summer EBT page
  - HUD's voucher and housing agency pages
  - the Labor Department's unemployment page
- The page says plainly that it is a federal finder.
- Other records with no confirmed page link only to their own program page, with "ask the agency". These include state tax credits, SSI state supplements and state school-meal programs.
- The state record stays `unconfirmed`, and the finder link isn't written into it.

**D30. WIC, school meals, Lifeline, TANF and LIHEAP stay "check with the agency" for now.**
- PolicyEngine models all five, but they rest on inputs that it imputes or that this questionnaire lacks:
  - WIC: nutritional risk and breastfeeding
  - school meals: school enrollment, and the state's own reimbursement tiers
  - Lifeline: participation in other programs and the household's phone service
  - TANF: 51 separate state programs, each with its own code
  - LIHEAP: state benefit tables
- Each is listed in the results ("Other programs to check in <state>") when the household's answers make it relevant, with an official link.

## Every state EITC, the Basic Health Program and state child credits (phase 4)

**D31. State EITCs in all 32 states and DC that have one.** This replaces D27's list of deferred states.
- **A refundable share of the federal credit** (`rules/state-credits.js`, unchanged from D27): CO, HI, IA, IL, IN, LA, MA, ME, MI, MT, NE, NJ, NM, OR, PA, RI, VT and WI.
- **Their own formulas, paid even with no state tax** (`rules/state-eitc-formulas.js`):
  - CA: CalEITC, plus the Young Child Tax Credit
  - CT: 40% plus $250 with a child
  - DC: 85%, or DC's own credit for workers without children
  - KS: 17%; its parts against tax and refundable always add up to this
  - MN: the Child and Working Families Credits
  - OK: 5% of the federal credit under 2020 law, from a frozen 2020 snapshot of the federal parameters
  - WA: the Working Families Tax Credit, with its ages from federal law as of June 9, 2022
  - NY: 30%, less the household credit that New York tax allows
  - VA: 20% refundable, or the larger non-refundable choice (20% or the low-income credit) up to Virginia tax, as PolicyEngine picks
  - MD: 50% against tax plus 45% refundable beyond it; 100% of a federal-style credit with no minimum age for unmarried filers without children
  - DE: 4.5% refundable or 20% against tax, whichever is larger
- **Limited by state income tax** (`CAPPED` in `rules/state-credits.js`): OH, UT, SC (after its child care credit) and MO.
- **State income tax before credits** is ported only as far as these credits need it (`rules/state-income-tax.js`): OH, UT, SC, MO, NY, VA, MD and DE. It covers wages and unemployment benefits, the standard deduction and exemptions, and the credits each state applies before its EITC. Each tax figure is checked against PolicyEngine's own (`stateTax` in the fixtures), and every household matches.
- **Golden checks.** Each credit is compared with PolicyEngine's variable for the whole credit, refundable and non-refundable parts together (`ri_eitc`, `va_eitc`, `ks_total_eitc`, `md_eitc`, `de_eitc`, ...). The checks use `golden-states.json` (14 households per state) and a new earnings sweep, `golden-state-eitc.json`: 16 states, earnings from $2,000 to $67,000, five family shapes, 1,120 households.
- **Simplifications, each listed in the result's notes:**
  - no itemized deductions
  - no Delaware separate filing (D32)
  - Missouri households with someone 65 or over get "check with the agency", because Missouri's property tax credit for seniors comes before its credit and isn't ported
  - Virginia's tax is figured for its low-income credit only when no one is 65 or over (the credit isn't available to them)
  - New York's supplemental tax (on income over $107,650) is left out, because the household credit is zero long before that

**D32. Documented differences in the sweep.**
- **Five Maryland families with child care.** PolicyEngine itemizes federal deductions for them even though the standard deduction is larger. The federal tax they then owe raises the federal child care credit, which in turn raises Maryland's refundable child care credit. The port always takes the standard deduction, so their federal tax, CDCC and CTC differ.
- **One Delaware couple.** PolicyEngine has them file separately on one return, which lowers their tax but also lowers the non-refundable EITC. The port figures the joint return.
- Both are listed in `test/golden-known.mjs`.

**D33. "No state EITC" is data, not a missing record.**
- The 18 states without a state EITC (AL, AK, AZ, AR, FL, GA, ID, KY, MS, NV, NH, NC, ND, SD, TN, TX, WV, WY) get a `not_offered` entry: a new optional field in the schema, with a note and an official source.
- The source is the IRS's list of state and local EITCs, reviewed November 16, 2026. It lists 32 states and DC, consistent with the calculator. Missouri's Working Families Tax Credit and Washington's Working Families Tax Credit count as EITCs.
- State pages and the calculator's results say so.
- A test requires every state to have exactly one: an estimated state EITC record, or a `not_offered` entry.
- Agency pages for the newly estimated credits are the links on that IRS list. They're marked `partial`: the page is official, and the amounts are PolicyEngine's.

**D34. Basic Health Program: four states, checked against CMS; estimated with the rules in force now.**
- Medicaid.gov's Basic Health Program page lists:
  - Minnesota, running since January 1, 2015
  - Oregon, since July 1, 2024
  - DC, since January 1, 2026
  - New York: suspended April 1, 2024, and reinstated effective July 1, 2026
- CMS's New York Blueprint revision confirms the July 1, 2026 date and the band of 133% to 200% of the poverty line.
- So the 4-state list (MN, NY, OR, DC) is right for now. No other state runs one.
- The calculator used to read the Basic Health Program at January 1, 2026, which still had New York's 250% limit under its section 1332 waiver. It now uses the coverage-year rules (January 1, 2027), the same as today's.
  - The program enrolls all year.
  - PolicyEngine's 2027 values drop New York's 250% exception.
- The golden fixtures now record PolicyEngine's `is_basic_health_program_eligible` for 2027, and every person matches.
- DC's program is the Healthy DC Plan (hbx.dc.gov). New York's and Oregon's own pages refuse automated checks; their records cite CMS.

**D35. State child tax credits: the refundable ones first.**
- Estimated, and checked against PolicyEngine:
  - CA Young Child Tax Credit
  - CO, IL (a share of Illinois's EITC), MD, ME (dependent exemption credit), NE, NM, NY (Empire State Child Credit), OR (Oregon Kids Credit) and VT
  - MA, unless the family pays for child care. Massachusetts then pays the larger of this credit and its dependent care credit, which isn't ported, so the result says to check with the Department of Revenue (not estimated).
- Not estimated (they're limited by state tax, which isn't ported for these states): GA, ID, NC, UT, AZ's dependent credit and OK. NJ's credit depends on New Jersey taxable income, which needs its rent deduction. DC's child credit is $0 for 2026 in PolicyEngine's parameters. RI has no child credit in 2026.
- Each of these stays in "Other programs to check" with its official or PolicyEngine-cited link.

## Website-only pivot: state AI prompt + open database (December 2026)

**D36. Remove the iPhone app and browser rules calculator; focus the website on state AI prompts and the open program database.**
- Maintaining a Swift iOS port and a JavaScript port of PolicyEngine's rules required ongoing re-exports, thousands of golden test households, macOS CI builds, and TestFlight renewals while still covering only a subset of programs and household shapes.
- The owner refocused Benefits Finder as a **website only**: pick your state (with optional non-personal category and checked-only filters in the URL via `kit/url-state.js`) to copy a complete, structured prompt for your own AI assistant (`kit/ai-copy.js`) containing every active federal, state, and local benefit program we track for that state plus official links, alongside clear details and direct links to browse and download the full open CC BY 4.0 database (`data/programs/`, `/programs/`, `/data/`, `/<state>/`).
- Removed `App/`, `BenefitsKit/`, XcodeGen/TestFlight tooling, iOS screenshots, Swift/macOS CI jobs, `rules/`, `tools/policyengine-reference/`, and the golden calculator fixtures.
- Kept `LICENSE` as AGPL-3.0 (existing repository license + PolicyEngine-seeded program metadata and citations in `data/programs/`); program data remains CC BY 4.0.

**D37. A state record replaces a federal program only when it is that program, run by the state.**
- An audit found that any state record linked to a federal program hid it. SSI was missing in 45 states and DC, EITC in 31, school meals in 31 and the Child Tax Credit in 17, mostly because of small state add-ons.
- Replaced by the state's record: SNAP, Medicaid, CHIP, TANF, child care assistance (CCDF), LIHEAP and unemployment insurance.
- Always kept: SSI, EITC, Child Tax Credit, school meals, Head Start and the premium tax credit. Marketplace records say where to buy insurance; the credit and its income rule are federal.
- Two exceptions: California's CalWORKs child care serves only CalWORKs families, and Michigan's Home Heating Credit is a tax credit, so CCDF and LIHEAP stay listed there.
- When in doubt, the federal program stays. A test fails if a state record links to a federal program with no decision.

**D38. A state record shows only its own income limit.**
- The prompt used to fall back to the federal limit, which was wrong in many states (Ohio's heating help is 175% of the poverty line, not 150%). Now it shows the state's limit with its conditions, or says the limit varies.
- The prompt tells the AI never to rule anyone out on a limit that isn't listed.
- State SNAP limits: see D42.

**D39. `confirmed` is enforced by rule.**
- A confirmed record has no source marked `via` (a document nobody here has opened) and, if it has an apply link, that link's last recorded check was `ok`.
- Commit fd9052b had marked 372 records confirmed; those that break the rule went back to `partial` on 2026-12-30 by script. Their dates and sources weren't changed.
- `tools/validate-programs.mjs` and a test enforce it.

**D40. Dated notices live in `site/notices.js` and expire on their own.**
- Each has a source, the day it was read, who read it, and a last day (`until`). Built pages carry them, and a script drops the ones that are past.
- Sign-up deadlines differ by state. Where a state's own Marketplace gave no clear date, the page says we don't know.
- The Medicaid work rules notice stops after June 30, 2027, when Alaska's delay ends. Look again before then.

**D41. Immigration: facts and referral only.**
- The note says what official pages say and where to get free legal help. It never advises. The prompt tells the AI not to ask for status or give immigration advice, and carries only the two facts that matter most; the rest are on the state page (California's prompt is close to the 20,000-character limit).

**D42. A state's SNAP limit comes only from that state's own page.**
- `eligibility.income_limit` has `source`, `checked` and `by`. If the page gives only dollars, the note says so and the percent is worked out from the poverty line.
- 18 states on 2026-12-30. The others say the limit varies. Setting a limit doesn't change a record's confidence.

**D43. Sorting without AI changes the order, never the answer.**
- `site/sorter.js` asks who is in the household and what help is needed. Programs mainly for other people move to the end under their own heading; nothing says anyone qualifies or doesn't. Answers aren't saved or put in the address.

**D44. Three kinds of date (lab rule 38).**
- `entryDate()` in `site/prompt-builder.js` makes the one date shown everywhere: "Checked" (confirmed records: facts read that day), "Link checked" (partly checked records: only that the official link opened) or "Not checked yet".
