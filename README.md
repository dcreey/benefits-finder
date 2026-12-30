# Benefits Finder

Pick your state to get a ready-made prompt for your own AI assistant with every federal, state, and local public benefit program we track there — plus official application links — so your AI can help you sort through what your household may qualify for.

Backed by an open database of 659 US benefit programs across all 50 states and DC (`data/programs/`, CC BY 4.0).

Project page: https://usefulailab.org/projects/benefits-finder

## What the website does

- **AI prompt builder (`/` and `/<state>/`)**: pick your state (and optional category or checked-only filter) to copy a structured prompt or open Claude, ChatGPT, Grok, or Perplexity using the Useful AI Lab's vendored kit (`site/vendor/ai-copy.js`). The prompt includes every active state, local, and non-duplicate federal program for that state, key eligibility summaries, official links, confidence labels, and instructions telling the AI to ask a few simple questions about your household before sorting programs by priority.
- **Open database of all benefits (`/programs/`, `/programs/<id>/`, `/data/`)**: browse and filter all 659 federal, state, and local records, view individual program pages with official apply links and sources, or download/link directly to `/data/programs.json`, `/data/programs.csv`, `/data/programs/<us|xx>.json`, `/data/schema/programs.schema.json`, and `/llms.txt`.
- **Private by design**: static files only — no server, no accounts, no cookies, no analytics, and no third-party scripts. The strict Content-Security-Policy in `_headers` blocks external scripts and assets. The site never asks for or stores personal household information; URLs hold only non-personal selections (`state`, `category`, `checked`, `q`) via `site/vendor/url-state.js`.

Only the agency that runs a program can decide whether a household qualifies. Applying for public benefits is always free.

## The program database

`data/programs/<us|xx>.json`: one file for federal programs and one for each state and DC (52 files, 659 programs). Each record follows `data/schema/programs.schema.json` and includes official and plain names, agency, categories, who it's for, key eligibility details, how to apply, official sources, `last_checked`, and `confidence`:

- **`confirmed`**: checked directly on the official site, with every listed source opened by us and a working application link (enforced by the validator).
- **`partial`**: the program and its official application page were checked, with some details from federal rules or PolicyEngine.
- **`unconfirmed`**: a lead seeded from [PolicyEngine US](https://github.com/PolicyEngine/policyengine-us) and the official government documents it cites, not yet checked on the agency's own page — clearly labeled so users and AI treat it as a lead to verify.

Commands:

```sh
npm run check                           # syntax check (Node 22+)
npm test                                # AI prompt builder (all states), dataset schema, built site
node tools/validate-programs.mjs        # schema and cross-file rules
node tools/check-links.mjs              # check official links (--apply-only, --write)
sh build.sh                             # build static site into dist/
python3 -m http.server 8841 --directory dist
```

Publishing: `wrangler.jsonc` configures a Cloudflare Workers static site (`benefits-finder`, build command `sh build.sh`, output `dist`, custom domain `benefits.usefulailab.org`).

To add or verify a program, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credit

- **Repository code: GNU AGPL v3.0** ([LICENSE](LICENSE)). Retained from the repository's PolicyEngine-seeded origins under Useful AI Lab rule 3 (which allows AGPL-3.0 for projects building on copyleft work such as PolicyEngine US).
- **Program database (`data/programs/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**. Free to use, share, link to, and build on with attribution.
- **PolicyEngine credit**: Many state and local program leads and official government citations (`via: "policyengine"`) were initially seeded from [PolicyEngine](https://policyengine.org)'s open-source US model, [policyengine-us](https://github.com/PolicyEngine/policyengine-us) (AGPL-3.0). PolicyEngine does not run or endorse this site.

## Cost

$0 a month to run. The website is static files hosted on Cloudflare's free plan, with no servers, no paid APIs, and no AI calls run by the site (any AI assistant used is the visitor's own).

## Documents

- [CONTRIBUTING.md](CONTRIBUTING.md): how to add and verify a program in the database
- [SOURCES.md](SOURCES.md): official sources and link-check notes
- [DECISIONS.md](DECISIONS.md): project decisions and history

Part of the [Useful AI Lab](https://usefulailab.org).
