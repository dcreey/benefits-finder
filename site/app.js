// Benefits Finder — home page state selector and AI prompt builder.
// Keeps only non-personal selections (state, category, checked) in the URL via LabUrlState (lab rule 21).
// Never asks for, stores, or sends personal household details.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
import { CATEGORY, CONFIDENCE_SHORT, SITE, buildPromptView, entryDate, programApplyLink, selectPrograms } from "/prompt-builder.js";
import { CHAT_WARNING, noticeDate, noticeText, noticesFor } from "/notices.js";

const $ = (sel, root = document) => root.querySelector(sel);
const form = $("#picker");
const stateSelect = $("#state");
const categorySelect = $("#category");
const checkedBox = $("#checked");
const output = $("#prompt-output");

const STATES = [...stateSelect.options].map((o) => o.value).filter(Boolean);
const CATEGORIES = [...categorySelect.options].map((o) => o.value).filter(Boolean);
const FIELDS = {
  state: { type: "enum", values: ["", ...STATES], default: "" },
  category: { type: "enum", values: ["", ...CATEGORIES], default: "" },
  checked: { type: "bool", default: false },
};

const cache = new Map();
let requestSeq = 0;

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

async function fetchDoc(code) {
  const key = code.toLowerCase();
  if (!cache.has(key)) {
    const res = await fetch(`/data/programs/${key}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${key}.json`);
    cache.set(key, await res.json());
  }
  return cache.get(key);
}

function readView() {
  const raw = new URLSearchParams(location.search);
  const view = globalThis.LabUrlState.read(FIELDS, raw);
  // Support legacy ?st=TX links gracefully and normalize to ?state=TX.
  if (!view.state && raw.get("st")) {
    const legacy = raw.get("st").toUpperCase();
    if (STATES.includes(legacy)) view.state = legacy;
  }
  return view;
}

function applyForm(view) {
  stateSelect.value = view.state;
  categorySelect.value = view.category;
  checkedBox.checked = view.checked;
}

function currentView() {
  return {
    state: stateSelect.value,
    category: categorySelect.value,
    checked: checkedBox.checked,
  };
}

function renderProgramPreview(stateDoc, usDoc, selected) {
  const federalById = new Map((usDoc.programs || []).map((p) => [p.id, p]));
  const items = [...selected.statePrograms, ...selected.localPrograms, ...selected.federalPrograms];
  if (!items.length) {
    return el("p", { class: "help", text: "No programs match those filters. Try clearing the category or checked-only filter." });
  }
  const ul = el("ul", { class: "programs compact" });
  for (const p of items) {
    const link = programApplyLink(p, federalById);
    const where = p.jurisdiction === "US" ? "Federal" : p.locality || stateDoc.jurisdiction_name;
    ul.append(
      el(
        "li",
        { class: "program" },
        el("a", { href: `/programs/${p.id}/` }, el("strong", { text: p.name.official })),
        " ",
        el("span", { class: "where", text: where }),
        " ",
        el("span", { class: `badge conf-${p.confidence}`, text: CONFIDENCE_SHORT[p.confidence] || p.confidence }),
        el("span", { class: "plain", text: p.name.plain }),
        el("span", { class: "date", text: entryDate(p) }),
        link.kind !== "page"
          ? el("span", { class: "meta-link" }, el("a", { href: link.url, rel: "noopener", text: link.kind === "finder" ? `Find state office: ${link.site}` : link.site }))
          : null
      )
    );
  }
  return el(
    "details",
    { class: "included-list" },
    el("summary", { text: `Browse the ${items.length} programs included in this prompt` }),
    ul
  );
}

/** The dated notices for a state ("" for everyone); replaces the ones built into the page, and drops any now past. */
function renderNotices(st) {
  const box = $("#notices");
  if (!box) return;
  const list = noticesFor(st);
  box.hidden = !list.length;
  box.replaceChildren(
    el("h2", { text: "Dates that matter now" }),
    ...list.map((n) =>
      el(
        "p",
        { class: "dated" },
        el("strong", { text: `${n.title}. ` }),
        `${noticeText(n)} `,
        el("a", { href: n.source.url, rel: "noopener", text: n.source.title }),
        el("span", { class: "date", text: noticeDate(n) })
      )
    )
  );
}

async function render(view) {
  const seq = ++requestSeq;
  renderNotices(view.state);
  if (!view.state) {
    output.replaceChildren(
      el(
        "div",
        { class: "empty-prompt" },
        el("p", { text: "Choose your state above to build a ready-to-paste AI prompt with all state, local, and federal benefits for your state." })
      )
    );
    return;
  }

  output.replaceChildren(el("p", { class: "help", text: "Loading programs for your state..." }));
  try {
    const [usDoc, stateDoc] = await Promise.all([fetchDoc("us"), fetchDoc(view.state)]);
    if (seq !== requestSeq) return;
    const selected = selectPrograms(stateDoc, usDoc, { category: view.category, checkedOnly: view.checked });
    const stateName = stateDoc.jurisdiction_name;
    const lc = view.state.toLowerCase();
    const shareUrl = `${SITE}/${globalThis.LabUrlState.query(FIELDS, view)}`;
    const promptView = buildPromptView(stateDoc, usDoc, {
      category: view.category,
      checkedOnly: view.checked,
      pageUrl: shareUrl,
    });
    const text = globalThis.LabAiCopy.build(promptView);
    const box = globalThis.LabAiCopy.box({
      site: "Benefits Finder",
      url: shareUrl,
      question: promptView.question,
      get: () => text,
    });

    const stateCount = selected.statePrograms.length + selected.localPrograms.length;
    const filterLabel = [view.category ? CATEGORY[view.category] : "", view.checked ? "checked official records only" : ""]
      .filter(Boolean)
      .join(", ");
    const summaryText = `${selected.total} programs ready for AI (${stateCount} in ${stateName} + ${selected.federalPrograms.length} federal)${filterLabel ? ` — ${filterLabel}` : ""}.`;

    const children = [
      el("h2", { text: `AI prompt for ${stateName}` }),
      el("p", { class: "summary-line", text: summaryText }),
      el("p", {
        class: "help",
        text: "Copy the prompt or open it in Claude, ChatGPT, Grok, or Perplexity. Your AI will ask a few simple questions about your household and help you sort through which programs to check first.",
      }),
      el(
        "p",
        {},
        "Rather not use AI? ",
        el("a", { href: `/${view.state.toLowerCase()}/#sorter`, text: `Answer two questions to sort ${stateName}'s list yourself` }),
        "."
      ),
      el("p", { class: "notice", text: CHAT_WARNING }),
      box,
    ];
    for (const note of selected.notOffered) {
      children.push(el("p", { class: "notice", text: note.note }));
    }
    children.push(
      el(
        "p",
        { class: "state-links" },
        el("a", { href: `/${lc}/`, text: `${stateName} full page` }),
        " · ",
        el("a", { href: `/programs/?state=${view.state}`, text: `Search ${stateName} programs` }),
        " · ",
        el("a", { href: `/data/programs/${lc}.json`, text: `${stateName} data file (for apps)` }),
        " · ",
        el("a", { href: "/data/programs/us.json", text: "Federal data file" })
      ),
      renderProgramPreview(stateDoc, usDoc, selected)
    );
    output.replaceChildren(...children);
  } catch (err) {
    if (seq !== requestSeq) return;
    console.error(err);
    output.replaceChildren(
      el("p", { class: "error", role: "alert", text: "Could not load that state's program data. Reload the page or browse the static state pages below." })
    );
  }
}

function update(push) {
  const view = currentView();
  globalThis.LabUrlState.sync(FIELDS, view, { push });
  render(view);
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  update(true);
});
stateSelect.addEventListener("change", () => update(true));
categorySelect.addEventListener("change", () => update(true));
checkedBox.addEventListener("change", () => update(true));

globalThis.LabUrlState.onBack(FIELDS, (view) => {
  applyForm(view);
  render(view);
});

const initial = readView();
applyForm(initial);
globalThis.LabUrlState.sync(FIELDS, initial, { push: false });
render(initial);
