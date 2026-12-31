// Sorts a state's program list without AI; answers stay on the page and never judge eligibility. AGPL-3.0.

export const GROUPS = {
  children: "Children under 18",
  baby: "Someone pregnant, or a new baby",
  older: "Someone 60 or older",
  disability: "Someone with a disability",
  veteran: "A veteran",
};

const BY_PROGRAM = Object.fromEntries(
  [
    [["children", "baby"], "us-wic us-chip us-tanf us-ctc us-head-start us-ccdf ca-la-infant-supplement co-chp dc-power me-dependent-exemption-credit"],
    [["children"], "us-school-meals us-summer-ebt dc-gac"],
    [["older", "disability"], "us-medicare us-medicare-savings-programs us-extra-help ca-capi il-bap tx-harris-rides-subsidy"],
    [["older"], "us-csfp us-social-security-retirement co-oap il-scretd"],
    [["disability"], "us-ssdi il-hbwd ms-wd wi-blind-worker-transportation-credit"],
    [["children", "baby", "disability"], "us-cdcc"],
    [["older", "disability", "children"], "us-ssi"],
    [["baby"], "ca-la-expectant-parent"],
    [["veteran"], "wi-veterans-property-tax-credit"],
  ].flatMap(([g, ids]) => ids.split(" ").map((id) => [id, g]))
);
const BY_CATEGORY = { "child-care": ["children", "baby"], senior: ["older"], disability: ["disability"], veterans: ["veteran"] };

export function groupsOf(p) {
  return BY_PROGRAM[p.id] || BY_PROGRAM[p.federal_program] || [...new Set((p.categories || []).flatMap((c) => BY_CATEGORY[c] || []))];
}

export function arrange(items, answers) {
  const cats = answers?.categories || [];
  const groups = answers?.groups || [];
  const wanted = cats.length ? items.filter((i) => i.categories.some((c) => cats.includes(c))) : items;
  if (!groups.length) return { first: [...wanted], later: [] };
  const forChosen = [], forAnyone = [], later = [];
  for (const i of wanted) {
    if (!i.groups.length) forAnyone.push(i);
    else if (i.groups.some((g) => groups.includes(g))) forChosen.push(i);
    else later.push(i);
  }
  return { first: [...forChosen, ...forAnyone], later };
}

const form = globalThis.document?.getElementById("sorter");
if (form) {
  const full = document.getElementById("full-list");
  const out = document.getElementById("sorted");
  const items = [...full.querySelectorAll("li.program")].map((li) => ({
    li,
    groups: (li.dataset.g || "").split(" ").filter(Boolean),
    categories: (li.dataset.c || "").split(" ").filter(Boolean),
  }));
  const picked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
  const add = (tag, text) => out.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
  const list = (part) => {
    const ul = Object.assign(document.createElement("ul"), { className: "programs" });
    ul.append(...part.map((i) => i.li.cloneNode(true)));
    out.append(ul);
  };
  const update = () => {
    const answers = { groups: picked("people"), categories: picked("help") };
    const on = answers.groups.length + answers.categories.length > 0;
    full.hidden = on;
    out.hidden = !on;
    out.replaceChildren();
    if (!on) return;
    const { first, later } = arrange(items, answers);
    add("h2", `Look at these first (${first.length})`);
    add("p", "This is an order to read in, not a decision. Only the agency can say whether you qualify.");
    if (first.length) list(first);
    else add("p", "Nothing on our list matches. Try another kind of help.");
    if (later.length) { add("h2", `Mainly for other households (${later.length})`); list(later); }
  };
  form.addEventListener("change", update);
  form.addEventListener("reset", () => setTimeout(update));
  form.addEventListener("submit", (e) => e.preventDefault());
  form.hidden = false;
  update();
}
