#!/usr/bin/env node
// Checks every file in data/programs/ against data/schema/programs.schema.json, plus the rules a schema can't say:
// ids are unique across all files and start with the file's jurisdiction, federal_program names a federal record,
// a record the calculator estimates names its result, a confirmed record has only sources we opened and an apply link
// whose last check was ok, and every link is https.
// Usage: node tools/validate-programs.mjs   (exit 1 on any error). No dependencies: it implements the part of
// JSON Schema 2020-12 the schema uses (type, enum, const, required, properties, additionalProperties, items,
// minItems, uniqueItems, minLength, pattern, minimum, exclusiveMinimum, $ref to #/$defs).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "data/schema/programs.schema.json"), "utf8"));

function typeOf(v) {
  if (Array.isArray(v)) return "array";
  if (v === null) return "null";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

export function validate(value, schema = SCHEMA, where = "$", errors = []) {
  if (schema.$ref) {
    const name = schema.$ref.replace("#/$defs/", "");
    return validate(value, SCHEMA.$defs[name], where, errors);
  }
  const t = typeOf(value);
  if (schema.type) {
    const ok = schema.type === t || (schema.type === "number" && t === "integer");
    if (!ok) { errors.push(`${where}: expected ${schema.type}, got ${t}`); return errors; }
  }
  if ("const" in schema && value !== schema.const) errors.push(`${where}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${where}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  if (t === "string") {
    if (schema.minLength && value.length < schema.minLength) errors.push(`${where}: shorter than ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${where}: ${JSON.stringify(value)} doesn't match ${schema.pattern}`);
  }
  if (t === "number" || t === "integer") {
    if ("minimum" in schema && value < schema.minimum) errors.push(`${where}: below ${schema.minimum}`);
    if ("exclusiveMinimum" in schema && value <= schema.exclusiveMinimum) errors.push(`${where}: must be above ${schema.exclusiveMinimum}`);
  }
  if (t === "array") {
    if (schema.minItems && value.length < schema.minItems) errors.push(`${where}: needs at least ${schema.minItems} items`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) errors.push(`${where}: items must be unique`);
    if (schema.items) value.forEach((v, i) => validate(v, schema.items, `${where}[${i}]`, errors));
  }
  if (t === "object") {
    for (const k of schema.required || []) if (!(k in value)) errors.push(`${where}: missing ${k}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties && k in schema.properties) validate(v, schema.properties[k], `${where}.${k}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${where}: unknown field ${k}`);
    }
  }
  return errors;
}

export function loadAll(dir = path.join(ROOT, "data/programs")) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => ({ file: f, doc: JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) }));
}

export function check(files = loadAll()) {
  const errors = [];
  const ids = new Map();
  const federal = new Set((files.find((f) => f.doc.jurisdiction === "US")?.doc.programs || []).map((p) => p.id));
  for (const { file, doc } of files) {
    for (const e of validate(doc)) errors.push(`${file} ${e}`);
    if (`${doc.jurisdiction}`.toLowerCase() + ".json" !== file) errors.push(`${file}: jurisdiction ${doc.jurisdiction} doesn't match the file name`);
    for (const [i, p] of (doc.programs || []).entries()) {
      const at = `${file} programs[${i}] (${p.id})`;
      if (ids.has(p.id)) errors.push(`${at}: id also used in ${ids.get(p.id)}`);
      ids.set(p.id, file);
      if (p.jurisdiction !== doc.jurisdiction) errors.push(`${at}: jurisdiction ${p.jurisdiction} in the ${doc.jurisdiction} file`);
      if (p.id && !p.id.startsWith(`${String(doc.jurisdiction).toLowerCase()}-`)) errors.push(`${at}: id must start with ${String(doc.jurisdiction).toLowerCase()}-`);
      if (p.federal_program && !federal.has(p.federal_program)) errors.push(`${at}: federal_program ${p.federal_program} isn't a federal record`);
      if (p.calculator?.estimates && !p.calculator.result) errors.push(`${at}: estimates is true but there is no result key`);
      if (p.confidence === "confirmed" && p.apply?.url && p.apply.check?.result !== "ok") errors.push(`${at}: confirmed, but its apply link's last check was ${p.apply.check?.result || "missing"}`);
      if (p.confidence === "confirmed" && (p.sources || []).some((s) => s.via)) errors.push(`${at}: confirmed, but a source marked "via" hasn't been opened by us`);
      const il = p.eligibility?.income_limit;
      if (il && [il.source, il.checked, il.by].some(Boolean) && !(il.source && il.checked && il.by)) errors.push(`${at}: an income limit's source, checked and by go together`);
      if (il?.checked && !p.sources.some((s) => s.url === il.source && !s.via)) errors.push(`${at}: the income limit's page isn't in sources`);
      if (p.confidence !== "unconfirmed" && !(p.sources || []).some((s) => !s.via) && !p.apply?.url) errors.push(`${at}: ${p.confidence} needs a source we checked (one without "via")`);
    }
  }
  return { errors, count: ids.size };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { errors, count } = check();
  for (const e of errors) console.error(e);
  console.log(`${count} programs, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
