// Vendored from github.com/dcreey/useful-ai-lab kit/ai-copy.js at 7d1fd44073e969cd131110309c99fb083c4270c6 (sha256 0f3104c9194f471b17161e25504093ba558cb13eac00626032d978ead40ef57e of the lines below). Don't edit: change the kit there and run tools/vendor-kit.mjs.
// Useful AI Lab kit: "Copy for AI" (lab rule 22). The text a person copies to take a view to the AI chat of their choice,
// the Ask Claude / ChatGPT / Grok / Perplexity links, and the row of buttons with "See what's copied".
// Nothing here sends anything anywhere: the person copies the text, or opens the AI's own site with a link.
// Load it as a classic script (window.LabAiCopy), with require() (tests, Node), or import it for its side effect and
// read globalThis.LabAiCopy. Kept once in github.com/dcreey/useful-ai-lab (kit/); repos vendor a copy at a pinned commit
// (tools/vendor-kit.mjs). Don't edit a vendored copy.
//
// The view to copy, for build():
//   { intro: 'One line: what this is, from which site.',  url: 'the page with its query (never anything personal)',
//     mine: ['lines with the person's own numbers'],  withheld: 'what to say when they are left out',
//     blocks: [{ heading, lines: [string | { text, mine }], mine: bool,
//                table: { head: [string | { h, mine }], rows: [[...]], total, noun } }],
//     sources: ['name, date, url'],  caveats: ['...'],  question: 'a suggested question',  closing: '...' }
// Anything marked `mine` (a line, a block, a table column) is personal: it's left out unless includeMine is true, and
// text that includes it never goes in a link.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LabAiCopy = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Link formats tested in December 2026 (usefulailab.org's render.js). Gemini and Copilot ignore prompts in links.
  var AI_CHATS = [
    { id: "claude", name: "Claude", url: "https://claude.ai/new?q=" },
    { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/?prompt=" },
    { id: "grok", name: "Grok", url: "https://grok.com/?q=" },
    { id: "perplexity", name: "Perplexity", url: "https://www.perplexity.ai/?q=" }
  ];
  var MAX_LINK = 6000;  // the longest link that carries the data itself; some services cut off or refuse longer ones
  var MAX_TEXT = 20000; // the longest text copied
  var CLOSING = "Answer from this data. If something isn't in it, say so rather than guess.";

  // Interface text; pass { strings: {...} } to box() to translate it.
  var STRINGS = {
    copy: "Copy for AI",
    copied: "Copied",
    copiedPaste: function (name) { return "Copied: paste it into " + name; },
    copyFailed: "Couldn't copy: open \u201cSee what's copied\u201d and copy it by hand.",
    ask: function (name) { return "Ask " + name; },
    note: "Opens the AI's own site, where its terms apply.",
    noteCopyFirst: "The data is too long for a link (or includes your own numbers), so the link copies it first: paste it into the chat.",
    see: function (n) { return "See what's copied (" + n.toLocaleString("en-US") + " characters)"; },
    includeMine: "Include my own numbers"
  };

  /** A table cell: no pipes or line breaks. */
  function cell(v) {
    var s = String(v == null ? "" : v).replace(/\|/g, "/").replace(/\s+/g, " ").trim();
    return s || "\u2014";
  }

  /** A Markdown table. head: [string | { h, mine }]; columns marked mine are dropped unless includeMine. */
  function table(head, rows, includeMine) {
    var keep = head.map(function (c) { return includeMine || !(c && typeof c === "object" && c.mine); });
    var pick = function (r) { return r.filter(function (_, i) { return keep[i]; }); };
    var h = pick(head).map(function (c) { return c && typeof c === "object" ? c.h : c; });
    var out = ["| " + h.map(cell).join(" | ") + " |", "|" + h.map(function () { return "---"; }).join("|") + "|"];
    rows.forEach(function (r) { out.push("| " + pick(r).map(cell).join(" | ") + " |"); });
    return out.join("\n");
  }

  function render(v, includeMine, limits) {
    var out = [v.intro + (v.url ? " Page: " + v.url : "")];
    var mine = (v.mine || []).filter(Boolean);
    if (mine.length) out.push(includeMine ? mine.join("\n") : "(" + (v.withheld || "My own numbers are left out.") + ")");
    (v.blocks || []).forEach(function (b, bi) {
      if (!b || (b.mine && !includeMine)) return;
      var part = [];
      if (b.heading) part.push("## " + b.heading);
      (b.lines || []).forEach(function (l) {
        if (!l) return;
        if (typeof l === "string") part.push(l);
        else if (includeMine || !l.mine) part.push(l.text);
      });
      var t = b.table;
      if (t && t.rows.length) {
        var n = limits[bi] == null ? t.rows.length : limits[bi];
        part.push(table(t.head, t.rows.slice(0, n), includeMine));
        var total = t.total == null ? t.rows.length : t.total;
        if (n < total) part.push("(The first " + n + " of " + total + " " + (t.noun || "rows") + (v.url ? ". All of them: " + v.url : "") + ")");
      }
      if (part.length) out.push(part.join("\n"));
    });
    if ((v.sources || []).length) out.push("Sources: " + v.sources.join("; "));
    if ((v.caveats || []).length) out.push("Keep in mind:\n" + v.caveats.map(function (c) { return "- " + c; }).join("\n"));
    if (v.question) out.push("Suggested question: " + v.question);
    out.push(v.closing || CLOSING);
    return out.join("\n\n");
  }

  /** Cuts text to max characters, saying so and where the rest is. */
  function cap(text, max, url) {
    max = max || MAX_TEXT;
    if (text.length <= max) return text;
    var note = "\n\u2026 (cut to " + max.toLocaleString("en-US") + " characters" + (url ? "; the full view is at " + url : "") + ")";
    return text.slice(0, Math.max(0, max - note.length)) + note;
  }

  /** The text to copy. Over max characters, the biggest table loses rows from the end (its first rows are kept, so order
   *  them most useful first) and says "the first N of M", until it fits; if it still doesn't, the text is cut. */
  function build(v, opts) {
    var o = opts || {};
    var includeMine = !!o.includeMine, max = o.max || MAX_TEXT, limits = {};
    var text = render(v, includeMine, limits);
    for (var guard = 0; text.length > max && guard < 2000; guard++) {
      var bi = -1, most = 0;
      (v.blocks || []).forEach(function (b, i) {
        if (!b || !b.table) return;
        var n = limits[i] == null ? b.table.rows.length : limits[i];
        if (n > most) { most = n; bi = i; }
      });
      if (bi < 0 || most <= 1) break;
      limits[bi] = most - Math.max(1, Math.ceil(most / 10));
      text = render(v, includeMine, limits);
    }
    return cap(text, max, v.url);
  }

  /** The prompt a link carries when the data can't go in it: says the data comes next. */
  function shortPrompt(site, url, question) {
    return "I've copied some data from " + site + (url ? " (" + url + ")" : "") + " and will paste it in my next message. " +
      "Wait for it, then " + (question ? "help with this: " + question + " " : "help me understand it. ") +
      "Answer only from that data, and say when something isn't in it rather than guess.";
  }

  /** The Ask links: [{ id, name, href, copyFirst }]. The data goes in the links only when it isn't personal and every
   *  link stays under maxLink; otherwise each carries the short prompt (opts.short, or one made from opts.site, opts.url
   *  and opts.question) and the page copies the data when it's clicked (copyFirst). */
  function links(text, opts) {
    var o = opts || {};
    var max = o.maxLink || MAX_LINK;
    var full = AI_CHATS.map(function (c) { return c.url + encodeURIComponent(text); });
    var inLink = !o.personal && full.every(function (u) { return u.length <= max; });
    var short = o.short || shortPrompt(o.site || "a Useful AI Lab site", o.url, o.question);
    return AI_CHATS.map(function (c, i) {
      return { id: c.id, name: c.name, href: inLink ? full[i] : c.url + encodeURIComponent(short), copyFirst: !inLink };
    });
  }

  /** Copies text: the Clipboard API, else a hidden textarea inside `within` (so it works in a modal dialog) and
   *  execCommand. Resolves true when it copied. */
  function copyText(text, within) {
    var fallback = function () {
      var doc = typeof document !== "undefined" ? document : null;
      if (!doc) return false;
      var ta = doc.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.setAttribute("aria-hidden", "true");
      ta.style.position = "fixed"; ta.style.top = "0"; ta.style.left = "0"; ta.style.opacity = "0"; ta.style.maxWidth = "1px";
      (within || doc.body).appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = doc.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    };
    var nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav && nav.clipboard && nav.clipboard.writeText) {
      return nav.clipboard.writeText(text).then(function () { return true; }, fallback);
    }
    return Promise.resolve(fallback());
  }

  /** The row: Copy for AI, the Ask links, a status line, a note, and "See what's copied" with the exact text.
   *  opts: { site, url, question, short, strings, mineToggle: bool, get: (includeMine) => text }
   *  Give `get` (called on every refresh and click, so the text is always the current view's) or call box.update(text).
   *  With mineToggle, a checkbox lets the person include their own numbers (off by default; links then copy first).
   *  Class names for styling: ai-copy, ai-row, ai-btn, ai-ask, ai-status, ai-note, ai-mine, ai-see. */
  function box(opts) {
    var o = opts || {};
    var S = {};
    Object.keys(STRINGS).forEach(function (k) { S[k] = (o.strings && o.strings[k]) || STRINGS[k]; });
    var fmt = function (v, a) { return typeof v === "function" ? v(a) : v; };
    var el = function (tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    var root = el("div", "ai-copy");
    var row = el("div", "ai-row");
    // The least styling that keeps it on a phone screen (rule 24); a site's own CSS can add to it.
    row.style.display = "flex"; row.style.flexWrap = "wrap"; row.style.alignItems = "center"; row.style.gap = "0.5em";
    var btn = el("button", "ai-btn", S.copy);
    btn.type = "button";
    var status = el("span", "ai-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    var note = el("p", "ai-note");
    var mine = null;
    if (o.mineToggle) {
      var label = el("label", "ai-mine");
      mine = el("input");
      mine.type = "checkbox";
      label.append(mine, " " + S.includeMine);
    }
    var det = el("details", "ai-see");
    var sum = el("summary");
    var pre = el("pre");
    pre.style.whiteSpace = "pre-wrap"; pre.style.overflowWrap = "anywhere"; pre.style.maxWidth = "100%";
    det.append(sum, pre);
    var text = "", personal = false, timer = null;
    var say = function (msg, ms) {
      status.textContent = msg;
      clearTimeout(timer);
      timer = setTimeout(function () { status.textContent = ""; }, ms || 2500);
    };
    var anchors = AI_CHATS.map(function (c) {
      var a = el("a", "ai-ask", fmt(S.ask, c.name) + " \u2197");
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.addEventListener("click", function () {
        if (a.dataset.copyFirst !== "1") return;
        copyText(text, root).then(function (ok) { say(ok ? fmt(S.copiedPaste, c.name) : S.copyFailed, ok ? 4000 : 8000); });
      });
      return a;
    });
    row.append.apply(row, [btn].concat(anchors, [status]));
    root.append.apply(root, [row, note].concat(mine ? [mine.parentNode] : [], [det]));

    function update(t, isPersonal) {
      if (t != null) { text = t; personal = !!isPersonal; }
      else if (o.get) { personal = !!(mine && mine.checked); text = o.get(personal); }
      var l = links(text, { personal: personal, site: o.site, url: o.url, question: o.question, short: o.short });
      l.forEach(function (x, i) { anchors[i].href = x.href; anchors[i].dataset.copyFirst = x.copyFirst ? "1" : ""; });
      note.textContent = S.note + (l[0].copyFirst ? " " + S.noteCopyFirst : "");
      sum.textContent = fmt(S.see, text.length);
      pre.textContent = text;
    }
    btn.addEventListener("click", function () {
      if (o.get) update();
      copyText(text, root).then(function (ok) { say(ok ? S.copied : S.copyFailed, ok ? 2500 : 8000); });
    });
    if (mine) mine.addEventListener("change", function () { update(); });
    det.addEventListener("toggle", function () { if (det.open && o.get) update(); });
    update(o.get ? null : "");
    root.update = update;
    return root;
  }

  return { AI_CHATS: AI_CHATS, MAX_LINK: MAX_LINK, MAX_TEXT: MAX_TEXT, CLOSING: CLOSING, STRINGS: STRINGS,
    cell: cell, table: table, build: build, cap: cap, shortPrompt: shortPrompt, links: links, copyText: copyText, box: box };
});
