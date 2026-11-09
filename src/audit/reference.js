import { fingerprintWorld } from "./fingerprint.js";

export const LEGACY_REFERENCE_SEEDS = Object.freeze([
  "yukon-1901",
  "bonanza-creek-42",
  "klondike-1898",
  "eldorado-7",
  "fortymile-3",
]);

export function buildReference(generate, seeds = LEGACY_REFERENCE_SEEDS) {
  const reference = {
    schemaVersion: 1,
    engine: "legacy",
    seeds: {},
  };
  for (const seed of seeds) {
    const world = generate({ seed, engine: "legacy" });
    reference.seeds[seed] = fingerprintWorld(world);
  }
  return reference;
}
