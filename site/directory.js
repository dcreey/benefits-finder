// The program directory's filters. Kept in the URL via LabUrlState (?state=TX&category=food&q=rent&checked=1)
// so a filtered list can be shared; these describe programs, never personal details.
// The full list is in the page, so it works without JavaScript too.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
const form = document.getElementById("filters");
const items = [...document.querySelectorAll("#list > li")];
const count = document.getElementById("count");
const field = (n) => form.elements[n];

const STATES = ["", ...[...field("state").options].map((o) => o.value).filter(Boolean)];
const CATEGORIES = ["", ...[...field("category").options].map((o) => o.value).filter(Boolean)];
const FIELDS = {
  q: { type: "string", default: "" },
  state: { type: "enum", values: STATES, default: "" },
  category: { type: "enum", values: CATEGORIES, default: "" },
  checked: { type: "bool", default: false },
};

function read() {
  const raw = new URLSearchParams(location.search);
  if (raw.get("state")) raw.set("state", raw.get("state").toUpperCase());
  return globalThis.LabUrlState.read(FIELDS, raw);
}

function applyForm(v) {
  field("q").value = v.q;
  field("state").value = v.state;
  field("category").value = v.category;
  field("checked").checked = v.checked;
}

function currentView() {
  return {
    q: field("q").value.trim(),
    state: field("state").value,
    category: field("category").value,
    checked: field("checked").checked,
  };
}

function render(v) {
  const words = v.q.toLowerCase().split(/\s+/).filter(Boolean);
  let n = 0;
  for (const li of items) {
    const show =
      (!v.state || li.dataset.j === v.state) &&
      (!v.category || li.dataset.c.split(" ").includes(v.category)) &&
      (!v.checked || !li.querySelector(".conf-unconfirmed")) &&
      words.every((w) => li.dataset.s.includes(w));
    li.hidden = !show;
    if (show) n++;
  }
  count.textContent = `${n} program${n === 1 ? "" : "s"}`;
}

function sync(push) {
  const v = currentView();
  render(v);
  globalThis.LabUrlState.sync(FIELDS, v, { push });
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  sync(true);
});
form.addEventListener("change", () => sync(true));
field("q").addEventListener("input", () => sync(false));
globalThis.LabUrlState.onBack(FIELDS, (v) => {
  applyForm(v);
  render(v);
});

const initial = read();
applyForm(initial);
render(initial);
globalThis.LabUrlState.sync(FIELDS, initial, { push: false });
