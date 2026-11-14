import {
  FUTURE_COMMANDS,
  GAME_SNAPSHOT_FORMAT,
  GAME_SNAPSHOT_VERSION,
} from "./constants.js";
import { GameError } from "./errors.js";
import { GameLedger } from "./ledger.js";

function validateSeed(seed) {
  if (typeof seed !== "string" || seed.trim().length === 0) {
    throw new GameError("INVALID_SEED", "graine de session invalide");
  }
  return seed;
}

function validateTick(tick) {
  if (!Number.isSafeInteger(tick) || tick < 0) {
    throw new GameError("INVALID_TICKS", "tick de session invalide");
  }
  return tick;
}

export class GameSession {
  constructor({ seed, ledger = null, tick = 0 } = {}) {
    this.seed = validateSeed(seed);
    this.tick = validateTick(tick);
    if (ledger !== null && !(ledger instanceof GameLedger)) {
      throw new GameError("INVALID_LEDGER", "ledger de session invalide");
    }
    this.ledger = ledger ?? new GameLedger();
    this.ledger.assertValid();
  }

  static fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.format !== GAME_SNAPSHOT_FORMAT ||
        snapshot.version !== GAME_SNAPSHOT_VERSION) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de session invalide");
    }
    const ledger = GameLedger.fromSnapshot(snapshot.ledger);
    return new GameSession({ seed: snapshot.seed, tick: snapshot.tick, ledger });
  }

  snapshot() {
    return {
      format: GAME_SNAPSHOT_FORMAT,
      version: GAME_SNAPSHOT_VERSION,
      seed: this.seed,
      tick: this.tick,
      ledger: this.ledger.snapshot(),
    };
  }

  restore(snapshot) {
    const candidate = GameSession.fromSnapshot(snapshot);
    this.seed = candidate.seed;
    this.tick = candidate.tick;
    this.ledger = candidate.ledger;
    return this;
  }

  advanceTicks(count = 1) {
    validateTick(count);
    const next = this.tick + count;
    validateTick(next);
    this.tick = next;
    return this.tick;
  }

  command(command = {}) {
    if (!command || typeof command !== "object" || typeof command.type !== "string") {
      throw new GameError("INVALID_COMMAND", "commande invalide");
    }
    if (command.type === "transfer") {
      return this.ledger.transfer(command);
    }
    if (command.type === "advance") {
      return this.advanceTicks(command.ticks ?? 1);
    }
    if (FUTURE_COMMANDS.includes(command.type)) {
      throw new GameError("NOT_IMPLEMENTED", `commande non implémentée: ${command.type}`);
    }
    throw new GameError("UNKNOWN_COMMAND", `commande inconnue: ${command.type}`);
  }
}
