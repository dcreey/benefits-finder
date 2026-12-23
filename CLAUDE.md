# Benefits Finder

An iPhone app (SwiftUI) that estimates which public benefits and tax credits a household may qualify for, on the phone, using PolicyEngine US's rules ported to Swift. Licensed AGPL-3.0, because it is a port of policyengine-us (AGPL-3.0).

- `BenefitsKit/`: Swift package with the rules engine (`PolicyEngine/`), the household and report model (`Model/`), the bundled parameters (`Resources/policyengine-parameters.json`, `aca-geography.json`) and the optional PolicyEngine API engine (`API/`, comparison only). Test with `swift test --package-path BenefitsKit`.
- `App/`: the SwiftUI app. `project.yml` is the XcodeGen spec; the `.xcodeproj` isn't committed.
- `tools/policyengine-reference/`: Python dev tool (uv, pinned to a policyengine-us git commit) that exports the parameters and computes the golden test households. Not part of the app.
- The upstream commit is recorded in `tools/policyengine-reference/pyproject.toml`, the parameter bundle's `meta`, each ported file's header and the golden fixtures. Moving it means: update the pin, re-run `export_parameters.py` and `make_golden.py` (and `--random 240 2026`), and fix any differences `swift test` reports.
- Ported files keep PolicyEngine's copyright notice and name their source files. Keep that when editing.
- App text: `App/Resources/<lang>.lproj` (app) and `BenefitsKit/Sources/BenefitsKit/Resources/<lang>.lproj` (rules steps and notes). Every key in English and Spanish; `RulesTests` checks the engine's keys.
- TestFlight: `tools/release_testflight.sh` (key ID and issuer ID from `ASC_KEY_ID` / `ASC_ISSUER_ID`, never committed). Raise `CURRENT_PROJECT_VERSION` in `project.yml` for each upload. It refuses a dirty tree or unpushed main. Icon: `tools/make_icon.swift`; `App/Resources/PrivacyInfo.xcprivacy` declares no tracking and no data collected; keep it true.
- The optional API engine stays off by default and ships with no credentials.
- Only made-up households. Never real personal data in fixtures, screenshots or tests.

<!-- lab-rules:start -->
## Useful AI Lab rules

This repository is part of the Useful AI Lab (usefulailab.org). The full rules, and the script that checks them, are in the lab's site repo: `docs/lab-rules.md` and `tools/audit-repos.js` in github.com/dcreey/useful-ai-lab. In short:

- No running cost: no paid servers or paid/metered APIs, AI included. No tracking, ads or third-party scripts.
- No secrets in the repo, ever. No private tooling blocks (such as `rtk-instructions`) in committed files.
- Pin everything: actions by commit SHA with the version as a comment, containers by digest, dependencies in a lock file or `==`, tools a workflow installs by version, downloaded binaries by sha256.
- Workflows: top-level `permissions:`, `persist-credentials: false` on checkout, values reach `run:` scripts through `env:`. Keep the Security workflow, CI and Dependabot green.
- Every search, filter, selection and other user action is kept in the URL's query parameters (a site's pages, and an app's web pages and deep links), so reload, back/forward and shared links restore it. Never anything personal (income, usage, copays, names, addresses, health details).
- Where it makes sense, every search result, record or page view has a "Copy for AI" button and Ask Claude / ChatGPT / Grok / Perplexity links, so a person can take what's on screen to their own AI. The site sends nothing itself; personal inputs only by the person's choice, never in a link.
- Every site keeps `sitemap.xml`, `llms.txt` and `robots.txt` current and consistent with the other lab sites, and updates them in the same change as its pages, data files or description. robots.txt allows everyone, AI crawlers included.
- Commit freely; push to main only when the owner says so (main is live).
<!-- lab-rules:end -->
