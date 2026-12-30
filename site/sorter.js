// Sorting a state's list without AI (/<st>/): two questions, answered and used only on the page.
// Nothing is saved, sent or put in the address, and it never says who qualifies: it only changes the order.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

/** The people a program can be mainly for. */
export const GROUPS = {
  children: "Children under 18",
  baby: "Someone pregnant, or a new baby",
  older: "Someone 60 or older",
  disability: "Someone with a disability",
  veteran: "A veteran",
};

// Who each federal program, and each state's version of it, is mainly for. A program not listed here is for anyone.
const BY_FEDERAL = {
  "us-wic": ["children", "baby"],
  "us-school-meals": ["children"],
  "us-summer-ebt": ["children"],
  "us-chip": ["children", "baby"],
  "us-tanf": ["children", "baby"],
  "us-ctc": ["children", "baby"],
  "us-head-start": ["children", "baby"],
  "us-ccdf": ["children", "baby"],
  "us-cdcc": ["children", "baby", "disability"],
  "us-csfp": ["older"],
  "us-medicare": ["older", "disability"],
  "us-medicare-savings-programs": ["older", "disability"],
  "us-extra-help": ["older", "disability"],
  "us-ssi": ["older", "disability", "children"],
  "us-ssdi": ["disability"],
  "us-social-security-retirement": ["older"],
};
// State and local programs with no federal parent, from what their record says about who they're for.
const BY_ID = {
  "ca-capi": ["older", "disability"],
  "ca-la-infant-supplement": ["children", "baby"],
  "ca-la-expectant-parent": ["baby"],
  "co-oap": ["older"],
  "co-chp": ["children", "baby"],
  "dc-power": ["children", "baby"],
  "dc-gac": ["children"],
  "il-hbwd": ["disability"],
  "il-scretd": ["older"],
  "il-bap": ["older", "disability"],
  "ms-wd": ["disability"],
  "me-dependent-exemption-credit": ["children", "baby"],
  "tx-harris-rides-subsidy": ["older", "disability"],
  "wi-blind-worker-transportation-credit": ["disability"],
  "wi-veterans-property-tax-credit": ["veteran"],
};
const BY_CATEGORY = { "child-care": ["children", "baby"], senior: ["older"], disability: ["disability"], veterans: ["veteran"] };

/** The groups a program is mainly for; empty when it is for anyone. */
export function groupsOf(p) {
  const known = BY_ID[p.id] || BY_FEDERAL[p.federal_program] || BY_FEDERAL[p.id];
  return known || [...new Set((p.categories || []).flatMap((c) => BY_CATEGORY[c] || []))];
}

/**
 * Splits items ({ groups, categories }) by the answers ({ groups, categories }).
 * Items of another kind of help are left out. `first` has the ones for a chosen group, then the ones for anyone;
 * `later` has the ones mainly for people not chosen. With no people chosen, nothing goes to `later`.
 */
export function arrange(items, answers) {
  const wanted = items.filter((i) => !answers.categories.length || i.categories.some((c) => answers.categories.includes(c)));
  const forChosen = wanted.filter((i) => i.groups.some((g) => answers.groups.includes(g)));
  const forAnyone = wanted.filter((i) => !i.groups.length);
  const others = wanted.filter((i) => i.groups.length && !forChosen.includes(i));
  return answers.groups.length ? { first: [...forChosen, ...forAnyone], later: others } : { first: wanted, later: [] };
}

const form = globalThis.document?.getElementById("sorter");
if (form) {
  const full = document.getElementById("full-list");
  const out = document.getElementById("sorted");
  const items = [...full.querySelectorAll("li.program")].map((li) => ({
    li,
    groups: (li.dataset.g || "").split(" ").filter(Boolean),
    categories: li.dataset.c.split(" "),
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
    if (later.length) {
      add("h2", `Mainly for other households (${later.length})`);
      list(later);
    }
  };
  form.addEventListener("change", update);
  form.addEventListener("reset", () => setTimeout(update));
  form.addEventListener("submit", (e) => e.preventDefault());
  form.hidden = false;
  update();
}
