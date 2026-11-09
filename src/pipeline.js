import { DEFAULT_ENGINE, resolveEngine } from "./engines.js";

export { DEFAULT_ENGINE, listEngines, resolveEngine } from "./engines.js";

export function generateWorld(overrides = {}) {
  const { engine = DEFAULT_ENGINE, ...generatorOverrides } = overrides;
  const resolved = resolveEngine(engine);
  const world = resolved.generate(generatorOverrides);
  world.engine = resolved.name;
  return world;
}
