#!/usr/bin/env node
// Checks the official links in data/programs/ (apply links, agency pages and sources): one request per link, a few
// at a time. Reports links that are broken (404, 410, no such host) and those whose site refuses automated checks
// (403, 429, challenge pages), which a person should open by hand. It never fails: dead links are flagged as
// warnings (and in the GitHub job summary), so the weekly workflow doesn't block the site.
//   node tools/check-links.mjs                 check every link
//   node tools/check-links.mjs --apply-only    only the apply links
//   node tools/check-links.mjs --write         also record each apply link's result and date in apply.check
// No dependencies: Node 22+ fetch.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "data/programs");
const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const APPLY_ONLY = args.includes("--apply-only");
const TODAY = new Date().toISOString().slice(0, 10);

export async function checkUrl(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; BenefitsFinderLinkCheck/1.0; +https://github.com/dcreey/benefits-finder)" } });
    const text = (res.headers.get("content-type") || "").includes("html") ? (await res.text()).slice(0, 200000) : "";
    const title = (/<title[^>]*>([^<]*)/i.exec(text)?.[1] || "").replace(/\s+/g, " ").trim();
    let result = "ok";
    if ([404, 410].includes(res.status) || /\b404\b|not found/i.test(title)) result = "broken";
    else if (res.status >= 400 || /just a moment|access denied|attention required/i.test(title)) result = "blocked";
    return { result, status: res.status, title, final: res.url };
  } catch (e) {
    const code = e.cause?.code || e.name;
    return { result: code === "ENOTFOUND" ? "broken" : "blocked", status: 0, title: "", final: url, error: code };
  } finally { clearTimeout(timer); }
}

async function main() {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
  const docs = files.map((f) => ({ f, doc: JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) }));
  const uses = new Map();
  for (const { doc } of docs) for (const p of doc.programs) {
    const add = (u, what) => { if (!u) return; const k = u.split("#")[0]; if (!uses.has(k)) uses.set(k, []); uses.get(k).push(`${p.id} ${what}`); };
    add(p.apply?.url, "apply");
    if (!APPLY_ONLY) { add(p.agency?.url, "agency"); for (const s of p.sources || []) add(s.url, "source"); }
  }
  const urls = [...uses.keys()];
  const results = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < urls.length) { const u = urls[next++]; results.set(u, await checkUrl(u)); }
  }));
  const bad = urls.filter((u) => results.get(u).result === "broken");
  const blocked = urls.filter((u) => results.get(u).result === "blocked");
  const lines = [`Checked ${urls.length} links on ${TODAY}: ${urls.length - bad.length - blocked.length} ok, ${blocked.length} refuse automated checks, ${bad.length} broken.`];
  for (const u of bad) { lines.push(`BROKEN ${u} (${results.get(u).status || results.get(u).error}) used by ${uses.get(u).slice(0, 3).join(", ")}`); console.log(`::warning title=Broken official link::${u} (${uses.get(u)[0]})`); }
  for (const u of blocked) lines.push(`check by hand ${u} (${results.get(u).status || results.get(u).error})`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "## Official link check\n\n" + lines.map((l) => `- ${l}`).join("\n") + "\n");
  if (WRITE) {
    for (const { f, doc } of docs) {
      for (const p of doc.programs) {
        const r = p.apply?.url && results.get(p.apply.url.split("#")[0]);
        if (r) p.apply.check = { date: TODAY, result: r.result };
      }
      fs.writeFileSync(path.join(DIR, f), JSON.stringify(doc, null, 1) + "\n");
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
