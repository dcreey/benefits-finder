// Loads the engine with the same parameter and geography files the iPhone app bundles.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../rules/engine.js";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RESOURCES = path.join(ROOT, "BenefitsKit/Sources/BenefitsKit/Resources");
export const readJSON = (p) => JSON.parse(fs.readFileSync(path.isAbsolute(p) ? p : path.join(ROOT, p), "utf8"));

let cached;
export function engine() {
  cached ??= new Engine(readJSON(path.join(RESOURCES, "policyengine-parameters.json")), readJSON(path.join(RESOURCES, "aca-geography.json")));
  return cached;
}
