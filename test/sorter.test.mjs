// Sorting without AI: order and filter only, never a verdict, and nothing dropped silently.
import test from "node:test";
import assert from "node:assert/strict";
import { loadAll } from "../tools/validate-programs.mjs";
import { GROUPS, arrange, groupsOf } from "../site/sorter.js";

const items = [
  { id: "snap", groups: [], categories: ["food"] },
  { id: "wic", groups: ["children", "baby"], categories: ["food"] },
  { id: "csfp", groups: ["older"], categories: ["food"] },
  { id: "liheap", groups: [], categories: ["energy"] },
];
const ids = (r) => [r.first.map((i) => i.id), r.later.map((i) => i.id)];

test("chosen people come first, then programs for anyone, then the rest", () => {
  assert.deepEqual(ids(arrange(items, { groups: ["older"], categories: [] })), [["csfp", "snap", "liheap"], ["wic"]]);
  assert.deepEqual(ids(arrange(items, { groups: ["older"], categories: ["food"] })), [["csfp", "snap"], ["wic"]]);
});
test("with no people chosen nothing is set aside, and no answers changes nothing", () => {
  assert.deepEqual(ids(arrange(items, { groups: [], categories: ["food"] })), [["snap", "wic", "csfp"], []]);
  assert.deepEqual(arrange(items, { groups: [], categories: [] }).first, items);
});
test("groups are known ones, and programs for anyone have none", () => {
  const all = Object.fromEntries(loadAll().flatMap(({ doc }) => doc.programs).map((p) => [p.id, p]));
  for (const p of Object.values(all)) for (const g of groupsOf(p)) assert.ok(GROUPS[g], `${p.id}: ${g}`);
  for (const id of ["us-snap", "us-medicaid", "us-liheap", "us-eitc", "oh-snap"]) assert.deepEqual(groupsOf(all[id]), [], id);
  assert.deepEqual(groupsOf(all["us-va-health-care"]), ["veteran"]);
});
