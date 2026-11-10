import { PROSPECTION_DEFAULTS } from "./constants.js";
import { PlayerKnowledge } from "./playerKnowledge.js";
import { SampleLedger } from "./sampleLedger.js";

export class ProspectionState {
  constructor({
    seed = PROSPECTION_DEFAULTS.seed,
    samples = null,
    knowledge = null,
    options = {},
    conditions = {},
    currentPeriod = null,
  } = {}) {
    if (typeof seed !== "string" || seed.length === 0) {
      throw new RangeError("seed doit être une chaîne non vide");
    }
    this.seed = seed;
    this.samples = samples ?? new SampleLedger();
    this.knowledge = knowledge ?? new PlayerKnowledge();
    this.options = { ...PROSPECTION_DEFAULTS, ...options };
    this.conditions = { ...PROSPECTION_DEFAULTS.conditions, ...conditions };
    this.currentPeriod = currentPeriod;
  }

  snapshot() {
    return {
      seed: this.seed,
      sampleCount: this.samples.length,
      knowledge: this.knowledge.snapshot(),
      options: { ...this.options },
      conditions: { ...this.conditions },
      currentPeriod: this.currentPeriod,
    };
  }

  validate() {
    const issues = [];
    const sampleValidation = this.samples.validate();
    if (!sampleValidation.ok) {
      issues.push(
        ...sampleValidation.issues.map((issue) => ({
          source: "samples",
          ...issue,
        }))
      );
    }
    const knowledgeValidation = this.knowledge.validate();
    if (!knowledgeValidation.ok) {
      issues.push(
        ...knowledgeValidation.issues.map((issue) => ({
          source: "knowledge",
          ...issue,
        }))
      );
    }
    return {
      ok: issues.length === 0,
      issues,
      samples: sampleValidation,
      knowledge: knowledgeValidation,
    };
  }
}
