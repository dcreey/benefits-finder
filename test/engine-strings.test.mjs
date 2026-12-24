// Every step, note, name and summary key the rules engine produces has English and Spanish text.
import test from "node:test";
import assert from "node:assert/strict";
import { engine, readJSON } from "./load.mjs";
import { allStrings } from "../tools/strings.mjs";

test("engine text keys exist in English and Spanish", () => {
  const S = allStrings();
  const E = engine();
  const keys = new Set();
  for (const file of ["test/fixtures/golden-states.json", "test/fixtures/golden-state-eitc.json", "test/fixtures/golden-state-ctc.json"]) {
    for (const c of readJSON(file).cases) {
      for (const r of E.estimate(c.household).results) {
        for (const s of r.steps) keys.add(s.key);
        for (const n of r.notes) keys.add(n);
        if (r.nameKey) keys.add(r.nameKey);
        keys.add(r.summaryKey || `program.${r.program}.summary`);
      }
    }
  }
  const missing = [...keys].filter((k) => !(k in S.en) || !(k in S.es));
  assert.deepEqual(missing, []);
});
