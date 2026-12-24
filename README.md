# Benefits Finder

Find the public benefits and tax credits you qualify for, privately, on your phone or in your browser.

Benefits Finder is three things:

- **A website** (planned for https://benefits.usefulailab.org): the same calculator for every state and DC, plus every state's earned income credit, 11 states' child credits and the Basic Health Program, worked out in your browser. Nothing you type is sent anywhere. See [The website](#the-website).
- **An open database of US benefit programs** (`data/programs/`): federal, state and local programs with who they're for, official links and sources, under CC BY 4.0. See [The program database](#the-program-database).
- **An iPhone app**, described next (six states).

The iPhone app You answer a short set of plain-language questions, and it estimates which of these programs your household may qualify for and about how much each is worth:

- SNAP (food assistance)
- Medicaid
- CHIP
- New York's Essential Plan
- the Marketplace health insurance tax credit
- the Earned Income Tax Credit
- the Child Tax Credit
- the Child and Dependent Care Credit

Each result shows how it was worked out, step by step, and links to the official government site where you apply. The app is in English and Spanish.

**Your answers never leave the phone.** The rules run on the device. Nothing is sent, stored, tracked or logged.

Project page: https://usefulailab.org/projects/benefits-finder

> **Status: proof of concept.** Estimates only. Benefits counselors haven't reviewed it yet, and it isn't on the App Store. See [REPORT.md](REPORT.md) for what works, what doesn't, and what an expert needs to check.

## Built on PolicyEngine

**The rules in this app come from [PolicyEngine](https://policyengine.org)'s open-source US tax and benefit model, [policyengine-us](https://github.com/PolicyEngine/policyengine-us).** PolicyEngine's researchers and contributors encoded the statutes, regulations and state rules, with citations and tests. This app translates part of their work into Swift so that it can run on a phone without a server. All the hard work of reading the law is theirs; any mistakes in the translation are ours.

- **Upstream:** policyengine-us, commit `616b95b01cfa824509b70574f165a1e113f53b91` (version 2.243.2, December 2026). The pin is in `tools/policyengine-reference/pyproject.toml` and in each ported file.
- **Parameters:** the program's numbers (poverty lines, allotments, credit rates, limits) are exported from that commit by PolicyEngine's own parameter loader. They are in `BenefitsKit/Sources/BenefitsKit/Resources/policyengine-parameters.json`.
- **Copyright:** each ported Swift file keeps PolicyEngine's copyright notice and names the Python files it came from.
- **Checks:**
  - 366 made-up households are computed by the pinned policyengine-us and checked against the port on every test run (`BenefitsKit/Tests`).
  - More cases are taken from PolicyEngine's own test YAML.
- **No endorsement:** PolicyEngine doesn't run or endorse this app.

## License: GNU AGPL v3.0

This repository is licensed under the [GNU Affero General Public License v3.0](LICENSE). We chose this license because the app is a port of policyengine-us, which is AGPL-3.0, and a port is a derivative work. The Useful AI Lab's rule 3 normally asks for a permissive license. It allows the AGPL for projects that build on copyleft work like PolicyEngine.

What the AGPL means for you: you can use, study, change and share this app. If you distribute it, or run a changed version for others over a network, you must offer them the source under the same license. [LICENSE-OPTIONS.md](LICENSE-OPTIONS.md) compares the alternatives we considered.

## How to run

You need a Mac with Xcode (tested with Xcode 27.3) and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```sh
# Rules engine tests (unit tests + golden households), no simulator needed
swift test --package-path BenefitsKit

# The app
xcodegen generate
open BenefitsFinder.xcodeproj      # then run the BenefitsFinder scheme on an iPhone simulator
# or from the command line:
xcodebuild build -project BenefitsFinder.xcodeproj -scheme BenefitsFinder -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

The app accepts launch arguments for demos and screenshots:

| Argument | What it does |
| --- | --- |
| `-language en` or `-language es` | Sets the app's language |
| `-example` | Loads the made-up example household |
| `-showResults` | Opens the results screen |
| `-showDetail snap` | Opens one program's detail screen |
| `-showQuestions` | Opens the questionnaire |
| `-showSettings` | Opens the settings |

To regenerate the parameters or the golden households from PolicyEngine (developers only; needs [uv](https://docs.astral.sh/uv/) and Python 3.12 or 3.13):

```sh
cd tools/policyengine-reference
uv sync
uv run python export_parameters.py      # writes BenefitsKit/Sources/BenefitsKit/Resources/*.json
uv run python make_golden.py            # hand-picked households -> Tests/.../Fixtures/golden.json
uv run python make_golden.py --random 240 2026   # random households -> golden-random.json
```

## The website

A static site: no server, no backend, no cookies, no analytics, no third-party anything. The strict Content-Security-Policy in `_headers` lets the pages load only their own files.

- `rules/*.js`: PolicyEngine's rules ported to plain JavaScript ES modules, line for line from the Swift port, plus what every state and DC needs (D18). It reads the same `policyengine-parameters.json` and `aca-geography.json` as the app, copied into the site at build time, so there's one copy of the numbers.
- `site/`: the questionnaire and results (`app.js`, `calculator.html`), the directory filters (`directory.js`), styles, and the website's English and Spanish text (`i18n/`; the step and note text comes from the app's `Localizable.strings`).
- `tools/build-site.mjs`: writes the state pages (`/tx/`…), the directory (`/programs/`), a page per program, `/data/` with the downloads, `sitemap.xml` and `llms.txt`.
- Answers stay in memory, never in the address. The address holds only `?lang=es` and `?example=1` (a made-up Texas household). "Remember my answers on this device" (off by default) keeps them in this browser's storage. State pages link in with `?st=TX`, which only preselects the state and is removed from the address at once.
- Copy for AI uses the lab's kit (`site/vendor/ai-copy.js`, vendored at a pinned commit by `tools/vendor-kit.mjs`). The general part (the same for every household) can go in the Ask links. The state, results and numbers are copied only if the person ticks "Include my own numbers".

```sh
npm test                  # golden households (all states), dataset, built site; no dependencies
sh build.sh               # -> dist/
python3 -m http.server 8841 --directory dist   # then open http://127.0.0.1:8841/
node ~/dev/ai-website/tools/phone-check.mjs dist / /?example=1 /tx/ /ny/ /programs/   # lab rule 24
```

Publishing (not done yet): `wrangler.jsonc` describes a Cloudflare Workers static site, `benefits-finder`, serving `dist/`. The owner connects the repo in Cloudflare (build command `sh build.sh`, output `dist`) and adds the custom domain `benefits.usefulailab.org`.

### Golden tests for every state

`test/golden.test.mjs` checks the JavaScript rules against the same households as the Swift tests (`golden.json`, `golden-random.json`) with the same tolerances, plus `test/fixtures/golden-states.json`: 714 households, 14 in each state and DC (11 hand-picked, 3 random). All were computed by the pinned policyengine-us:

```sh
cd tools/policyengine-reference && uv sync
uv run python make_golden.py --states 3 2027   # writes test/fixtures/golden-states.json (3 random per state, seed 2027)
```

Differences that are understood are listed, with reasons, in `test/golden-known.mjs`.

## The program database

`data/programs/<us|xx>.json`: one file for federal programs and one for each state and DC. Each record has the official and plain names, the agency, categories, who it's for, key eligibility rules (structured where possible), the benefit, how to apply, whether the calculator estimates it (and PolicyEngine's variable), official sources, `last_checked` and `confidence`. The schema is `data/schema/programs.schema.json`. The website's `/data/` page lists the fields.

- **Never invented.** `confirmed`: checked on the official site. `partial`: the program and its official page were checked, but some details are ours or PolicyEngine's. `unconfirmed`: listed from PolicyEngine's model and the documents it cites, shown as such and never as fact.
- `node tools/validate-programs.mjs`: checks every file against the schema and cross-file rules (also run by `npm test` and CI).
- `node tools/check-links.mjs`: checks every official link, one request each (`--apply-only`, `--write` records each apply link's result). A weekly workflow (`.github/workflows/links.yml`) flags broken links without touching the site.
- `node tools/seed-programs.mjs`: the seed. It adds records missing from the files and refreshes the PolicyEngine block. It never overwrites hand edits unless run with `--reset`.
- `tools/policyengine-reference/export_programs.py` writes `data/policyengine-coverage.json`: every program and state credit PolicyEngine models at the pin, with its official references.
- To add or fix a program, see [CONTRIBUTING.md](CONTRIBUTING.md).

## TestFlight

`tools/release_testflight.sh` archives, exports and uploads one build (needs the lab's App Store Connect API key on the Mac):

```sh
ASC_KEY_ID=... ASC_ISSUER_ID=... tools/release_testflight.sh
```

- Raise `CURRENT_PROJECT_VERSION` in `project.yml` first; Apple rejects a repeated build number.
- It refuses to run with uncommitted changes or when `main` isn't pushed, so the source of every build handed out is public, as the AGPL expects.
- The app's About screen links to this repository and the license.

## Comparing with PolicyEngine's servers (off by default)

The rules engine sits behind a Swift protocol (`BenefitsEngine`). A second engine, `PolicyEngineAPIEngine`, sends the same household to a PolicyEngine household API server and reads its answer.

- It is only for testing the port. It is off unless you turn it on in Settings, and the app then warns that your answers will leave the phone.
- PolicyEngine's hosted API needs a key they issue, so the app ships none. You can run their open-source server yourself (`ghcr.io/policyengine/policyengine-household-api`) and point the app at it.
- The address and the token are kept in memory only.

## Cost

$0 a month to run. The website is static files on Cloudflare's free plan. For the app:

- There's no server, no paid API and no AI.
- Everything runs on the phone.
- The parameters ship inside the app.

Test builds go to TestFlight under the lab's existing Apple Developer account; this app adds no cost to it.

## Documents

- [RESEARCH.md](RESEARCH.md): how policyengine-us is built, what porting takes, the PolicyEngine API, MyFriendBen and other screeners
- [LICENSE-OPTIONS.md](LICENSE-OPTIONS.md): AGPL port vs. API vs. clean-room build
- [DECISIONS.md](DECISIONS.md): choices made while building, and why
- [SOURCES.md](SOURCES.md): every source and its terms
- [REPORT.md](REPORT.md): results, limits, what an expert must check, next steps
- [CONTRIBUTING.md](CONTRIBUTING.md): how to add and verify a program in the database

Part of the [Useful AI Lab](https://usefulailab.org).
