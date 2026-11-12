// Validation only: derived numeric summaries must remain finite as well as
// their individual inputs. No deletion threshold and no correction of values.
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
