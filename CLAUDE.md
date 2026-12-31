# Benefits Finder

A static website that gives you a ready-made prompt for your own AI assistant with all federal, state, and local public benefit programs in your state, backed by an open CC BY 4.0 database (`data/programs/`). Repository code is licensed AGPL-3.0 (kept from its PolicyEngine-seeded origins); program data is CC BY 4.0.

- `data/programs/<us|xx>.json`: 52 JSON files (federal, 50 states, DC) validated against `data/schema/programs.schema.json` by `node tools/validate-programs.mjs`.
- `site/`: static client scripts (`prompt-builder.js`, `app.js`, `state-prompt.js`, `directory.js`, `sorter.js`, and `notices.js`: dated notices, look here first when a deadline or rule changes), `about.html`, `style.css`, and vendored lab kit scripts in `site/vendor/` (`ai-copy.js`, `url-state.js`). Never edit files in `site/vendor/` by hand — re-vendor with `tools/vendor-kit.mjs`.
- `tools/build-site.mjs` and `build.sh`: generate `dist/` (home AI prompt builder, 51 state pages, searchable `/programs/` directory, 662 program pages, `/data/` downloads, `/about/`, `sitemap.xml`, `llms.txt`).
- `tools/check-links.mjs`: checks official links in `data/programs/` (run weekly by `.github/workflows/links.yml`).
- Test and verify with `npm run check && npm test && sh build.sh`.
- Never save, send, or put personal household details in URLs. The optional sorting questions stay on the page. Only non-personal filter selections (`state`, `category`, `checked`, `q`) belong in query parameters.

<!-- lab-rules:start -->
## Useful AI Lab rules

This repository is part of the Useful AI Lab (usefulailab.org). The full rules are docs/lab-rules.md in github.com/dcreey/useful-ai-lab; read them before changing this repo. The ones never to break:

- No running cost: no paid servers, no paid or metered APIs (AI included).
- No tracking, ads or third-party scripts.
- No secrets in the repo, ever.
- Pin everything: actions by commit SHA, dependencies in a lock file, tools by version.
- Nothing personal in a URL or link.
- Show unknown as unknown (rule 37); keep code, comments and text concise (rule 39).
- Commit freely; push to main only when the owner says so (main is live).
<!-- lab-rules:end -->
