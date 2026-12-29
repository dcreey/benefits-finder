// Vendored from github.com/dcreey/useful-ai-lab kit/url-state.js at 7d1fd44073e969cd131110309c99fb083c4270c6 (sha256 a05e0c42d7b433f0138c94b2df281c70b008eb37a497a99094615a41c33b9b51 of the lines below). Don't edit: change the kit there and run tools/vendor-kit.mjs.
// Useful AI Lab kit: a view kept in the URL's query parameters (lab rule 21), so reload, back/forward and a shared link
// bring back the same view. Describe the view once, as fields with defaults; read() turns a query into a view, query()
// turns a view into a query that leaves defaults out (short links), and sync() writes it to the address bar:
// replaceState while the person types or drags, pushState when they move to a new view (opening a record).
// Never put anything personal in a field: what a person types about themselves (income, usage, copays, names,
// addresses, health details) stays in memory or on the device.
// Load it as a classic script (window.LabUrlState), with require(), or import it for its side effect and read
// globalThis.LabUrlState. Kept once in github.com/dcreey/useful-ai-lab (kit/); repos vendor a pinned copy.
//
// Fields: { name: { param: 'q', type: 'string' | 'int' | 'number' | 'bool' | 'list' | 'enum', default, values: [...]
//                   (enum), max: 200 (string length), min, maxValue (numbers) } }. param defaults to the field's name.
//   const FIELDS = { q: { type: 'string' }, st: { type: 'enum', values: ['TX', 'IL'], default: 'TX' },
//                    all: { type: 'bool' }, page: { type: 'int', default: 1, min: 1 } };
//   let view = LabUrlState.read(FIELDS, location.search);
//   ...on input: LabUrlState.sync(FIELDS, view);  on opening a record: LabUrlState.sync(FIELDS, view, { push: true });
//   LabUrlState.onBack(FIELDS, (v) => { view = v; render(); });
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LabUrlState = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DEFAULTS = { string: "", int: null, number: null, bool: false, list: [], "enum": null };

  function def(f) {
    if (f["default"] !== undefined) return f["default"];
    if (f.type === "enum") return f.values[0];
    var d = DEFAULTS[f.type || "string"];
    return Array.isArray(d) ? [] : d;
  }

  function parse(f, raw) {
    var t = f.type || "string";
    if (raw == null) return def(f);
    if (t === "string") return raw.slice(0, f.max || 200);
    if (t === "bool") return raw === "1" || raw === "true";
    if (t === "int" || t === "number") {
      var n = t === "int" ? parseInt(raw, 10) : parseFloat(raw);
      if (!isFinite(n)) return def(f);
      if (f.min != null && n < f.min) return def(f);
      if (f.maxValue != null && n > f.maxValue) return def(f);
      return n;
    }
    if (t === "list") return raw.split(",").filter(Boolean).filter(function (x) { return !f.values || f.values.indexOf(x) >= 0; });
    if (t === "enum") return f.values.indexOf(raw) >= 0 ? raw : def(f);
    throw new Error("unknown field type: " + t);
  }

  function same(a, b) {
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.join(",") === b.join(",");
    return a === b;
  }

  function format(f, v) {
    var t = f.type || "string";
    if (t === "bool") return v ? "1" : "0";
    if (t === "list") return v.join(",");
    return String(v);
  }

  /** The view a query string describes (location.search, a URLSearchParams, or "a=1&b=2"). Unknown or invalid
   *  values fall back to the field's default. */
  function read(fields, search) {
    var p = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || "").replace(/^[?#]/, ""));
    var view = {};
    Object.keys(fields).forEach(function (k) {
      var f = fields[k];
      view[k] = parse(f, p.has(f.param || k) ? p.get(f.param || k) : null);
    });
    return view;
  }

  /** The query string for a view, defaults left out, in the fields' order: "?q=x&st=IL", or "" for the default view. */
  function query(fields, view) {
    var p = new URLSearchParams();
    Object.keys(fields).forEach(function (k) {
      var f = fields[k], v = view[k];
      if (v == null || same(v, def(f)) || (f.type === "list" && !v.length) || ((f.type || "string") === "string" && v === "")) return;
      p.set(f.param || k, format(f, v));
    });
    var s = p.toString();
    return s ? "?" + s : "";
  }

  /** The page's own address for a view (origin + path + query, no hash): for copied text and share links. */
  function url(fields, view, loc) {
    var l = loc || location;
    return l.origin + l.pathname + query(fields, view);
  }

  /** Writes the view to the address bar: replaceState, or pushState with { push: true }. Does nothing when the address
   *  already says it. Returns true when it changed the address. */
  function sync(fields, view, opts) {
    var o = opts || {};
    var q = query(fields, view);
    var next = location.pathname + q + (o.keepHash ? location.hash : "");
    if (next === location.pathname + location.search + (o.keepHash ? location.hash : "")) return false;
    history[o.push ? "pushState" : "replaceState"](null, "", next);
    return true;
  }

  /** Calls back with the view each time the person goes back or forward. Returns a function that stops it. */
  function onBack(fields, cb) {
    var h = function () { cb(read(fields, location.search)); };
    addEventListener("popstate", h);
    return function () { removeEventListener("popstate", h); };
  }

  return { read: read, query: query, url: url, sync: sync, onBack: onBack };
});
