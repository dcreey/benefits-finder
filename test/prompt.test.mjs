// Unit tests for the state AI prompt builder (site/prompt-builder.js) paired with the vendored kit/ai-copy.js.
import test from "node:test";
import assert from "node:assert/strict";
import "../site/vendor/ai-copy.js";
import { loadAll } from "../tools/validate-programs.mjs";
import { buildPromptView, selectPrograms } from "../site/prompt-builder.js";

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
  const text = LabAiCopy.build(buildPromptView(docs.TX, usDoc));
  assert.match(text, /Texas Temporary Assistance for Needy Families/);
  // tx-tanf has no apply.url, and us-tanf has no apply.url either (notes only), so it links to its program page;
  // tx-ccs links via us-ccdf's childcare.gov finder.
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
