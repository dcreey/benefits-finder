#!/usr/bin/env node
// Validates data/programs/*.json against data/schema/programs.schema.json and cross-file rules.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "data/schema/programs.schema.json"), "utf8"));

const typeOf = (v) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v === "number" && Number.isInteger(v) ? "integer" : typeof v);

export function validate(value, schema = SCHEMA, where = "$", errors = []) {
  if (schema.$ref) return validate(value, SCHEMA.$defs[schema.$ref.replace("#/$defs/", "")], where, errors);
  const t = typeOf(value);
  if (schema.type && schema.type !== t && !(schema.type === "number" && t === "integer")) {
    errors.push(`${where}: expected ${schema.type}, got ${t}`);
    return errors;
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
    const jLower = String(doc.jurisdiction).toLowerCase();
    if (`${jLower}.json` !== file) errors.push(`${file}: jurisdiction ${doc.jurisdiction} doesn't match the file name`);
    for (const [i, p] of (doc.programs || []).entries()) {
      const at = `${file} programs[${i}] (${p.id})`;
      const sources = p.sources || [];
      if (ids.has(p.id)) errors.push(`${at}: id also used in ${ids.get(p.id)}`);
      ids.set(p.id, file);
      if (p.jurisdiction !== doc.jurisdiction) errors.push(`${at}: jurisdiction ${p.jurisdiction} in the ${doc.jurisdiction} file`);
      if (p.id && !p.id.startsWith(`${jLower}-`)) errors.push(`${at}: id must start with ${jLower}-`);
      if (p.federal_program && !federal.has(p.federal_program)) errors.push(`${at}: federal_program ${p.federal_program} isn't a federal record`);
      if (p.calculator?.estimates && !p.calculator.result) errors.push(`${at}: estimates is true but there is no result key`);
      if (p.confidence === "confirmed" && p.apply?.url && p.apply.check?.result !== "ok") errors.push(`${at}: confirmed, but its apply link's last check was ${p.apply.check?.result || "missing"}`);
      if (p.confidence === "confirmed" && sources.some((s) => s.via)) errors.push(`${at}: confirmed, but a source marked "via" hasn't been opened by us`);
      const il = p.eligibility?.income_limit;
      if (il && [il.source, il.checked, il.by].some(Boolean) && !(il.source && il.checked && il.by)) errors.push(`${at}: an income limit's source, checked and by go together`);
      if (il?.checked && !sources.some((s) => s.url === il.source && !s.via)) errors.push(`${at}: the income limit's page isn't in sources`);
      if (p.confidence !== "unconfirmed" && !sources.some((s) => !s.via) && !p.apply?.url) errors.push(`${at}: ${p.confidence} needs a source we checked (one without "via")`);
    }
  }
  return { errors, count: ids.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors, count } = check();
  for (const e of errors) console.error(e);
  console.log(`${count} programs, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
