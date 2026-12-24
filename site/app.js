// Benefits Finder (web) — the questionnaire and results. Everything runs in this browser: the answers are kept in
// memory (and in this browser's storage only if the person turns on "Remember my answers"), never in the URL and
// never sent anywhere. The URL holds only the language (?lang=es) and the made-up example (?example=1).
//
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
import { Engine } from "/rules/engine.js";
import STRINGS from "/strings.js";

const $ = (sel, root = document) => root.querySelector(sel);
const STORE_KEY = "benefits-finder.answers.v1";
const params = new URLSearchParams(location.search);
let lang = params.get("lang") === "es" ? "es" : "en";
let engine = null;
let index = null;
let step = 0;
let showingResults = false;
let isExample = false;

const blank = () => ({
  state: "", county: "", age: "", pregnant: false, partner: false, partnerAge: "", partnerPregnant: false, children: [],
  earnings: "", hours: "", partnerEarnings: "", partnerHours: "", unemployment: "", rent: "", heating: false,
  childCare: "", medical: "", savings: "", jobInsurance: false,
});
// Made-up example (the same as the iPhone app's): Harris County, Texas; one adult, 29, earning $26,000 at 32 hours a
// week; children aged 3 and 8; $1,150 rent; $250 a month child care.
const EXAMPLE = { ...blank(), state: "TX", county: "HARRIS_COUNTY_TX", age: "29", earnings: "26000", hours: "32", children: ["3", "8"], rent: "1150", heating: true, childCare: "250" };
let model = blank();

// ---------------------------------------------------------------- text
export function t(key, vars = {}) {
  let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  s = s.replace(/%d|%@/g, () => vars.v ?? vars.n ?? "");
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
}
const money = (v, digits = 0) => new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(v);
const pct = (v) => `${new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", { maximumFractionDigits: 1 }).format(v * 100)}%`;
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

// ---------------------------------------------------------------- the household
const num = (s) => (s === "" || s == null ? 0 : Math.max(0, Number(String(s).replace(/[$,\s]/g, "")) || 0));
export function toHousehold(m) {
  const adults = [{ age: num(m.age), annualEarnings: num(m.earnings), isPregnant: !!m.pregnant, weeklyHours: num(m.hours) }];
  if (m.partner) adults.push({ age: num(m.partnerAge), annualEarnings: num(m.partnerEarnings), isPregnant: !!m.partnerPregnant, weeklyHours: num(m.partnerHours) });
  return {
    state: m.state, county: m.county || null, adults, children: m.children.map((a) => ({ age: num(a) })),
    annualUnemployment: num(m.unemployment), monthlyRent: num(m.rent), paysHeatingOrCooling: !!m.heating,
    monthlyChildCare: m.children.length ? num(m.childCare) : 0, savings: num(m.savings), offeredAffordableJobInsurance: !!m.jobInsurance,
    monthlyMedicalCostsOlder: adults.some((a) => a.age >= 60) ? num(m.medical) : 0,
  };
}
const remember = () => localStorage.getItem(STORE_KEY) !== null;
function save() {
  if (isExample) return;
  try { if (remember()) localStorage.setItem(STORE_KEY, JSON.stringify(model)); } catch { /* storage off */ }
}

// ---------------------------------------------------------------- the URL (no answers, ever)
function writeURL(push = false) {
  const q = new URLSearchParams();
  if (lang === "es") q.set("lang", "es");
  if (isExample) q.set("example", "1");
  const url = location.pathname + (q.toString() ? `?${q}` : "") + location.hash;
  history[push ? "pushState" : "replaceState"](null, "", url);
}

// ---------------------------------------------------------------- page chrome
function translateChrome() {
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll("[data-t]")) n.textContent = t(n.dataset.t);
  const sw = $("#lang-switch");
  if (sw) { sw.textContent = t("lang.switch"); sw.setAttribute("aria-label", t("lang.switchLabel")); sw.lang = lang === "es" ? "en" : "es"; }
  for (const a of document.querySelectorAll("a[data-keep-lang]")) {
    const u = new URL(a.getAttribute("href"), location.href);
    if (lang === "es") u.searchParams.set("lang", "es"); else u.searchParams.delete("lang");
    a.setAttribute("href", u.pathname + u.search);
  }
}

// ---------------------------------------------------------------- the questionnaire
const STEPS = ["q.where", "q.who", "q.work", "q.home", "q.money"];
function countyName(id) {
  return id.replace(/_[A-Z]{2}$/, "").toLowerCase().split("_").map((w) => (["of", "and", "the"].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}
function field(label, input, help) {
  const id = input.id || `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  const helpId = help ? `${id}-help` : null;
  if (helpId) input.setAttribute("aria-describedby", helpId);
  return el("div", { class: "field" }, el("label", { for: id, text: label }), input, help ? el("p", { class: "help", id: helpId, text: help }) : null);
}
function check(label, key, help, onchange) {
  const id = `f-${key}`;
  const box = el("input", { type: "checkbox", id, onchange: (e) => { model[key] = e.target.checked; save(); onchange?.(); } });
  box.checked = !!model[key];
  return el("div", { class: "field check" }, el("label", { for: id }, box, " ", t(label)), help ? el("p", { class: "help", text: t(help) }) : null);
}
function numberInput(key, { min = 0, max, step = "1", placeholder, money: isMoney } = {}) {
  const input = el("input", { type: "text", inputmode: isMoney ? "decimal" : "numeric", autocomplete: "off", id: `f-${key}`, placeholder: placeholder ?? (isMoney ? "0" : "") });
  input.value = model[key] ?? "";
  input.addEventListener("input", () => { model[key] = input.value; save(); });
  return input;
}

function renderStep() {
  const form = $("#questions");
  form.replaceChildren();
  const title = el("h2", { id: "step-title", tabindex: "-1", text: t(STEPS[step]) });
  const counter = el("p", { class: "step-count", text: t("step.of", { n: step + 1, total: STEPS.length }) });
  const body = el("div", { class: "step-body" });
  const errors = el("p", { class: "error", role: "alert", id: "form-error" });
  if (step === 0) {
    const sel = el("select", { id: "f-state" }, el("option", { value: "", text: t("q.state.choose") }),
      ...Object.entries(index.stateNames).map(([code, name]) => el("option", { value: code, text: name })));
    sel.value = model.state;
    const county = el("select", { id: "f-county" });
    const fillCounties = () => {
      county.replaceChildren(el("option", { value: "", text: t("q.county.unsure") }), ...(model.state ? engine.counties(model.state) : [])
        .map((c) => [c, countyName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => el("option", { value: c, text: n })));
      county.value = model.county || "";
      county.disabled = !model.state;
    };
    sel.addEventListener("change", () => { model.state = sel.value; model.county = ""; fillCounties(); save(); });
    county.addEventListener("change", () => { model.county = county.value; save(); });
    fillCounties();
    body.append(field(t("q.state"), sel), field(t("q.county"), county, t("q.county.help")));
  } else if (step === 1) {
    body.append(field(t("q.age"), numberInput("age")), check("q.pregnant", "pregnant"));
    const partnerBox = el("div", { class: "sub" });
    const drawPartner = () => {
      partnerBox.replaceChildren(...(model.partner ? [field(t("q.partnerAge"), numberInput("partnerAge")), check("q.partnerPregnant", "partnerPregnant")] : []));
    };
    body.append(check("q.partner", "partner", "q.partner.help", drawPartner), partnerBox);
    drawPartner();
    const kids = el("div", { class: "kids" });
    const drawKids = () => {
      kids.replaceChildren(...model.children.map((age, i) => {
        const input = el("input", { type: "text", inputmode: "numeric", id: `f-child-${i}`, autocomplete: "off" });
        input.value = age;
        input.addEventListener("input", () => { model.children[i] = input.value; save(); });
        const remove = el("button", { type: "button", class: "link-button", text: "✕", "aria-label": t("q.removeChild", { n: i + 1 }),
          onclick: () => { model.children.splice(i, 1); save(); drawKids(); } });
        return el("div", { class: "field kid" }, el("label", { for: input.id, text: t("q.childAge", { n: i + 1 }) }), el("div", { class: "row" }, input, remove));
      }));
    };
    drawKids();
    body.append(el("fieldset", {}, el("legend", { text: t("q.children") }), el("p", { class: "help", text: t("q.children.help") }), kids,
      el("button", { type: "button", class: "secondary", text: t("q.addChild"), onclick: () => { model.children.push(""); save(); drawKids(); $(`#f-child-${model.children.length - 1}`)?.focus(); } })));
  } else if (step === 2) {
    body.append(field(t("q.yourEarnings"), numberInput("earnings", { money: true }), t("q.earnings.help")), field(t("q.yourHours"), numberInput("hours")));
    if (model.partner) body.append(field(t("q.partnerEarnings"), numberInput("partnerEarnings", { money: true })), field(t("q.partnerHours"), numberInput("partnerHours")));
    body.append(field(t("q.unemployment"), numberInput("unemployment", { money: true }), t("q.unemployment.help")));
  } else if (step === 3) {
    body.append(field(t("q.rent"), numberInput("rent", { money: true })), check("q.heating", "heating", "q.heating.help"));
    if (model.children.length) body.append(field(t("q.childCare"), numberInput("childCare", { money: true }), t("q.childCare.help")));
    if (num(model.age) >= 60 || (model.partner && num(model.partnerAge) >= 60)) body.append(field(t("q.medical"), numberInput("medical", { money: true }), t("q.medical.help")));
  } else {
    body.append(field(t("q.savings"), numberInput("savings", { money: true }), t("q.savings.help")), check("q.jobInsurance", "jobInsurance", "q.jobInsurance.help"));
  }
  const nav = el("div", { class: "nav" },
    step > 0 ? el("button", { type: "button", class: "secondary", text: t("nav.back"), onclick: () => { step--; renderStep(); $("#step-title").focus(); } }) : null,
    el("button", { type: "submit", text: step < STEPS.length - 1 ? t("nav.next") : t("nav.results") }));
  form.append(counter, title, body, errors, nav);
}

function validate() {
  const age = (v, min) => { const n = Number(v); return v !== "" && Number.isFinite(n) && n >= min && n <= 120; };
  if (step === 0 && !model.state) return ["error.state", "#f-state"];
  if (step === 1) {
    if (!age(model.age, 18)) return ["error.adultAge", "#f-age"];
    if (model.partner && !age(model.partnerAge, 18)) return ["error.adultAge", "#f-partnerAge"];
    const bad = model.children.findIndex((a) => !age(a, 0) || Number(a) > 18);
    if (bad >= 0) return ["error.age", `#f-child-${bad}`];
  }
  return null;
}

function onSubmit(e) {
  e.preventDefault();
  const problem = validate();
  if (problem) { $("#form-error").textContent = t(problem[0]); $(problem[1])?.focus(); return; }
  if (step < STEPS.length - 1) { step++; renderStep(); $("#step-title").focus(); return; }
  showResults(true);
}

// ---------------------------------------------------------------- results
const PERSON = (ref, h) => {
  if (ref === "adult0") return t("person.you");
  if (ref === "adult1") return t("person.partner");
  const i = Number(ref.replace("child", ""));
  return t("person.childAge", { n: i + 1, age: h.children[i].age });
};
function stepValue(v) {
  if (!v) return "";
  if ("money" in v) return money(v.money, v.money % 1 && Math.abs(v.money) < 1000 ? 2 : 0);
  if ("percent" in v) return pct(v.percent);
  if ("count" in v) return String(v.count);
  if ("yes" in v) return v.yes ? t("value.yes") : t("value.no");
  return v.text ?? "";
}
function programName(r, st) {
  const s = index.states[st] || {};
  if (r.program === "basicHealthProgram" && s.bhp) return s.bhp.name;
  if (r.nameKey) return t(r.nameKey);
  if (r.program === "stateEitc" || r.program === "stateCtc") return t(`program.${r.program}.name`, { state: index.stateNames[st] });
  const base = t(`program.${r.program}.name`);
  const aka = s[r.program]?.aka;
  return aka && !base.includes(aka) ? `${base} (${aka})` : base;
}
const APPLY_KEY = { snap: "snap", medicaid: "medicaid", chip: "chip", acaPTC: "marketplace", basicHealthProgram: "bhp", stateEitc: "stateEitc", stateCtc: "stateCtc" };
function applyLinks(r, st) {
  const s = index.states[st] || {};
  const key = APPLY_KEY[r.program];
  const out = [];
  if (key && s[key]?.url) out.push({ ...s[key], label: t("detail.apply", { site: s[key].site }) });
  const fed = index.federal[r.program];
  if (r.program === "stateEitc" || r.program === "stateCtc") out.push({ url: "https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers", label: t("detail.vita") });
  if (["eitc", "ctc", "cdcc"].includes(r.program)) {
    out.push({ url: "https://www.irs.gov/e-file-do-your-taxes-for-free", label: t("detail.freeFile") });
    out.push({ url: "https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers", label: t("detail.vita") });
  }
  return out;
}

let lastReport = null;
function showResults(push) {
  const h = toHousehold(model);
  const report = engine.estimate(h);
  lastReport = { h, report };
  showingResults = true;
  $("#questions").hidden = true;
  $("#intro").hidden = true;
  const box = $("#results");
  box.hidden = false;
  box.replaceChildren();
  const st = h.state;
  if (isExample) box.append(el("p", { class: "banner", text: t("example.banner") }));
  box.append(el("h2", { id: "results-title", tabindex: "-1", text: t("results.title") }),
    el("div", { class: "total" }, el("span", { class: "total-label", text: t("results.total") }), el("strong", { class: "total-value", text: money(report.totalAnnualValue) })),
    el("p", { class: "help", text: t("results.totalHelp") }),
    el("p", { class: "notice", text: t("estimate.notDecision") }));
  const list = el("ul", { class: "results" });
  const order = { likely: 0, notEstimated: 1, unlikely: 2 };
  for (const r of [...report.results].sort((a, b) => order[a.eligibility] - order[b.eligibility])) {
    const value = typeof r.annualValue === "number" && r.annualValue > 0
      ? (r.showMonthly ? `${money(r.annualValue / 12)} ${t("unit.month")}` : `${money(r.annualValue)} ${t("unit.year")}`) : null;
    const people = r.people?.length ? r.people.map((p) => PERSON(p, h)).join(", ") : null;
    const steps = el("ol", { class: "steps" }, ...r.steps.map((s) => el("li", {}, el("span", { text: (s.person ? `${PERSON(s.person, h)}: ` : "") + t(s.key) }), s.value ? el("strong", { text: stepValue(s.value) }) : null)));
    const links = applyLinks(r, st);
    const stateRec = index.states[st]?.[APPLY_KEY[r.program]];
    list.append(el("li", { class: `result ${r.eligibility}` },
      el("div", { class: "result-head" }, el("h3", { text: programName(r, st) }), el("span", { class: `badge ${r.eligibility}`, text: t(`status.${r.eligibility}`) })),
      value ? el("p", { class: "value", text: value }) : null,
      el("p", { class: "summary", text: t(r.summaryKey || `program.${r.program}.summary`) }),
      people ? el("p", {}, el("span", { class: "label", text: `${t("detail.who")}: ` }), people) : null,
      el("details", {}, el("summary", { text: t("detail.how") }), steps,
        el("h4", { text: t("detail.assumptions") }), el("ul", { class: "notes" }, ...r.notes.map((n) => el("li", { text: t(n) })))),
      links.length ? el("div", { class: "apply" }, ...links.map((l) => el("a", { href: l.url, class: "apply-link", rel: "noopener", text: l.label })),
        el("p", { class: "help", text: t("detail.official") }), stateRec?.check === "blocked" ? el("p", { class: "help", text: t("detail.checkByHand") }) : null) : null));
  }
  box.append(list);
  box.append(otherPrograms(h));
  box.append(el("p", { class: "help", text: t("results.periods", periodVars(report.periods)) }),
    el("p", { class: "help", text: t("results.rules", { v: report.rulesVersion }) }));
  box.append(aiBox(h, report));
  box.append(el("div", { class: "nav" },
    el("button", { type: "button", class: "secondary", text: t("nav.edit"), onclick: () => { hideResults(); step = 0; renderStep(); $("#step-title").focus(); } }),
    el("button", { type: "button", class: "secondary", text: t("nav.startOver"), onclick: startOver })));
  writeURL(push);
  $("#results-title").focus();
}
function periodVars(p) {
  const month = new Date(`${p.snap_month}T12:00:00`).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "long", year: "numeric" });
  return { snap: month, medicaid: p.medicaid_year, aca: p.aca_year, tax: p.tax_year };
}
function otherPrograms(h) {
  const s = index.states[h.state];
  const items = [...(s?.others || []), ...index.federalOthers.filter((o) => !(s?.covered || []).includes(o.id))].filter((o) => relevant(o, h));
  const wrap = el("section", { class: "others" }, el("h3", { text: t("results.check.title", { state: index.stateNames[h.state] }) }), el("p", { class: "help", text: t("results.check.help") }));
  if (s?.noStateEitc) wrap.append(el("p", { class: "help", text: t("results.noStateEitc", { state: index.stateNames[h.state] }) }));
  const ul = el("ul", {});
  for (const o of items) {
    const name = lang === "es" && o.es ? `${o.name} — ${o.es}` : `${o.name} — ${o.plain}`;
    ul.append(el("li", { class: o.confidence }, o.url ? el("a", { href: o.url, rel: "noopener", text: name }) : el("a", { href: `/programs/${o.id}/`, text: name }),
      o.finder ? el("span", { class: "help", text: ` ${t("results.check.finder")}` }) : null,
      o.confidence === "unconfirmed" ? el("span", { class: "help", text: ` ${t("results.check.unconfirmed")}` }) : null));
  }
  wrap.append(ul, el("p", {}, el("a", { href: `/${h.state.toLowerCase()}/`, text: t("results.check.more", { state: index.stateNames[h.state] }) })));
  return wrap;
}
/** Which not-estimated programs to suggest, from the household's own answers (kept in memory). */
function relevant(o, h) {
  const kids = h.children.map((c) => c.age);
  const ages = h.adults.map((a) => a.age);
  const c = o.categories;
  if (o.status === "ended") return false;
  if (o.for === "young-children") return kids.some((a) => a < 5) || h.adults.some((a) => a.isPregnant);
  if (o.for === "school-children") return kids.some((a) => a >= 5);
  if (o.for === "children") return kids.length > 0;
  if (o.for === "child-care") return kids.some((a) => a < 13);
  if (o.for === "seniors") return ages.some((a) => a >= 60);
  if (o.for === "unemployed") return h.annualUnemployment > 0;
  if (c.includes("veterans") || c.includes("education") || c.includes("transportation")) return false;
  return true;
}

/** The results in a fixed list of programs, the same for every household, so the general part of the copied text
 *  (which may go in a link) doesn't reveal where the household lives or who is in it. Programs a household didn't get a
 *  row for are marked absent; state programs (not in the list) are returned separately, for a personal block. */
export const AI_PROGRAMS = ["snap", "medicaid", "chip", "basicHealthProgram", "acaPTC", "eitc", "ctc", "cdcc"];
export function aiRows(report) {
  const rows = AI_PROGRAMS.map((program) => report.results.find((r) => r.program === program) || { program, absent: true });
  const extra = report.results.filter((r) => !AI_PROGRAMS.includes(r.program));
  return { rows, extra };
}

function aiBox(h, report) {
  const LabAiCopy = globalThis.LabAiCopy;
  if (!LabAiCopy) return el("div");
  const st = index.stateNames[h.state];
  // Only general text goes in the links. The results, the state and the household's numbers are personal: they're
  // copied only when the person ticks "Include my own numbers", and then the links carry no data (the kit copies first).
  const es = lang === "es";
  const shown = (r) => (typeof r.annualValue === "number" ? (r.showMonthly ? `${money(r.annualValue / 12)} ${t("unit.month")}` : `${money(r.annualValue)} ${t("unit.year")}`) : "—");
  const view = () => ({
    intro: t("ai.intro"), url: "https://benefits.usefulailab.org/",
    mine: [es ? `Mi estado: ${st}` : `My state: ${st}`],
    withheld: t("ai.withheld"),
    blocks: [{
      heading: t("results.title"),
      table: {
        head: [es ? "Programa" : "Program", es ? "Qué es" : "What it is", { h: es ? "Nombre en mi estado" : "Name in my state", mine: true }, { h: es ? "Resultado" : "Result", mine: true }, { h: es ? "Estimación" : "Estimate", mine: true }],
        rows: aiRows(report).rows.map((r) => r.absent
          ? [t(`program.${r.program}.name`), t(`program.${r.program}.summary`), "—", es ? "No aplica a mi hogar o estado" : "Doesn't apply to my household or state", "—"]
          : [t(`program.${r.program}.name`), t(`program.${r.program}.summary`), programName(r, h.state), t(`status.${r.eligibility}`), shown(r)]),
      },
    }, {
      heading: es ? "Programas de mi estado" : "My state's programs", mine: true,
      lines: aiRows(report).extra.map((r) => ({ text: `${programName(r, h.state)}: ${t(`status.${r.eligibility}`)}${typeof r.annualValue === "number" ? `, ${shown(r)}` : ""}`, mine: true })),
    }, {
      heading: es ? "Mi hogar" : "My household", mine: true,
      lines: [`${h.adults.length} ${es ? "adulto(s), edades" : "adult(s), ages"} ${h.adults.map((a) => a.age).join(", ")}; ${h.children.length} ${es ? "niño(s)" : "child(ren)"}${h.children.length ? ` (${h.children.map((c) => c.age).join(", ")})` : ""}`,
        `${es ? "Pago anual" : "Yearly pay"}: ${money(h.adults.reduce((a, x) => a + x.annualEarnings, 0))}; ${es ? "desempleo" : "unemployment"} ${money(h.annualUnemployment)}; ${es ? "alquiler" : "rent"} ${money(h.monthlyRent)}/${es ? "mes" : "month"}; ${es ? "cuidado de niños" : "child care"} ${money(h.monthlyChildCare)}/${es ? "mes" : "month"}; ${es ? "ahorros" : "savings"} ${money(h.savings)}`].map((text) => ({ text, mine: true })),
    }],
    sources: [`PolicyEngine US (${report.rulesVersion}), https://github.com/PolicyEngine/policyengine-us`, "Benefits Finder source, https://github.com/dcreey/benefits-finder"],
    caveats: [t("estimate.notDecision"), t("results.periods", periodVars(report.periods))],
    question: t("ai.question"),
  });
  return LabAiCopy.box({ site: "Benefits Finder", url: "https://benefits.usefulailab.org/", question: t("ai.question"), mineToggle: true,
    get: (includeMine) => LabAiCopy.build(view(), { includeMine }) });
}

function hideResults() {
  showingResults = false;
  $("#results").hidden = true;
  $("#questions").hidden = false;
}
function startOver() {
  model = blank();
  isExample = false;
  try { localStorage.removeItem(STORE_KEY); } catch { /* storage off */ }
  $("#remember").checked = false;
  hideResults();
  $("#intro").hidden = false;
  $("#questions").hidden = true;
  step = 0;
  writeURL(true);
  $("#start").focus();
}

// ---------------------------------------------------------------- start-up
async function loadJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
async function main() {
  translateChrome();
  $("#lang-switch")?.addEventListener("click", () => {
    lang = lang === "es" ? "en" : "es";
    translateChrome();
    writeURL();
    if (showingResults) showResults(false); else if (!$("#questions").hidden) renderStep();
  });
  try {
    const [p, g, i] = await Promise.all([loadJSON("/data/policyengine-parameters.json"), loadJSON("/data/aca-geography.json"), loadJSON("/data/calculator-index.json")]);
    engine = new Engine(p, g);
    index = i;
  } catch (e) {
    $("#intro").append(el("p", { class: "error", role: "alert", text: t("error.load") }));
    console.error(e);
    return;
  }
  const rememberBox = $("#remember");
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) { model = { ...blank(), ...JSON.parse(saved) }; rememberBox.checked = true; }
  } catch { /* storage off or unreadable */ }
  rememberBox.addEventListener("change", () => {
    try { if (rememberBox.checked) localStorage.setItem(STORE_KEY, JSON.stringify(model)); else localStorage.removeItem(STORE_KEY); } catch { /* storage off */ }
  });
  // A state page links here with ?st=TX to preselect the state; it is removed from the address at once.
  const st = params.get("st");
  if (st && index.stateNames[st.toUpperCase()] && !model.state) model.state = st.toUpperCase();
  $("#questions").addEventListener("submit", onSubmit);
  $("#start").addEventListener("click", () => { isExample = false; $("#intro").hidden = true; $("#questions").hidden = false; step = 0; renderStep(); writeURL(); $("#step-title").focus(); });
  $("#example").addEventListener("click", () => { isExample = true; model = structuredClone(EXAMPLE); showResults(true); });
  window.addEventListener("popstate", () => {
    const q = new URLSearchParams(location.search);
    if (q.get("example") === "1") { isExample = true; model = structuredClone(EXAMPLE); showResults(false); }
    else if (showingResults && isExample) startOver();
  });
  if (params.get("example") === "1") { isExample = true; model = structuredClone(EXAMPLE); showResults(false); }
  else writeURL();
  document.body.classList.add("ready");
}
main();
