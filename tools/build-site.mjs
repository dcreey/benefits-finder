#!/usr/bin/env node
// Generates dist/ pages, data downloads, sitemap.xml, and llms.txt from data/programs/ and site/.
// Usage: node tools/build-site.mjs [out-dir]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadAll } from "./validate-programs.mjs";
import { IMMIGRATION, noticeDate, noticesFor } from "../site/notices.js";
import { GROUPS, groupsOf } from "../site/sorter.js";
import { CATEGORY, CONFIDENCE_SHORT, FINDERS, entryDate, MEASURE, SITE, limitVaries, selectPrograms } from "../site/prompt-builder.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(process.argv[2] || path.join(ROOT, "dist"));
const REPO = "https://github.com/dcreey/benefits-finder";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const write = (rel, text) => {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const today = () => new Date().toISOString().slice(0, 10);
const gitDate = (...paths) => {
  try { return execFileSync("git", ["log", "-1", "--format=%cs", "--", ...paths], { cwd: ROOT, encoding: "utf8" }).trim() || today(); }
  catch { return today(); }
};

const files = loadAll();
const docs = Object.fromEntries(files.map(({ doc }) => [doc.jurisdiction, doc]));
const all = files.flatMap(({ doc }) => doc.programs);
const byId = Object.fromEntries(all.map((p) => [p.id, p]));
const STATES = files.map(({ doc }) => doc.jurisdiction).filter((j) => j !== "US");
const stateNames = Object.fromEntries(STATES.map((s) => [s, docs[s].jurisdiction_name]));
const confidence = {};
for (const p of all) confidence[p.confidence] = (confidence[p.confidence] || 0) + 1;
const CONFIDENCE = {
  confirmed: "Checked on the official site",
  partial: "Official link on record; some details come from federal rules or PolicyEngine",
  unconfirmed: "Not yet checked on an official page: listed from PolicyEngine's model and its citations",
};
const BASIS = { gross: "income before deductions", net: "income after deductions", magi: "income as counted for taxes", countable: "income the program counts" };
const PE_IS = "PolicyEngine is a free, open-source computer model of tax and benefit rules. It doesn't run or endorse this site.";
const PROMPT_IS = "A prompt is a ready-made message you paste into an AI chat.";

function layout({ title, description, body, url, scripts = [] }) {
  const full = title === "Benefits Finder" ? title : `${title} | Benefits Finder`;
  return `<!doctype html>
<html lang="en">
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
<a class="skip" href="#main">Skip to content</a>
<header class="site">
  <a class="brand" href="/">Benefits Finder</a>
  <nav aria-label="Main">
    <a href="/">Get AI prompt</a>
    <a href="/programs/">All programs</a>
    <a href="/data/">Open data</a>
    <a href="/about/">About</a>
  </nav>
</header>
<main id="main">
${body}
</main>
<footer class="site">
  <p>Free software under the GNU AGPL v3.0: <a href="${REPO}" rel="noopener">source code</a> · <a href="${REPO}/blob/main/LICENSE" rel="noopener">AGPL-3.0</a> · <a href="/data/#license">Program data: CC BY 4.0</a></p>
  <p>Many entries started from <a href="https://github.com/PolicyEngine/policyengine-us" rel="noopener">PolicyEngine US</a> (AGPL-3.0), a free, open-source computer model of tax and benefit rules. A Useful AI Lab project. No ads, no tracking. <a href="https://usefulailab.org/projects/benefits-finder" rel="noopener">usefulailab.org</a></p>
</footer>
</body>
</html>
`;
}

const programLink = (p) => `/programs/${p.id}/`;
const maxDate = (list) => list.reduce((m, p) => (p.last_checked > m ? p.last_checked : m), "2000-01-01");
const sourceLink = (s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a>`;
const money = (n) => (n === Infinity ? "no limit" : `$${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
const confidenceBadge = (p) => `<span class="badge conf-${p.confidence}" title="${esc(CONFIDENCE[p.confidence])}">${esc(CONFIDENCE_SHORT[p.confidence] || p.confidence)}</span>`;
const optionsHtml = (entries) => entries.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
const stateOptions = optionsHtml(STATES.map((s) => [s, stateNames[s]]));
const catOptions = optionsHtml(Object.entries(CATEGORY));

function programItem(p, showJurisdiction = false) {
  const where = showJurisdiction
    ? `<span class="where">${esc(p.jurisdiction === "US" ? "Federal" : stateNames[p.jurisdiction])}${p.locality ? ` · ${esc(p.locality)}` : ""}</span> `
    : p.locality ? `<span class="where">${esc(p.locality)}</span> ` : "";
  const ended = p.status === "ended" ? ' <span class="badge ended">Ended</span>' : "";
  return `<li class="program" data-j="${p.jurisdiction}" data-c="${p.categories.join(" ")}" data-g="${groupsOf(p).join(" ")}" data-s="${esc([p.name.official, p.name.plain, ...(p.name.also_known_as || []), p.name.es || "", p.who].join(" ").toLowerCase())}">
<a href="${programLink(p)}"><strong>${esc(p.name.official)}</strong></a> ${where}${confidenceBadge(p)}${ended}
<span class="plain">${esc(p.name.plain)}</span><span class="date">${esc(entryDate(p))}</span></li>`;
}
const programList = (items, { showJurisdiction = false, id = "" } = {}) =>
  `<ul class="programs"${id ? ` id="${id}"` : ""}>\n${items.map((p) => programItem(p, showJurisdiction)).join("\n")}\n</ul>`;

function groupByCategory(list) {
  const groups = new Map(Object.keys(CATEGORY).map((c) => [c, []]));
  for (const p of list) groups.get(p.categories[0]).push(p);
  return [...groups].filter(([, l]) => l.length);
}

function amountText(a) {
  if (!a) return "";
  const per = a.period && a.period !== "once" && a.period !== "one-time" ? ` a ${a.period}` : "";
  let range = "";
  if (a.min != null && a.max != null) range = a.min === a.max ? money(a.max) : `${money(a.min)} to ${money(a.max)}`;
  else if (a.max != null) range = `up to ${money(a.max)}`;
  else if (a.min != null) range = `from ${money(a.min)}`;
  const core = range ? `${range}${per}${a.as_of ? ` (as of ${a.as_of})` : ""}` : a.as_of ? `(as of ${a.as_of})` : "";
  return [core, a.note].filter(Boolean).join(". ");
}

function noticesHtml(st) {
  const list = noticesFor(st, today());
  return `<section id="notices" class="panel"${list.length ? "" : " hidden"}>
<h2>Dates that matter now</h2>
${list.map((n) => `<p class="dated" data-until="${n.until}"><strong>${esc(n.title)}.</strong> ${n.soon.map((s) => `<span class="soon" data-until="${s.until}">${esc(s.text)} </span>`).join("")}${esc(n.text)} ${sourceLink(n.source)}<span class="date">${esc(noticeDate(n))}</span></p>`).join("\n")}
</section>`;
}

const immigrationHtml = () => `<details class="panel" id="immigration"><summary>${esc(IMMIGRATION.title)}</summary>
${IMMIGRATION.points.map((p) => `<p>${esc(p.text)} ${sourceLink(p.source)}${p.also ? ` · ${sourceLink(p.also)}` : ""}</p>`).join("\n")}
<p class="date">${esc(noticeDate(IMMIGRATION))}. This is general information, not legal advice.</p>
</details>`;

const ticks = (name, options) => Object.entries(options).map(([k, v]) => `<label><input type="checkbox" name="${name}" value="${k}"> ${esc(v)}</label>`).join("\n    ");
const sorterHtml = (list) => `<form id="sorter" class="panel" autocomplete="off" hidden>
  <h2>Sort this list without AI</h2>
  <p class="help">Your answers stay on this page. They aren't saved or sent.</p>
  <fieldset><legend>Who is in your household? Tick any that fit.</legend>
    ${ticks("people", GROUPS)}
  </fieldset>
  <fieldset><legend>What do you need help with?</legend>
    ${ticks("help", Object.fromEntries(Object.entries(CATEGORY).filter(([c]) => list.some((p) => p.categories.includes(c)))))}
  </fieldset>
  <button type="reset">Clear answers</button>
</form>
<div id="sorted" hidden></div>`;

const pages = [];
function page(opts) {
  write(opts.url === "/" ? "index.html" : `${opts.url.replace(/^\//, "")}index.html`, layout(opts));
  pages.push({ url: opts.url, lastmod: opts.lastmod });
}

function homePage() {
  const body = `<h1>Find public benefits in your state with AI</h1>
<p class="lead">Pick your state to get a ready-made prompt for your own AI assistant with every federal, state, and local benefit program we track there — plus official application links — so your AI can help you sort through what your household may qualify for. ${PROMPT_IS}</p>
<p class="privacy"><strong>Private and free:</strong> this site never saves or sends anything about you. The optional questions on state pages are answered on the page only. Nothing is sent anywhere until you paste or open your chosen AI chat. Only the agency that runs a program can decide whether you qualify; applying is always free.</p>
${noticesHtml("")}
<section class="panel" aria-labelledby="picker-heading">
  <h2 id="picker-heading">1. Pick your state</h2>
  <form class="filters" id="picker" action="/" method="get">
    <div class="field"><label for="state">State (or DC)</label><select id="state" name="state"><option value="">Choose a state</option>${stateOptions}</select></div>
    <div class="field"><label for="category">Focus category (optional)</label><select id="category" name="category"><option value="">All categories</option>${catOptions}</select></div>
    <div class="field check"><label for="checked"><input id="checked" name="checked" type="checkbox" value="1"> Only include programs checked on an official site</label></div>
    <noscript><p class="help">JavaScript builds the ready-to-copy prompt in your browser. Without it, pick your state from the list below or <a href="/programs/">browse all programs</a>.</p></noscript>
  </form>
  <div id="prompt-output" aria-live="polite"><div class="empty-prompt"><p>Choose your state above to build a ready-to-paste AI prompt with all state, local, and federal benefits for your state.</p></div></div>
</section>
${immigrationHtml()}
<section class="panel" aria-labelledby="database-heading">
  <h2 id="database-heading">Open database of all US benefits</h2>
  <p>Every prompt is built from our open database of <strong>${all.length} federal, state, and local benefit programs</strong> across all 50 states and DC (${confidence.confirmed || 0} checked on official sites, ${confidence.partial || 0} partly checked, and ${confidence.unconfirmed || 0} unconfirmed leads). Every record lists who it's for, official application links or federal state-office finders, sources, and check dates — free to browse, download, or link to under <a href="/data/#license">CC BY 4.0</a>.</p>
  <div class="db-actions">
    <a class="button" href="/programs/">Browse all ${all.length} programs</a>
    <a class="button secondary" href="/data/">Open data &amp; downloads</a>
  </div>
  <p class="help">Direct links for apps, spreadsheets, or AI tools: <a href="/data/programs.json">programs.json</a> · <a href="/data/programs.csv">programs.csv</a> · <a href="/data/schema/programs.schema.json">JSON Schema</a> · <a href="/llms.txt">llms.txt</a></p>
</section>
<section aria-labelledby="states-heading">
  <h2 id="states-heading">Browse by state</h2>
  <p class="help">Each state page includes its AI prompt, all state and local programs, federal programs, and a link to its data file.</p>
  <ul class="state-grid">${STATES.map((s) => `<li><a href="/${s.toLowerCase()}/">${esc(stateNames[s])}</a></li>`).join("")}</ul>
</section>`;

  page({
    url: "/", title: "Benefits Finder",
    description: `Pick your state to get an AI prompt with all federal and state public benefits and official links, backed by an open CC BY 4.0 database of ${all.length} US benefit programs.`,
    body, lastmod: gitDate("site", "data/programs", "tools/build-site.mjs"),
    scripts: [{ src: "/vendor/ai-copy.js" }, { src: "/vendor/url-state.js" }, { src: "/app.js", module: true }],
  });
}

function statePage(st) {
  const doc = docs[st];
  const name = doc.jurisdiction_name;
  const lc = st.toLowerCase();
  const { statePrograms: statewide, localPrograms: local, federalPrograms: federal } = selectPrograms(doc, docs.US);
  const list = [...statewide, ...local];
  const body = `<p class="crumbs"><a href="/">Benefits Finder</a> › <a href="/programs/?state=${st}">${esc(name)}</a></p>
<h1>Benefits in ${esc(name)}</h1>
<p class="lead">${list.length} state and local programs plus ${federal.length} federal programs for people in ${esc(name)}, with official links. Copy the AI prompt below to sort through what your household may qualify for. ${PROMPT_IS}</p>
${noticesHtml(st)}
<div id="state-ai-prompt" data-state="${st}"><p><a class="button" href="/?state=${st}">Get AI prompt for ${esc(name)}</a></p></div>
${immigrationHtml()}
<p class="help"><a href="/?state=${st}">Filter this prompt by category</a> · <a href="/programs/?state=${st}">Search ${esc(name)}'s programs</a> · <a href="/data/programs/${lc}.json">${esc(name)} data file (for apps)</a> · <a href="/data/">All US benefits database</a></p>
<p class="notice">Only the agency that runs a program can say whether you qualify. Applying is always free. Programs marked "Unconfirmed" haven't been checked on the agency's own page yet.</p>
${(doc.not_offered || []).map((n) => `<p class="notice">${esc(n.note)} Source: ${n.sources.map(sourceLink).join(", ")}. <span class="date">${n.last_checked ? `Checked ${esc(n.last_checked)}` : "Not checked yet"}</span></p>`).join("\n")}
${sorterHtml([...list, ...federal])}
<div id="full-list">
${groupByCategory(statewide).map(([c, l]) => `<h2>${esc(CATEGORY[c])}</h2>\n${programList(l)}`).join("\n")}
${local.length ? `<h2>City and county programs</h2>\n${programList(local)}` : ""}
<h2>Federal programs</h2>
<p>Available nationwide; ${esc(name)} administers some of them. <a href="/programs/?state=US">All federal programs</a>.</p>
${programList(federal)}
</div>`;

  page({
    url: `/${lc}/`, title: `Benefits in ${name}`,
    description: `AI prompt and open list of ${list.length} state and local benefit programs plus federal programs in ${name}, with official links.`,
    body, lastmod: maxDate(list),
    scripts: [{ src: "/vendor/ai-copy.js" }, { src: "/state-prompt.js", module: true }, { src: "/sorter.js", module: true }],
  });
}

function directoryPage() {
  const ordered = [...docs.US.programs, ...STATES.flatMap((s) => docs[s].programs)];
  const body = `<h1>All benefit programs</h1>
<p class="lead">${all.length} federal, state, and local programs in an open database. Each lists who it's for, official links, and sources. Filters stay in the page address so you can share a filtered list — or <a href="/">get an AI prompt for your state</a>.</p>
<form class="filters" id="filters" role="search" action="/programs/" method="get">
  <div class="field"><label for="q">Search</label><input id="q" name="q" type="search" autocomplete="off" placeholder="e.g. food, rent, WIC"></div>
  <div class="field"><label for="state">Where</label><select id="state" name="state"><option value="">Everywhere</option><option value="US">Federal</option>${stateOptions}</select></div>
  <div class="field"><label for="category">Category</label><select id="category" name="category"><option value="">All</option>${catOptions}</select></div>
  <div class="field check"><label for="checked"><input id="checked" name="checked" type="checkbox" value="1"> Only programs checked on an official site</label></div>
  <noscript><button type="submit">Filter</button></noscript>
</form>
<p id="count" role="status" aria-live="polite">${all.length} programs</p>
${programList(ordered, { showJurisdiction: true, id: "list" })}
<p>Download everything: <a href="/data/">spreadsheet (CSV) and data files for apps (JSON)</a> (CC BY 4.0).</p>`;

  page({
    url: "/programs/", title: "All benefit programs",
    description: `A searchable, open directory of ${all.length} federal, state, and local US benefit programs, with official links.`,
    body, lastmod: maxDate(all),
    scripts: [{ src: "/vendor/url-state.js" }, { src: "/directory.js", module: true }],
  });
}

function eligibilityRows(p, fed) {
  const el = p.eligibility || {};
  const rows = [];
  if (el.income_limit) {
    const il = el.income_limit;
    const note = il.note ? `${il.note[0].toUpperCase()}${il.note.slice(1)}` : "";
    const noteBody = il.checked ? note.replace(/\.$/, "") : note;
    rows.push([
      "Income limit",
      `${il.percent != null ? `${il.percent}% ${MEASURE[il.measure] || il.measure}` : ""}${il.basis ? ` (${BASIS[il.basis] || il.basis})` : ""}${noteBody ? `. ${noteBody}` : ""}${il.checked ? `. Checked ${il.checked} by ${il.by}.` : ""}`,
      il.source,
    ]);
    if (p.id.endsWith("-snap") && p.jurisdiction !== "US") {
      rows.push(["60 or older, or disabled?", "A different limit may apply if someone in the household is. Ask the agency before ruling SNAP out."]);
    }
  }
  if (limitVaries(p, fed)) rows.push(["Income limit", "Varies by state, and we don't have this state's limit on record. Check the official site."]);
  if (el.age) {
    const bits = [el.age.min != null && `at least ${el.age.min}`, el.age.max != null && `up to ${el.age.max}`, el.age.note].filter(Boolean);
    if (bits.length) rows.push(["Age", bits.join("; ")]);
  }
  if (el.household) rows.push(["Household", el.household]);
  if (el.assets) {
    const bits = [el.assets.limit != null && money(el.assets.limit), el.assets.note].filter(Boolean);
    if (bits.length) rows.push(["Savings and assets", bits.join(". ")]);
  }
  return rows;
}

function applyHtml(p, where) {
  const f = !p.apply?.url && p.federal_program && FINDERS.has(p.federal_program) ? byId[p.federal_program]?.apply : null;
  const finderHtml = f?.url
    ? `<p>We haven't confirmed ${esc(where)}'s own application page yet. <a class="button" href="${esc(f.url)}" rel="noopener">Find your state's office: ${esc(f.site || "official site")}</a></p>${f.notes ? `<p class="help">${esc(f.notes)}</p>` : ""}`
    : "";
  if (!p.apply) return finderHtml || `<p>Ask the agency${p.agency ? ` (${esc(p.agency.name)})` : ""}. We haven't confirmed an application page yet.</p>`;
  const parts = [];
  const link = p.apply.url ? `<a class="button" href="${esc(p.apply.url)}" rel="noopener">${esc(p.apply.site || "Official site")}</a>` : "";
  const phone = p.apply.phone ? ` Phone: <a href="tel:${esc(p.apply.phone.replace(/[^0-9+]/g, ""))}">${esc(p.apply.phone)}</a>` : "";
  if (link || phone) parts.push(`<p>${link}${phone}</p>`);
  if (p.apply.notes) parts.push(`<p>${esc(p.apply.notes)}</p>`);
  if (p.apply.check?.result === "broken") parts.push('<p class="help">Our last automated link check could not open this page; if the link doesn\'t work, search for the agency\'s name.</p>');
  else if (p.apply.check && p.apply.check.result !== "ok") parts.push('<p class="help">This site refuses automated link checks; if the link doesn\'t open, search for the agency\'s name.</p>');
  if (finderHtml) parts.push(finderHtml);
  return parts.join("\n");
}

function programPage(p) {
  const where = p.jurisdiction === "US" ? "Federal" : stateNames[p.jurisdiction];
  const fed = p.federal_program && byId[p.federal_program];
  const el = p.eligibility || {};
  const rows = eligibilityRows(p, fed);
  const verified = p.sources.filter((s) => !s.via);
  const peSources = p.sources.filter((s) => s.via === "policyengine");
  const promptHref = p.jurisdiction === "US" ? "/" : `/?state=${p.jurisdiction}`;
  const stateHref = p.jurisdiction === "US" ? "/programs/?state=US" : `/${p.jurisdiction.toLowerCase()}/`;
  const shownDate = entryDate(p);
  const body = `<p class="crumbs"><a href="/programs/">All programs</a> › <a href="${stateHref}">${esc(where)}</a></p>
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
${rows.map(([k, v, url]) => `<dt>${esc(k)}</dt><dd>${esc(v)}${url ? ` <a href="${esc(url)}" rel="noopener">Source</a>` : ""}</dd>`).join("\n")}
${p.benefit ? `<dt>Benefit</dt><dd>${esc(p.benefit.summary || "")}${p.benefit.amount ? ` <span class="amount">${esc(amountText(p.benefit.amount))}</span>` : ""}</dd>` : ""}
${fed ? `<dt>Federal program</dt><dd><a href="${programLink(fed)}">${esc(fed.name.official)}</a></dd>` : ""}
</dl>
<h2>How to apply</h2>
${applyHtml(p, where)}
<p class="help">Applying for public benefits is free. Official government sites end in .gov or a state's own domain.</p>
<h2>Sort through benefits with AI</h2>
<p><a href="${promptHref}">${p.jurisdiction === "US" ? "Pick your state to get an AI prompt with all programs" : `Get an AI prompt with all ${esc(where)} and federal benefits`}</a> · <a href="${stateHref}">See all ${esc(where)} programs</a></p>
<h2>Sources</h2>
${verified.length ? `<ul>${verified.map((s) => `<li>${sourceLink(s)} <span class="help">(${esc(s.type)})</span></li>`).join("")}</ul>` : "<p>No source checked by us yet.</p>"}
${peSources.length ? `<details><summary>Documents PolicyEngine cites for its model (${peSources.length})</summary><ul>${peSources.map((s) => `<li>${sourceLink(s)}</li>`).join("")}</ul></details>` : ""}
${p.notes ? `<p class="help">${esc(p.notes)}</p>` : ""}
${/PolicyEngine/.test(JSON.stringify([rows, p])) ? `<p class="help">${PE_IS}</p>` : ""}
<p class="help">${esc(shownDate)}.${/^Link/.test(shownDate) ? " That means the official link opened; some details come from federal rules or PolicyEngine." : ""} Something wrong or out of date? <a href="${REPO}/issues" rel="noopener">Tell us on GitHub</a> or see <a href="${REPO}/blob/main/CONTRIBUTING.md" rel="noopener">how to fix it</a>. Data: <a href="/data/programs/${p.jurisdiction.toLowerCase()}.json">${esc(p.jurisdiction)} JSON</a>, CC BY 4.0.</p>`;

  page({ url: programLink(p), title: `${p.name.official} (${where})`, description: `${p.name.plain}. ${p.who}`.slice(0, 300), body, lastmod: p.last_checked });
}

const FIELDS = [
  ["id", "Stable id: jurisdiction code, a dash, a short name (us-snap, tx-tanf). Never reused."],
  ["jurisdiction", "US for federal programs, or the state's two-letter code (DC included)."],
  ["locality", "City or county, for local programs."],
  ["status", "active (default) or ended."],
  ["federal_program", "The related federal record's id, for a state's version of a federal program or a state add-on to one."],
  ["name.official / plain / also_known_as / es", "The official name, a plain-language description, other names, and Spanish."],
  ["agency.name / url", "Who runs it."],
  ["categories", `${Object.keys(CATEGORY).join(", ")}; the first is the main one.`],
  ["who", "Who it's for, in plain words."],
  ["eligibility.summary", "Key rules in plain words."],
  ["eligibility.income_limit", "Structured income limit: measure (federal-poverty-guideline, state-median-income, area-median-income), percent, basis (gross, net, magi, countable), note."],
  ["eligibility.age / household / assets", "Other rules, in words or structured limits."],
  ["benefit.summary / amount", "What it pays: min, max, period (month, year, one-time), as_of date, and a note."],
  ["apply.url / site / phone / notes", "How to apply, official sites only. apply.check holds the last automated link check (ok, blocked, broken)."],
  ["calculator", "Legacy metadata from the earlier calculator, plus PolicyEngine's program id and variable reference where applicable."],
  ["sources", "Official sources (title, url, type). via: policyengine marks a document PolicyEngine cites, not yet checked by us."],
  ["last_checked", "When we last worked on the record. For confirmed records, the day its facts were read on the official site."],
  ["apply.check", "When the official link was last opened, and whether it loaded (ok), refused automated checks (blocked) or failed (broken)."],
  ["date_shown (CSV only)", "The date shown on this site: \"Checked\" (facts read that day), \"Link checked\" (only the link opened) or \"Not checked yet\"."],
  ["confidence", "confirmed: checked on the official site, with every source opened by us; partial: program and official page checked, some details from federal rules or PolicyEngine; unconfirmed: lead from PolicyEngine's model and citations only."],
  ["notes", "Anything else, such as what still needs checking."],
];

function dataPage() {
  const body = `<h1>Open data: US benefit programs</h1>
<p class="lead">Every program in Benefits Finder as open data: ${all.length} records in ${files.length} files, one per jurisdiction (federal, each state, and DC). Free to use, share, link to, and feed into AI tools under <a href="#license">CC BY 4.0</a>.</p>
<h2>Downloads and stable links</h2>
<ul>
<li><a href="/data/programs.json" download>programs.json</a>: all records in one file (an array of the per-jurisdiction files).</li>
<li><a href="/data/programs.csv" download>programs.csv</a>: one row per program, the main fields flattened (lists joined with "; ").</li>
<li><a href="/data/schema/programs.schema.json">programs.schema.json</a>: the JSON Schema (2020-12) every file follows.</li>
<li>Per jurisdiction: ${files.map(({ doc }) => `<a href="/data/programs/${doc.jurisdiction.toLowerCase()}.json">${doc.jurisdiction}</a>`).join(" ")}</li>
<li><a href="/llms.txt">llms.txt</a>: plain-text overview of pages and data files for AI assistants.</li>
</ul>
<p class="help">All files under <code>/data/</code> are served with <code>Access-Control-Allow-Origin: *</code> so tools and scripts can read them directly.</p>
<h2>What's in it</h2>
<div class="table-wrap"><table class="counts"><thead><tr><th scope="col">Confidence</th><th scope="col">Programs</th></tr></thead><tbody>
${Object.entries(confidence).map(([k, v]) => `<tr><td>${esc(k)}: ${esc(CONFIDENCE[k])}</td><td>${v}</td></tr>`).join("")}
<tr><td>Total records</td><td>${all.length}</td></tr>
</tbody></table></div>
<p>Never invented: a detail not confirmed on an official page is left out, or the record is marked unconfirmed and shown that way. State records start from each state's official portal, supplemented with leads and official citations seeded from PolicyEngine US.</p>
<h2>Fields</h2>
<div class="table-wrap"><table class="fields"><thead><tr><th scope="col">Field</th><th scope="col">Meaning</th></tr></thead><tbody>
${FIELDS.map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(v)}</td></tr>`).join("\n")}
</tbody></table></div>
<p>Required: id, jurisdiction, name.official, name.plain, categories, who, sources, last_checked, confidence, calculator.estimates. The schema has the exact types and patterns; <code>node tools/validate-programs.mjs</code> checks every file against it.</p>
<h2>Contributing</h2>
<p>Corrections and new programs are welcome: see <a href="${REPO}/blob/main/CONTRIBUTING.md" rel="noopener">CONTRIBUTING.md</a> for how to add and verify a program. A weekly check flags official links that stop working.</p>
<h2 id="license">License</h2>
<p>The program data is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">Creative Commons Attribution 4.0 International License (CC BY 4.0)</a>. Credit "Benefits Finder (Useful AI Lab), ${SITE}/data/". Records marked <code>via: policyengine</code> cite documents from <a href="https://github.com/PolicyEngine/policyengine-us" rel="noopener">PolicyEngine US</a> (AGPL-3.0). The site's source code is licensed under AGPL-3.0.</p>`;

  page({ url: "/data/", title: "Open data", description: `Download or link to ${all.length} US federal, state, and local benefit programs as JSON or CSV, with JSON Schema. CC BY 4.0.`, body, lastmod: maxDate(all) });
}

const getPath = (o, key) => key.split(".").reduce((v, k) => v?.[k], o);
const CSV_COLS = [
  ["id", "id"], ["jurisdiction", "jurisdiction"], ["locality", "locality"], ["status", (p) => p.status || "active"],
  ["federal_program", "federal_program"], ["name_official", "name.official"], ["name_plain", "name.plain"],
  ["name_es", "name.es"], ["also_known_as", "name.also_known_as"], ["agency", "agency.name"], ["agency_url", "agency.url"],
  ["categories", "categories"], ["who", "who"], ["eligibility_summary", "eligibility.summary"],
  ...["measure", "percent", "basis", "note", "source", "checked"].map((k) => [`income_limit_${k}`, `eligibility.income_limit.${k}`]),
  ["benefit_summary", "benefit.summary"],
  ...["min", "max", "period", "as_of"].map((k) => [`benefit_${k}`, `benefit.amount.${k}`]),
  ["apply_url", "apply.url"], ["apply_phone", "apply.phone"], ["policyengine_variable", "calculator.policyengine.variable"],
  ["sources", (p) => p.sources.map((s) => s.url)], ["last_checked", "last_checked"], ["confidence", "confidence"], ["date_shown", entryDate],
];

function csv(list) {
  const cell = (v) => {
    const s = v == null ? "" : Array.isArray(v) ? v.join("; ") : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = CSV_COLS.map(([name]) => name);
  const rows = list.map((p) => CSV_COLS.map(([, get]) => (typeof get === "function" ? get(p) : getPath(p, get))));
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

const llmsTxt = () => `# Benefits Finder

> Pick your state to get a ready-made prompt for your own AI assistant with all federal, state, and local public benefit programs we track there, backed by an open CC BY 4.0 database of ${all.length} US benefit programs with official links. A Useful AI Lab project: https://usefulailab.org/projects/benefits-finder

Benefits Finder is a free, static, privacy-first website with no server, no accounts, no cookies, and no tracking. It does not run an AI model itself and never saves or sends household information (two optional questions on state pages sort the list in the browser): you pick a state to copy a structured prompt (or open Claude, ChatGPT, Grok, or Perplexity) containing the state's programs and official links so your own AI can ask plain-language questions and help you sort through what to apply for.

## Pages

- [Home & AI prompt builder](${SITE}/): pick a state (optional \`state\`, \`category\`, \`checked=1\` filters in the address) to copy an AI prompt with every active program for that state, plus links to the open database.
- [All programs](${SITE}/programs/): searchable directory of all ${all.length} records. Filters in the address: \`state\` (US or a two-letter code), \`category\` (${Object.keys(CATEGORY).join(", ")}), \`q\` (words), \`checked=1\` (only records checked on an official site).
- Program pages: \`${SITE}/programs/<id>/\`, for example [SNAP](${SITE}/programs/us-snap/) and [Texas TANF](${SITE}/programs/tx-tanf/).
- State pages: \`${SITE}/<state>/\`, for example [Texas](${SITE}/tx/), [California](${SITE}/ca/), [New York](${SITE}/ny/). Each includes the state's AI prompt and full program list.
- [Open data](${SITE}/data/): downloads, fields, and CC BY 4.0 license.
- [About](${SITE}/about/): privacy, sources, PolicyEngine credit, and license.
- [Sitemap](${SITE}/sitemap.xml): every public page.

## Data (CC BY 4.0)

- [All programs, JSON](${SITE}/data/programs.json) and [CSV](${SITE}/data/programs.csv); per jurisdiction at \`${SITE}/data/programs/<us|xx>.json\`.
- [Schema](${SITE}/data/schema/programs.schema.json): JSON Schema 2020-12.

## Principles and notes

- Free, open source, no server, no tracking, no personal data in URLs or logs.
- \`confidence\`: confirmed (checked on the official site, ${confidence.confirmed || 0} records), partial (program and official page checked, some details from federal rules or PolicyEngine, ${confidence.partial || 0}), unconfirmed (leads from PolicyEngine's model and official citations not yet checked by us, ${confidence.unconfirmed || 0}). Treat unconfirmed records as leads to verify, not confirmed facts.
- Sources marked \`via: policyengine\` are official government documents cited by PolicyEngine US (AGPL-3.0) not yet opened by this project.
- Only the agency that runs a program can decide eligibility; applying is always free.
- Source code: ${REPO} (AGPL-3.0). Project page: https://usefulailab.org/projects/benefits-finder
`;

fs.mkdirSync(OUT, { recursive: true });
homePage();
page({
  url: "/about/", title: "About",
  description: "How Benefits Finder works, its privacy promise, open database, PolicyEngine credit, and license.",
  body: fs.readFileSync(path.join(ROOT, "site/about.html"), "utf8"), lastmod: gitDate("site/about.html"),
});
for (const st of STATES) statePage(st);
directoryPage();
for (const p of all) programPage(p);
dataPage();
write("404.html", layout({
  title: "Page not found", url: "/404", description: "Page not found.",
  body: '<h1>Page not found</h1><p><a href="/">Get an AI prompt for your state</a> or <a href="/programs/">browse all benefit programs</a>.</p>',
}));
write("data/programs.json", JSON.stringify(files.map(({ doc }) => doc)));
write("data/programs.csv", csv(all));
for (const { file, doc } of files) write(`data/programs/${file}`, JSON.stringify(doc, null, 1) + "\n");
write("data/schema/programs.schema.json", fs.readFileSync(path.join(ROOT, "data/schema/programs.schema.json"), "utf8"));
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${SITE}${p.url}</loc><lastmod>${p.lastmod}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("llms.txt", llmsTxt());
console.log(`Built ${pages.length} pages (${STATES.length} states, ${all.length} programs) into ${path.relative(ROOT, OUT) || "."}`);
