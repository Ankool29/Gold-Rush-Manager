import { PROCESS, LITHO } from "./constants.js";
// Validation only: derived numeric summaries must remain finite as well as
// their individual inputs. No deletion threshold and no correction of values.
export function requireStock(value, name) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} doit être fini >= 0`);
  return value;
}

export function requireGrid(size, cellMeters) {
  const cells = size * size, area = cellMeters * cellMeters;
  if (!Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(cells) || cells > 0x7fffffff ||
      !Number.isFinite(cellMeters) || cellMeters <= 0 || !Number.isFinite(area) || area <= 0) {
    throw new RangeError("géométrie size/cellMeters non représentable");
  }
}

export function checkNumericTotals(value, issues, path = "totals", signed = []) {
  for (const [key, number] of Object.entries(value)) {
    const name = `${path}.${key}`;
    if (number !== null && typeof number === "object") {
      checkNumericTotals(number, issues, name, signed);
    } else if (!Number.isFinite(number) || (number < 0 && !signed.includes(key))) {
      issues.push({ type: "numericTotal", name, value: number });
    }
  }
}

export function requireMaterial(process, litho) {
  if (!Object.values(PROCESS).includes(process) || !Object.values(LITHO).includes(litho)) {
    throw new RangeError("processus ou lithologie inconnus");
  }
}
