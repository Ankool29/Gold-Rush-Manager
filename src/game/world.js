// GRM-GEO-02C (D-27) — génération du monde de jeu, partagée par l'interface
// et les tests. Générateur n° 2 (vallée en mètres, gisements placés) ; la
// période M3 exigée par le checkpoint est jouée sans érosion, pour que le
// monde reste l'état actuel généré (voir D-26).
import { runV2Simulation, createCheckpointContext } from "../v2/index.js";

export const GAME_WORLD = Object.freeze({
  size: 20,
  cellMeters: 4,
  generator: 2,
});

// GRM-GEO-04A (D-28) — descripteur du monde d'une partie. Une sauvegarde le
// conserve à la place du monde complet ; le monde est régénéré puis les
// prélèvements du journal sont rejoués. Chaque version du générateur est
// figée une fois publiée : l'empreinte vérifie qu'elle n'a pas dérivé.
export const GAME_WORLD_FORMAT = "grm-world";
export const GAME_WORLD_GENERATORS = Object.freeze([2]);

export class GameWorldError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "GameWorldError";
    this.code = code;
    this.details = details;
  }
}

export function describeGameWorld(seed, result) {
  return {
    format: GAME_WORLD_FORMAT,
    generator: GAME_WORLD.generator,
    seed: String(seed),
    size: GAME_WORLD.size,
    cellMeters: GAME_WORLD.cellMeters,
    fingerprint: result.summary.fingerprint,
  };
}

export function normalizeGameWorld(world) {
  if (!world || typeof world !== "object" || world.format !== GAME_WORLD_FORMAT) {
    throw new GameWorldError("INVALID_WORLD", "descripteur de monde invalide");
  }
  if (!GAME_WORLD_GENERATORS.includes(world.generator)) {
    throw new GameWorldError("UNSUPPORTED_GENERATOR", `générateur ${world.generator} non pris en charge`);
  }
  if (world.size !== GAME_WORLD.size || world.cellMeters !== GAME_WORLD.cellMeters) {
    throw new GameWorldError("INVALID_WORLD", "dimensions du monde non prises en charge");
  }
  if (typeof world.seed !== "string" || world.seed.length === 0 ||
      typeof world.fingerprint !== "string" || world.fingerprint.length === 0) {
    throw new GameWorldError("INVALID_WORLD", "graine ou empreinte du monde invalide");
  }
  return { format: GAME_WORLD_FORMAT, generator: world.generator, seed: world.seed,
    size: world.size, cellMeters: world.cellMeters, fingerprint: world.fingerprint };
}

// Régénère le monde d'origine décrit par `world` et vérifie son empreinte.
export function regenerateGameWorld(world) {
  const descriptor = normalizeGameWorld(world);
  const { result, context } = generateGameWorld(descriptor.seed);
  if (result.summary.fingerprint !== descriptor.fingerprint) {
    throw new GameWorldError("WORLD_MISMATCH", "le monde régénéré diffère du monde sauvegardé", {
      expected: descriptor.fingerprint,
      actual: result.summary.fingerprint,
    });
  }
  return context;
}

export function generateGameWorld(seed) {
  const result = runV2Simulation({
    seed,
    size: GAME_WORLD.size,
    cellMeters: GAME_WORLD.cellMeters,
    periods: 1,
    validateEachPeriod: false,
    terrain: { generator: GAME_WORLD.generator },
    erosion: { baseDepth: 0, lateralFraction: 0 },
  });
  // Sans dépôt, la géologie reste à la période 0 : le checkpoint suit la
  // période de l'érosion (M3).
  const context = createCheckpointContext(
    { ...result, sediment: result.erosion.sediment },
    { phase: "afterM3", period: result.erosion.currentPeriod }
  );
  return { result, context, world: describeGameWorld(seed, result) };
}
