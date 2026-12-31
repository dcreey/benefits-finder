// Home page state picker and AI prompt builder; keeps only non-personal selections in the URL. AGPL-3.0.
import { CATEGORY, CONFIDENCE_SHORT, SITE, buildPromptView, entryDate, programApplyLink, selectPrograms } from "/prompt-builder.js";
import { CHAT_WARNING, noticeDate, noticeText, noticesFor } from "/notices.js";

const $ = (sel, root = document) => root.querySelector(sel);
const form = $("#picker");
const stateSelect = $("#state");
const categorySelect = $("#category");
const checkedBox = $("#checked");
const output = $("#prompt-output");
const optionValues = (sel) => ["", ...[...sel.options].map((o) => o.value).filter(Boolean)];
const FIELDS = {
  state: { type: "enum", values: optionValues(stateSelect), default: "" },
  category: { type: "enum", values: optionValues(categorySelect), default: "" },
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
  e.append(...children.filter((c) => c != null && c !== false));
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

const applyForm = (v) => { stateSelect.value = v.state; categorySelect.value = v.category; checkedBox.checked = v.checked; };
const currentView = () => ({ state: stateSelect.value, category: categorySelect.value, checked: checkedBox.checked });

function renderProgramPreview(stateDoc, usDoc, selected) {
  const federalById = new Map((usDoc.programs || []).map((p) => [p.id, p]));
  const items = [...selected.statePrograms, ...selected.localPrograms, ...selected.federalPrograms];
  if (!items.length) return el("p", { class: "help", text: "No programs match those filters. Try clearing the category or checked-only filter." });
  const ul = el("ul", { class: "programs" }, ...items.map((p) => {
    const link = programApplyLink(p, federalById);
    const where = p.jurisdiction === "US" ? "Federal" : p.locality || stateDoc.jurisdiction_name;
    return el("li", { class: "program" },
      el("a", { href: `/programs/${p.id}/` }, el("strong", { text: p.name.official })), " ",
      el("span", { class: "where", text: where }), " ",
      el("span", { class: `badge conf-${p.confidence}`, text: CONFIDENCE_SHORT[p.confidence] || p.confidence }),
      el("span", { class: "plain", text: p.name.plain }),
      el("span", { class: "date", text: entryDate(p) }),
      link.kind !== "page" && el("span", { class: "meta-link" }, el("a", { href: link.url, rel: "noopener", text: link.kind === "finder" ? `Find state office: ${link.site}` : link.site }))
    );
  }));
  return el("details", { class: "included-list" }, el("summary", { text: `Browse the ${items.length} programs included in this prompt` }), ul);
}

function renderNotices(st) {
  const box = $("#notices");
  if (!box) return;
  const list = noticesFor(st);
  box.hidden = !list.length;
  box.replaceChildren(
    el("h2", { text: "Dates that matter now" }),
    ...list.map((n) => el("p", { class: "dated" },
      el("strong", { text: `${n.title}. ` }), `${noticeText(n)} `,
      el("a", { href: n.source.url, rel: "noopener", text: n.source.title }),
      el("span", { class: "date", text: noticeDate(n) })))
  );
}

async function render(view) {
  const seq = ++requestSeq;
  renderNotices(view.state);
  if (!view.state) {
    output.replaceChildren(el("div", { class: "empty-prompt" }, el("p", { text: "Choose your state above to build a ready-to-paste AI prompt with all state, local, and federal benefits for your state." })));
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
    const promptView = buildPromptView(stateDoc, usDoc, { category: view.category, checkedOnly: view.checked, pageUrl: shareUrl });
    const text = globalThis.LabAiCopy.build(promptView);
    const box = globalThis.LabAiCopy.box({ site: "Benefits Finder", url: shareUrl, question: promptView.question, get: () => text });
    const stateCount = selected.statePrograms.length + selected.localPrograms.length;
    const filterLabel = [view.category && CATEGORY[view.category], view.checked && "checked official records only"].filter(Boolean).join(", ");
    const summaryText = `${selected.total} programs ready for AI (${stateCount} in ${stateName} + ${selected.federalPrograms.length} federal)${filterLabel ? ` — ${filterLabel}` : ""}.`;
    output.replaceChildren(
      el("h2", { text: `AI prompt for ${stateName}` }),
      el("p", { class: "summary-line", text: summaryText }),
      el("p", { class: "help", text: "Copy the prompt or open it in Claude, ChatGPT, Grok, or Perplexity. Your AI will ask a few simple questions about your household and help you sort through which programs to check first." }),
      el("p", {}, "Rather not use AI? ", el("a", { href: `/${lc}/#sorter`, text: `Answer two questions to sort ${stateName}'s list yourself` }), "."),
      el("p", { class: "notice", text: CHAT_WARNING }),
      box,
      ...selected.notOffered.map((note) => el("p", { class: "notice" }, note.note, el("span", { class: "date", text: note.last_checked ? `Checked ${note.last_checked}` : "Not checked yet" }))),
      el("p", { class: "state-links" },
        el("a", { href: `/${lc}/`, text: `${stateName} full page` }), " · ",
        el("a", { href: `/programs/?state=${view.state}`, text: `Search ${stateName} programs` }), " · ",
        el("a", { href: `/data/programs/${lc}.json`, text: `${stateName} data file (for apps)` }), " · ",
        el("a", { href: "/data/programs/us.json", text: "Federal data file" })),
      renderProgramPreview(stateDoc, usDoc, selected)
    );
  } catch (err) {
    if (seq !== requestSeq) return;
    console.error(err);
    output.replaceChildren(el("p", { class: "error", role: "alert", text: "Could not load that state's program data. Reload the page or browse the static state pages below." }));
  }
}

const update = (push) => { const view = currentView(); globalThis.LabUrlState.sync(FIELDS, view, { push }); render(view); };
form.addEventListener("submit", (e) => { e.preventDefault(); update(true); });
form.addEventListener("change", () => update(true));
globalThis.LabUrlState.onBack(FIELDS, (view) => { applyForm(view); render(view); });

const raw = new URLSearchParams(location.search);
// Normalize lowercase ?state=tx and legacy ?st=tx links to ?state=TX.
const stateParam = raw.get("state") || raw.get("st");
if (stateParam) raw.set("state", stateParam.toUpperCase());
const initial = globalThis.LabUrlState.read(FIELDS, raw);
applyForm(initial);
globalThis.LabUrlState.sync(FIELDS, initial, { push: false });
render(initial);
