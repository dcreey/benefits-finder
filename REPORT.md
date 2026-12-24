# Report: Benefits Finder proof of concept (iPhone app and website)

December 2026. This is a proof of concept: estimates only, not reviewed by benefits counselors, not released.

## The website and program database (December 2026)

### What works

- **The calculator runs in the browser for all 50 states and DC.** The rules are ported to JavaScript (`rules/`), and every run is checked against PolicyEngine:

  | Fixture | Households | Checks | Unexplained differences | Documented |
  | --- | --- | --- | --- | --- |
  | golden.json | 126 | 1,260 | 0 | 4 |
  | golden-random.json | 240 | 2,400 | 0 | 16 |
  | golden-states.json (14 per state and DC) | 714 | 7,401 | 0 | 45 |

  - Tolerances are the same as in Swift.
  - The documented differences are people PolicyEngine puts in senior or disability, medically needy or SSI-linked Medicaid, none of which is ported, plus one Maryland household where PolicyEngine itemizes to raise a state credit.
  - The new states needed six ported rules (D18).

- **Programs, and how many jurisdictions each covers** (50 states plus DC = 51):

  | Program | Estimated in |
  | --- | --- |
  | SNAP, Medicaid, CHIP, Marketplace premium tax credit (except where pricing differs: the result then says "check"), federal EITC, CTC, CDCC | 51 |
  | Basic Health Program | 4 (MN, NY, OR, DC: every program CMS lists; NY's 200% limit from July 1, 2026), golden-checked (D34) |
  | State EITC or working-family credit | All 32 that have one (31 states and DC), including the ones limited by state tax (OH, UT, SC, MO, NY, VA, MD, DE: their tax is ported as far as needed) and the ones with their own formulas (CA, CT, DC, KS, MN, OK, WA). The other 18 states show "this state has no EITC", citing the IRS list (D31–D33) |
  | State child tax credit | 11 refundable ones (CA YCTC, CO, IL, MA, MD, ME, NE, NM, NY, OR, VT) (D35) |
  | Non-refundable state CTCs (GA, ID, NC, UT, AZ, OK), NJ's CTC, state CDCCs, senior/disability Medicaid, TANF, WIC, LIHEAP, Lifeline, school meals, child care, housing and others | Not estimated. Listed as "check with the agency" with official links (D27–D30) |

  Golden checks against PolicyEngine: 3,110 households, 36,884 checks, 0 unexplained differences, 79 documented (D32, and earlier entries).

- **The website:**
  - the five-step questionnaire
  - results with the annual total, each program's status and estimate, the step-by-step working, the assumptions, official apply links, and IRS Free File and VITA for tax credits
  - English and Spanish
  - the privacy statement and "estimates, not decisions" wording
  - PolicyEngine credit and the AGPL source link on every page
  - the MyFriendBen note: free and open source, but loads Google Tag Manager and sends answers to its server
  - Copy for AI, whose shareable part doesn't vary by household (D22)
  - "Other programs to check in <state>", picked by the household's answers in memory
  - state pages (51), the directory, 658 program pages, `/data/` (JSON, CSV, schema fields, CC BY 4.0), sitemap.xml (713 pages, each with lastmod), llms.txt and robots.txt

- **The program database:** 658 records in 52 files (US 35; states 8 to 33: CA 33, IL 19, CO 17, MD 16, NY 16, DC 15).

  | Confidence | Records |
  | --- | --- |
  | confirmed: checked on the official site | 49 |
  | partial: the program and its official page were checked; some details are ours or PolicyEngine's | 213 |
  | unconfirmed: from PolicyEngine's model and citations only | 396 |
  | Estimated by the calculator | 234 |
  | With a source checked by us (not only PolicyEngine's citations) | 261 |
  | With an official apply link of their own | 261 (the others link to the federal finder for their program, D29) |

- **Checks:**
  - `npm test`: 14 tests pass: the golden households, the dataset against its schema, and the built site (CSP, source link and credit on every page, sitemap, no answers in the address, both languages).
  - `swift test`: 12 tests, 0 failures. The app works; the parameter export only added values.
  - The phone check passes on the calculator, the example results in English and Spanish, /tx/, /ny/, /programs/, a program page, /data/ and /about/. The full sitemap result is reported in the hand-off.
  - actionlint and zizmor are clean.
  - Apply links: 92 checked, 0 broken, 13 refuse automated checks (SOURCES.md).

- **Sizes:**
  - parameters 617 KB, Marketplace geography 179 KB, calculator index 154 KB (all served compressed)
  - the database is 1.1 MB in the repo, and PolicyEngine coverage 668 KB
  - `dist/` is 11 MB, nearly all program pages

### What a counselor must check (website)

1. Everything in the iPhone list below, now for every state, especially the state-specific rules added in D18: Alaska's dividend, the SNAP minimums, Georgia's parent rule, Oregon's CHIP group and Vermont's tiers.
2. The state EITC and child credit amounts against this year's state forms. PolicyEngine's values for tax year 2026 are used; Colorado's EITC, for example, drops to 25% in 2026. The state income tax ported for the eight tax-limited EITCs covers wages, unemployment and Social Security only.
3. The "Other programs to check" lists. Most state records there are `unconfirmed`. A person should open each agency's page, add the state's own application link and mark the record `confirmed` (CONTRIBUTING.md).
4. The Spanish of the new web text.

### Left out or uncertain

- Not estimated: non-refundable state CTCs, state CDCCs, senior and disability Medicaid, TANF, WIC, LIHEAP, Lifeline and school meals (D27–D30, D35). State income tax is ported only for the eight states whose EITC it limits.
- State, directory and program pages are English only; the calculator is bilingual (D26).
- 396 records are unconfirmed leads from PolicyEngine, shown as such.
- The Swift app still covers six states and no state credits.

### What's needed to go live (owner)

1. Push to GitHub when ready. Nothing has been pushed.
2. In Cloudflare, create a Workers project `benefits-finder` from this repo. Build command `sh build.sh`, output `dist` (`wrangler.jsonc` has the rest). Free plan.
3. Add the custom domain `benefits.usefulailab.org` to the Worker. The zone's HSTS includeSubDomains is fine, because Workers serve HTTPS.
4. Add the project to usefulailab.org's `projects.js` (`live` link) and its sitemap.
5. Optionally, have a person open the 13 apply links that refuse automated checks.

## What I found

- **PolicyEngine's rules can run on a phone.** The core of SNAP, income-based Medicaid and CHIP, New York's Essential Plan, the Marketplace premium tax credit, the EITC, the Child Tax Credit and the Child and Dependent Care Credit came to about 840 lines of Swift. Nothing leaves the device.
- **The parameters must come through PolicyEngine's loader.** Current-year values are projected at load time, so reading the raw YAML would give last year's numbers. A Python dev tool exports them, as JSON, from a pinned commit (RESEARCH.md §1, §3).
- **The PolicyEngine API isn't usable from a private, free phone app:**
  - The public calculate endpoint now refuses anonymous calls.
  - The household API needs confidential keys.
  - Either way the answers leave the phone (RESEARCH.md §4).
- **The license question was settled by porting under AGPL-3.0.** The owner approved it (LICENSE-OPTIONS.md).
- **Nothing like this exists.** MyFriendBen is the closest open-source screener on PolicyEngine. It is a web app with a server. No screener found runs the rules privately on the phone and shows how each estimate was worked out (RESEARCH.md §5–6).

## What works

- **A rules engine checked against PolicyEngine.**
  - 366 made-up households, 3,660 checks, no unexplained differences. Fixtures: 126 hand-picked households across CA, FL, IL, NY, PA and TX, and 240 random ones.
  - Tolerances: SNAP, EITC, CTC and CDCC within $1; the ACA credit within the larger of $5 or 0.5%; Medicaid and CHIP must match person by person.
  - 20 documented differences, all people PolicyEngine puts in senior or disability Medicaid, which isn't ported (D10). The app shows these people "check with the agency" rather than "probably not" (D11).
  - The golden tests found a real port bug: New York's family-tier pricing for enrollees aged 20 or under. It is fixed (D11).
- **Unit tests:**
  - cases from PolicyEngine's test YAML (SNAP maximum allotments, expected-contribution rounding)
  - the app's example household against a policyengine-us run
  - that every step and note has English and Spanish text
  - that every program has an official https link
  - that the API request carries no identifiers
- **Results:** `swift test --package-path BenefitsKit` runs 12 tests with 0 failures.
- **The iPhone app (SwiftUI, iOS 17+):**
  - a welcome screen with a privacy statement and PolicyEngine credit
  - a five-step questionnaire: where, who, work, home and costs, savings and job insurance
  - results with an annual total, each program's estimate and status, and a detail screen with the step-by-step working, what it assumes, and a link to the official application site (plus IRS Free File and VITA for tax credits)
  - an English/Spanish switch in the app
  - settings with About, the license and the optional API comparison
- **Verification:** built with `xcodebuild build`, run on my own `benefits-finder` simulator (iPhone 17 Pro, iOS 26.5). The screenshots are in `docs/screenshots/` (welcome, questions, results and detail in both languages, settings).
- **Example household** (made up): Harris County, TX; one adult aged 29 earning $26,000 at 32 hours a week; children aged 3 and 8; $1,150 rent; $250 a month child care. The app shows:

  | Program | Estimate |
  | --- | --- |
  | SNAP | $658 a month |
  | Medicaid | both children |
  | EITC | $6,872 |
  | CTC | $3,400 |
  | CDCC | $185 |
  | Marketplace credit | none: the parent is in Texas's coverage gap |

  These match policyengine-us exactly.
- **The rules engine sits behind the `BenefitsEngine` protocol**, with a labelled, off-by-default `PolicyEngineAPIEngine` for comparison.
- **Repo hygiene:**
  - CI and the Security workflow (lab shared checks) and Dependabot exist as files.
  - actionlint, zizmor, gitleaks and SwiftLint (strict) are clean.
  - The lab audit (`audit-repos.js --new`) passes. Its two warnings: XcodeGen 2.45.4 is pinned as in the lab's other iOS apps, and there are no workflow runs until the repo is on GitHub.

## What doesn't work yet, or isn't covered

- **Coverage (iPhone app; the website covers every state, above):** six states for SNAP and health; tax credits are federal only, with no state EITCs or CTCs. Not covered yet:
  - LIHEAP
  - WIC
  - school meals
  - TANF
  - SSI
  - Lifeline
  - housing assistance
  - child care subsidies
- **Senior and disability Medicaid** (non-MAGI groups), the medically needy, and Medicare Savings Programs aren't ported. People 65+ who don't qualify through the income-based groups are told to check with the agency.
- **Household shapes:** only one adult or a married couple filing jointly, plus children. No other adults, no married-filing-separately. No self-employment, investment income, child support, disability, students or immigration rules (all assumed away, and shown as notes).
- **SNAP work rule:** adults subject to the time limit are treated as having used their three months. This is conservative: some will see $0 who could get SNAP.
- **UI testing was by launch arguments, not taps.** Xcode's first-launch setup hasn't been run on this Mac, so simulator UI tests and `xcrun simctl` don't work. Screens were reached through launch arguments. Typing into the questionnaire by hand and VoiceOver haven't been tested.
- **The API comparison engine is untested end to end.** It needs a running PolicyEngine household API, which wasn't started: it needs about 4 GB and a Docker pull. The request body is unit-tested.
- **Some apply links weren't confirmed.** Three blocked automated checks: BenefitsCal, Florida KidCare and myBenefits NY (SOURCES.md).
- **Not on the App Store:** TestFlight builds only (`tools/release_testflight.sh`). App Store release waits on the AGPL question below.

## What a human expert must check

1. **Benefits counselors** in each of the six states should run real-world scenarios (made up, or with consent) through the app and their own tools. Check especially:
   - the SNAP shelter deduction and utility allowances
   - broad-based categorical eligibility limits
   - the ABAWD default
   - Medicaid limits for parents in non-expansion states
2. **A tax preparer (VITA)** should check the 2026 EITC, CTC and CDCC for typical filers, especially head-of-household status and the CDCC/CTC ordering.
3. **A Marketplace navigator** should compare benchmark premiums and credits with HealthCare.gov and state window-shopping tools for 2027 coverage.
4. **A native Spanish-speaking counselor** should review the Spanish, especially program names and the plain-language steps.
5. **A lawyer** should confirm that distributing an AGPL-3.0 port through Apple's App Store is acceptable. Consider asking PolicyEngine for their view or an added permission (LICENSE-OPTIONS.md).
6. **PolicyEngine** could review whether the port and its simplifications are described fairly.
7. **Accessibility:** a VoiceOver and Dynamic Type review on a real device.

## Next steps

1. Counselor review (above), then fix and re-check.
2. Add LIHEAP (a "may qualify" flag), WIC and school meals. PolicyEngine has all three, and they are mostly income tests.
3. Port the senior and disability Medicaid pathways and Medicare Savings Programs, with the extra questions they need (assets, disability, Medicare).
4. More states, starting with the rest of the large ones (GA, NC, OH, MI, NJ), and state EITCs.
5. Automate upstream re-syncs: a scheduled workflow that bumps the commit, re-exports, regenerates the golden files and opens a pull request showing differences. Free on GitHub Actions.
6. UI tests once the simulator test runner works. An accessibility pass.
7. TestFlight builds for counselor testing (the upload script is in `tools/`).
