// Benefits Finder (web) — reads the PolicyEngine US parameters exported by
// tools/policyengine-reference/export_parameters.py (the same JSON file the iPhone app bundles).
//
// Copyright (C) 2026 Useful AI Lab contributors. The parameter values are from policyengine-us,
// Copyright (C) PolicyEngine. Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
// JavaScript port of BenefitsKit/Sources/BenefitsKit/Parameters/ParameterStore.swift.

export class ParameterError extends Error {}

/** Infinity is stored in the JSON as the strings "inf" and "-inf". */
function revive(value) {
  if (value === "inf") return Infinity;
  if (value === "-inf") return -Infinity;
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v);
    return out;
  }
  return value;
}

function asNumber(v) {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
}

/** A bracket scale (PolicyEngine's single-amount and marginal-rate `calc`). */
export class Scale {
  constructor(thresholds, amounts = [], rates = []) {
    this.thresholds = thresholds;
    this.amounts = amounts;
    this.rates = rates;
  }
  /** The amount of the last threshold at or below x. With rightClosed, x equal to a threshold falls below it. */
  amount(x, rightClosed = false) {
    let result = 0;
    for (let i = 0; i < this.thresholds.length; i++) {
      const t = this.thresholds[i];
      if (rightClosed ? x > t : x >= t) result = this.amounts[i];
      else break;
    }
    return result;
  }
  marginal(x) {
    let total = 0;
    for (let i = 0; i < this.thresholds.length; i++) {
      const t = this.thresholds[i];
      if (!(x > t)) continue;
      const upper = i + 1 < this.thresholds.length ? this.thresholds[i + 1] : Infinity;
      total += (Math.min(x, upper) - t) * this.rates[i];
    }
    return total;
  }
}

/** The parameter tree on one date. */
export class Snapshot {
  constructor(date, root) {
    this.date = date;
    this.root = root;
  }
  node(path) {
    let current = this.root;
    for (const part of path.split(".")) {
      if (!current || typeof current !== "object" || Array.isArray(current) || !(part in current)) {
        throw new ParameterError(`Missing parameter ${path} on ${this.date}`);
      }
      current = current[part];
    }
    return current;
  }
  has(path) {
    try { this.node(path); return true; } catch { return false; }
  }
  number(path) {
    const d = asNumber(this.node(path));
    if (d === null) throw new ParameterError(`Parameter ${path} has an unexpected type`);
    return d;
  }
  /** number(path), or `fallback` if it is missing (Swift's `(try? p.number(...)) ?? fallback`). */
  numberOr(path, fallback) {
    try { return this.number(path); } catch { return fallback; }
  }
  bool(path) { return this.number(path) !== 0; }
  boolOr(path, fallback) {
    try { return this.bool(path); } catch { return fallback; }
  }
  strings(path) {
    const n = this.node(path);
    if (!Array.isArray(n)) throw new ParameterError(`Parameter ${path} has an unexpected type`);
    return n.filter((s) => typeof s === "string");
  }
  numbers(path) {
    const n = this.node(path);
    if (!Array.isArray(n)) throw new ParameterError(`Parameter ${path} has an unexpected type`);
    return n.map((v) => {
      const d = asNumber(v);
      if (d === null) throw new ParameterError(`Parameter ${path} has an unexpected type`);
      return d;
    });
  }
  scale(path) {
    const o = this.node(path);
    if (!o || typeof o !== "object" || !Array.isArray(o.thresholds)) throw new ParameterError(`Parameter ${path} has an unexpected type`);
    const list = (k) => (Array.isArray(o[k]) ? o[k].map((v) => asNumber(v) ?? 0) : []);
    return new Scale(o.thresholds.map((v) => asNumber(v) ?? 0), list("amounts"), list("rates"));
  }
}

export class ParameterBundle {
  constructor(json) {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    this.meta = raw.meta;
    this.periods = raw.periods;
    this.snapshots = {};
    for (const [date, tree] of Object.entries(raw.snapshots)) this.snapshots[date] = new Snapshot(date, revive(tree));
  }
  on(date) {
    const s = this.snapshots[date];
    if (!s) throw new ParameterError(`No parameter snapshot for ${date}`);
    return s;
  }
}
