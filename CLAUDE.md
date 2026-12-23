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

This repository is part of the Useful AI Lab (usefulailab.org). The full rules are docs/lab-rules.md in github.com/dcreey/useful-ai-lab; read them before changing this repo. The ones never to break:

- No running cost: no paid servers, no paid or metered APIs (AI included).
- No tracking, ads or third-party scripts.
- No secrets in the repo, ever.
- Pin everything: actions by commit SHA, dependencies in a lock file, tools by version.
- Nothing personal in a URL or link.
- Commit freely; push to main only when the owner says so (main is live).
<!-- lab-rules:end -->
