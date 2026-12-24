// The program directory's filters. They're kept in the address (?state=TX&category=food&q=rent&checked=1) so a
// filtered list can be shared; they say nothing about the person. The full list is in the page, so it works
// without JavaScript too (the form then submits and shows everything).
// Copyright (C) 2026 Useful AI Lab contributors. AGPL-3.0.
const form = document.getElementById("filters");
const items = [...document.querySelectorAll("#list > li")];
const count = document.getElementById("count");
const field = (n) => form.elements[n];

function read() {
  const q = new URLSearchParams(location.search);
  field("q").value = q.get("q") || "";
  field("state").value = q.get("state") ? q.get("state").toUpperCase() : "";
  field("category").value = q.get("category") || "";
  field("checked").checked = q.get("checked") === "1";
}
function apply(push) {
  const words = field("q").value.toLowerCase().split(/\s+/).filter(Boolean);
  const st = field("state").value;
  const cat = field("category").value;
  const checked = field("checked").checked;
  let n = 0;
  for (const li of items) {
    const show = (!st || li.dataset.j === st) && (!cat || li.dataset.c.split(" ").includes(cat))
      && (!checked || !li.querySelector(".conf-unconfirmed")) && words.every((w) => li.dataset.s.includes(w));
    li.hidden = !show;
    if (show) n++;
  }
  count.textContent = `${n} program${n === 1 ? "" : "s"}`;
  const q = new URLSearchParams();
  if (field("q").value.trim()) q.set("q", field("q").value.trim());
  if (st) q.set("state", st);
  if (cat) q.set("category", cat);
  if (checked) q.set("checked", "1");
  const url = location.pathname + (q.toString() ? `?${q}` : "");
  if (url !== location.pathname + location.search) history[push ? "pushState" : "replaceState"](null, "", url);
}
form.addEventListener("submit", (e) => { e.preventDefault(); apply(true); });
form.addEventListener("change", () => apply(true));
field("q").addEventListener("input", () => apply(false));
window.addEventListener("popstate", () => { read(); apply(false); });
read();
apply(false);
