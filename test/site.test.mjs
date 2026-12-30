// The built website (sh build.sh -> dist/): the pages exist, follow the Content-Security-Policy (no inline scripts or
// styles, nothing loaded from another site), carry the AGPL source link and PolicyEngine credit, keep personal info
// out of URLs and browser storage, and keep sitemap.xml, llms.txt and robots.txt consistent.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "benefits-site-"));
execFileSync("node", [path.join(ROOT, "tools/build-site.mjs"), OUT], { cwd: ROOT, stdio: "pipe" });
const read = (rel) => fs.readFileSync(path.join(OUT, rel), "utf8");
function htmlFiles(dir = OUT) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((d) => (d.isDirectory() ? htmlFiles(path.join(dir, d.name)) : d.name.endsWith(".html") ? [path.join(dir, d.name)] : []));
}

test("the main pages and open data files are built", () => {
  for (const f of [
    "index.html",
    "about/index.html",
    "tx/index.html",
    "ca/index.html",
    "dc/index.html",
    "programs/index.html",
    "programs/us-snap/index.html",
    "data/index.html",
    "404.html",
    "data/programs.json",
    "data/programs.csv",
    "data/programs/us.json",
    "data/programs/tx.json",
    "data/schema/programs.schema.json",
    "sitemap.xml",
    "llms.txt",
  ]) {
    assert.ok(fs.existsSync(path.join(OUT, f)), f);
  }
});

test("every page follows the security policy, viewport rule, and credits the source", () => {
  const files = htmlFiles();
  assert.ok(files.length > 700);
  for (const f of files) {
    const h = fs.readFileSync(f, "utf8");
    const at = path.relative(OUT, f);
    assert.match(h, /<meta name="viewport" content="width=device-width, initial-scale=1">/, `${at}: missing viewport meta`);
    assert.doesNotMatch(h, /<script(?![^>]*\bsrc="\/)[^>]*>/, `${at}: inline or outside script`);
    assert.doesNotMatch(h, /\sstyle="/, `${at}: inline style`);
    assert.doesNotMatch(h, /<style/, `${at}: style element`);
    assert.doesNotMatch(h, /<(link|img|iframe)[^>]+(href|src)="(https?:)?\/\/(?!benefits\.usefulailab\.org)/, `${at}: loads from another site`);
    assert.match(h, /github\.com\/dcreey\/benefits-finder/, `${at}: no source link (AGPL)`);
    assert.match(h, /PolicyEngine/, `${at}: no PolicyEngine credit`);
  }
});

test("the home page has the state selector, AI prompt mount, and open database links", () => {
  const home = read("index.html");
  assert.match(home, /id="picker"/);
  assert.match(home, /id="state"/);
  assert.match(home, /id="prompt-output"/);
  assert.match(home, /href="\/programs\/"/);
  assert.match(home, /href="\/data\/"/);
  assert.match(home, /href="\/data\/programs\.json"/);
  assert.match(home, /href="\/data\/programs\.csv"/);
  assert.match(home, /src="\/vendor\/ai-copy\.js"/);
  assert.match(home, /src="\/vendor\/url-state\.js"/);
});

test("every state page lists EITC, Child Tax Credit, SSI and school meals, and counts what it lists", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "data/programs"))) {
    const st = f.replace(".json", "");
    if (st === "us") continue;
    const h = read(`${st}/index.html`);
    for (const id of ["us-eitc", "us-ctc", "us-ssi", "us-school-meals"]) assert.ok(h.includes(`href="/programs/${id}/"`), `/${st}/ is missing ${id}`);
    const [, own, federal] = /(\d+) state and local programs plus (\d+) federal programs/.exec(h);
    assert.equal((h.match(/<li class="program"/g) || []).length, Number(own) + Number(federal), `/${st}/ counts`);
  }
});

test("a state program page never leaves a federal limit to be assumed", () => {
  assert.match(read("programs/ca-snap/index.html"), /<dt>Income limit<\/dt><dd>Varies by state/);
  assert.match(read("programs/oh-liheap/index.html"), /<dt>Income limit<\/dt><dd>175% of the poverty line\. Up to seven people/);
});

test("the sitemap lists every page once, and llms.txt and robots.txt point to it", () => {
  const urls = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(new Set(urls).size, urls.length);
  for (const u of [
    "https://benefits.usefulailab.org/",
    "https://benefits.usefulailab.org/tx/",
    "https://benefits.usefulailab.org/programs/",
    "https://benefits.usefulailab.org/programs/us-snap/",
    "https://benefits.usefulailab.org/data/",
    "https://benefits.usefulailab.org/about/",
  ]) {
    assert.ok(urls.includes(u), u);
  }
  const pages = htmlFiles().filter((f) => !f.endsWith("404.html")).length;
  assert.equal(urls.length, pages);
  assert.match(read("llms.txt"), /sitemap\.xml/);
  assert.match(fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8"), /Sitemap: https:\/\/benefits\.usefulailab\.org\/sitemap\.xml/);
  for (const m of read("sitemap.xml").matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.match(m[1], /^\d{4}-\d{2}-\d{2}$/);
});

test("client scripts store no personal data and use no tracking or storage", () => {
  for (const rel of ["site/app.js", "site/directory.js", "site/state-prompt.js", "site/prompt-builder.js"]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie|navigator\.sendBeacon|XMLHttpRequest/, `${rel}: unexpected storage/tracking`);
  }
});

test("every entry shows its date", async () => {
  const { entryDate, buildPromptView } = await import("../site/prompt-builder.js");
  const { loadAll } = await import("../tools/validate-programs.mjs");
  await import("../site/vendor/ai-copy.js");
  const DATE = /^(Checked \d{4}-\d{2}-\d{2}|Link checked \d{4}-\d{2}-\d{2}|Not checked yet)$/;
  const files = loadAll();
  const all = files.flatMap(({ doc }) => doc.programs);

  // What each date means, including an entry with no date at all.
  const ok = { date: "2026-12-24", result: "ok" };
  assert.equal(entryDate({ confidence: "confirmed", last_checked: "2026-12-29", apply: { check: ok } }), "Checked 2026-12-29");
  assert.equal(entryDate({ confidence: "partial", last_checked: "2026-12-29", apply: { check: ok } }), "Link checked 2026-12-24");
  assert.equal(entryDate({ confidence: "partial", last_checked: "2026-12-29", apply: { check: { ...ok, result: "blocked" } } }), "Not checked yet");
  assert.equal(entryDate({ confidence: "unconfirmed", last_checked: "2026-12-29", apply: { check: ok } }), "Not checked yet");
  assert.equal(entryDate({ confidence: "confirmed" }), "Not checked yet");
  assert.equal(entryDate({}), "Not checked yet");
  const byId = Object.fromEntries(all.map((p) => [p.id, p]));

  // List rows: every state page and the searchable directory.
  const states = files.map(({ doc }) => doc.jurisdiction).filter((j) => j !== "US");
  for (const page of ["programs/index.html", ...states.map((s) => `${s.toLowerCase()}/index.html`)]) {
    const rows = read(page).match(/<li class="program".*?<\/li>/gs);
    assert.ok(rows.length > 10, page);
    for (const row of rows) {
      const id = /href="\/programs\/([^/]+)\//.exec(row)[1];
      assert.equal(/<span class="date">([^<]*)<\/span>/.exec(row)?.[1], entryDate(byId[id]), `${page}: ${id}`);
    }
  }
  // Program pages, and the notes on what a state doesn't offer.
  for (const p of all) assert.ok(read(`programs/${p.id}/index.html`).includes(`<p class="help">${entryDate(p)}.`), p.id);
  for (const { doc } of files) for (const n of doc.not_offered || []) assert.ok(read(`${doc.jurisdiction.toLowerCase()}/index.html`).includes(`Checked ${n.last_checked}`));

  // Copy for AI.
  const us = files.find(({ doc }) => doc.jurisdiction === "US").doc;
  for (const { doc } of files.filter(({ doc }) => doc !== us)) {
    const view = buildPromptView(doc, us);
    for (const b of view.blocks) for (const r of b.table?.rows || []) assert.match(r[4], DATE, `${doc.jurisdiction}: ${r[0]}`);
    assert.ok(globalThis.LabAiCopy.build(view).length < 20000);
  }
  // Downloads.
  const csv = read("data/programs.csv").trim().split("\r\n");
  assert.match(csv[0], /,date_shown$/);
  assert.equal(csv.length, all.length + 1);
  for (const line of csv.slice(1)) assert.match(line.slice(line.lastIndexOf(",") + 1), DATE);
  for (const p of JSON.parse(read("data/programs.json")).flatMap((d) => d.programs)) assert.match(p.last_checked, /^\d{4}-\d{2}-\d{2}$/);
});
