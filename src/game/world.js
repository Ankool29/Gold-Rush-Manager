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
  return { result, context };
}
