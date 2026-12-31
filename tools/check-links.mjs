#!/usr/bin/env node
// Checks official links in data/programs/. Usage: node tools/check-links.mjs [--apply-only] [--write]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAll } from "./validate-programs.mjs";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data/programs");
const args = new Set(process.argv.slice(2));
const TODAY = new Date().toISOString().slice(0, 10);

export async function checkUrl(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; BenefitsFinderLinkCheck/1.0; +https://github.com/dcreey/benefits-finder)" } });
    let text = "";
    if ((res.headers.get("content-type") || "").includes("html")) text = (await res.text()).slice(0, 200000);
    else await res.body?.cancel();
    const title = (/<title[^>]*>([^<]*)/i.exec(text)?.[1] || "").replace(/\s+/g, " ").trim();
    const result = [404, 410].includes(res.status) || /\b404\b|not found/i.test(title) ? "broken"
      : res.status >= 400 || /just a moment|access denied|attention required/i.test(title) ? "blocked" : "ok";
    return { result, status: res.status, title, final: res.url };
  } catch (e) {
    const code = e.cause?.code || e.name;
    return { result: code === "ENOTFOUND" ? "broken" : "blocked", status: 0, title: "", final: url, error: code };
  } finally { clearTimeout(timer); }
}

async function main() {
  const docs = loadAll(DIR);
  const uses = new Map();
  for (const { doc } of docs) for (const p of doc.programs) {
    const add = (u, what) => { if (!u) return; const k = u.split("#")[0]; (uses.get(k) || uses.set(k, []).get(k)).push(`${p.id} ${what}`); };
    add(p.apply?.url, "apply");
    if (!args.has("--apply-only")) { add(p.agency?.url, "agency"); for (const s of p.sources || []) add(s.url, "source"); }
  }
  const urls = [...uses.keys()];
  const results = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < urls.length) { const u = urls[next++]; results.set(u, await checkUrl(u)); } }));
  const bad = urls.filter((u) => results.get(u).result === "broken");
  const blocked = urls.filter((u) => results.get(u).result === "blocked");
  const lines = [`Checked ${urls.length} links on ${TODAY}: ${urls.length - bad.length - blocked.length} ok, ${blocked.length} refuse automated checks, ${bad.length} broken.`];
  for (const u of bad) { lines.push(`BROKEN ${u} (${results.get(u).status || results.get(u).error}) used by ${uses.get(u).slice(0, 3).join(", ")}`); console.log(`::warning title=Broken official link::${u} (${uses.get(u)[0]})`); }
  for (const u of blocked) lines.push(`check by hand ${u} (${results.get(u).status || results.get(u).error})`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Official link check\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`);
  if (args.has("--write")) {
    for (const { file, doc } of docs) {
      for (const p of doc.programs) {
        const r = p.apply?.url && results.get(p.apply.url.split("#")[0]);
        if (r) p.apply.check = { date: TODAY, result: r.result };
      }
      fs.writeFileSync(path.join(DIR, file), JSON.stringify(doc, null, 1) + "\n");
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
