#!/usr/bin/env node
// Real-browser smoke and end-to-end workflow tests against the built dist/ static site (lab rule 26).
// Zero npm dependencies: serves dist/ locally on 127.0.0.1 with the real _headers CSP/CORS rules and 404.html,
// and drives headless Google Chrome over its DevTools pipe.
// Usage: node test/e2e.mjs [--smoke] [--dir <folder>]
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const SMOKE_ONLY = args.includes("--smoke");
const dirIdx = args.indexOf("--dir");
const DIST = path.resolve(dirIdx >= 0 && args[dirIdx + 1] ? args[dirIdx + 1] : path.join(ROOT, "dist"));

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.error(`Built site not found in ${DIST}. Run \`sh build.sh\` first.`);
  process.exit(2);
}

// Parse Cloudflare _headers so tests run under the exact production CSP and CORS rules.
function parseHeadersFile(filePath) {
  const rules = [];
  if (!fs.existsSync(filePath)) return rules;
  let current = null;
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), headers: {} };
      rules.push(current);
    } else if (current) {
      const idx = line.indexOf(":");
      if (idx > 0) current.headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return rules;
}

function matchHeaderRules(rules, urlPath) {
  const out = {};
  for (const r of rules) {
    const matches =
      r.pattern === "/*" ||
      r.pattern === urlPath ||
      (r.pattern.endsWith("/*") && urlPath.startsWith(r.pattern.slice(0, -1)));
    if (matches) Object.assign(out, r.headers);
  }
  return out;
}

const headerRules = parseHeadersFile(path.join(DIST, "_headers"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  const base = path.join(DIST, path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
  if (!base.startsWith(DIST)) return null;
  for (const f of [base, `${base}.html`, path.join(base, "index.html")]) {
    try { if (fs.statSync(f).isFile()) return f; } catch { /* next */ }
  }
  return null;
}

const server = http.createServer((req, res) => {
  const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
  const f = resolveFile(urlPath);
  const extra = matchHeaderRules(headerRules, urlPath);
  if (!f) {
    const notFound = path.join(DIST, "404.html");
    res.writeHead(404, { ...extra, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    if (fs.existsSync(notFound)) fs.createReadStream(notFound).pipe(res);
    else res.end("not found");
    return;
  }
  res.writeHead(200, {
    ...extra,
    "content-type": TYPES[path.extname(f).toLowerCase()] || "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(f).pipe(res);
});

await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

// --- Chrome over DevTools pipe (fd 3: to Chrome, fd 4: from Chrome; messages separated by \0) ---
const chromePath =
  process.env.CHROME ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "bf-e2e-"));
const flags = [
  "--headless=new",
  "--remote-debugging-pipe",
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-gpu",
  "--disable-extensions",
  "--mute-audio",
  "about:blank",
];
if (process.env.CI) flags.unshift("--no-sandbox");
const chrome = spawn(chromePath, flags, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
let chromeErr = "";
chrome.stderr.on("data", (d) => { chromeErr = (chromeErr + d).slice(-2000); });
chrome.on("error", (e) => {
  console.error(`Could not start Chrome (${chromePath}): ${e.message}. Set CHROME to its path.`);
  process.exit(2);
});

let nextId = 1;
let buf = "";
const waiting = new Map();
const listeners = new Set();
chrome.stdio[4].on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\0")) >= 0) {
    const msg = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, fail } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) fail(new Error(msg.error.message));
      else ok(msg.result);
    } else {
      for (const l of listeners) l(msg);
    }
  }
});

function send(method, params = {}, sessionId) {
  const id = nextId++;
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  return new Promise((ok, fail) => {
    const t = setTimeout(() => { waiting.delete(id); fail(new Error(`${method} timed out`)); }, 20000);
    waiting.set(id, { ok: (r) => { clearTimeout(t); ok(r); }, fail: (e) => { clearTimeout(t); fail(e); } });
  });
}

const waitEvent = (sessionId, method, ms = 15000) =>
  new Promise((ok) => {
    const l = (m) => {
      if (m.sessionId === sessionId && m.method === method) {
        listeners.delete(l);
        clearTimeout(t);
        ok(true);
      }
    };
    const t = setTimeout(() => { listeners.delete(l); ok(false); }, ms);
    listeners.add(l);
  });

async function withPage(urlPath, fn) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const errors = [];
  const onEvent = (m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || "Runtime exception");
    }
  };
  listeners.add(onEvent);
  try {
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);
    // Record any CSP violation triggered anywhere on the page.
    await send(
      "Page.addScriptToEvaluateOnNewDocument",
      {
        source: `window.__cspViolations = []; document.addEventListener("securitypolicyviolation", (e) => window.__cspViolations.push(e.violatedDirective + ": " + e.blockedURI));`,
      },
      sessionId
    );
    const loaded = waitEvent(sessionId, "Page.loadEventFired");
    const nav = await send("Page.navigate", { url: ORIGIN + urlPath }, sessionId);
    if (nav.errorText) throw new Error(nav.errorText);
    assert.ok(await loaded, `page ${urlPath} finished loading`);

    const evalJs = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const navigate = async (nextPath) => {
      const done = waitEvent(sessionId, "Page.loadEventFired");
      const res = await send("Page.navigate", { url: ORIGIN + nextPath }, sessionId);
      if (res.errorText) throw new Error(res.errorText);
      assert.ok(await done, `page ${nextPath} finished loading`);
    };

    await fn({ evalJs, navigate, sessionId });

    const csp = await evalJs("window.__cspViolations || []");
    assert.deepEqual(csp, [], `CSP violations on ${urlPath}: ${csp.join("; ")}`);
    assert.deepEqual(errors, [], `Uncaught JS errors on ${urlPath}: ${errors.join("; ")}`);
  } finally {
    listeners.delete(onEvent);
    await send("Target.closeTarget", { targetId }).catch(() => {});
  }
}

const results = [];
let passed = 0;
let failed = 0;

async function workflow(name, fn) {
  const start = Date.now();
  try {
    await fn();
    passed++;
    const ms = Date.now() - start;
    results.push({ ok: true, name, ms });
    console.log(`ok   ${name} (${ms}ms)`);
  } catch (e) {
    failed++;
    const ms = Date.now() - start;
    results.push({ ok: false, name, ms, error: e.message });
    console.error(`FAIL ${name}: ${e.message}`);
  }
}

try {
  await send("Browser.getVersion");
  await send("Browser.grantPermissions", {
    origin: ORIGIN,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });

  // =========================================================================
  // SMOKE WORKFLOWS (always run; target <= 5 min in CI)
  // =========================================================================

  await workflow(
    "Pick a state on the homepage, generate ready-made AI prompt with federal and state programs, verify Copy for AI and ?state= URL (no personal info)",
    async () => {
      await withPage("/", async ({ evalJs }) => {
        const res = await evalJs(`(async () => {
          const empty = document.querySelector("#prompt-output .empty-prompt")?.textContent || "";
          const state = document.getElementById("state");
          state.value = "TX";
          state.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for Texas AI prompt")), 8000);
            const tick = () => {
              if (document.querySelector("#prompt-output .ai-btn")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          const urlAfterSelect = location.search;
          const heading = document.querySelector("#prompt-output h2")?.textContent || "";
          const see = document.querySelector("#prompt-output .ai-see");
          see.open = true;
          const promptText = see.querySelector("pre")?.textContent || "";
          const askLinks = [...document.querySelectorAll("#prompt-output .ai-ask")].map((a) => ({
            text: a.textContent,
            href: a.href,
            target: a.target,
            rel: a.rel,
            copyFirst: a.dataset.copyFirst,
          }));

          // Click "Copy for AI" and verify status + clipboard text.
          document.querySelector("#prompt-output .ai-btn").click();
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for Copied status")), 4000);
            const tick = () => {
              const s = document.querySelector("#prompt-output .ai-status")?.textContent || "";
              if (s) { clearTimeout(stop); ok(true); } else setTimeout(tick, 30);
            };
            tick();
          });
          const copyStatus = document.querySelector("#prompt-output .ai-status").textContent;
          const clipboard = await navigator.clipboard.readText();

          // Narrow by category + checked-only and confirm URL updates without personal info.
          const cat = document.getElementById("category");
          cat.value = "food";
          cat.dispatchEvent(new Event("change", { bubbles: true }));
          const chk = document.getElementById("checked");
          chk.checked = true;
          chk.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for filtered prompt")), 8000);
            const tick = () => {
              const s = document.querySelector("#prompt-output .summary-line")?.textContent || "";
              if (s.includes("Food") && s.includes("checked official records only")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          return {
            empty,
            urlAfterSelect,
            urlAfterFilter: location.search,
            heading,
            promptLen: promptText.length,
            hasStateSection: promptText.includes("## Texas state and local programs"),
            hasFederalSection: promptText.includes("## Federal programs available in Texas"),
            hasOfficialLink: promptText.includes("https://"),
            hasOpenDataLink: promptText.includes("https://benefits.usefulailab.org/data/"),
            hasDisclaimer: promptText.includes("Only the agency that runs a program can decide"),
            askLinks,
            copyStatus,
            clipboardMatches: clipboard === promptText,
          };
        })()`);

        assert.match(res.empty, /Choose your state above/);
        assert.equal(res.urlAfterSelect, "?state=TX");
        assert.equal(res.urlAfterFilter, "?state=TX&category=food&checked=1");
        assert.equal(res.heading, "AI prompt for Texas");
        assert.ok(res.promptLen > 1000 && res.promptLen <= 20000, `unexpected prompt length ${res.promptLen}`);
        assert.equal(res.hasStateSection, true);
        assert.equal(res.hasFederalSection, true);
        assert.equal(res.hasOfficialLink, true);
        assert.equal(res.hasOpenDataLink, true);
        assert.equal(res.hasDisclaimer, true);
        assert.equal(res.askLinks.length, 4);
        for (const l of res.askLinks) {
          assert.equal(l.target, "_blank");
          assert.equal(l.rel, "noopener noreferrer");
          assert.equal(l.copyFirst, "1");
        }
        assert.equal(res.copyStatus, "Copied");
        assert.equal(res.clipboardMatches, true, "clipboard text should match the generated prompt");
      });

      // Verify personal query parameters are stripped on homepage load and never enter the prompt.
      await withPage("/?state=CA&income=45000&name=Jane+Doe&ssn=123-45-6789", async ({ evalJs }) => {
        const res = await evalJs(`(async () => {
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for CA prompt")), 8000);
            const tick = () => {
              if (document.querySelector("#prompt-output .ai-btn")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          return {
            search: location.search,
            prompt: document.querySelector("#prompt-output .ai-see pre")?.textContent || "",
          };
        })()`);
        assert.equal(res.search, "?state=CA");
        assert.doesNotMatch(res.prompt, /45000|Jane Doe|123-45-6789/);
      });
    }
  );

  await workflow(
    "Open a state page (/tx/) and a program page (/programs/us-snap/), verify program details, official source/apply link, and Copy for AI",
    async () => {
      await withPage("/tx/", async ({ evalJs, navigate }) => {
        const stateRes = await evalJs(`(async () => {
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for state-ai-prompt")), 8000);
            const tick = () => {
              if (document.querySelector("#state-ai-prompt .ai-btn")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          document.querySelector("#state-ai-prompt .ai-btn").click();
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for state Copied status")), 4000);
            const tick = () => {
              const s = document.querySelector("#state-ai-prompt .ai-status")?.textContent || "";
              if (s) { clearTimeout(stop); ok(true); } else setTimeout(tick, 30);
            };
            tick();
          });
          const pre = document.querySelector("#state-ai-prompt .ai-see pre")?.textContent || "";
          const clipboard = await navigator.clipboard.readText();
          const firstProgramHref = document.querySelector("ul.programs li.program a")?.getAttribute("href") || "";
          return {
            h1: document.querySelector("h1")?.textContent || "",
            askCount: document.querySelectorAll("#state-ai-prompt .ai-ask").length,
            copyStatus: document.querySelector("#state-ai-prompt .ai-status")?.textContent || "",
            clipboardMatches: clipboard === pre && pre.includes("Texas"),
            programCount: document.querySelectorAll("ul.programs li.program").length,
            firstProgramHref,
          };
        })()`);
        assert.equal(stateRes.h1, "Benefits in Texas");
        assert.equal(stateRes.askCount, 4);
        assert.equal(stateRes.copyStatus, "Copied");
        assert.equal(stateRes.clipboardMatches, true);
        assert.ok(stateRes.programCount >= 30, `expected >= 30 programs on /tx/, got ${stateRes.programCount}`);
        assert.match(stateRes.firstProgramHref, /^\/programs\/[a-z0-9-]+\/$/);

        // Open a program page (/programs/us-snap/) and check details, official apply link, official sources, and AI prompt link.
        await navigate("/programs/us-snap/");
        const progRes = await evalJs(`(() => {
          const dts = [...document.querySelectorAll("dl.facts dt")].map((d) => d.textContent);
          const applyBtn = document.querySelector("a.button[href^='https://']");
          const sourceLinks = [...document.querySelectorAll("main ul li a[href^='https://']")].map((a) => a.href);
          const aiLink = document.querySelector("a[href='/'], a[href^='/?state=']");
          return {
            h1: document.querySelector("h1")?.textContent || "",
            dts,
            applyHref: applyBtn?.href || "",
            sourceCount: sourceLinks.length,
            hasAiLink: Boolean(aiLink),
            footer: document.querySelector("footer.site")?.textContent || "",
          };
        })()`);
        assert.match(progRes.h1, /SNAP|Supplemental Nutrition Assistance/i);
        assert.ok(progRes.dts.includes("Where") && progRes.dts.includes("Who it's for"), `missing fact labels: ${progRes.dts}`);
        assert.match(progRes.applyHref, /^https:\/\//);
        assert.ok(progRes.sourceCount >= 1, "program page should list at least one official source link");
        assert.equal(progRes.hasAiLink, true);
        assert.match(progRes.footer, /AGPL/);
        assert.match(progRes.footer, /PolicyEngine/);
      });
    }
  );

  // =========================================================================
  // FULL END-TO-END WORKFLOWS (nightly & on-demand)
  // =========================================================================
  if (!SMOKE_ONLY) {
    await workflow("Sort a state page without AI: answers reorder and filter the list, stay out of the address and cookies, and clear", async () => {
      await withPage("/oh/", async ({ evalJs }) => {
        const res = await evalJs(`(async () => {
          const pause = () => new Promise((ok) => setTimeout(ok, 80));
          await pause();
          const form = document.querySelector("#sorter");
          const names = (ul) => [...ul.querySelectorAll("li.program a")].map((a) => a.getAttribute("href"));
          const shownAtStart = !form.hidden && document.querySelector("#sorted").hidden;
          form.querySelector("[value=older]").click();
          form.querySelector("[value=food]").click();
          const lists = [...document.querySelectorAll("#sorted ul")].map(names);
          const text = document.querySelector("#sorted").textContent;
          const fullHidden = document.querySelector("#full-list").hidden;
          const address = location.href, cookies = document.cookie;
          form.querySelector("[type=reset]").click();
          await pause();
          return { shownAtStart, lists, text, fullHidden, address, cookies, restored: !document.querySelector("#full-list").hidden && document.querySelector("#sorted").hidden };
        })()`);
        assert.equal(res.shownAtStart, true);
        assert.equal(res.fullHidden, true);
        assert.equal(res.lists[0][0], "/programs/us-csfp/");
        assert.ok(res.lists[0].includes("/programs/oh-snap/"));
        assert.ok(res.lists[1].includes("/programs/us-wic/"));
        assert.match(res.text, /not a decision\. Only the agency can say whether you qualify/);
        assert.match(res.address, /\/oh\/$/);
        assert.equal(res.cookies, "");
        assert.equal(res.restored, true);
      });
    });

    await workflow(
      "Filter /programs/ directory by state, category, search query, and checked-only; verify reload and back navigation restore exact filter state",
      async () => {
        let filteredSearch = "";
        let filteredCount = "";
        let filteredIds = [];

        await withPage("/programs/", async ({ evalJs }) => {
          const out = await evalJs(`(async () => {
            const totalBefore = document.querySelectorAll("#list > li").length;
            const state = document.getElementById("state");
            const category = document.getElementById("category");
            const q = document.getElementById("q");
            const checked = document.getElementById("checked");

            state.value = "TX";
            state.dispatchEvent(new Event("change", { bubbles: true }));
            category.value = "food";
            category.dispatchEvent(new Event("change", { bubbles: true }));
            q.value = "snap";
            q.dispatchEvent(new Event("input", { bubbles: true }));
            checked.checked = true;
            checked.dispatchEvent(new Event("change", { bubbles: true }));

            const visible = [...document.querySelectorAll("#list > li")].filter((li) => !li.hidden);
            const afterChecked = {
              search: location.search,
              countText: document.getElementById("count").textContent,
              visibleCount: visible.length,
              allMatch: visible.every(
                (li) =>
                  li.dataset.j === "TX" &&
                  li.dataset.c.split(" ").includes("food") &&
                  li.dataset.s.includes("snap") &&
                  !li.querySelector(".conf-unconfirmed")
              ),
              ids: visible.map((li) => li.querySelector("a").getAttribute("href")),
            };

            // Navigate back one step (before checked=1) and confirm popstate restores prior filter state.
            const popped = new Promise((ok) => addEventListener("popstate", () => ok(true), { once: true }));
            history.back();
            await popped;
            return {
              totalBefore,
              ...afterChecked,
              searchAfterBack: location.search,
              checkedAfterBack: checked.checked,
            };
          })()`);

          assert.ok(out.totalBefore > 600, `expected > 600 programs, got ${out.totalBefore}`);
          assert.equal(out.search, "?q=snap&state=TX&category=food&checked=1");
          assert.ok(out.visibleCount >= 1, "expected at least one TX checked food SNAP program");
          assert.equal(out.allMatch, true, "every visible program must satisfy all active filters");
          assert.equal(out.searchAfterBack, "?q=snap&state=TX&category=food");
          assert.equal(out.checkedAfterBack, false);
          filteredSearch = out.search;
          filteredCount = out.countText;
          filteredIds = out.ids;
        });

        // Fresh page load with the filtered URL must restore the exact form state and visible items.
        await withPage(`/programs/${filteredSearch}`, async ({ evalJs }) => {
          const reloaded = await evalJs(`(() => {
            const visible = [...document.querySelectorAll("#list > li")].filter((li) => !li.hidden);
            return {
              q: document.getElementById("q").value,
              state: document.getElementById("state").value,
              category: document.getElementById("category").value,
              checked: document.getElementById("checked").checked,
              countText: document.getElementById("count").textContent,
              ids: visible.map((li) => li.querySelector("a").getAttribute("href")),
            };
          })()`);
          assert.equal(reloaded.q, "snap");
          assert.equal(reloaded.state, "TX");
          assert.equal(reloaded.category, "food");
          assert.equal(reloaded.checked, true);
          assert.equal(reloaded.countText, filteredCount);
          assert.deepEqual(reloaded.ids, filteredIds);
        });

        // Personal params on /programs/ are stripped on load.
        await withPage("/programs/?state=ca&income=50000&name=Alice", async ({ evalJs }) => {
          const clean = await evalJs(`({ search: location.search, state: document.getElementById("state").value })`);
          assert.equal(clean.search, "?state=CA");
          assert.equal(clean.state, "CA");
        });
      }
    );

    await workflow("Open /data/ and verify JSON, CSV, per-state JSON, and schema downloads resolve with CORS and parse cleanly", async () => {
      await withPage("/data/", async ({ evalJs }) => {
        const page = await evalJs(`({
          h1: document.querySelector("h1")?.textContent || "",
          hasJson: Boolean(document.querySelector("a[href='/data/programs.json']")),
          hasCsv: Boolean(document.querySelector("a[href='/data/programs.csv']")),
          hasSchema: Boolean(document.querySelector("a[href='/data/schema/programs.schema.json']")),
          hasLlms: Boolean(document.querySelector("a[href='/llms.txt']")),
          stateJsonLinks: document.querySelectorAll("a[href^='/data/programs/'][href$='.json']").length,
        })`);
        assert.match(page.h1, /Open data/);
        assert.equal(page.hasJson, true);
        assert.equal(page.hasCsv, true);
        assert.equal(page.hasSchema, true);
        assert.equal(page.hasLlms, true);
        assert.equal(page.stateJsonLinks, 52);
      });

      const fetchChecked = async (p) => {
        const res = await fetch(ORIGIN + p);
        assert.equal(res.status, 200, `${p} returned ${res.status}`);
        assert.equal(res.headers.get("access-control-allow-origin"), "*", `${p} missing CORS header`);
        return res.text();
      };

      const allDocs = JSON.parse(await fetchChecked("/data/programs.json"));
      assert.equal(allDocs.length, 52);
      const totalPrograms = allDocs.reduce((n, d) => n + d.programs.length, 0);
      assert.ok(totalPrograms > 600);

      const usDoc = JSON.parse(await fetchChecked("/data/programs/us.json"));
      assert.equal(usDoc.jurisdiction, "US");
      const txDoc = JSON.parse(await fetchChecked("/data/programs/tx.json"));
      assert.equal(txDoc.jurisdiction, "TX");
      const schema = JSON.parse(await fetchChecked("/data/schema/programs.schema.json"));
      assert.match(schema.$schema || "", /json-schema\.org/);

      const csvText = await fetchChecked("/data/programs.csv");
      assert.ok(csvText.startsWith("id,jurisdiction,locality,status,"), "CSV header mismatch");
      // Count logical CSV rows (respecting quoted fields with embedded newlines, if any).
      let rowCount = 0;
      let inQuotes = false;
      for (let i = 0; i < csvText.length; i++) {
        const ch = csvText[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === "\n" && !inQuotes) rowCount++;
      }
      assert.equal(rowCount - 1, totalPrograms, `CSV data rows (${rowCount - 1}) must match programs.json (${totalPrograms})`);
    });

    await workflow("Verify /about/, custom 404.html, robots.txt, sitemap.xml, and llms.txt resolve and stay consistent", async () => {
      await withPage("/about/", async ({ evalJs }) => {
        const about = await evalJs(`({
          h1: document.querySelector("h1")?.textContent || "",
          text: document.querySelector("main")?.textContent || "",
        })`);
        assert.equal(about.h1, "About Benefits Finder");
        assert.match(about.text, /Your privacy/);
        assert.match(about.text, /AGPL-3\.0/);
        assert.match(about.text, /CC BY 4\.0/);
        assert.match(about.text, /PolicyEngine/);
        assert.match(about.text, /\$0 a month/);
      });

      const robotsRes = await fetch(`${ORIGIN}/robots.txt`);
      assert.equal(robotsRes.status, 200);
      const robots = await robotsRes.text();
      assert.match(robots, /User-agent:\s*\*/);
      assert.match(robots, /Allow:\s*\//);
      assert.match(robots, /Sitemap:\s*https:\/\/benefits\.usefulailab\.org\/sitemap\.xml/);

      const smRes = await fetch(`${ORIGIN}/sitemap.xml`);
      assert.equal(smRes.status, 200);
      const sm = await smRes.text();
      const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      assert.equal(new Set(locs).size, locs.length, "sitemap.xml has duplicate URLs");
      for (const expected of [
        "https://benefits.usefulailab.org/",
        "https://benefits.usefulailab.org/about/",
        "https://benefits.usefulailab.org/programs/",
        "https://benefits.usefulailab.org/programs/us-snap/",
        "https://benefits.usefulailab.org/data/",
        "https://benefits.usefulailab.org/tx/",
        "https://benefits.usefulailab.org/ca/",
        "https://benefits.usefulailab.org/dc/",
      ]) {
        assert.ok(locs.includes(expected), `sitemap.xml missing ${expected}`);
      }

      const llmsRes = await fetch(`${ORIGIN}/llms.txt`);
      assert.equal(llmsRes.status, 200);
      const llms = await llmsRes.text();
      const allDocs = await (await fetch(`${ORIGIN}/data/programs.json`)).json();
      const totalPrograms = allDocs.reduce((n, d) => n + d.programs.length, 0);
      assert.ok(llms.includes(`${totalPrograms}`), `llms.txt should match total program count (${totalPrograms})`);
      assert.match(llms, /sitemap\.xml/);
      assert.match(llms, /data\/programs\.json/);
      assert.match(llms, /data\/programs\.csv/);
      assert.match(llms, /usefulailab\.org\/projects\/benefits-finder/);

      const notFoundRes = await fetch(`${ORIGIN}/this-route-does-not-exist/`);
      assert.equal(notFoundRes.status, 404);
      const notFoundBody = await notFoundRes.text();
      assert.match(notFoundBody, /Page not found/);
    });

    await workflow("Legacy ?st=ny homepage link normalizes to ?state=NY and DC state prompt loads cleanly", async () => {
      await withPage("/?st=ny", async ({ evalJs }) => {
        const res = await evalJs(`(async () => {
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for NY prompt")), 8000);
            const tick = () => {
              if (document.querySelector("#prompt-output .ai-btn")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          return { search: location.search, h2: document.querySelector("#prompt-output h2")?.textContent || "" };
        })()`);
        assert.equal(res.search, "?state=NY");
        assert.equal(res.h2, "AI prompt for New York");
      });

      await withPage("/dc/", async ({ evalJs }) => {
        const res = await evalJs(`(async () => {
          await new Promise((ok, fail) => {
            const stop = setTimeout(() => fail(new Error("timed out waiting for DC prompt")), 8000);
            const tick = () => {
              if (document.querySelector("#state-ai-prompt .ai-btn")) { clearTimeout(stop); ok(true); }
              else setTimeout(tick, 40);
            };
            tick();
          });
          return { h1: document.querySelector("h1")?.textContent || "", len: document.querySelector("#state-ai-prompt .ai-see pre")?.textContent.length || 0 };
        })()`);
        assert.equal(res.h1, "Benefits in District of Columbia");
        assert.ok(res.len > 1000 && res.len <= 20000);
      });
    });
  }
} catch (e) {
  failed++;
  console.error(`Browser harness failed: ${e.message}\n${chromeErr}`);
} finally {
  const exited = new Promise((ok) => { chrome.once("exit", ok); setTimeout(ok, 5000); });
  chrome.kill();
  await exited;
  server.close();
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const heading = SMOKE_ONLY ? "## Smoke tests" : "## End-to-end tests";
  const lines = [
    heading,
    "",
    ...results.map((r) => (r.ok ? `- PASS (${r.ms}ms): ${r.name}` : `- FAIL (${r.ms}ms): ${r.name} — \`${r.error}\``)),
    "",
    `Total: ${passed} passed, ${failed} failed.`,
    "",
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
}

console.log(`\n${SMOKE_ONLY ? "Smoke" : "End-to-end"} tests: ${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
