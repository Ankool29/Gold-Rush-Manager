import {
  LITHO,
  MATERIAL_PROPERTIES,
  PROCESS,
  TOLERANCE,
} from "./constants.js";

export function buildStratigraphicUnits(
  geology,
  { cell, includeProvenance = true } = {}
) {
  validateGeology(geology);
  if (!Number.isInteger(cell) || cell < 0 || cell >= geology.cellCount) {
    throw new RangeError("cellule invalide");
  }
  return buildColumnUnits(
    geology,
    geology.getColumn(cell),
    cell,
    includeProvenance
  );
}

export function createStratigraphySummary() {
  let strataCount = 0;
  let depositStrataCount = 0;
  let unconformityCount = 0;
  let zeroThicknessCount = 0;
  let zeroThicknessDepositCount = 0;
  let unitCount = 0;
  let maxStrataPerCell = 0;
  let maxUnitsPerCell = 0;
  let cellsWithDeposits = 0;

  return {
    addColumn(column) {
      strataCount += column.strata.length;
      maxStrataPerCell = Math.max(maxStrataPerCell, column.strata.length);
      let cellDeposits = 0;
      let cellUnits = 0;
      let currentPeriod = -1;
      let currentProcess = -1;
      let currentLitho = -1;
      let inUnit = false;
      for (const stratum of column.strata) {
        if (stratum.process === PROCESS.UNCONFORMITY) {
          unconformityCount++;
        }
        if (stratum.thickness <= TOLERANCE.thickness) {
          zeroThicknessCount++;
          if (stratum.process !== PROCESS.UNCONFORMITY) {
            zeroThicknessDepositCount++;
          }
          inUnit = false;
          continue;
        }
        if (
          stratum.process === PROCESS.UNCONFORMITY ||
          stratum.litho === LITHO.NONE
        ) {
          inUnit = false;
          continue;
        }
        depositStrataCount++;
        cellDeposits++;
        if (
          !inUnit ||
          currentPeriod !== stratum.period ||
          currentProcess !== stratum.process ||
          currentLitho !== stratum.litho
        ) {
          cellUnits++;
          currentPeriod = stratum.period;
          currentProcess = stratum.process;
          currentLitho = stratum.litho;
          inUnit = true;
        }
      }
      unitCount += cellUnits;
      maxUnitsPerCell = Math.max(maxUnitsPerCell, cellUnits);
      if (cellDeposits > 0) cellsWithDeposits++;
    },
    result() {
      return {
        strataCount,
        depositStrataCount,
        unconformityCount,
        zeroThicknessCount,
        zeroThicknessDepositCount,
        unitCount,
        groupedDeposits: depositStrataCount - unitCount,
        maxStrataPerCell,
        maxUnitsPerCell,
        cellsWithDeposits,
        meanStrataPerUnit:
          unitCount > 0 ? depositStrataCount / unitCount : 0,
      };
    },
  };
}

export function summarizeStratigraphy(geology) {
  validateGeology(geology);
  const summary = createStratigraphySummary();
  for (let cell = 0; cell < geology.cellCount; cell++) {
    summary.addColumn(geology.getColumn(cell));
  }
  return summary.result();
}

function buildColumnUnits(geology, column, cell, includeProvenance) {
  const units = [];
  let current = null;

  for (const stratum of column.strata) {
    if (!isDeposit(stratum)) {
      current = null;
      continue;
    }
    if (current && isCompatible(current, stratum)) {
      appendStratum(current, stratum);
      continue;
    }
    current = createUnit(geology, column, cell, stratum, includeProvenance);
    units.push(current);
  }

  return units.map((unit, index) => finalizeUnit(unit, index));
}

function createUnit(geology, column, cell, stratum, includeProvenance) {
  const unit = {
    cell,
    unitIndex: 0,
    bottomOffset: stratum.bottomOffset,
    topOffset: stratum.topOffset,
    bottomAltitude: column.bedrockTop + stratum.bottomOffset,
    topAltitude: column.bedrockTop + stratum.topOffset,
    thickness: 0,
    bulkVolume: 0,
    solidVolume: 0,
    mass: 0,
    goldFine: 0,
    goldCoarse: 0,
    porosity: 0,
    period: stratum.period,
    periodStart: stratum.period,
    periodEnd: stratum.period,
    process: stratum.process,
    litho: stratum.litho,
    depositCount: 0,
    eventIds: [],
    sourceEventIds: [],
    sourceCells: [],
    sourcePeriods: [],
    grainClasses: [],
    _sourceEventIds: includeProvenance ? new Set() : null,
    _sourceCells: includeProvenance ? new Set() : null,
    _sourcePeriods: includeProvenance ? new Set() : null,
    _grainClasses: includeProvenance ? new Set() : null,
    _geology: geology,
    _bedrockTop: column.bedrockTop,
  };
  appendStratum(unit, stratum);
  return unit;
}

function appendStratum(unit, stratum) {
  const bulkVolume = stratum.thickness * unit._geology.cellArea;
  const solidVolume = bulkVolume * (1 - stratum.porosity);
  const density = MATERIAL_PROPERTIES[stratum.litho]?.grainDensity ?? 0;
  unit.thickness += stratum.thickness;
  unit.bulkVolume += bulkVolume;
  unit.solidVolume += solidVolume;
  unit.mass += solidVolume * density;
  unit.goldFine += stratum.goldFine;
  unit.goldCoarse += stratum.goldCoarse;
  unit.topOffset = stratum.topOffset;
  unit.topAltitude = unit._bedrockTop + stratum.topOffset;
  unit.depositCount++;
  unit.eventIds.push(stratum.eventId);
  if (unit._sourceEventIds) {
    const event = unit._geology.events?.get(stratum.eventId);
    if (event) {
      if (event.sourceEventId != null) {
        unit._sourceEventIds.add(event.sourceEventId);
      }
      if (event.sourceCell != null) unit._sourceCells.add(event.sourceCell);
      if (event.sourcePeriod != null) {
        unit._sourcePeriods.add(event.sourcePeriod);
      }
      if (event.grainClass != null) {
        unit._grainClasses.add(event.grainClass);
      }
    }
  }
}

function finalizeUnit(unit, unitIndex) {
  const { _geology, _bedrockTop, ...result } = unit;
  result.unitIndex = unitIndex;
  result.porosity =
    result.bulkVolume > TOLERANCE.volume
      ? 1 - result.solidVolume / result.bulkVolume
      : 0;
  result.grade =
    result.bulkVolume > TOLERANCE.volume
      ? (result.goldFine + result.goldCoarse) / result.bulkVolume
      : 0;
  if (unit._sourceEventIds) {
    result.sourceEventIds = Array.from(unit._sourceEventIds).sort(
      (a, b) => a - b
    );
    result.sourceCells = Array.from(unit._sourceCells).sort((a, b) => a - b);
    result.sourcePeriods = Array.from(unit._sourcePeriods).sort(
      (a, b) => a - b
    );
    result.grainClasses = Array.from(unit._grainClasses).sort(
      (a, b) => a - b
    );
  }
  delete result._sourceEventIds;
  delete result._sourceCells;
  delete result._sourcePeriods;
  delete result._grainClasses;
  return result;
}

function isDeposit(stratum) {
  return (
    stratum.thickness > TOLERANCE.thickness &&
    stratum.process !== PROCESS.UNCONFORMITY &&
    stratum.litho !== LITHO.NONE
  );
}

function isCompatible(unit, stratum) {
  return (
    unit.period === stratum.period &&
    unit.process === stratum.process &&
    unit.litho === stratum.litho
  );
}

function validateGeology(geology) {
  if (
    !geology ||
    !geology.strata ||
    !Number.isInteger(geology.cellCount) ||
    geology.cellCount <= 0 ||
    typeof geology.getColumn !== "function"
  ) {
    throw new TypeError("geology doit exposer cellCount, strata et getColumn");
  }
}
