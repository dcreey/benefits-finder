#!/usr/bin/env node
// Copies the lab's shared kit (kit/ in github.com/dcreey/useful-ai-lab) into a repo, from one pinned commit. A site's
// Content-Security-Policy allows no scripts from elsewhere, so each site serves its own copy (docs/lab-rules.md, "Shared
// code"). Each file is checked against kit/SHA256SUMS at that commit, and gets a first line naming the commit and the
// sha256 of the rest of the file, so a copy that was edited by hand is caught by --check.
//
//   node tools/vendor-kit.mjs <commit sha> <folder> [--files ai-copy.js,url-state.js] [--from <clone of useful-ai-lab>]
//   node tools/vendor-kit.mjs --check <folder>     the vendored copies are unedited (run it in a site's CI)
//   node tools/vendor-kit.mjs --sums               rewrite kit/SHA256SUMS here after changing the kit (CI checks it)
//
// The files come from the clone given with --from, else from this clone if it has the commit, else from GitHub
// (raw.githubusercontent.com, at that commit). No dependencies: Node 18+, git.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const KIT = path.join(ROOT, "kit");
const SCRIPTS = ["ai-copy.js", "url-state.js"];
const HEADER = /^\/\/ Vendored from github\.com\/dcreey\/useful-ai-lab kit\/(\S+) at ([0-9a-f]{40}) \(sha256 ([0-9a-f]{64}) of the lines below\)\.[^\n]*\n/;
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const die = (msg) => { console.error(msg); process.exit(1); };

/** kit/SHA256SUMS as text: one "<sha256>  <file>" line for each file in kit/ but itself. */
export function sums(dir = KIT) {
  return fs.readdirSync(dir).filter((f) => f !== "SHA256SUMS" && fs.statSync(path.join(dir, f)).isFile()).sort()
    .map((f) => `${sha256(fs.readFileSync(path.join(dir, f), "utf8"))}  ${f}`).join("\n") + "\n";
}

/** Checks a folder's vendored copies; returns [{ file, ok, why }]. */
export function check(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    const m = HEADER.exec(text);
    if (!m) return { file: f, ok: null, why: "not vendored from the kit" };
    const ok = sha256(text.slice(m[0].length)) === m[3];
    return { file: f, ok, why: ok ? `kit/${m[1]} at ${m[2].slice(0, 7)}` : "edited since it was vendored: vendor it again, don't edit it" };
  });
}

/** The vendored text for one kit file: the header line, then the file. */
export function vendored(name, sha, body) {
  return `// Vendored from github.com/dcreey/useful-ai-lab kit/${name} at ${sha} (sha256 ${sha256(body)} of the lines below). Don't edit: change the kit there and run tools/vendor-kit.mjs.\n${body}`;
}

async function fetchKit(sha, name, from) {
  const repo = from || ROOT;
  let local = false;
  try { execFileSync("git", ["-C", repo, "cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" }); local = true; } catch { /* not here */ }
  if (local) return execFileSync("git", ["-C", repo, "show", `${sha}:kit/${name}`], { encoding: "utf8" });
  if (from) die(`${from} doesn't have commit ${sha} (git fetch there first)`);
  const r = await fetch(`https://raw.githubusercontent.com/dcreey/useful-ai-lab/${sha}/kit/${name}`);
  if (!r.ok) die(`couldn't fetch kit/${name} at ${sha}: HTTP ${r.status} (is the commit pushed?)`);
  return r.text();
}

async function main() {
  if (args[0] === "--sums") {
    fs.writeFileSync(path.join(KIT, "SHA256SUMS"), sums());
    console.log("Wrote kit/SHA256SUMS");
    return;
  }
  if (args[0] === "--check") {
    if (!args[1]) die("usage: node tools/vendor-kit.mjs --check <folder>");
    const res = check(args[1]).filter((r) => r.ok !== null);
    if (!res.length) die(`no vendored kit files in ${args[1]}`);
    for (const r of res) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.file}: ${r.why}`);
    if (res.some((r) => !r.ok)) process.exit(1);
    return;
  }
  const from = opt("--from");
  const files = (opt("--files") || SCRIPTS.join(",")).split(",").filter(Boolean);
  const [sha, dest] = args;
  if (!/^[0-9a-f]{40}$/.test(sha || "") || !dest) die("usage: node tools/vendor-kit.mjs <full 40-character commit sha> <folder> [--files a.js,b.js] [--from <clone>]");
  for (const f of files) if (!SCRIPTS.includes(f)) die(`kit/${f} isn't a kit script (${SCRIPTS.join(", ")}); copy templates by hand`);
  const want = new Map((await fetchKit(sha, "SHA256SUMS", from)).trim().split("\n").map((l) => l.split(/\s+/)).map(([h, f]) => [f, h]));
  fs.mkdirSync(dest, { recursive: true });
  for (const f of files) {
    const body = await fetchKit(sha, f, from);
    if (want.get(f) !== sha256(body)) die(`kit/${f} at ${sha} doesn't match that commit's kit/SHA256SUMS; nothing written for it`);
    fs.writeFileSync(path.join(dest, f), vendored(f, sha, body));
    console.log(`Vendored kit/${f} at ${sha.slice(0, 7)} into ${path.join(dest, f)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
