// The built website (sh build.sh → dist/): the pages exist, follow the Content-Security-Policy (no inline scripts or
// styles, nothing loaded from another site), carry the AGPL source link and PolicyEngine credit, and the sitemap,
// llms.txt and robots.txt agree. Builds into a temporary folder so it doesn't touch dist/.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT } from "./load.mjs";

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "benefits-site-"));
execFileSync("node", [path.join(ROOT, "tools/build-site.mjs"), OUT], { cwd: ROOT, stdio: "pipe" });
const read = (rel) => fs.readFileSync(path.join(OUT, rel), "utf8");
function htmlFiles(dir = OUT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? htmlFiles(path.join(dir, d.name)) : d.name.endsWith(".html") ? [path.join(dir, d.name)] : []);
}

test("the main pages are built", () => {
  for (const f of ["index.html", "about/index.html", "tx/index.html", "dc/index.html", "programs/index.html", "programs/us-snap/index.html", "data/index.html", "404.html",
    "data/programs.json", "data/programs.csv", "data/schema/programs.schema.json", "data/calculator-index.json", "data/policyengine-parameters.json", "strings.js", "sitemap.xml", "llms.txt"]) {
    assert.ok(fs.existsSync(path.join(OUT, f)), f);
  }
});

test("every page follows the security policy and credits the source", () => {
  const files = htmlFiles();
  assert.ok(files.length > 700);
  for (const f of files) {
    const h = fs.readFileSync(f, "utf8");
    const at = path.relative(OUT, f);
    assert.doesNotMatch(h, /<script(?![^>]*\bsrc="\/)[^>]*>/, `${at}: inline or outside script`);
    assert.doesNotMatch(h, /\sstyle="/, `${at}: inline style`);
    assert.doesNotMatch(h, /<style/, `${at}: style element`);
    assert.doesNotMatch(h, /<(link|img|iframe)[^>]+(href|src)="(https?:)?\/\/(?!benefits\.usefulailab\.org)/, `${at}: loads from another site`);
    assert.match(h, /github\.com\/dcreey\/benefits-finder/, `${at}: no source link (AGPL)`);
    assert.match(h, /PolicyEngine/, `${at}: no PolicyEngine credit`);
  }
});

test("the sitemap lists every page once, and llms.txt and robots.txt point to it", () => {
  const urls = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(new Set(urls).size, urls.length);
  for (const u of ["https://benefits.usefulailab.org/", "https://benefits.usefulailab.org/tx/", "https://benefits.usefulailab.org/programs/", "https://benefits.usefulailab.org/programs/us-snap/", "https://benefits.usefulailab.org/data/"]) assert.ok(urls.includes(u), u);
  const pages = htmlFiles().filter((f) => !f.endsWith("404.html")).length;
  assert.equal(urls.length, pages);
  assert.match(read("llms.txt"), /sitemap\.xml/);
  assert.match(fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8"), /Sitemap: https:\/\/benefits\.usefulailab\.org\/sitemap\.xml/);
  for (const m of read("sitemap.xml").matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.match(m[1], /^\d{4}-\d{2}-\d{2}$/);
});

test("the calculator never writes answers to the address", () => {
  const app = fs.readFileSync(path.join(ROOT, "site/app.js"), "utf8");
  const setCalls = [...app.matchAll(/q\.set\("(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(setCalls)].sort(), ["example", "lang"]);
  assert.doesNotMatch(app, /sessionStorage|document\.cookie|navigator\.sendBeacon|XMLHttpRequest/);
  assert.match(app, /localStorage\.getItem\(STORE_KEY\) !== null/, "answers are saved only after the person opts in");
});

test("the calculator index has apply links for every state", () => {
  const idx = JSON.parse(read("data/calculator-index.json"));
  assert.equal(Object.keys(idx.states).length, 51);
  for (const [st, s] of Object.entries(idx.states)) for (const k of ["snap", "medicaid", "chip", "marketplace"]) assert.ok(s[k]?.url, `${st} ${k}`);
});

test("English and Spanish have the same text keys", async () => {
  const { default: S } = await import(path.join(OUT, "strings.js"));
  const missing = Object.keys(S.en).filter((k) => !(k in S.es));
  assert.deepEqual(missing, []);
});
