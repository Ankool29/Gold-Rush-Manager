import { checkNumericTotals, requireStock, requireGrid } from "./numericValidation.js";
import { StrataStore } from "./strataStore.js";
import { EventLog } from "./events.js";
import {
  EVENT_TYPE,
  LITHO,
  MATERIAL_PROPERTIES,
  PROCESS,
  TOLERANCE,
} from "./constants.js";

const UINT32_MAX = 0xffffffff;

export function emptyReturnedBudget() {
  return { count: 0, bulkVolume: 0, solidVolume: 0, goldFine: 0, goldCoarse: 0 };
}

export class GeologyState {
  constructor({
    size,
    cellMeters = 1,
    bedrockTop,
    strata,
    events,
    currentPeriod = 0,
  } = {}) {
    requireGrid(size, cellMeters);
    if (!Number.isInteger(size) || size <= 0) {
      throw new RangeError("size doit être un entier positif");
    }
    if (!Number.isFinite(cellMeters) || cellMeters <= 0) {
      throw new RangeError("cellMeters doit être un nombre fini > 0");
    }
    validateUint32(currentPeriod, "currentPeriod");

    this.size = size;
    this.cellCount = size * size;
    this.cellMeters = cellMeters;
    this.cellArea = cellMeters * cellMeters;
    this.currentPeriod = currentPeriod;

    if (bedrockTop == null) {
      this.bedrockTop = new Float64Array(this.cellCount);
    } else {
      if (bedrockTop.length !== this.cellCount) {
        throw new RangeError("bedrockTop doit avoir size * size éléments");
      }
      this.bedrockTop = Float64Array.from(bedrockTop);
      if (!this.bedrockTop.every(Number.isFinite)) throw new RangeError("altitude non finie");
    }

    this.strata = strata ?? new StrataStore({ size, cellMeters });
    if (this.strata.cellCount !== this.cellCount) {
      throw new RangeError("strata ne correspond pas à la taille de l'état");
    }
    if (Math.abs(this.strata.cellArea - this.cellArea) > TOLERANCE.volume) {
      throw new RangeError("strata et GeologyState n'ont pas la même surface de cellule");
    }

    this.events = events ?? new EventLog();
    this.events.bindCellCount(this.cellCount);
    let maxEventId = -1;
    let maxPeriod = this.currentPeriod;
    this.strata.forEachStratum((index) => {
      if (this.strata.eventId[index] > maxEventId) {
        maxEventId = this.strata.eventId[index];
      }
      if (this.strata.period[index] > maxPeriod) {
        maxPeriod = this.strata.period[index];
      }
    });
    if (maxEventId >= this.events.nextId) this.events.nextId = maxEventId + 1;
    this.currentPeriod = maxPeriod;

    this.surface = new Float64Array(this.cellCount);
    this.budgets = {
      sediment: {
        depositedBulkVolume: 0,
        depositedSolidVolume: 0,
        erodedBulkVolume: 0,
        erodedSolidVolume: 0,
      },
      gold: {
        depositedFine: 0,
        depositedCoarse: 0,
        erodedFine: 0,
        erodedCoarse: 0,
        sourceReleasedFine: 0,
        sourceReleasedCoarse: 0,
      },
      bedrock: {
        erodedBulkVolume: 0,
        erodedSolidVolume: 0,
        erodedMass: 0,
      },
      sample: {
        count: 0,
        removedBulkVolume: 0,
        removedSolidVolume: 0,
        removedMass: 0,
        removedGoldFine: 0,
        removedGoldCoarse: 0,
      },
      // GRM-GEO-05 (D-34) : matériau prélevé puis remis en place (remblais).
      returned: emptyReturnedBudget(),
    };

    const initial = this.strata.totals();
    this.budgets.sediment.depositedBulkVolume = initial.bulkVolume;
    this.budgets.sediment.depositedSolidVolume = initial.solidVolume;
    this.budgets.gold.depositedFine = initial.goldFine;
    this.budgets.gold.depositedCoarse = initial.goldCoarse;

    this.recomputeAllSurfaces();
  }

  // GRM-GEO-05 (D-34) : remet en place du matériau précédemment prélevé
  // (`extractMaterial`), sous forme de remblai. Le dépôt est crédité comme tout
  // dépôt ; le budget `returned` le distingue pour que le bilan de l'or compte
  // « prélevé − restitué ». Tout ou rien.
  returnMaterial(cell, deposit) {
    if (!deposit || deposit.process !== PROCESS.FILL) {
      throw new RangeError("un remblai porte le processus FILL");
    }
    const returned = this.budgets.returned ?? emptyReturnedBudget();
    const bulk = deposit.thickness * this.cellArea;
    const next = {
      count: returned.count + 1,
      bulkVolume: returned.bulkVolume + bulk,
      solidVolume: returned.solidVolume + bulk * (1 - Math.fround(deposit.porosity ?? 0)),
      goldFine: returned.goldFine + (deposit.goldFine ?? 0),
      goldCoarse: returned.goldCoarse + (deposit.goldCoarse ?? 0),
    };
    for (const [key, value] of Object.entries(next)) requireStock(value, `restitué ${key}`);
    const record = this.addDeposit(cell, deposit);
    this.budgets.returned = next;
    return record;
  }

  advanceTo(period) {
    validateUint32(period, "period");
    if (period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période courante ${this.currentPeriod}`
      );
    }
    this.currentPeriod = period;
    return this.currentPeriod;
  }

  addDeposit(cell, deposit) {
    this._validateCell(cell);
    if (!deposit || typeof deposit !== "object") {
      throw new TypeError("dépôt invalide");
    }

    const period = deposit.period ?? this.currentPeriod;
    const eventId = deposit.eventId ?? this.events.nextId;
    this.strata._validateStratum({eventId,period,process:deposit.process,litho:deposit.litho,
      thickness:deposit.thickness,porosity:deposit.porosity??0,
      goldFine:deposit.goldFine??0,goldCoarse:deposit.goldCoarse??0});
    // Preflight only this deposit and its counters before any pool/event write.
    const bulk = requireStock(deposit.thickness * this.cellArea, "volume apparent");
    const solid = requireStock(bulk * (1 - Math.fround(deposit.porosity ?? 0)), "volume solide");
    const nextBudgets = [
      [this.budgets.sediment, "depositedBulkVolume", bulk],
      [this.budgets.sediment, "depositedSolidVolume", solid],
      [this.budgets.gold, "depositedFine", deposit.goldFine ?? 0],
      [this.budgets.gold, "depositedCoarse", deposit.goldCoarse ?? 0],
    ];
    for (const [group, key, amount] of nextBudgets) requireStock(group[key] + amount, key);
    if (!Number.isFinite(this.computeSurface(cell) + deposit.thickness)) throw new RangeError("surface résultante non finie");
    const st = this.strata, fields = ["eventId","period","process","litho","thickness","porosity","goldFine","goldCoarse","next"];
    const pool = {count:st.count,capacity:st.capacity,freeTop:st.freeTop,top:st.top[cell]};
    const index = st.freeTop >= 0 ? st.freeTop : st.count;
    const arrays = fields.map(k=>st[k]), values = arrays.map(a=>a[index]);
    const eventLength = this.events.length, nextId = this.events.nextId;
    const savedSurface=this.surface[cell], savedPeriod=this.currentPeriod;
    const savedBudgets=nextBudgets.map(([group,key])=>group[key]);
    let record;
    try {
      record = this.strata.push(cell, {
        eventId,
        period,
        process: deposit.process,
        litho: deposit.litho,
        thickness: deposit.thickness,
        porosity: deposit.porosity ?? 0,
        goldFine: deposit.goldFine ?? 0,
        goldCoarse: deposit.goldCoarse ?? 0,
      });

      if (deposit.eventId == null || !this.events.get(deposit.eventId)) {
        this.events.add(
          {
            ...(deposit.eventData ?? {}),
            type: EVENT_TYPE.DEPOSIT,
            period,
            cell,
            process: record.process,
            litho: record.litho,
            thickness: record.thickness,
            porosity: record.porosity,
            goldFine: record.goldFine,
            goldCoarse: record.goldCoarse,
          },
          eventId
        );
      }

    this._refreshSurface(cell);
    this._touchPeriod(period);

    const bulkVolume = record.thickness * this.cellArea;
    this.budgets.sediment.depositedBulkVolume += bulkVolume;
    this.budgets.sediment.depositedSolidVolume +=
      bulkVolume * (1 - record.porosity);
    this.budgets.gold.depositedFine += record.goldFine;
    this.budgets.gold.depositedCoarse += record.goldCoarse;

    } catch (error) {
      fields.forEach((k,i)=>{st[k]=arrays[i];if(index<pool.capacity)st[k][index]=values[i];});
      st.count=pool.count;st.capacity=pool.capacity;st.freeTop=pool.freeTop;st.top[cell]=pool.top;
      for(const e of this.events.events.slice(eventLength))this.events.byId.delete(e.id);
      this.events.events.length=eventLength;this.events.nextId=nextId;
      this.surface[cell]=savedSurface;this.currentPeriod=savedPeriod;
      nextBudgets.forEach(([group,key],i)=>{group[key]=savedBudgets[i];});
      throw error;
    }

    return record;
  }

  erode(cell, thickness, options = {}) {
    this._validateCell(cell);
    if (!Number.isFinite(thickness) || thickness < 0) {
      throw new RangeError("thickness doit être un nombre fini >= 0");
    }

    const period = options.period ?? this.currentPeriod;
    validateUint32(period, "period");
    const top = this.strata.peek(cell);
    if (top && period < top.period) {
      throw new RangeError(
        `la période d'érosion ${period} est antérieure à la strate sommitale ${top.period}`
      );
    }

    const result = this.strata.erode(cell, thickness);

    let erosionEventId = null;
    if (result.removedThickness > 0 || result.removedStrata.length > 0) {
      const event = this.events.add({
        type: EVENT_TYPE.EROSION,
        period,
        cell,
        requestedThickness: result.requestedThickness,
        removedThickness: result.removedThickness,
        removedGoldFine: result.removedGoldFine,
        removedGoldCoarse: result.removedGoldCoarse,
        removedBulkVolume: result.removedBulkVolume,
        removedSolidVolume: result.removedSolidVolume,
        removedStratumCount: result.removedStratumCount,
        fullyRemovedCount: result.fullyRemovedCount,
        unmetThickness: result.unmetThickness,
      });
      erosionEventId = event.id;
    }

    let unconformityEventId = null;
    if (options.recordUnconformity !== false && result.fullyRemovedCount > 0) {
      const event = this.events.add({
        type: EVENT_TYPE.UNCONFORMITY,
        period,
        cell,
        removedThickness: result.removedThickness,
        removedGoldFine: result.removedGoldFine,
        removedGoldCoarse: result.removedGoldCoarse,
      });
      this.recordUnconformity(cell, {
        period,
        eventId: event.id,
        removedThickness: result.removedThickness,
        removedGoldFine: result.removedGoldFine,
        removedGoldCoarse: result.removedGoldCoarse,
      });
      unconformityEventId = event.id;
    }

    this._refreshSurface(cell);
    this._touchPeriod(period);

    this.budgets.sediment.erodedBulkVolume += result.removedBulkVolume;
    this.budgets.sediment.erodedSolidVolume += result.removedSolidVolume;
    this.budgets.gold.erodedFine += result.removedGoldFine;
    this.budgets.gold.erodedCoarse += result.removedGoldCoarse;

    return {
      ...result,
      erosionEventId,
      unconformityEventId,
    };
  }

  erodeBedrock(cell, thickness, options = {}) {
    this._validateCell(cell);
    if (!Number.isFinite(thickness) || thickness < 0) {
      throw new RangeError("thickness doit être un nombre fini >= 0");
    }

    const period = options.period ?? this.currentPeriod;
    validateUint32(period, "period");
    const top = this.strata.peek(cell);
    if (top && period < top.period) {
      throw new RangeError(
        `la période d'érosion de roche mère ${period} est antérieure à la strate sommitale ${top.period}`
      );
    }
    if (thickness <= TOLERANCE.thickness) {
      return {
        requestedThickness: thickness,
        removedThickness: 0,
        removedBulkVolume: 0,
        removedSolidVolume: 0,
        removedMass: 0,
        removedGoldFine: 0,
        removedGoldCoarse: 0,
        erosionEventId: null,
        bedrockTop: this.bedrockTop[cell],
      };
    }

    const before = this.bedrockTop[cell];
    const after = before - thickness;
    const removedThickness = before - after;
    if (!(removedThickness > 0)) {
      return {
        requestedThickness: thickness,
        removedThickness: 0,
        removedBulkVolume: 0,
        removedSolidVolume: 0,
        removedMass: 0,
        removedGoldFine: 0,
        removedGoldCoarse: 0,
        erosionEventId: null,
        bedrockTop: before,
      };
    }

    const bulkVolume = removedThickness * this.cellArea;
    const solidVolume = bulkVolume;
    const density = MATERIAL_PROPERTIES[LITHO.BEDROCK].grainDensity;
    const mass = solidVolume * density;

    if (!Number.isFinite(after)) throw new RangeError("altitude non finie");
    for (const [key,value] of Object.entries({erodedBulkVolume:bulkVolume,erodedSolidVolume:solidVolume,erodedMass:mass})) {
      requireStock(value,key); requireStock(this.budgets.bedrock[key]+value,key);
    }
    const savedSurface=this.surface[cell], savedPeriod=this.currentPeriod;
    const savedBudget={...this.budgets.bedrock}, eventLength=this.events.length, nextId=this.events.nextId;
    try {
    this.bedrockTop[cell] = after;
    const event = this.events.add({
      type: EVENT_TYPE.BEDROCK_EROSION,
      period,
      cell,
      requestedThickness: thickness,
      removedThickness,
      removedBulkVolume: bulkVolume,
      removedSolidVolume: solidVolume,
      removedMass: mass,
      removedGoldFine: 0,
      removedGoldCoarse: 0,
    });

    this._refreshSurface(cell);
    this._touchPeriod(period);

    this.budgets.bedrock.erodedBulkVolume += bulkVolume;
    this.budgets.bedrock.erodedSolidVolume += solidVolume;
    this.budgets.bedrock.erodedMass += mass;

    return {
      requestedThickness: thickness,
      removedThickness,
      removedBulkVolume: bulkVolume,
      removedSolidVolume: solidVolume,
      removedMass: mass,
      removedGoldFine: 0,
      removedGoldCoarse: 0,
      erosionEventId: event.id,
      bedrockTop: this.bedrockTop[cell],
    };
    } catch(error) {
      this.bedrockTop[cell]=before;this.surface[cell]=savedSurface;this.currentPeriod=savedPeriod;
      Object.assign(this.budgets.bedrock,savedBudget);
      for(const e of this.events.events.slice(eventLength))this.events.byId.delete(e.id);
      this.events.events.length=eventLength;this.events.nextId=nextId;
      throw error;
    }
  }

  extractMaterial(cell, { volume, sampleArea, period, reason, tool, conditions } = {}) {
    this._validateCell(cell);
    if (!Number.isFinite(volume) || volume <= 0) {
      throw new RangeError("volume doit être un nombre fini > 0");
    }
    if (!Number.isFinite(sampleArea) || sampleArea <= 0) {
      throw new RangeError("sampleArea doit être un nombre fini > 0");
    }
    if (sampleArea > this.cellArea + TOLERANCE.volume) {
      throw new RangeError("sampleArea dépasse la surface de la cellule");
    }

    const targetPeriod = period ?? this.currentPeriod;
    validateUint32(targetPeriod, "period");
    const top = this.strata.peek(cell);
    if (top && targetPeriod < top.period) {
      throw new RangeError(
        `la période de prélèvement ${targetPeriod} est antérieure à la strate sommitale ${top.period}`
      );
    }

    const strata = this.strata;
    const chain = [];
    for (let index = strata.top[cell]; index >= 0; index = strata.next[index]) {
      chain.push({
        index,
        thickness: strata.thickness[index],
        goldFine: strata.goldFine[index],
        goldCoarse: strata.goldCoarse[index],
      });
    }
    const savedTop = strata.top[cell];
    const savedCount = strata.count;
    const savedFreeTop = strata.freeTop;
    const savedSurface = this.surface[cell];
    const savedPeriod = this.currentPeriod;
    const sampleBudget = this.budgets.sample;
    const savedSample = { ...sampleBudget };
    const eventLength = this.events.length;
    const nextEventId = this.events.nextId;

    try {
      const result = strata.extract(cell, { volume, sampleArea });
      if (!(result.removedVolume > 0)) {
        return { ...result, sampleEventId: null, period: targetPeriod };
      }
      const event = this.events.add({
        type: EVENT_TYPE.SAMPLE,
        period: targetPeriod,
        cell,
        reason: reason ?? "prélèvement de prospection",
        tool: tool ?? null,
        conditions: conditions ?? null,
        requestedVolume: result.requestedVolume,
        removedVolume: result.removedVolume,
        removedSolidVolume: result.removedSolidVolume,
        removedMass: result.removedMass,
        removedGoldFine: result.removedGoldFine,
        removedGoldCoarse: result.removedGoldCoarse,
        sampleArea: result.sampleArea,
        sampleDepth: result.sampleDepth,
        sampleFraction: result.sampleFraction,
        removedStratumCount: result.removedStratumCount,
        removedStrata: result.removedStrata,
      });

      this._refreshSurface(cell);
      this._touchPeriod(targetPeriod);

      sampleBudget.count++;
      sampleBudget.removedBulkVolume += result.removedBulkVolume;
      sampleBudget.removedSolidVolume += result.removedSolidVolume;
      sampleBudget.removedMass += result.removedMass;
      sampleBudget.removedGoldFine += result.removedGoldFine;
      sampleBudget.removedGoldCoarse += result.removedGoldCoarse;

      return {
        ...result,
        sampleEventId: event.id,
        period: targetPeriod,
      };
    } catch (error) {
      for (const saved of chain) {
        strata.thickness[saved.index] = saved.thickness;
        strata.goldFine[saved.index] = saved.goldFine;
        strata.goldCoarse[saved.index] = saved.goldCoarse;
      }
      strata.top[cell] = savedTop;
      strata.count = savedCount;
      strata.freeTop = savedFreeTop;
      for (const event of this.events.events.slice(eventLength)) this.events.byId.delete(event.id);
      this.events.events.length = eventLength;
      this.events.nextId = nextEventId;
      this.surface[cell] = savedSurface;
      this.currentPeriod = savedPeriod;
      this.budgets.sample = sampleBudget;
      Object.assign(sampleBudget, savedSample);
      throw error;
    }
  }

  recordUnconformity(cell, options = {}) {
    this._validateCell(cell);
    const period = options.period ?? this.currentPeriod;
    validateUint32(period, "period");
    const eventId = options.eventId ?? this.events.nextId;

    const record = this.strata.push(cell, {
      eventId,
      period,
      process: PROCESS.UNCONFORMITY,
      litho: LITHO.NONE,
      thickness: 0,
      porosity: 0,
      goldFine: 0,
      goldCoarse: 0,
    });

    if (options.eventId == null || !this.events.get(options.eventId)) {
      this.events.add(
        {
          type: EVENT_TYPE.UNCONFORMITY,
          period,
          cell,
          removedThickness: options.removedThickness ?? 0,
          removedGoldFine: options.removedGoldFine ?? 0,
          removedGoldCoarse: options.removedGoldCoarse ?? 0,
        },
        eventId
      );
    }

    this._refreshSurface(cell);
    this._touchPeriod(period);
    return record;
  }

  adjustGold(cell, eventId, deltaFine = 0, deltaCoarse = 0) {
    return this.strata.adjustGold(cell, eventId, deltaFine, deltaCoarse);
  }

  getColumn(cell) {
    this._validateCell(cell);
    const bedrock = this.bedrockTop[cell];
    const strata = this.strata.column(cell).map((stratum) => ({
      ...stratum,
      bottomAltitude: bedrock + stratum.bottomOffset,
      topAltitude: bedrock + stratum.topOffset,
    }));

    return {
      cell,
      bedrockTop: bedrock,
      surface: this.surface[cell],
      totalThickness: this.strata.totalThickness(cell),
      strata,
    };
  }

  computeSurface(cell) {
    this._validateCell(cell);
    return this.bedrockTop[cell] + this.strata.totalThickness(cell);
  }

  recomputeAllSurfaces() {
    for (let cell = 0; cell < this.cellCount; cell++) {
      this.surface[cell] = this.computeSurface(cell);
    }
  }

  totals() {
    return this.strata.totals();
  }

  validate() {
    const issues = [];
    issues.push(...this.events.validate(this.cellCount).issues);
    try { requireGrid(this.size,this.cellMeters); }
    catch(error) { issues.push({type:"grid",message:error.message}); }
    const strataValidation = this.strata.validate();
    issues.push(...strataValidation.issues);
    for (const [group, budget] of Object.entries(this.budgets)) {
      checkNumericTotals(budget, issues, `budgets.${group}`);
    }
    let previousPeriod = -1;

    for (let cell = 0; cell < this.cellCount; cell++) {
      previousPeriod = -1;
      if (!Number.isFinite(this.bedrockTop[cell])) {
        issues.push({ cell, type: "bedrockTop", value: this.bedrockTop[cell] });
      }
      if (!Number.isFinite(this.surface[cell])) {
        issues.push({ cell, type: "surfaceNumeric", value: this.surface[cell] });
      }
      let expectedSurface = this.bedrockTop[cell];
      const strata = this.strata.column(cell);

      for (const stratum of strata) {
        if (stratum.thickness < -TOLERANCE.thickness) {
          issues.push({ cell, type: "thickness", value: stratum.thickness });
        }
        if (stratum.goldFine < -TOLERANCE.gold) {
          issues.push({ cell, type: "goldFine", value: stratum.goldFine });
        }
        if (stratum.goldCoarse < -TOLERANCE.gold) {
          issues.push({ cell, type: "goldCoarse", value: stratum.goldCoarse });
        }
        if (
          stratum.porosity < -TOLERANCE.porosity ||
          stratum.porosity > 1 + TOLERANCE.porosity
        ) {
          issues.push({ cell, type: "porosity", value: stratum.porosity });
        }
        if (stratum.period < previousPeriod) {
          issues.push({
            cell,
            type: "period",
            value: stratum.period,
            previous: previousPeriod,
          });
        }
        previousPeriod = stratum.period;
        expectedSurface += stratum.thickness;
      }

      if (!Number.isFinite(expectedSurface) || Math.abs(expectedSurface - this.surface[cell]) > TOLERANCE.altitude) {
        issues.push({
          cell,
          type: "surface",
          value: this.surface[cell],
          expected: expectedSurface,
        });
      }
    }

    const totals = this.totals();
    checkNumericTotals(totals, issues);
    const sediment = this.budgets.sediment;
    const sample = this.budgets.sample;
    const sedimentBalance =
      sediment.depositedBulkVolume -
      sediment.erodedBulkVolume -
      sample.removedBulkVolume;
    if (Math.abs(sedimentBalance - totals.bulkVolume) > TOLERANCE.volume) {
      issues.push({
        type: "sedimentBudget",
        value: sedimentBalance,
        stored: totals.bulkVolume,
      });
    }
    const sedimentSolidBalance =
      sediment.depositedSolidVolume -
      sediment.erodedSolidVolume -
      sample.removedSolidVolume;
    if (Math.abs(sedimentSolidBalance - totals.solidVolume) > TOLERANCE.volume) {
      issues.push({
        type: "sedimentSolidBudget",
        value: sedimentSolidBalance,
        stored: totals.solidVolume,
      });
    }

    const gold = this.budgets.gold;
    const fineBalance =
      gold.depositedFine - gold.erodedFine - sample.removedGoldFine;
    if (Math.abs(fineBalance - totals.goldFine) > TOLERANCE.gold) {
      issues.push({
        type: "goldFineBudget",
        value: fineBalance,
        stored: totals.goldFine,
      });
    }
    const coarseBalance =
      gold.depositedCoarse - gold.erodedCoarse - sample.removedGoldCoarse;
    if (Math.abs(coarseBalance - totals.goldCoarse) > TOLERANCE.gold) {
      issues.push({
        type: "goldCoarseBudget",
        value: coarseBalance,
        stored: totals.goldCoarse,
      });
    }

    for (const [key, value] of Object.entries(this.budgets.bedrock)) {
      if (!Number.isFinite(value) || value < 0) {
        issues.push({ type: "bedrockBudget", key, value });
      }
    }

    for (const [key, value] of Object.entries(sample)) {
      if (!Number.isFinite(value) || value < 0) {
        issues.push({ type: "sampleBudget", key, value });
      }
    }
    // Absent des états antérieurs à GRM-GEO-05 : compté comme nul.
    for (const [key, value] of Object.entries(this.budgets.returned ?? {})) {
      if (!Number.isFinite(value) || value < 0) {
        issues.push({ type: "returnedBudget", key, value });
      }
    }
    if (!Number.isInteger(sample.count) || sample.count < 0) {
      issues.push({ type: "sampleBudget", key: "count", value: sample.count });
    }

    for (const key of ["sourceReleasedFine", "sourceReleasedCoarse"]) {
      const value = this.budgets.gold[key];
      if (!Number.isFinite(value) || value < 0) {
        issues.push({ type: "goldBudget", key, value });
      }
    }

    return {
      ok: issues.length === 0,
      issues,
      totals,
    };
  }

  _refreshSurface(cell) {
    this.surface[cell] = this.computeSurface(cell);
  }

  _touchPeriod(period) {
    if (period > this.currentPeriod) this.currentPeriod = period;
  }

  _validateCell(cell) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.cellCount) {
      throw new RangeError(`cellule invalide: ${cell}`);
    }
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
