# Contributing

Corrections and new programs are welcome. Open an issue or a pull request at https://github.com/dcreey/benefits-finder.

Ground rules:

- **Only made-up households, never real personal data.** That applies to tests, issues and examples.
- **Official sources only.** A program's facts come from the agency that runs it, the statute or regulation, or the state plan. Don't use news stories, nonprofits' summaries or screeners as sources. They can tell you where to look.
- **Never invent.** If you can't confirm something on an official page, leave it out, or mark the record `unconfirmed` and say what's missing in `notes`.
- **Keep PolicyEngine's credit.** Ported rule files keep their copyright notice and the upstream file names.

## Adding or fixing a program

1. Find the jurisdiction's file: `data/programs/us.json` for federal programs, `data/programs/<two-letter code>.json` for a state or DC. Local programs go in their state's file with `locality` set.
2. Add a record, or edit the existing one. The fields are listed on the website's `/data/` page; the exact rules are in `data/schema/programs.schema.json`. The minimum is:
   ```json
   {
     "id": "tx-example-program",
     "jurisdiction": "TX",
     "name": { "official": "Official program name", "plain": "What it does, in a few plain words" },
     "categories": ["food"],
     "who": "Who it's for, in plain words.",
     "sources": [{ "title": "Page title", "url": "https://agency.example.gov/program", "type": "agency" }],
     "last_checked": "2026-12-23",
     "confidence": "confirmed",
     "calculator": { "estimates": false }
   }
   ```
   - `id`: the jurisdiction in lower case, a dash, a short slug. Never change or reuse an id, because pages link to it.
   - `federal_program`: for a state's version of a federal program (its TANF, its LIHEAP), the federal record's id.
   - `apply`: the official page where people apply, and a phone number if the agency publishes one.
3. Verify:
   - Open every link yourself.
   - Check each fact you add (income limits, amounts, ages) on the source you cite, and note the date in `last_checked`.
   - For amounts, give `as_of`.
   - Use `confirmed` only when everything in the record is on the cited official pages. Use `partial` when the program and its official page are confirmed but some details aren't. Use `unconfirmed` when you haven't seen the official page.
4. Run the checks:
   ```sh
   node tools/validate-programs.mjs        # schema and cross-file rules
   node tools/check-links.mjs --apply-only # your links answer (some agencies block automated checks: then check by hand)
   npm test && sh build.sh                 # then open dist/programs/<id>/index.html
   ```
5. Open a pull request. Say which official pages you used.

## Dropping in a research batch

- A batch is a JSON array of records, one or more per jurisdiction.
- Merge each record into its jurisdiction's file by `id`: a new id is added; an existing id is updated field by field.
- Run the validator. It rejects:
  - unknown fields
  - bad categories
  - non-https links
  - duplicate ids
  - a `federal_program` that doesn't exist
  - records marked `confirmed` or `partial` without a source checked by a person
- Keep `via: "policyengine"` only on sources taken from PolicyEngine's citations that nobody has opened yet. Remove it once someone has checked the page.

## Changing the calculator's rules

- The rules are ports of policyengine-us at a pinned commit, in two places: `BenefitsKit/` (Swift, the iPhone app) and `rules/` (JavaScript, the website).
- Change a rule only to match PolicyEngine. Add a golden household that shows the change, computed by the pinned PolicyEngine with `tools/policyengine-reference/make_golden.py`.
- If PolicyEngine itself is wrong, report it upstream at https://github.com/PolicyEngine/policyengine-us.
