export const NBSP = "\u202F";

export function frNumber(value, decimals = 0) {
  if (!Number.isFinite(value)) return "—";
  const neg = value < 0;
  const fixed = Math.abs(value).toFixed(decimals);
  const parts = fixed.split(".");
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const frac = parts.length > 1 ? "," + parts[1] : "";
  return (neg ? "-" : "") + intPart + frac;
}

export function formatMass(grams) {
  if (!Number.isFinite(grams)) return "—";
  if (grams <= 0) return "0 mg";
  if (grams < 1) return frNumber(grams * 1000, 0) + " mg";
  if (grams < 1000) return frNumber(grams, grams < 100 ? 3 : 2) + " g";
  if (grams < 1e6) return frNumber(grams / 1000, 2) + " kg";
  return frNumber(grams / 1e6, 2) + " t";
}

export function formatGrade(gPerM3) {
  if (!Number.isFinite(gPerM3) || gPerM3 <= 0) return "0 g/m³";
  if (gPerM3 < 1e-4) return "< 0,0001 g/m³";
  const d = Math.min(6, Math.max(3, Math.ceil(1.7 - Math.log10(gPerM3))));
  return frNumber(gPerM3, d) + " g/m³";
}

export function formatVolume(m3) {
  if (!Number.isFinite(m3)) return "—";
  return frNumber(m3, 2) + " m³";
}

export function formatThickness(m) {
  if (!Number.isFinite(m)) return "—";
  return frNumber(m, 2) + " m";
}
