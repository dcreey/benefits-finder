// Program directory filters, synced to URL via LabUrlState (non-personal selections only). AGPL-3.0.
const form = document.getElementById("filters");
const rows = [...document.querySelectorAll("#list > li")].map((li) => ({
  li,
  state: li.dataset.j || "",
  categories: (li.dataset.c || "").split(" "),
  search: li.dataset.s || "",
  unconfirmed: Boolean(li.querySelector(".conf-unconfirmed")),
}));
const count = document.getElementById("count");
const field = (n) => form.elements[n];
const optionValues = (sel) => ["", ...[...sel.options].map((o) => o.value).filter(Boolean)];
const FIELDS = {
  q: { type: "string", default: "" },
  state: { type: "enum", values: optionValues(field("state")), default: "" },
  category: { type: "enum", values: optionValues(field("category")), default: "" },
  checked: { type: "bool", default: false },
};
const applyForm = (v) => { field("q").value = v.q; field("state").value = v.state; field("category").value = v.category; field("checked").checked = v.checked; };
const currentView = () => ({ q: field("q").value.trim(), state: field("state").value, category: field("category").value, checked: field("checked").checked });

function render(v) {
  const words = v.q.toLowerCase().split(/\s+/).filter(Boolean);
  let n = 0;
  for (const r of rows) {
    const show = (!v.state || r.state === v.state) && (!v.category || r.categories.includes(v.category)) && (!v.checked || !r.unconfirmed) && words.every((w) => r.search.includes(w));
    r.li.hidden = !show;
    if (show) n++;
  }
  count.textContent = `${n} program${n === 1 ? "" : "s"}`;
}

const sync = (push) => { const v = currentView(); render(v); globalThis.LabUrlState.sync(FIELDS, v, { push }); };
form.addEventListener("submit", (e) => { e.preventDefault(); sync(true); });
form.addEventListener("change", () => sync(true));
field("q").addEventListener("input", () => sync(false));
globalThis.LabUrlState.onBack(FIELDS, (v) => { applyForm(v); render(v); });

const raw = new URLSearchParams(location.search);
if (raw.get("state")) raw.set("state", raw.get("state").toUpperCase());
const initial = globalThis.LabUrlState.read(FIELDS, raw);
applyForm(initial);
render(initial);
globalThis.LabUrlState.sync(FIELDS, initial, { push: false });
