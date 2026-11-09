import { mkdirSync, writeFileSync } from "node:fs";
import { generateWorld } from "../src/pipeline.js";
import { buildReference } from "../src/audit/reference.js";

const outUrl = new URL("../audit/legacy-reference.json", import.meta.url);
const reference = buildReference(generateWorld);

mkdirSync(new URL("../audit/", import.meta.url), { recursive: true });
writeFileSync(outUrl, JSON.stringify(reference, null, 2) + "\n");

console.log(
  `Référence legacy écrite: ${outUrl.pathname} ` +
  `(${Object.keys(reference.seeds).length} graines)`
);
