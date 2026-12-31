// Unit tests for client scripts (site/app.js, site/state-prompt.js, site/directory.js) and URL state privacy (lab rule 21).
// Runs the real client code offline in a minimal in-memory DOM sandbox — zero dependencies, no browser, no network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import "../site/vendor/ai-copy.js";
import "../site/vendor/url-state.js";
import * as promptBuilder from "../site/prompt-builder.js";
import * as notices from "../site/notices.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const stripImports = (src) => src.replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");

// Minimal DOM implementation sufficient to execute site/app.js, site/state-prompt.js, site/directory.js, and LabAiCopy.box.
class FakeEl {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.hidden = false;
    this.open = false;
    this.value = "";
    this.checked = false;
    this.options = [];
    this.elements = {};
    this._text = "";
    for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
  }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return this.attrs.class || ""; }
  set className(v) { this.attrs.class = String(v); }
  get name() { return this.attrs.name || ""; }
  set name(v) { this.attrs.name = String(v); }
  get type() { return this.attrs.type || ""; }
  set type(v) { this.attrs.type = String(v); }
  get href() { return this.attrs.href || ""; }
  set href(v) { this.attrs.href = String(v); }
  get target() { return this.attrs.target || ""; }
  set target(v) { this.attrs.target = String(v); }
  get rel() { return this.attrs.rel || ""; }
  set rel(v) { this.attrs.rel = String(v); }
  get textContent() {
    if (!this.children.length) return this._text;
    return this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  set textContent(v) {
    this.children = [];
    this._text = v == null ? "" : String(v);
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith("data-")) {
      const prop = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[prop] = String(v);
    }
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...nodes) {
    for (const n of nodes) {
      if (n == null || n === false) continue;
      if (typeof n === "string") {
        this.children.push(n);
      } else {
        n.parentNode = this;
        this.children.push(n);
      }
    }
  }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...nodes) {
    this.children = [];
    this._text = "";
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatchEvent(ev) {
    const event = typeof ev === "string" ? { type: ev, bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } } : ev;
    for (const fn of this.listeners.get(event.type) || []) fn(event);
    if (event.bubbles && this.parentNode) this.parentNode.dispatchEvent(event);
  }
  matches(sel) {
    if (sel.startsWith("#")) return this.id === sel.slice(1);
    if (sel.startsWith(".")) return this.className.split(/\s+/).includes(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    if (sel.includes(" > ")) {
      const [pSel, cSel] = sel.split(" > ").map((s) => s.trim());
      const parents = this.matches(pSel) ? [this] : this.querySelectorAll(pSel);
      return parents.flatMap((p) => p.children.filter((c) => c instanceof FakeEl && c.matches(cSel)));
    }
    if (sel.includes(" ")) {
      const parts = sel.trim().split(/\s+/);
      let current = [this];
      for (const part of parts) current = current.flatMap((el) => el.querySelectorAll(part));
      return current;
    }
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (!(c instanceof FakeEl)) continue;
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function makeEnv(initialUrl) {
  let current = new URL(initialUrl, "https://benefits.usefulailab.org");
  const historyCalls = [];
  const winListeners = new Map();
  const body = new FakeEl("body");
  const doc = {
    body,
    createElement: (tag) => new FakeEl(tag),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
  };
  const location = {
    get origin() { return current.origin; },
    get pathname() { return current.pathname; },
    get search() { return current.search; },
    get hash() { return current.hash; },
    get href() { return current.href; },
  };
  const history = {
    pushState(_state, _title, next) {
      historyCalls.push({ kind: "push", next });
      current = new URL(next, current.origin);
    },
    replaceState(_state, _title, next) {
      historyCalls.push({ kind: "replace", next });
      current = new URL(next, current.origin);
    },
  };
  const addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };
  const removeEventListener = (type, fn) => {
    winListeners.set(type, (winListeners.get(type) || []).filter((f) => f !== fn));
  };
  const firePopstate = (newUrl) => {
    current = new URL(newUrl, current.origin);
    for (const fn of winListeners.get("popstate") || []) fn({ type: "popstate" });
  };
  return { doc, body, location, history, historyCalls, addEventListener, removeEventListener, firePopstate };
}

function makeSelect(id, name, values) {
  const sel = new FakeEl("select", { id, name });
  sel.options = values.map((v) => ({ value: v }));
  sel.value = values[0] ?? "";
  return sel;
}

const US_FIXTURE = {
  jurisdiction: "US",
  jurisdiction_name: "United States",
  programs: [
    {
      id: "us-snap",
      jurisdiction: "US",
      name: { official: "SNAP", plain: "Monthly money for groceries" },
      categories: ["food"],
      who: "Low-income households",
      apply: { url: "https://www.fns.usda.gov/snap/state-directory", site: "USDA SNAP directory" },
      last_checked: "2026-12-01",
      confidence: "confirmed",
    },
    {
      id: "us-wic",
      jurisdiction: "US",
      name: { official: "WIC", plain: "Food help for pregnant people and young children" },
      categories: ["food"],
      who: "Pregnant people, infants, and children under 5",
      apply: { url: "https://www.fns.usda.gov/wic", site: "USDA WIC" },
      last_checked: "2026-12-01",
      confidence: "confirmed",
    },
    {
      id: "us-ccdf",
      jurisdiction: "US",
      name: { official: "Child Care Development Fund", plain: "Help paying for child care" },
      categories: ["child-care"],
      who: "Working families with young children",
      apply: { url: "https://childcare.gov/", site: "ChildCare.gov" },
      last_checked: "2026-12-01",
      confidence: "confirmed",
    },
  ],
};

const TX_FIXTURE = {
  jurisdiction: "TX",
  jurisdiction_name: "Texas",
  programs: [
    {
      id: "tx-snap",
      jurisdiction: "TX",
      federal_program: "us-snap",
      name: { official: "Texas SNAP Food Benefits", plain: "Groceries help in Texas" },
      categories: ["food"],
      who: "Texas households with low income",
      apply: { url: "https://www.yourtexasbenefits.com/", site: "YourTexasBenefits.com" },
      last_checked: "2026-12-10",
      confidence: "confirmed",
    },
    {
      id: "tx-ccs",
      jurisdiction: "TX",
      federal_program: "us-ccdf",
      name: { official: "Texas Child Care Services", plain: "Help paying for child care in Texas" },
      categories: ["child-care"],
      who: "Working parents in Texas",
      last_checked: "2026-11-15",
      confidence: "unconfirmed",
    },
  ],
  not_offered: [
    { program: "state-eitc", note: "Texas doesn't have a state earned income tax credit." },
  ],
};

const CA_FIXTURE = {
  jurisdiction: "CA",
  jurisdiction_name: "California",
  programs: [
    {
      id: "ca-calfresh",
      jurisdiction: "CA",
      federal_program: "us-snap",
      name: { official: "CalFresh", plain: "California SNAP food benefits" },
      categories: ["food"],
      who: "California households with low income",
      apply: { url: "https://benefitscal.com/", site: "BenefitsCal" },
      last_checked: "2026-12-12",
      confidence: "confirmed",
    },
  ],
};

const flush = () => new Promise((r) => setTimeout(r, 15));

// ---------------------------------------------------------------- LabUrlState privacy & contract tests
test("LabUrlState ignores and strips personal parameters on home and directory schemas", () => {
  const homeFields = {
    state: { type: "enum", values: ["", "CA", "TX"], default: "" },
    category: { type: "enum", values: ["", "food", "health"], default: "" },
    checked: { type: "bool", default: false },
  };
  const dirFields = {
    q: { type: "string", default: "" },
    state: { type: "enum", values: ["", "US", "CA", "TX"], default: "" },
    category: { type: "enum", values: ["", "food", "health"], default: "" },
    checked: { type: "bool", default: false },
  };

  const dirty = "?state=TX&category=food&checked=1&income=42000&name=Jane+Doe&ssn=123-45-6789&address=123+Main&household=4&dob=1990-01-01&email=a@b.com&phone=555-0100&health=asthma";
  const homeView = globalThis.LabUrlState.read(homeFields, dirty);
  assert.deepEqual(homeView, { state: "TX", category: "food", checked: true });
  assert.equal(globalThis.LabUrlState.query(homeFields, homeView), "?state=TX&category=food&checked=1");

  const dirView = globalThis.LabUrlState.read(dirFields, `${dirty}&q=groceries`);
  assert.deepEqual(dirView, { q: "groceries", state: "TX", category: "food", checked: true });
  assert.equal(globalThis.LabUrlState.query(dirFields, dirView), "?q=groceries&state=TX&category=food&checked=1");

  // Defaults are omitted to keep links short (lab rule 21).
  assert.equal(globalThis.LabUrlState.query(homeFields, { state: "", category: "", checked: false }), "");
  assert.equal(globalThis.LabUrlState.query(dirFields, { q: "", state: "", category: "", checked: false }), "");

  // Invalid enum values safely fall back to defaults.
  assert.deepEqual(globalThis.LabUrlState.read(homeFields, "?state=ZZ&category=<script>"), { state: "", category: "", checked: false });
});

// ---------------------------------------------------------------- site/app.js tests
function bootHome(initialUrl, fetchImpl) {
  const env = makeEnv(initialUrl);
  const form = new FakeEl("form", { id: "picker" });
  const stateSelect = makeSelect("state", "state", ["", "CA", "TX"]);
  const categorySelect = makeSelect("category", "category", ["", "food", "child-care"]);
  const checkedBox = new FakeEl("input", { id: "checked", name: "checked", type: "checkbox" });
  const output = new FakeEl("div", { id: "prompt-output" });
  form.append(stateSelect, categorySelect, checkedBox);
  env.body.append(form, output);

  const ctx = vm.createContext({
    ...promptBuilder,
    ...notices,
    document: env.doc,
    location: env.location,
    history: env.history,
    addEventListener: env.addEventListener,
    removeEventListener: env.removeEventListener,
    URLSearchParams,
    fetch: fetchImpl,
    console: { error() {}, warn() {}, log() {} },
    setTimeout,
    clearTimeout,
  });
  ctx.globalThis = ctx;
  vm.runInContext(readSrc("site/vendor/ai-copy.js"), ctx, { filename: "site/vendor/ai-copy.js" });
  vm.runInContext(readSrc("site/vendor/url-state.js"), ctx, { filename: "site/vendor/url-state.js" });

  vm.runInContext(stripImports(readSrc("site/app.js")), ctx, { filename: "site/app.js" });
  return { env, form, stateSelect, categorySelect, checkedBox, output };
}

test("site/app.js shows empty prompt by default, generates state prompt on selection, and syncs clean URLs", async () => {
  const fetchMock = async (url) => {
    const map = { "/data/programs/us.json": US_FIXTURE, "/data/programs/tx.json": TX_FIXTURE, "/data/programs/ca.json": CA_FIXTURE };
    if (!map[url]) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => map[url] };
  };

  const { env, stateSelect, categorySelect, checkedBox, output } = bootHome("/", fetchMock);
  assert.match(output.textContent, /Choose your state above/);
  assert.equal(env.location.search, "");

  // Pick Texas -> updates URL via pushState and builds prompt with state + federal programs.
  stateSelect.value = "TX";
  stateSelect.dispatchEvent("change");
  await flush();

  assert.equal(env.location.search, "?state=TX");
  assert.equal(env.historyCalls.at(-1).kind, "push");
  assert.match(output.textContent, /AI prompt for Texas/);
  assert.match(output.textContent, /goes to the company that runs it\. Leave out names, Social Security numbers/);
  assert.match(output.textContent, /Texas doesn't have a state earned income tax credit/);
  const pre = output.querySelector("pre");
  assert.ok(pre, "prompt preview <pre> should exist");
  assert.match(pre.textContent, /Texas SNAP Food Benefits/);
  assert.match(pre.textContent, /WIC/);
  // Every row in the list under the prompt shows its date, including one never checked (lab rule 38).
  const dates = output.querySelectorAll(".program");
  assert.deepEqual(dates.map((li) => li.querySelector(".date").textContent), ["Checked 2026-12-10", "Not checked yet", "Checked 2026-12-01"]);
  assert.match(pre.textContent, /https:\/\/childcare\.gov\/ \(state finder\)/);
  assert.equal(output.querySelectorAll(".ai-ask").length, 4);

  // Filter to food + checked-only -> updates URL and excludes unconfirmed tx-ccs.
  categorySelect.value = "food";
  categorySelect.dispatchEvent("change");
  checkedBox.checked = true;
  checkedBox.dispatchEvent("change");
  await flush();

  assert.equal(env.location.search, "?state=TX&category=food&checked=1");
  const filteredPre = output.querySelector("pre").textContent;
  assert.match(filteredPre, /Texas SNAP Food Benefits/);
  assert.doesNotMatch(filteredPre, /Texas Child Care Services/);

  // Back button restores previous state.
  env.firePopstate("/?state=CA");
  await flush();
  assert.equal(stateSelect.value, "CA");
  assert.equal(categorySelect.value, "");
  assert.equal(checkedBox.checked, false);
  assert.match(output.textContent, /AI prompt for California/);
});

test("site/app.js normalizes legacy ?st=ca and strips personal query params from URL and prompt", async () => {
  const fetchMock = async (url) => {
    const map = { "/data/programs/us.json": US_FIXTURE, "/data/programs/ca.json": CA_FIXTURE };
    return { ok: true, status: 200, json: async () => map[url] };
  };

  const { env, stateSelect, output } = bootHome("/?st=ca&income=32000&name=Jane&ssn=999", fetchMock);
  await flush();

  assert.equal(stateSelect.value, "CA");
  assert.equal(env.location.search, "?state=CA");
  assert.equal(env.historyCalls[0].kind, "replace");
  const preText = output.querySelector("pre").textContent;
  assert.doesNotMatch(preText, /32000|Jane|999/);
  for (const a of output.querySelectorAll(".ai-ask")) {
    assert.doesNotMatch(a.href, /32000|Jane|999/);
  }
});

test("site/app.js handles fetch failure and ignores stale out-of-order responses", async () => {
  let resolveSlow;
  const fetchMock = (url) => {
    if (url === "/data/programs/tx.json") {
      return new Promise((r) => {
        resolveSlow = () => r({ ok: true, status: 200, json: async () => TX_FIXTURE });
      });
    }
    if (url === "/data/programs/ca.json") {
      return Promise.resolve({ ok: true, status: 200, json: async () => CA_FIXTURE });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => US_FIXTURE });
  };

  const { stateSelect, output } = bootHome("/", fetchMock);
  stateSelect.value = "TX";
  stateSelect.dispatchEvent("change");
  // Quickly switch to CA before TX resolves.
  stateSelect.value = "CA";
  stateSelect.dispatchEvent("change");
  await flush();
  assert.match(output.textContent, /AI prompt for California/);

  // Now resolve the stale TX fetch — UI must stay on California.
  resolveSlow();
  await flush();
  assert.match(output.textContent, /AI prompt for California/);

  // Also test fetch failure renders an alert.
  const failing = bootHome("/?state=TX", async () => ({ ok: false, status: 500 }));
  await flush();
  const alertEl = failing.output.querySelector(".error");
  assert.ok(alertEl);
  assert.equal(alertEl.getAttribute("role"), "alert");
});

// ---------------------------------------------------------------- site/state-prompt.js tests
test("site/state-prompt.js mounts Copy for AI box on static state pages and degrades cleanly on error", async () => {
  const runStatePrompt = async (fetchImpl) => {
    const env = makeEnv("/tx/");
    const mount = new FakeEl("div", { id: "state-ai-prompt", "data-state": "TX" });
    mount.append(new FakeEl("a", { href: "/?state=TX" }));
    env.body.append(mount);
    const ctx = vm.createContext({
      ...promptBuilder,
      ...notices,
      document: env.doc,
      fetch: fetchImpl,
      console: { error() {} },
      setTimeout,
      clearTimeout,
    });
    ctx.globalThis = ctx;
    vm.runInContext(readSrc("site/vendor/ai-copy.js"), ctx, { filename: "site/vendor/ai-copy.js" });
    vm.runInContext(stripImports(readSrc("site/state-prompt.js")), ctx, { filename: "site/state-prompt.js" });
    await flush();
    return mount;
  };

  const okMount = await runStatePrompt(async (url) => {
    const map = { "/data/programs/us.json": US_FIXTURE, "/data/programs/tx.json": TX_FIXTURE };
    return { ok: true, status: 200, json: async () => map[url] };
  });
  assert.ok(okMount.querySelector(".ai-btn"), "Copy for AI button mounted");
  assert.match(okMount.textContent, /goes to the company that runs it\. Leave out names, Social Security numbers/);
  assert.equal(okMount.querySelectorAll(".ai-ask").length, 4);
  assert.match(okMount.querySelector("pre").textContent, /Texas SNAP Food Benefits/);
  assert.match(okMount.querySelector("pre").textContent, /WIC/);

  const errMount = await runStatePrompt(async () => ({ ok: false, status: 503 }));
  assert.equal(errMount.querySelector(".ai-btn"), null);
  assert.ok(errMount.querySelector("a"), "fallback link preserved on fetch failure");
});

test("site/state-prompt.js drops notices whose last day has passed and keeps the others", async () => {
  const env = makeEnv("/tx/");
  const box = new FakeEl("section", { id: "notices" });
  box.append(new FakeEl("p", { class: "dated", "data-until": "2020-01-01" }), new FakeEl("p", { class: "dated", "data-until": "2999-01-01" }));
  // A past sentence inside a current notice goes too, and the rest of that notice stays.
  const current = box.querySelectorAll(".dated")[1];
  current.append(new FakeEl("span", { class: "soon", "data-until": "2020-01-01" }), new FakeEl("span", { class: "soon", "data-until": "2999-01-01" }), "the rest");
  env.body.append(box);
  const ctx = vm.createContext({ ...promptBuilder, ...notices, document: env.doc, console });
  vm.runInContext(stripImports(readSrc("site/state-prompt.js")), ctx);
  assert.deepEqual(box.querySelectorAll(".dated").map((p) => p.dataset.until), ["2999-01-01"]);
  assert.deepEqual(box.querySelectorAll(".soon").map((s) => s.dataset.until), ["2999-01-01"]);
  assert.match(current.textContent, /the rest/);
  assert.equal(box.hidden, false);
});

// ---------------------------------------------------------------- site/directory.js tests
function bootDirectory(initialUrl) {
  const env = makeEnv(initialUrl);
  const form = new FakeEl("form", { id: "filters" });
  const qInput = new FakeEl("input", { id: "q", name: "q", type: "search" });
  const stateSelect = makeSelect("state", "state", ["", "US", "CA", "TX"]);
  const categorySelect = makeSelect("category", "category", ["", "food", "housing", "child-care"]);
  const checkedBox = new FakeEl("input", { id: "checked", name: "checked", type: "checkbox" });
  form.elements = { q: qInput, state: stateSelect, category: categorySelect, checked: checkedBox };
  form.append(qInput, stateSelect, categorySelect, checkedBox);

  const count = new FakeEl("p", { id: "count" });
  const list = new FakeEl("ul", { id: "list" });
  const mkItem = ({ id, j, c, s, conf }) => {
    const li = new FakeEl("li", { class: "program", "data-j": j, "data-c": c, "data-s": s });
    li.append(new FakeEl("a", { href: `/programs/${id}/` }), new FakeEl("span", { class: `badge conf-${conf}` }));
    return li;
  };
  const items = [
    mkItem({ id: "us-snap", j: "US", c: "food", s: "snap groceries food stamps", conf: "confirmed" }),
    mkItem({ id: "tx-snap", j: "TX", c: "food", s: "texas snap food groceries lone star", conf: "confirmed" }),
    mkItem({ id: "tx-ccs", j: "TX", c: "child-care", s: "texas child care services working parents", conf: "unconfirmed" }),
    mkItem({ id: "tx-rent", j: "TX", c: "housing", s: "texas rent relief housing assistance", conf: "partial" }),
    mkItem({ id: "ca-calfresh", j: "CA", c: "food", s: "calfresh california snap food", conf: "confirmed" }),
  ];
  list.append(...items);
  env.body.append(form, count, list);

  const ctx = vm.createContext({
    document: env.doc,
    location: env.location,
    history: env.history,
    addEventListener: env.addEventListener,
    removeEventListener: env.removeEventListener,
    URLSearchParams,
  });
  ctx.globalThis = ctx;
  vm.runInContext(readSrc("site/vendor/url-state.js"), ctx, { filename: "site/vendor/url-state.js" });

  vm.runInContext(readSrc("site/directory.js"), ctx, { filename: "site/directory.js" });
  return { env, form, qInput, stateSelect, categorySelect, checkedBox, count, items };
}

test("site/directory.js filters by state, category, search query, and checked-only with proper URL sync", () => {
  const { env, qInput, stateSelect, categorySelect, checkedBox, count, items } = bootDirectory("/programs/");
  const visibleIds = () => items.filter((li) => !li.hidden).map((li) => li.querySelector("a").href);

  assert.equal(count.textContent, "5 programs");
  assert.equal(env.location.search, "");

  // State change uses pushState.
  stateSelect.value = "TX";
  stateSelect.dispatchEvent("change");
  assert.deepEqual(visibleIds(), ["/programs/tx-snap/", "/programs/tx-ccs/", "/programs/tx-rent/"]);
  assert.equal(count.textContent, "3 programs");
  assert.equal(env.location.search, "?state=TX");
  assert.equal(env.historyCalls.at(-1).kind, "push");

  // checked=1 hides conf-unconfirmed (tx-ccs) while keeping confirmed and partial.
  checkedBox.checked = true;
  checkedBox.dispatchEvent("change");
  assert.deepEqual(visibleIds(), ["/programs/tx-snap/", "/programs/tx-rent/"]);
  assert.equal(count.textContent, "2 programs");
  assert.equal(env.location.search, "?state=TX&checked=1");

  // Typing in q uses replaceState (not pushState — lab rule 21) and multi-word case-insensitive match.
  qInput.value = "  LONE   groceries ";
  qInput.dispatchEvent("input");
  assert.deepEqual(visibleIds(), ["/programs/tx-snap/"]);
  assert.equal(count.textContent, "1 program");
  assert.equal(env.location.search, "?q=LONE+++groceries&state=TX&checked=1");
  assert.equal(env.historyCalls.at(-1).kind, "replace");

  // Mismatched category shows 0 programs (plural).
  categorySelect.value = "housing";
  categorySelect.dispatchEvent("change");
  assert.deepEqual(visibleIds(), []);
  assert.equal(count.textContent, "0 programs");

  // Browser back/forward restores form and filtered list.
  env.firePopstate("/programs/?state=CA&category=food");
  assert.equal(stateSelect.value, "CA");
  assert.equal(categorySelect.value, "food");
  assert.equal(qInput.value, "");
  assert.equal(checkedBox.checked, false);
  assert.deepEqual(visibleIds(), ["/programs/ca-calfresh/"]);
  assert.equal(count.textContent, "1 program");
});

test("site/directory.js normalizes lowercase ?state=tx and strips personal parameters on load", () => {
  const { env, stateSelect, count, items } = bootDirectory("/programs/?state=tx&income=40000&name=Bob&ssn=123");
  assert.equal(stateSelect.value, "TX");
  assert.equal(env.location.search, "?state=TX");
  assert.equal(env.historyCalls[0].kind, "replace");
  assert.equal(count.textContent, "3 programs");
  assert.equal(items.filter((li) => !li.hidden).length, 3);
});

test("site/app.js normalizes lowercase ?state=tx and shows dates on not_offered notices", async () => {
  const txWithDate = structuredClone(TX_FIXTURE);
  txWithDate.not_offered[0].last_checked = "2026-12-20";
  const fetchMock = async (url) => {
    const map = { "/data/programs/us.json": US_FIXTURE, "/data/programs/tx.json": txWithDate };
    return { ok: true, status: 200, json: async () => map[url] };
  };

  const { env, stateSelect, output } = bootHome("/?state=tx&income=50000", fetchMock);
  await flush();

  assert.equal(stateSelect.value, "TX");
  assert.equal(env.location.search, "?state=TX");
  assert.match(output.textContent, /AI prompt for Texas/);
  assert.match(output.textContent, /Checked 2026-12-20/);
});
