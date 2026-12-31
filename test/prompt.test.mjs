// Unit tests for the state AI prompt builder (site/prompt-builder.js) paired with the vendored kit/ai-copy.js.
import test from "node:test";
import assert from "node:assert/strict";
import "../site/vendor/ai-copy.js";
import { loadAll } from "../tools/validate-programs.mjs";
import { CATEGORY, KEEP_FEDERAL, NOT_THE_STATE_VERSION, STATE_RUN_FEDERAL, buildPromptView, programApplyLink, replacedFederalIds, selectPrograms } from "../site/prompt-builder.js";

const LabAiCopy = globalThis.LabAiCopy;

const files = loadAll();
const docs = Object.fromEntries(files.map(({ doc }) => [doc.jurisdiction, doc]));
const usDoc = docs.US;
const stateRows = (st) => buildPromptView(docs[st], usDoc).blocks.find((b) => /state and local programs/.test(b.heading)).table.rows;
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
  const emptyView = buildPromptView(synthState, synthUs, { today: "2030-01-01", category: "veterans", pageUrl: "https://benefits.usefulailab.org/?state=NY&category=veterans" });
  assert.equal(emptyView.url, "https://benefits.usefulailab.org/?state=NY&category=veterans");
  assert.equal(emptyView.blocks.length, 2, "empty state and federal tables should be omitted");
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
  assert.match(text, /income up to 200% of the poverty line/);
  assert.match(text, /up to \$1,200\/year/);
  assert.equal(view.mine, undefined, "prompt view never carries personal 'mine' lines");
});

test("EITC, Child Tax Credit, SSI and school meals are in every state's list and prompt", () => {
  for (const st of STATES) {
    const ids = selectPrograms(docs[st], usDoc).federalPrograms.map((p) => p.id);
    const text = LabAiCopy.build(buildPromptView(docs[st], usDoc));
    for (const id of ["us-eitc", "us-ctc", "us-ssi", "us-school-meals"]) {
      assert.ok(ids.includes(id), `${st} is missing ${id}`);
      const name = usDoc.programs.find((p) => p.id === id).name.official;
      assert.ok(text.includes(`| ${name}`), `${st} prompt is missing ${name}`);
    }
  }
});

test("a federal program is left out only when the state's own version is in the same list, in every category", () => {
  for (const st of STATES) {
    for (const category of ["", ...Object.keys(CATEGORY)]) {
      const s = selectPrograms(docs[st], usDoc, { category });
      const shown = new Set(s.federalPrograms.map((p) => p.id));
      for (const fed of usDoc.programs) {
        if (fed.status === "ended" || (category && !fed.categories.includes(category)) || shown.has(fed.id)) continue;
        assert.ok(STATE_RUN_FEDERAL.has(fed.id), `${st} ${category}: ${fed.id} may not be replaced`);
        const own = s.statePrograms.filter((p) => p.federal_program === fed.id && !NOT_THE_STATE_VERSION.has(p.id));
        assert.ok(own.length, `${st} ${category}: ${fed.id} is missing and no state version is listed`);
      }
    }
  }
});

test("every federal program a state record links to has a decision: replaced by the state's version, or kept", () => {
  const all = STATES.flatMap((st) => docs[st].programs);
  for (const p of all) {
    if (!p.federal_program) continue;
    assert.ok(STATE_RUN_FEDERAL.has(p.federal_program) !== KEEP_FEDERAL.has(p.federal_program), `${p.id}: decide whether a state record replaces ${p.federal_program}`);
  }
  for (const id of NOT_THE_STATE_VERSION) assert.ok(all.some((p) => p.id === id), `${id} no longer exists`);
  assert.ok(!replacedFederalIds(docs.CA).has("us-ccdf"), "CalWORKs child care is only for CalWORKs families");
  assert.ok(!replacedFederalIds(docs.MI).has("us-liheap"), "Michigan's record is a tax credit, not all of LIHEAP");
});

test("no state record shows a federal income limit as its own", () => {
  for (const st of STATES) {
    const rows = stateRows(st);
    const programs = [...selectPrograms(docs[st], usDoc).statePrograms, ...selectPrograms(docs[st], usDoc).localPrograms];
    assert.equal(rows.length, programs.length);
    programs.forEach((p, i) => {
      const limit = /income up to [\d.]+% of (the poverty line|state median income|area median income)/.exec(rows[i][2]);
      const own = p.eligibility?.income_limit;
      if (!own) assert.equal(limit, null, `${p.id} shows ${limit?.[0]}, which isn't in its record`);
      else assert.ok(rows[i][2].includes(`income up to ${own.percent}%`), `${p.id} doesn't show its own limit`);
      if (own?.note) assert.ok(rows[i][2].includes(own.note.replace(/\.$/, "")), `${p.id} drops its limit's condition`);
    });
  }
  const row = (st, id) => {
    const i = selectPrograms(docs[st], usDoc).statePrograms.findIndex((p) => p.id === id);
    return stateRows(st)[i][2];
  };
  assert.match(row("CA", "ca-snap"), /income limit varies/i);
  assert.match(row("OH", "oh-liheap"), /income up to 175% of the poverty line.*60% of state median income/);
  assert.match(row("MS", "ms-liheap"), /income up to 60% of state median income/);
  assert.match(row("OR", "or-liheap"), /income up to 60% of state median income/);
  const pa = "pa-pennsylvania-universal-free-breakfast-and-reduced-price-lunc";
  assert.doesNotMatch(row("PA", pa), /income limit|%/i, "breakfast is free for every student");
});

test("the prompt tells the AI not to rule anyone out on a limit that isn't listed", () => {
  for (const st of STATES) assert.match(LabAiCopy.build(buildPromptView(docs[st], usDoc)), /Never rule me out because of an income limit that isn't listed/);
});

test("prompts and people-facing fields use plain words, not FPL, SMI or AMI", () => {
  const jargon = /\b(FPL|SMI|AMI)\b/;
  for (const st of STATES) assert.doesNotMatch(globalThis.LabAiCopy.build(buildPromptView(docs[st], usDoc)), jargon, st);
  for (const p of files.flatMap(({ doc }) => doc.programs))
    assert.doesNotMatch(JSON.stringify([p.who, p.name, p.notes, p.benefit, p.eligibility, p.apply?.notes]), jargon, p.id);
});

test("no record mentions the calculator this site no longer has", () => {
  for (const p of files.flatMap(({ doc }) => doc.programs)) assert.doesNotMatch(p.notes || "", /calculator/i, p.id);
});

test("a state's own SNAP limit shows with the day it was read, on its page and in the prompt; others still say it varies", () => {
  const rowFor = (st) => stateRows(st).find((r) => /\(SNAP\)/.test(r[0]))[2];
  assert.match(rowFor("WI"), /income up to 200% of the poverty line \(different for some people who are 60 or older and disabled; checked 2026-12-30\)/);
  assert.match(rowFor("IL"), /income up to 165% of the poverty line \(200% for households with someone 60 or older or disabled; checked 2026-12-30\)/);
  for (const st of STATES) {
    const p = docs[st].programs.find((x) => x.id === `${st.toLowerCase()}-snap`);
    const il = p.eligibility?.income_limit;
    if (il) assert.ok(il.source && il.checked && il.by, `${p.id}: limit without source and date`);
    else assert.match(rowFor(st), /income limit varies/, st);
  }
});

test("facts corrected after the audit stay corrected", () => {
  const p = Object.fromEntries(files.flatMap(({ doc }) => doc.programs).map((x) => [x.id, x]));
  assert.doesNotMatch(p["ne-aabd"].name.plain, /added to SSI/);
  assert.match(p["oh-ui"].who, /hours cut/);
  assert.equal(p["wa-working-families-tax-credit"].federal_program, "us-eitc");
  assert.match(p["wa-working-families-tax-credit"].who, /25 to 64 or have a qualifying child/);
  assert.doesNotMatch(p["or-marketplace"].apply.url, /healthcare\.gov/);
});

test("the prompt says a listed SNAP limit may not apply to older or disabled people", () => {
  assert.match(globalThis.LabAiCopy.build(buildPromptView(docs.PA, usDoc)), /SNAP limits may not apply if someone is 60 or older or disabled/);
});

test("buildPromptView avoids undefined measures and leading separators on sparse records", () => {
  const synthUs = {
    jurisdiction: "US",
    programs: [
      { id: "us-snap", categories: ["food"], eligibility: { income_limit: { measure: "federal-poverty-guideline", percent: 130 } }, name: { official: "SNAP", plain: "Food" }, last_checked: "2026-12-01", confidence: "confirmed" },
    ],
  };
  const synthState = {
    jurisdiction: "XX",
    jurisdiction_name: "Example",
    programs: [
      { id: "xx-snap", federal_program: "us-snap", categories: ["food"], name: { official: "XX SNAP", plain: "" }, who: "People in Example who meet the program's rules.", last_checked: "2026-12-01", confidence: "partial" },
      { id: "xx-custom", categories: ["cash"], name: { official: "XX Cash", plain: "Cash help" }, eligibility: { income_limit: { measure: "custom-measure", percent: 150 } }, who: "Residents", last_checked: "2026-12-01", confidence: "confirmed" },
    ],
  };
  const rows = buildPromptView(synthState, synthUs, { today: "2030-01-01" }).blocks.find((b) => /state and local programs/.test(b.heading)).table.rows;
  assert.equal(rows[0][2], "income limit varies, check the official site");
  assert.doesNotMatch(rows[1][2], /undefined/);
  assert.match(rows[1][2], /income up to 150% custom-measure/);
});
