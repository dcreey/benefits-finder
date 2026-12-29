// Unit tests for the state AI prompt builder (site/prompt-builder.js) paired with the vendored kit/ai-copy.js.
import test from "node:test";
import assert from "node:assert/strict";
import "../site/vendor/ai-copy.js";
import { loadAll } from "../tools/validate-programs.mjs";
import { buildPromptView, programApplyLink, selectPrograms } from "../site/prompt-builder.js";

const LabAiCopy = globalThis.LabAiCopy;

const files = loadAll();
const docs = Object.fromEntries(files.map(({ doc }) => [doc.jurisdiction, doc]));
const usDoc = docs.US;
const STATES = files.map(({ doc }) => doc.jurisdiction).filter((j) => j !== "US");

test("every state and DC produces a complete, untruncated AI prompt under MAX_TEXT", () => {
  for (const st of STATES) {
    const stateDoc = docs[st];
    const selected = selectPrograms(stateDoc, usDoc);
    assert.ok(selected.total >= 30, `${st} only has ${selected.total} programs`);

    const view = buildPromptView(stateDoc, usDoc);
    const text = LabAiCopy.build(view);
    assert.ok(text.length <= LabAiCopy.MAX_TEXT, `${st} exceeded MAX_TEXT (${text.length})`);
    assert.doesNotMatch(text, /cut to 20,000 characters/, `${st} prompt was hard-cut`);
    assert.doesNotMatch(text, /\(The first \d+ of \d+/, `${st} prompt dropped table rows`);
    assert.match(text, new RegExp(stateDoc.jurisdiction_name), `${st} missing state name`);
    assert.match(text, /https:\/\/benefits\.usefulailab\.org\/data\//, `${st} missing open data link`);
    assert.match(text, new RegExp(`/data/programs/${st.toLowerCase()}\\.json`), `${st} missing state JSON link`);
    assert.match(text, /Only the agency that runs a program can decide/, `${st} missing disclaimer`);

    // Every active state/local program appears in the prompt.
    for (const p of [...selected.statePrograms, ...selected.localPrograms]) {
      assert.ok(text.includes(p.name.official), `${st} missing ${p.id} (${p.name.official})`);
    }
  }
});

test("ended programs are excluded and not_offered notes are included", () => {
  const tx = selectPrograms(docs.TX, usDoc);
  assert.ok(!tx.federalPrograms.some((p) => p.id === "us-acp"), "ended ACP should be excluded");
  const text = LabAiCopy.build(buildPromptView(docs.TX, usDoc));
  assert.match(text, /Texas doesn't have a state earned income tax credit/);
});

test("category and checkedOnly filters narrow the prompt cleanly", () => {
  const foodAll = selectPrograms(docs.CA, usDoc, { category: "food" });
  assert.ok(foodAll.total > 0);
  for (const p of [...foodAll.statePrograms, ...foodAll.localPrograms, ...foodAll.federalPrograms]) {
    assert.ok(p.categories.includes("food"), `${p.id} is not in food`);
  }

  const checked = selectPrograms(docs.TX, usDoc, { checkedOnly: true });
  assert.ok(checked.total > 0);
  for (const p of [...checked.statePrograms, ...checked.localPrograms, ...checked.federalPrograms]) {
    assert.notEqual(p.confidence, "unconfirmed", `${p.id} should be excluded by checkedOnly`);
  }

  const filteredText = LabAiCopy.build(buildPromptView(docs.TX, usDoc, { category: "food", checkedOnly: true }));
  assert.match(filteredText, /filtered: category: Food, checked official records only/);
});

test("unconfirmed state programs with federal finders get the official state-finder link", () => {
  // Synthetic unconfirmed state child-care record without its own apply.url falls back to childcare.gov (state finder).
  const synthState = {
    jurisdiction: "XX",
    jurisdiction_name: "Example State",
    programs: [
      {
        id: "xx-ccs",
        jurisdiction: "XX",
        federal_program: "us-ccdf",
        name: { official: "Example Child Care Assistance", plain: "Help paying for child care" },
        categories: ["childcare"],
        who: "Working families with low incomes.",
        confidence: "unconfirmed",
        last_checked: "2026-12-29",
      },
    ],
  };
  const text = LabAiCopy.build(buildPromptView(synthState, usDoc));
  assert.match(text, /Example Child Care Assistance/);
  assert.match(text, /https:\/\/childcare\.gov\/ \(state finder\)/);
});

test("Ask AI links stay safe and copy-first for full state prompts", () => {
  const view = buildPromptView(docs.TX, usDoc);
  const text = LabAiCopy.build(view);
  const links = LabAiCopy.links(text, { site: "Benefits Finder", url: view.url, question: view.question });
  assert.equal(links.length, 4);
  for (const l of links) {
    assert.equal(l.copyFirst, true, `${l.id} should copy first because full state prompt exceeds MAX_LINK`);
    assert.ok(l.href.length <= LabAiCopy.MAX_LINK, `${l.id} link too long`);
  }
});

test("programApplyLink follows apply -> federal finder -> agency -> program page fallback order", () => {
  const federalById = new Map([
    ["us-ccdf", { id: "us-ccdf", apply: { url: "https://childcare.gov/", site: "ChildCare.gov" } }],
    ["us-eitc", { id: "us-eitc", apply: { url: "https://www.irs.gov/eitc", site: "IRS EITC" } }],
  ]);

  assert.deepEqual(
    programApplyLink({ id: "tx-snap", apply: { url: "https://yourtexasbenefits.com/", site: "YTB" }, agency: { url: "https://hhs.texas.gov/" } }, federalById),
    { url: "https://yourtexasbenefits.com/", site: "YTB", kind: "apply" }
  );

  // FINDERS includes us-ccdf, so an unconfirmed state child-care record falls back to the federal state finder.
  assert.deepEqual(
    programApplyLink({ id: "tx-ccs", federal_program: "us-ccdf", agency: { url: "https://twc.texas.gov/" } }, federalById),
    { url: "https://childcare.gov/", site: "ChildCare.gov", kind: "finder" }
  );

  // Non-finder federal programs (e.g. us-eitc) fall through to the state's agency URL instead of the federal IRS link.
  assert.deepEqual(
    programApplyLink({ id: "ca-eitc", federal_program: "us-eitc", agency: { url: "https://www.ftb.ca.gov/", name: "FTB" } }, federalById),
    { url: "https://www.ftb.ca.gov/", site: "FTB", kind: "agency" }
  );

  // With no apply URL, no finder, and no agency URL, falls back to the program's own details page.
  assert.deepEqual(
    programApplyLink({ id: "xx-local" }, federalById),
    { url: "https://benefits.usefulailab.org/programs/xx-local/", site: "Program details", kind: "page" }
  );
});

test("selectPrograms separates local programs, deduplicates covered federal programs, and handles empty matches", () => {
  const synthUs = {
    jurisdiction: "US",
    programs: [
      { id: "us-snap", categories: ["food"], confidence: "confirmed", last_checked: "2026-12-01", name: { official: "SNAP", plain: "Food" } },
      { id: "us-wic", categories: ["food"], confidence: "confirmed", last_checked: "2026-12-02", name: { official: "WIC", plain: "WIC" } },
      { id: "us-ended", status: "ended", categories: ["food"], confidence: "confirmed", last_checked: "2026-01-01", name: { official: "Old", plain: "Old" } },
    ],
  };
  const synthState = {
    jurisdiction: "NY",
    jurisdiction_name: "New York",
    programs: [
      { id: "ny-snap", federal_program: "us-snap", categories: ["food"], confidence: "unconfirmed", last_checked: "2026-12-03", name: { official: "NY SNAP", plain: "NY Food" } },
      { id: "nyc-fair-fares", locality: "New York City", categories: ["transportation"], confidence: "confirmed", last_checked: "2026-12-05", name: { official: "Fair Fares NYC", plain: "Half-price transit" } },
    ],
  };

  const all = selectPrograms(synthState, synthUs);
  assert.deepEqual(all.statePrograms.map((p) => p.id), ["ny-snap"]);
  assert.deepEqual(all.localPrograms.map((p) => p.id), ["nyc-fair-fares"]);
  assert.deepEqual(all.federalPrograms.map((p) => p.id), ["us-wic"]);
  assert.equal(all.latestChecked, "2026-12-05");

  // Even when ny-snap is filtered out by checkedOnly, covered us-snap is still deduplicated rather than reappearing.
  const checked = selectPrograms(synthState, synthUs, { checkedOnly: true });
  assert.deepEqual(checked.federalPrograms.map((p) => p.id), ["us-wic"]);

  // Empty match falls back cleanly without throwing.
  const none = selectPrograms(synthState, synthUs, { category: "veterans" });
  assert.equal(none.total, 0);
  assert.equal(none.latestChecked, "2000-01-01");
  const emptyView = buildPromptView(synthState, synthUs, { category: "veterans", pageUrl: "https://benefits.usefulailab.org/?state=NY&category=veterans" });
  assert.equal(emptyView.url, "https://benefits.usefulailab.org/?state=NY&category=veterans");
  assert.equal(emptyView.blocks.length, 1, "empty state and federal tables should be omitted");
  const emptyText = LabAiCopy.build(emptyView);
  assert.match(emptyText, /0 state\/local programs and 0 additional federal programs/);
});

test("buildPromptView formats aliases, locality, income/benefit summaries, and sanitizes pipes for Markdown tables", () => {
  const synthUs = { jurisdiction: "US", programs: [] };
  const synthState = {
    jurisdiction: "WA",
    jurisdiction_name: "Washington",
    programs: [
      {
        id: "wa-transit",
        locality: "King County",
        categories: ["transportation"],
        confidence: "confirmed",
        last_checked: "2026-12-10",
        name: { official: "ORCA LIFT | Reduced Fare", plain: "Lower bus & rail fare", also_known_as: ["LIFT", "Metro Discount", "Third Alias"] },
        eligibility: { income_limit: { measure: "federal-poverty-guideline", percent: 200 } },
        benefit: { amount: { max: 1200, period: "year" } },
        apply: { url: "https://reducedfare.kingcounty.gov/" },
        who: "Low-income riders in King County",
      },
    ],
  };

  const view = buildPromptView(synthState, synthUs);
  const text = LabAiCopy.build(view);
  assert.match(text, /ORCA LIFT \/ Reduced Fare \(LIFT, Metro Discount\) \[King County\]/);
  assert.doesNotMatch(text, /Third Alias/, "aliases are capped to 2");
  assert.match(text, /<= 200% FPL/);
  assert.match(text, /up to \$1,200\/year/);
  assert.equal(view.mine, undefined, "prompt view never carries personal 'mine' lines");
});
