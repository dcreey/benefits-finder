// The open program dataset: every file in data/programs/ follows data/schema/programs.schema.json and the rules in
// tools/validate-programs.mjs, and the validator itself catches the mistakes it's meant to.
import test from "node:test";
import assert from "node:assert/strict";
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
