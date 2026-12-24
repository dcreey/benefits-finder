#!/usr/bin/env node
// Builds the website's generated parts into dist/ (build.sh copies the static files first):
//   /                      the calculator page (site/calculator.html inside the shared layout)
//   /about/                about, privacy and license
//   /xx/                   one page per state and DC: the programs there and a link into the calculator
//   /programs/             the directory of every program (filters by state, category and words in the address)
//   /programs/<id>/        one page per program
//   /data/                 downloads (JSON, CSV), the field list, the license
//   dist/data/*            programs.json (all), programs.csv, programs/<xx>.json, the schema, the calculator's data
//   dist/strings.js        the calculator's text in English and Spanish
//   sitemap.xml, llms.txt  every page; robots.txt is copied by build.sh
// Usage: node tools/build-site.mjs dist
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadAll } from "./validate-programs.mjs";
import { allStrings } from "./strings.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(process.argv[2] || path.join(ROOT, "dist"));
const SITE = "https://benefits.usefulailab.org";
const REPO = "https://github.com/dcreey/benefits-finder";
const RES = path.join(ROOT, "BenefitsKit/Sources/BenefitsKit/Resources");

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const write = (rel, text) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
function gitDate(...paths) {
  try { return execFileSync("git", ["log", "-1", "--format=%cs", "--", ...paths], { cwd: ROOT, encoding: "utf8" }).trim() || today(); } catch { return today(); }
}
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- data
const files = loadAll();
const docs = Object.fromEntries(files.map(({ doc }) => [doc.jurisdiction, doc]));
const all = files.flatMap(({ doc }) => doc.programs);
const byId = Object.fromEntries(all.map((p) => [p.id, p]));
const STATES = files.map(({ doc }) => doc.jurisdiction).filter((j) => j !== "US");
const stateNames = Object.fromEntries(STATES.map((s) => [s, docs[s].jurisdiction_name]));
const CATEGORY = {
  food: "Food", health: "Health care", cash: "Cash help", housing: "Housing", energy: "Energy bills", "child-care": "Child care",
  "tax-credit": "Tax credits", disability: "Disability", senior: "Older adults", veterans: "Veterans", education: "Education",
  "phone-internet": "Phone and internet", transportation: "Transportation", employment: "Jobs and unemployment",
};
const CONFIDENCE = {
  confirmed: "Checked on the official site",
  partial: "Official site checked; some details are ours or from PolicyEngine",
  unconfirmed: "Not yet checked on an official page: listed from PolicyEngine's model and its citations",
};

// ---------------------------------------------------------------- layout
function layout({ title, description, body, url, scripts = [], lang = "en", calculator = false }) {
  const full = title === "Benefits Finder" ? title : `${title} | Benefits Finder`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${url}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:type" content="website">
<meta name="referrer" content="no-referrer">
<link rel="stylesheet" href="/style.css">
${scripts.map((s) => `<script ${s.module ? 'type="module" ' : ""}src="${s.src}"${s.module ? "" : " defer"}></script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main" data-t="nav.skip">Skip to content</a>
<header class="site">
  <a class="brand" href="/" data-keep-lang data-t="site.title">Benefits Finder</a>
  <nav aria-label="Main">
    <a href="/" data-keep-lang data-t="nav.calculator">Check my benefits</a>
    <a href="/programs/" data-t="nav.programs">All programs</a>
    <a href="/data/" data-t="nav.data">Open data</a>
    <a href="/about/" data-t="nav.about">About</a>
    ${calculator ? '<button type="button" id="lang-switch" class="link-button" lang="es" aria-label="Ver en español">Español</button>' : ""}
  </nav>
</header>
<main id="main">
${body}
</main>
<footer class="site">
  <p><span data-t="footer.license">Free software under the GNU AGPL v3.0:</span> <a href="${REPO}" rel="noopener" data-t="footer.source">source code</a> · <a href="${REPO}/blob/main/LICENSE" rel="noopener">AGPL-3.0</a> · <a href="/data/#license" data-t="footer.data">Program data: CC BY 4.0</a></p>
  <p>Rules from <a href="https://github.com/PolicyEngine/policyengine-us" rel="noopener">PolicyEngine US</a> (AGPL-3.0), ported to JavaScript. <span data-t="footer.lab">A Useful AI Lab project. No ads, no tracking.</span> <a href="https://usefulailab.org" rel="noopener">usefulailab.org</a></p>
</footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- program helpers
/** For a state record with no confirmed application page: the federal program's official page for finding the
 *  state's office (never a guessed state link). */
// Only federal pages that really list each state's office or program qualify.
const FINDERS = new Set(["us-tanf", "us-liheap", "us-ccdf", "us-head-start", "us-snap", "us-housing-choice-vouchers", "us-public-housing", "us-unemployment-insurance", "us-summer-ebt"]);
function finder(p) { const f = p.federal_program && FINDERS.has(p.federal_program) && byId[p.federal_program]; return !p.apply?.url && f?.apply?.url ? f.apply : null; }
const isLocal = (p) => !!p.locality;
function programLink(p) { return `/programs/${p.id}/`; }
function confidenceBadge(p) { return `<span class="badge conf-${p.confidence}" title="${esc(CONFIDENCE[p.confidence])}">${p.confidence === "confirmed" ? "Checked" : p.confidence === "partial" ? "Partly checked" : "Unconfirmed"}</span>`; }
function programItem(p, { showJurisdiction = false } = {}) {
  const where = showJurisdiction ? `<span class="where">${esc(p.jurisdiction === "US" ? "Federal" : stateNames[p.jurisdiction])}${p.locality ? ` · ${esc(p.locality)}` : ""}</span> ` : (p.locality ? `<span class="where">${esc(p.locality)}</span> ` : "");
  const calc = p.calculator.estimates ? ' <span class="badge calc">Estimated by the calculator</span>' : "";
  const ended = p.status === "ended" ? ' <span class="badge ended">Ended</span>' : "";
  return `<li class="program" data-j="${p.jurisdiction}" data-c="${p.categories.join(" ")}" data-s="${esc([p.name.official, p.name.plain, ...(p.name.also_known_as || []), p.name.es || "", p.who].join(" ").toLowerCase())}">
<a href="${programLink(p)}"><strong>${esc(p.name.official)}</strong></a> ${where}${confidenceBadge(p)}${calc}${ended}
<span class="plain">${esc(p.name.plain)}</span></li>`;
}
function groupByCategory(list) {
  const groups = new Map(Object.keys(CATEGORY).map((c) => [c, []]));
  for (const p of list) groups.get(p.categories[0]).push(p);
  return [...groups].filter(([, l]) => l.length);
}
function money(n) { return n === Infinity ? "no limit" : `$${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`; }
function amountText(a) {
  if (!a) return "";
  const per = a.period && a.period !== "once" ? ` a ${a.period}` : "";
  const range = a.min != null && a.max != null ? (a.min === a.max ? money(a.max) : `${money(a.min)} to ${money(a.max)}`) : a.max != null ? `up to ${money(a.max)}` : `from ${money(a.min)}`;
  return `${range}${per}${a.as_of ? ` (as of ${a.as_of})` : ""}${a.note ? `. ${a.note}` : ""}`;
}
const MEASURE = { "federal-poverty-guideline": "of the federal poverty guideline", "state-median-income": "of the state median income", "area-median-income": "of the area median income" };

// ---------------------------------------------------------------- pages
const pages = []; // { url, lastmod, title }
function page(url, html, lastmod, title) { write(url === "/" ? "index.html" : `${url.replace(/^\//, "")}index.html`, html); pages.push({ url, lastmod, title }); }

function calculatorPage() {
  const body = fs.readFileSync(path.join(ROOT, "site/calculator.html"), "utf8");
  page("/", layout({
    title: "Benefits Finder", url: "/", calculator: true,
    description: "Free, private estimate of SNAP, Medicaid, CHIP, Marketplace health insurance credits, the EITC, the Child Tax Credit and state earned income credits in every state. Runs in your browser; nothing is sent.",
    body: `<h1 class="visually-hidden" data-t="site.title">Benefits Finder</h1>\n${body}`,
    scripts: [{ src: "/vendor/ai-copy.js" }, { src: "/app.js", module: true }],
  }), gitDate("site", "rules", "BenefitsKit/Sources/BenefitsKit/Resources"), "Benefits calculator");
}
function aboutPage() {
  page("/about/", layout({ title: "About", url: "/about/", description: "How Benefits Finder works, its privacy promise, PolicyEngine credit and license.", body: fs.readFileSync(path.join(ROOT, "site/about.html"), "utf8") }), gitDate("site/about.html"), "About");
}

function statePage(st) {
  const doc = docs[st];
  const name = doc.jurisdiction_name;
  const list = doc.programs.filter((p) => p.status !== "ended");
  const statewide = list.filter((p) => !isLocal(p));
  const local = list.filter(isLocal);
  const federal = docs.US.programs.filter((p) => p.status !== "ended" && !list.some((s) => s.federal_program === p.id));
  const estimated = list.filter((p) => p.calculator.estimates).map((p) => p.name.official);
  const body = `<h1>Benefits in ${esc(name)}</h1>
<p class="lead">Public benefits and tax credits for people in ${esc(name)}, with official links. The calculator estimates ${esc(estimated.join(", "))} and the federal tax credits for a household in ${esc(name)}, privately in your browser.</p>
<p><a class="button" href="/?st=${st}">Check my benefits in ${esc(name)}</a></p>
<p class="notice">Estimates, not decisions: only the agency can say whether you qualify. Applying is free. Programs marked "Unconfirmed" are listed from PolicyEngine's model and haven't been checked on the agency's own page yet.</p>
${(doc.not_offered || []).map((n) => `<p class="notice">${esc(n.note)} Source: ${n.sources.map((x) => `<a href="${esc(x.url)}" rel="noopener">${esc(x.title)}</a>`).join(", ")}.</p>`).join("\n")}
${groupByCategory(statewide).map(([c, l]) => `<h2>${esc(CATEGORY[c])}</h2>\n<ul class="programs">\n${l.map((p) => programItem(p)).join("\n")}\n</ul>`).join("\n")}
${local.length ? `<h2>City and county programs</h2>\n<ul class="programs">\n${local.map((p) => programItem(p)).join("\n")}\n</ul>` : ""}
<h2>Federal programs</h2>
<p>These are the same everywhere; ${esc(name)} runs some of them. <a href="/programs/?state=US">All federal programs</a>.</p>
<ul class="programs">\n${federal.map((p) => programItem(p)).join("\n")}\n</ul>
<p><a href="/programs/?state=${st}">Search ${esc(name)}'s programs</a> · <a href="/data/programs/${st.toLowerCase()}.json">${esc(name)} data (JSON)</a></p>`;
  page(`/${st.toLowerCase()}/`, layout({ title: `Benefits in ${name}`, url: `/${st.toLowerCase()}/`, description: `SNAP, Medicaid, CHIP, health insurance credits, tax credits and other public benefits in ${name}: who they're for, official links, and a private calculator.`, body }),
    maxDate(list), `Benefits in ${name}`);
}
const maxDate = (list) => list.reduce((m, p) => (p.last_checked > m ? p.last_checked : m), "2000-01-01");

function directoryPage() {
  const ordered = [...docs.US.programs, ...STATES.flatMap((s) => docs[s].programs)];
  const body = `<h1>All benefit programs</h1>
<p class="lead">${all.length} federal, state and local programs in an open database. Each has who it's for, official links, and whether the calculator estimates it. Filters stay in the address, so you can share a filtered list.</p>
<form class="filters" id="filters" role="search" action="/programs/" method="get">
  <div class="field"><label for="q">Search</label><input id="q" name="q" type="search" autocomplete="off" placeholder="e.g. food, rent, WIC"></div>
  <div class="field"><label for="state">Where</label><select id="state" name="state"><option value="">Everywhere</option><option value="US">Federal</option>${STATES.map((s) => `<option value="${s}">${esc(stateNames[s])}</option>`).join("")}</select></div>
  <div class="field"><label for="category">Category</label><select id="category" name="category"><option value="">All</option>${Object.entries(CATEGORY).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
  <div class="field check"><label for="checked"><input id="checked" name="checked" type="checkbox" value="1"> Only programs checked on an official site</label></div>
  <noscript><button type="submit">Filter</button></noscript>
</form>
<p id="count" role="status" aria-live="polite">${all.length} programs</p>
<ul class="programs" id="list">
${ordered.map((p) => programItem(p, { showJurisdiction: true })).join("\n")}
</ul>
<p>Download everything: <a href="/data/">JSON and CSV</a> (CC BY 4.0).</p>`;
  page("/programs/", layout({ title: "All benefit programs", url: "/programs/", description: `A searchable, open directory of ${all.length} federal and state benefit programs, with official links.`, body, scripts: [{ src: "/directory.js", module: true }] }), maxDate(all), "All benefit programs");
}

function programPage(p) {
  const where = p.jurisdiction === "US" ? "Federal" : stateNames[p.jurisdiction];
  const fed = p.federal_program && byId[p.federal_program];
  const el = p.eligibility || {};
  const rows = [];
  if (el.income_limit) {
    const il = el.income_limit;
    rows.push(["Income limit", `${il.percent != null ? `${il.percent}% ${MEASURE[il.measure] || il.measure}` : ""}${il.basis ? ` (${il.basis} income)` : ""}${il.note ? `. ${il.note}` : ""}`]);
  }
  if (el.age) rows.push(["Age", el.age]);
  if (el.household) rows.push(["Household", el.household]);
  if (el.assets) rows.push(["Savings and assets", el.assets]);
  const calc = p.calculator;
  const verified = p.sources.filter((s) => !s.via);
  const peSources = p.sources.filter((s) => s.via === "policyengine");
  const body = `<p class="crumbs"><a href="/programs/">All programs</a> › <a href="${p.jurisdiction === "US" ? "/programs/?state=US" : `/${p.jurisdiction.toLowerCase()}/`}">${esc(where)}</a></p>
<h1>${esc(p.name.official)}</h1>
<p class="lead">${esc(p.name.plain)}${p.name.also_known_as?.length ? ` · Also called ${esc(p.name.also_known_as.join(", "))}` : ""}</p>
<p>${confidenceBadge(p)} ${esc(CONFIDENCE[p.confidence])}.${p.status === "ended" ? ' <span class="badge ended">This program has ended.</span>' : ""}</p>
${p.confidence === "unconfirmed" ? '<p class="notice">This entry comes from PolicyEngine\'s model of the program and the official documents it cites. We haven\'t checked it on the agency\'s own site yet, so treat the details as unconfirmed and ask the agency.</p>' : ""}
<dl class="facts">
<dt>Where</dt><dd>${esc(where)}${p.locality ? `, ${esc(p.locality)}` : ""}</dd>
${p.agency ? `<dt>Agency</dt><dd>${p.agency.url ? `<a href="${esc(p.agency.url)}" rel="noopener">${esc(p.agency.name)}</a>` : esc(p.agency.name)}</dd>` : ""}
<dt>Category</dt><dd>${p.categories.map((c) => `<a href="/programs/?category=${c}">${esc(CATEGORY[c])}</a>`).join(", ")}</dd>
<dt>Who it's for</dt><dd>${esc(p.who)}</dd>
${el.summary ? `<dt>Rules in short</dt><dd>${esc(el.summary)}</dd>` : ""}
${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("\n")}
${p.benefit ? `<dt>Benefit</dt><dd>${esc(p.benefit.summary || "")}${p.benefit.amount ? ` <span class="amount">${esc(amountText(p.benefit.amount))}</span>` : ""}</dd>` : ""}
${fed ? `<dt>Federal program</dt><dd><a href="${programLink(fed)}">${esc(fed.name.official)}</a></dd>` : ""}
</dl>
<h2>How to apply</h2>
${!p.apply && finder(p) ? `<p>We haven't confirmed ${esc(where)}'s own application page yet. <a class="button" href="${esc(finder(p).url)}" rel="noopener">Find your state's office: ${esc(finder(p).site || "official site")}</a></p>${finder(p).notes ? `<p class="help">${esc(finder(p).notes)}</p>` : ""}` : ""}
${p.apply ? `<p>${p.apply.url ? `<a class="button" href="${esc(p.apply.url)}" rel="noopener">${esc(p.apply.site || "Official site")}</a>` : ""}${p.apply.phone ? ` Phone: <a href="tel:${esc(p.apply.phone.replace(/[^0-9+]/g, ""))}">${esc(p.apply.phone)}</a>` : ""}</p>${p.apply.notes ? `<p>${esc(p.apply.notes)}</p>` : ""}${p.apply.check && p.apply.check.result !== "ok" ? '<p class="help">This site refuses automated link checks; if the link doesn\'t open, search for the agency\'s name.</p>' : ""}` : finder(p) ? "" : `<p>Ask the agency${p.agency ? ` (${esc(p.agency.name)})` : ""}. We haven't confirmed an application page yet.</p>`}
<p class="help">Applying for public benefits is free. Official government sites end in .gov or a state's own domain.</p>
<h2>Does the calculator estimate it?</h2>
<p>${calc.estimates ? `Yes. <a href="/${p.jurisdiction === "US" ? "" : `?st=${p.jurisdiction}`}">Check your household</a>; the estimate shows each step.` : "No. Ask the agency or use its own screener."}${calc.policyengine ? ` PolicyEngine models it as <code>${esc(calc.policyengine.variable)}</code>${calc.policyengine.status ? ` (${esc(calc.policyengine.status)})` : ""}.` : ""}</p>
<h2>Sources</h2>
${verified.length ? `<ul>${verified.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a> <span class="help">(${esc(s.type)})</span></li>`).join("")}</ul>` : "<p>No source checked by us yet.</p>"}
${peSources.length ? `<details><summary>Documents PolicyEngine cites for its model (${peSources.length})</summary><ul>${peSources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a></li>`).join("")}</ul></details>` : ""}
${p.notes ? `<p class="help">${esc(p.notes)}</p>` : ""}
<p class="help">Last checked ${esc(p.last_checked)}. Something wrong or out of date? <a href="${REPO}/issues" rel="noopener">Tell us on GitHub</a> or see <a href="${REPO}/blob/main/CONTRIBUTING.md" rel="noopener">how to fix it</a>. Data: <a href="/data/programs/${p.jurisdiction.toLowerCase()}.json">${esc(p.jurisdiction)} JSON</a>, CC BY 4.0.</p>`;
  page(programLink(p), layout({ title: `${p.name.official} (${where})`, url: programLink(p), description: `${p.name.plain}. ${p.who}`.slice(0, 300), body }), p.last_checked, `${p.name.official} (${where})`);
}

// The field list for /data/, in the order of the schema.
const FIELDS = [
  ["id", "Stable id: jurisdiction code, a dash, a short name (us-snap, tx-tanf). Never reused."],
  ["jurisdiction", "US for federal programs, or the state's two-letter code (DC included)."],
  ["locality", "City or county, for local programs."],
  ["status", "active (default) or ended."],
  ["federal_program", "For a state's version of a federal program, the federal record's id."],
  ["name.official / plain / also_known_as / es", "The official name, a plain-language description, other names, and Spanish."],
  ["agency.name / url", "Who runs it."],
  ["categories", Object.keys(CATEGORY).join(", ") + "; the first is the main one."],
  ["who", "Who it's for, in plain words."],
  ["eligibility.summary", "Key rules in plain words."],
  ["eligibility.income_limit", "Structured income limit: measure (federal-poverty-guideline, state-median-income, area-median-income, dollars), percent, basis (gross, net, magi, agi), note."],
  ["eligibility.age / household / assets", "Other rules, in words."],
  ["benefit.summary / amount", "What it pays: min, max, period (month, year, once), as_of date and a note."],
  ["apply.url / site / phone / notes", "How to apply, official sites only. apply.check holds the last automated link check (ok, blocked: the site refuses automated checks, broken)."],
  ["calculator.estimates / result", "Whether this site's calculator estimates it, and its result key (snap, medicaid, chip, acaPTC, basicHealthProgram, eitc, ctc, cdcc)."],
  ["calculator.policyengine", "PolicyEngine's program id, variable and status for it, where PolicyEngine models it."],
  ["sources", "Official sources (title, url, type). via: policyengine marks a document PolicyEngine cites, not yet checked by us."],
  ["last_checked", "When the record was last checked."],
  ["confidence", "confirmed: checked on the official site; partial: the program and its official page were checked, some details are ours or from PolicyEngine; unconfirmed: from PolicyEngine's model and citations only, not shown as fact."],
  ["notes", "Anything else, such as what still needs checking."],
];
function dataPage(counts) {
  const body = `<h1>Open data: US benefit programs</h1>
<p class="lead">Every program in this site's directory as open data: ${all.length} records in ${files.length} files, one per jurisdiction (federal, each state and DC). Free to use, share and build on under <a href="#license">CC BY 4.0</a>.</p>
<h2>Downloads</h2>
<ul>
<li><a href="/data/programs.json" download>programs.json</a>: all records in one file (an array of the per-jurisdiction files).</li>
<li><a href="/data/programs.csv" download>programs.csv</a>: one row per program, the main fields flattened (lists joined with "; ").</li>
<li><a href="/data/schema/programs.schema.json">programs.schema.json</a>: the JSON Schema (2020-12) every file follows.</li>
<li>Per jurisdiction: ${files.map(({ doc }) => `<a href="/data/programs/${doc.jurisdiction.toLowerCase()}.json">${doc.jurisdiction}</a>`).join(" ")}</li>
<li><a href="/data/policyengine-coverage.json">policyengine-coverage.json</a>: every program and state credit PolicyEngine US models at the pinned version, with its official references.</li>
<li>The calculator's own rules data: <a href="/data/policyengine-parameters.json">policyengine-parameters.json</a> (PolicyEngine's parameters for the periods used) and <a href="/data/aca-geography.json">aca-geography.json</a> (Marketplace rating areas and benchmark premiums).</li>
</ul>
<h2>What's in it</h2>
<table class="counts"><thead><tr><th scope="col">Confidence</th><th scope="col">Programs</th></tr></thead><tbody>
${Object.entries(counts.confidence).map(([k, v]) => `<tr><td>${esc(k)}: ${esc(CONFIDENCE[k])}</td><td>${v}</td></tr>`).join("")}
<tr><td>Estimated by the calculator</td><td>${counts.calculator}</td></tr>
<tr><td>Modeled by PolicyEngine</td><td>${counts.policyengine}</td></tr>
</tbody></table>
<p>Never invented: a detail not confirmed on an official page is left out, or the record is marked unconfirmed and shown that way. The seed covers every program PolicyEngine US models (with the official documents it cites) and the main federal programs; state records start from each state's official portal.</p>
<h2>Fields</h2>
<table class="fields"><thead><tr><th scope="col">Field</th><th scope="col">Meaning</th></tr></thead><tbody>
${FIELDS.map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(v)}</td></tr>`).join("\n")}
</tbody></table>
<p>Required: id, jurisdiction, name.official, name.plain, categories, who, sources, last_checked, confidence, calculator.estimates. The schema has the exact types and patterns; <code>node tools/validate-programs.mjs</code> checks every file against it.</p>
<h2>Contributing</h2>
<p>Corrections and new programs are welcome: see <a href="${REPO}/blob/main/CONTRIBUTING.md" rel="noopener">CONTRIBUTING.md</a> for how to add and verify a program. A weekly check flags official links that stop working.</p>
<h2 id="license">License</h2>
<p>The program data is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">Creative Commons Attribution 4.0 International License (CC BY 4.0)</a>. Credit "Benefits Finder (Useful AI Lab), ${SITE}/data/". Records marked <code>via: policyengine</code> cite documents from <a href="https://github.com/PolicyEngine/policyengine-us" rel="noopener">PolicyEngine US</a>; the calculator's rules and parameters are PolicyEngine's work under the AGPL-3.0, like this site's code.</p>`;
  page("/data/", layout({ title: "Open data", url: "/data/", description: `Download ${all.length} US federal and state benefit programs as JSON or CSV, with the schema. CC BY 4.0.`, body }), maxDate(all), "Open data");
}

// ---------------------------------------------------------------- data files
function csv(list) {
  const cols = ["id", "jurisdiction", "locality", "status", "federal_program", "name_official", "name_plain", "name_es", "also_known_as", "agency", "agency_url", "categories", "who",
    "eligibility_summary", "income_limit_measure", "income_limit_percent", "income_limit_basis", "benefit_summary", "benefit_min", "benefit_max", "benefit_period", "benefit_as_of",
    "apply_url", "apply_phone", "calculator_estimates", "calculator_result", "policyengine_variable", "sources", "last_checked", "confidence"];
  const cell = (v) => { const s = v == null ? "" : Array.isArray(v) ? v.join("; ") : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = list.map((p) => [p.id, p.jurisdiction, p.locality, p.status || "active", p.federal_program, p.name.official, p.name.plain, p.name.es, p.name.also_known_as, p.agency?.name, p.agency?.url, p.categories, p.who,
    p.eligibility?.summary, p.eligibility?.income_limit?.measure, p.eligibility?.income_limit?.percent, p.eligibility?.income_limit?.basis, p.benefit?.summary, p.benefit?.amount?.min, p.benefit?.amount?.max, p.benefit?.amount?.period, p.benefit?.amount?.as_of,
    p.apply?.url, p.apply?.phone, p.calculator.estimates, p.calculator.result, p.calculator.policyengine?.variable, p.sources.map((s) => s.url), p.last_checked, p.confidence]);
  return [cols, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** What the calculator page needs from the dataset: apply links for its results and the other programs to suggest. */
function calculatorIndex() {
  const link = (p) => p && p.apply?.url ? { url: p.apply.url, site: p.apply.site || p.agency?.name || p.apply.url, check: p.apply.check?.result } : null;
  const forWhom = (p) => {
    const id = p.id;
    if (/wic|head-start|early-head/.test(id)) return "young-children";
    if (/school|meal|summer-ebt|nslp|sbp/.test(id)) return "school-children";
    if (p.categories[0] === "child-care") return "child-care";
    if (/-ui$|unemployment/.test(id)) return "unemployed";
    if (/csfp|senior|elderly/.test(id)) return "seniors";
    if (/tanf|ctc|child/.test(id) && p.categories.includes("cash")) return "children";
    if ((p.categories.includes("senior") || p.categories.includes("disability")) && !p.categories.includes("food") && !p.categories.includes("energy")) return "seniors";
    return undefined;
  };
  const other = (p) => ({ id: p.id, name: p.name.official, plain: p.name.plain, es: p.name.es, url: p.apply?.url || finder(p)?.url, finder: !p.apply?.url && !!finder(p),
    categories: p.categories, confidence: p.confidence, for: forWhom(p), status: p.status });
  const federal = {};
  for (const p of docs.US.programs) if (p.calculator.result) federal[p.calculator.result] = link(p);
  const fedOthers = docs.US.programs.filter((p) => !p.calculator.estimates && p.status !== "ended" && !p.categories.includes("veterans") && !p.categories.includes("education"));
  const states = {};
  for (const st of STATES) {
    const list = docs[st].programs;
    const s = {};
    for (const p of list) {
      if (!p.calculator.result) continue;
      const key = { acaPTC: "marketplace", basicHealthProgram: "bhp" }[p.calculator.result] || p.calculator.result;
      s[key] = { ...link(p), name: p.name.official, aka: p.name.also_known_as?.[0] };
    }
    const stateOthers = list.filter((p) => !p.calculator.estimates && !isLocal(p) && p.status !== "ended");
    const covered = new Set(stateOthers.map((p) => p.federal_program).filter(Boolean));
    s.others = stateOthers.map(other);
    if ((docs[st].not_offered || []).some((n) => n.program === "state-eitc")) s.noStateEitc = true;
    s.covered = [...covered];
    states[st] = s;
  }
  return { stateNames, federal, federalOthers: fedOthers.map(other), states };
}

// ---------------------------------------------------------------- sitemap, llms.txt
function sitemap() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${SITE}${p.url}</loc><lastmod>${p.lastmod}</lastmod></url>`).join("\n")}
</urlset>
`;
}
function llms(counts) {
  return `# Benefits Finder

> A free, private calculator of US public benefits and tax credits that runs in the browser, and an open database of ${all.length} federal, state and local benefit programs with official links. A Useful AI Lab project: https://usefulailab.org/projects/benefits-finder

The calculator ports PolicyEngine US (policyengine-us at commit 616b95b, AGPL-3.0) to JavaScript. It estimates SNAP, Medicaid, CHIP, the Basic Health Program (MN, NY, OR, DC), the ACA premium tax credit, the federal EITC, Child Tax Credit and Child and Dependent Care Credit for every state and DC, every state EITC (the 32 states and DC that have one: some limited by state income tax, which is ported as far as they need), the refundable state child tax credits in CA, CO, IL, MA, MD, ME, NE, NM, NY, OR and VT, and says plainly which 18 states have no state EITC. Results are estimates, not decisions. Household answers never leave the browser and never go in the address.

## Pages

- [Calculator](${SITE}/): the five-step questionnaire and results with each step of the working. \`?lang=es\` for Spanish, \`?example=1\` for a made-up household. Nothing else is read from the address.
- [All programs](${SITE}/programs/): the directory. Filters in the address: \`state\` (US or a two-letter code), \`category\` (${Object.keys(CATEGORY).join(", ")}), \`q\` (words), \`checked=1\` (only records checked on an official site).
- Program pages: \`${SITE}/programs/<id>/\`, for example [SNAP](${SITE}/programs/us-snap/).
- State pages: \`${SITE}/<state>/\`, for example [Texas](${SITE}/tx/), [New York](${SITE}/ny/).
- [Open data](${SITE}/data/): downloads, fields and license. [About](${SITE}/about/): privacy, method, credit.
- [Sitemap](${SITE}/sitemap.xml): every page.

## Data (CC BY 4.0)

- [All programs, JSON](${SITE}/data/programs.json) and [CSV](${SITE}/data/programs.csv); per jurisdiction at \`${SITE}/data/programs/<us|xx>.json\`.
- [Schema](${SITE}/data/schema/programs.schema.json): JSON Schema 2020-12.
- [PolicyEngine coverage](${SITE}/data/policyengine-coverage.json): every program PolicyEngine US models, with its official references.
- [Rules parameters](${SITE}/data/policyengine-parameters.json) and [Marketplace geography](${SITE}/data/aca-geography.json): what the calculator uses.

## Notes

- \`confidence\`: confirmed (checked on the official site, ${counts.confidence.confirmed || 0} records), partial (program and official page checked, some details ours or PolicyEngine's, ${counts.confidence.partial || 0}), unconfirmed (from PolicyEngine's model and citations only, ${counts.confidence.unconfirmed || 0}). Treat unconfirmed records as leads, not facts.
- Sources marked \`via: policyengine\` are documents PolicyEngine cites, not yet checked by this project.
- The calculator assumes one adult or a married couple filing jointly plus children, wages and unemployment only, citizens with Social Security numbers. It doesn't estimate senior or disability Medicaid, TANF, WIC, LIHEAP, Lifeline, school meals, state child tax credits or the other state EITCs; it lists them to check with the agency, with official links.
- Source code: ${REPO} (AGPL-3.0).
`;
}

// ---------------------------------------------------------------- run
fs.mkdirSync(OUT, { recursive: true });
calculatorPage();
aboutPage();
for (const st of STATES) statePage(st);
directoryPage();
for (const p of all) programPage(p);
const counts = {
  confidence: all.reduce((m, p) => ({ ...m, [p.confidence]: (m[p.confidence] || 0) + 1 }), {}),
  calculator: all.filter((p) => p.calculator.estimates).length,
  policyengine: all.filter((p) => p.calculator.policyengine).length,
};
dataPage(counts);
write("404.html", layout({ title: "Page not found", url: "/404", description: "Page not found.", body: '<h1>Page not found</h1><p><a href="/">Check your benefits</a> or <a href="/programs/">browse all programs</a>.</p>' }));
write("data/programs.json", JSON.stringify(files.map(({ doc }) => doc)));
write("data/programs.csv", csv(all));
for (const { file, doc } of files) write(`data/programs/${file}`, JSON.stringify(doc, null, 1) + "\n");
write("data/schema/programs.schema.json", fs.readFileSync(path.join(ROOT, "data/schema/programs.schema.json"), "utf8"));
write("data/policyengine-coverage.json", fs.readFileSync(path.join(ROOT, "data/policyengine-coverage.json"), "utf8"));
write("data/policyengine-parameters.json", fs.readFileSync(path.join(RES, "policyengine-parameters.json"), "utf8"));
write("data/aca-geography.json", fs.readFileSync(path.join(RES, "aca-geography.json"), "utf8"));
write("data/calculator-index.json", JSON.stringify(calculatorIndex()));
write("strings.js", `// Generated by tools/build-site.mjs from BenefitsKit's Localizable.strings and site/i18n/*.json. Don't edit.\nexport default ${JSON.stringify(allStrings())};\n`);
write("sitemap.xml", sitemap());
write("llms.txt", llms(counts));
console.log(`Built ${pages.length} pages (${STATES.length} states, ${all.length} programs) into ${path.relative(ROOT, OUT) || "."}`);
