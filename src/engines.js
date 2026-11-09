import { generateWorldLegacy } from "./legacy/generator.js";
import { generateWorldV2 } from "./v2/generator.js";

export const DEFAULT_ENGINE = "legacy";

export const ENGINES = Object.freeze({
  legacy: generateWorldLegacy,
  v2: generateWorldV2,
});

export function listEngines() {
  return Object.keys(ENGINES);
}

export function resolveEngine(engine = DEFAULT_ENGINE) {
  const name = String(engine ?? DEFAULT_ENGINE);
  const generate = ENGINES[name];
  if (!generate) {
    throw new Error(
      `Moteur inconnu: "${name}". Moteurs disponibles: ${listEngines().join(", ")}.`
    );
  }
  return { name, generate };
}
