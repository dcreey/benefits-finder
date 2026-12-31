// The open program dataset: every file in data/programs/ follows data/schema/programs.schema.json and the rules in
// tools/validate-programs.mjs, and the validator itself catches the mistakes it's meant to.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validate, check, loadAll } from "../tools/validate-programs.mjs";

test("every program file is valid", () => {
  const { errors, count } = check();
  assert.deepEqual(errors, []);
  assert.ok(count > 600, `only ${count} programs`);
});

test("there is a file for the US, every state and DC", () => {
  const j = loadAll().map((f) => f.doc.jurisdiction);
  assert.equal(j.length, 52);
  assert.ok(j.includes("US") && j.includes("DC") && j.includes("WY"));
});

test("every state has its SNAP, Medicaid, CHIP and Marketplace records with an apply link", () => {
  for (const { doc } of loadAll()) {
    if (doc.jurisdiction === "US") continue;
    const st = doc.jurisdiction.toLowerCase();
    for (const kind of ["snap", "medicaid", "chip", "marketplace"]) {
      const p = doc.programs.find((x) => x.id === `${st}-${kind}`);
      assert.ok(p, `${st}-${kind} missing`);
      assert.ok(p.apply?.url?.startsWith("https://"), `${p.id} has no https apply link`);
    }
  }
});

test("the validator catches bad records", () => {
  const good = loadAll().find((f) => f.doc.jurisdiction === "US").doc;
  const bad = structuredClone(good);
  bad.programs[0].confidence = "sure";
  delete bad.programs[1].who;
  bad.programs[2].sources[0].url = "http://example.gov/";
  bad.programs[3].surprise = 1;
  const errors = validate(bad).join("\n");
  assert.match(errors, /confidence.*not one of/);
  assert.match(errors, /missing who/);
  assert.match(errors, /sources\[0\]\.url/);
  assert.match(errors, /unknown field surprise/);
  const dup = structuredClone(good);
  dup.programs.push(structuredClone(dup.programs[0]));
  assert.match(check([{ file: "us.json", doc: dup }]).errors.join("\n"), /id also used/);
});

test("every state and DC either has a state EITC program record or a sourced 'no state EITC' entry", () => {
  let withEitc = 0;
  let withoutEitc = 0;
  for (const { doc } of loadAll()) {
    if (doc.jurisdiction === "US") continue;
    const eitc = doc.programs.filter((p) => p.calculator?.result === "stateEitc");
    const none = (doc.not_offered || []).filter((n) => n.program === "state-eitc");
    assert.equal(eitc.length + none.length, 1, `${doc.jurisdiction}: ${eitc.length} state EITC, ${none.length} not_offered`);
    if (eitc.length) withEitc++;
    else withoutEitc++;
  }
  assert.equal(withEitc, 33);
  assert.equal(withoutEitc, 18);
});

test("'confirmed' means every source was opened by us and the apply link's last check was ok", () => {
  const files = loadAll();
  for (const p of files.flatMap((f) => f.doc.programs)) {
    if (p.confidence !== "confirmed") continue;
    assert.ok(p.sources.length && !p.sources.some((s) => s.via), `${p.id}: confirmed with a source nobody has opened`);
    if (p.apply?.url) assert.equal(p.apply.check?.result, "ok", `${p.id}: confirmed without a passing apply link check`);
  }

  // The validator (run in CI) enforces it too.
  const doc = structuredClone(files.find((f) => f.doc.jurisdiction === "TX").doc);
  const [a, b] = doc.programs.filter((p) => p.confidence === "confirmed" && p.apply?.check);
  a.sources.push({ title: "Unopened", url: "https://example.gov/", type: "agency", via: "policyengine" });
  delete b.apply.check;
  const us = files.find((f) => f.doc.jurisdiction === "US");
  const errors = check([us, { file: "tx.json", doc }]).errors;
  assert.equal(errors.length, 2, errors.join("\n"));
  assert.match(errors.join("\n"), /hasn't been opened/);
  assert.match(errors.join("\n"), /last check was missing/);
});

test("the README's program count matches the database", () => {
  const n = loadAll().reduce((sum, f) => sum + f.doc.programs.length, 0);
  const counts = [...fs.readFileSync(new URL("../README.md", import.meta.url), "utf8").matchAll(/(\d{3,}) (?:US benefit |federal, state, and local |)(?:programs|records)/g)].map((m) => Number(m[1]));
  assert.ok(counts.length >= 3);
  for (const c of counts) assert.equal(c, n);
});

test("the validator handles a checked income limit when sources is missing without throwing", () => {
  const files = loadAll();
  const us = files.find((f) => f.doc.jurisdiction === "US");
  const doc = structuredClone(files.find((f) => f.doc.jurisdiction === "TX").doc);
  const snap = doc.programs.find((p) => p.id === "tx-snap");
  delete snap.sources;
  snap.eligibility = { income_limit: { measure: "federal-poverty-guideline", percent: 165, source: "https://example.gov/", checked: "2026-12-30", by: "an AI model" } };
  const { errors } = check([us, { file: "tx.json", doc }]);
  assert.match(errors.join("\n"), /missing sources/);
  assert.match(errors.join("\n"), /income limit's page isn't in sources/);
});
