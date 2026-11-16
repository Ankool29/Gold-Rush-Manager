// GRM-GEO-02C (D-27) — génération du monde de jeu, partagée par l'interface
// et les tests. Générateur n° 2 (vallée en mètres, gisements placés) ; la
// période M3 exigée par le checkpoint est jouée sans érosion, pour que le
// monde reste l'état actuel généré (voir D-26).
import { runV2Simulation, createCheckpointContext } from "../v2/index.js";

// GRM-GEO-04B3 (D-31) : nouvelles parties sur le district de 1 km
// (générateur 3). Les versions publiées restent régénérables pour relire les
// sauvegardes (D-28 : générateurs figés).
export const GAME_WORLD_VERSIONS = Object.freeze({
  2: Object.freeze({ size: 20, cellMeters: 4, generator: 2 }),
  3: Object.freeze({ size: 250, cellMeters: 4, generator: 3 }),
  // GRM-GEO-04C (D-32) : histoire géologique, gisements déductibles.
  4: Object.freeze({ size: 250, cellMeters: 4, generator: 4 }),
});
export const GAME_WORLD = GAME_WORLD_VERSIONS[4];

// GRM-GEO-04A (D-28) — descripteur du monde d'une partie. Une sauvegarde le
// conserve à la place du monde complet ; le monde est régénéré puis les
// prélèvements du journal sont rejoués. Chaque version du générateur est
// figée une fois publiée : l'empreinte vérifie qu'elle n'a pas dérivé.
export const GAME_WORLD_FORMAT = "grm-world";
export const GAME_WORLD_GENERATORS = Object.freeze(Object.keys(GAME_WORLD_VERSIONS).map(Number));

export class GameWorldError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "GameWorldError";
    this.code = code;
    this.details = details;
  }
}

export function describeGameWorld(seed, result, version = GAME_WORLD) {
  return {
    format: GAME_WORLD_FORMAT,
    generator: version.generator,
    seed: String(seed),
    size: version.size,
    cellMeters: version.cellMeters,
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
  const version = GAME_WORLD_VERSIONS[world.generator];
  if (world.size !== version.size || world.cellMeters !== version.cellMeters) {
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
export function regenerateGameWorldWithTerrain(world) {
  const descriptor = normalizeGameWorld(world);
  const { result, context } = generateGameWorld(descriptor.seed, descriptor.generator);
  if (result.summary.fingerprint !== descriptor.fingerprint) {
    throw new GameWorldError("WORLD_MISMATCH", "le monde régénéré diffère du monde sauvegardé", {
      expected: descriptor.fingerprint,
      actual: result.summary.fingerprint,
    });
  }
  return { context, terrain: result.terrain };
}

export function regenerateGameWorld(world) {
  return regenerateGameWorldWithTerrain(world).context;
}

export function generateGameWorld(seed, generator = GAME_WORLD.generator) {
  const version = GAME_WORLD_VERSIONS[generator];
  if (!version) {
    throw new GameWorldError("UNSUPPORTED_GENERATOR", `générateur ${generator} non pris en charge`);
  }
  const result = runV2Simulation({
    seed,
    size: version.size,
    cellMeters: version.cellMeters,
    periods: 1,
    validateEachPeriod: false,
    terrain: { generator: version.generator },
    erosion: { baseDepth: 0, lateralFraction: 0 },
  });
  // Sans dépôt, la géologie reste à la période 0 : le checkpoint suit la
  // période de l'érosion (M3).
  const context = createCheckpointContext(
    { ...result, sediment: result.erosion.sediment },
    { phase: "afterM3", period: result.erosion.currentPeriod }
  );
  return { result, context, world: describeGameWorld(seed, result, version) };
}
