// Vues de la prospection, de la trésorerie et du calendrier (GRM-GAME-03C).
// Module pur, sans DOM : il ne reçoit que des données publiques
// (`getPublicEconomy()`, `getPublicProspectReports()`), sans aucun or exact.

import { frNumber } from "./format.js";
import { escapeHtml } from "./lotViews.js";

export const PROSPECT_METHOD_ORDER = Object.freeze(["observe", "sample", "drill"]);

const METHOD_BUTTON_LABELS = Object.freeze({
  observe: "Observer",
  sample: "Échantillonner",
  drill: "Sonder",
});

export function formatDollars(amount) {
  return `${frNumber(amount, 0)} $`;
}

// Teneur lisible : deux chiffres significatifs, au moins une décimale.
export function formatGradeShort(value) {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0 g/m³";
  const decimals = Math.min(4, Math.max(1, 1 - Math.floor(Math.log10(Math.abs(value)))));
  return `${frNumber(value, decimals)} g/m³`;
}

function formatDepth(value) {
  return frNumber(value, 1);
}

export function renderEconomy(economy) {
  if (!economy) return "—";
  return `<div><span>Trésorerie</span><b>${formatDollars(economy.treasury)}</b></div>` +
    `<div><span>Jour</span><b>${frNumber(economy.day, 0)}</b></div>`;
}

// `methods` : PROSPECTION_METHODS. Boutons désactivés sans cellule, pendant un
// traitement ou si la trésorerie ne couvre pas le coût.
export function renderProspectButtons(methods, { economy, hasCell, busy }) {
  return PROSPECT_METHOD_ORDER.map((id) => {
    const method = methods[id];
    const affordable = economy && economy.treasury >= method.cost;
    const disabled = busy || !hasCell || !affordable ? " disabled" : "";
    const title = affordable ? "" : ` title="Fonds insuffisants"`;
    return `<button type="button" data-prospect="${escapeHtml(id)}"${disabled}${title}>` +
      `${METHOD_BUTTON_LABELS[id]}<small>${formatDollars(method.cost)} · ${method.days} j</small></button>`;
  }).join("");
}

function renderObservation(observation) {
  const lines = [];
  if (observation.bedrockOutcrop) {
    lines.push("Roche mère affleurante.");
  } else if (observation.surfaceDeposit) {
    lines.push(`Dépôt de surface : ${escapeHtml(observation.surfaceDeposit.process)} / ` +
      `${escapeHtml(observation.surfaceDeposit.lithology)}.`);
  }
  if (observation.stream) lines.push(`${escapeHtml(observation.stream[0].toUpperCase() + observation.stream.slice(1))}.`);
  if (observation.runoff) lines.push(`Ruissellement ${escapeHtml(observation.runoff)}.`);
  return lines.map((line) => `<div>${line}</div>`).join("");
}

function renderInterval(interval) {
  const depth = `${formatDepth(interval.fromDepth)}–${formatDepth(interval.toDepth)} m`;
  const deposit = interval.deposit ?
    ` · ${escapeHtml(interval.deposit.process)} / ${escapeHtml(interval.deposit.lithology)}` : "";
  const measure = interval.detected ?
    `<b>${formatGradeShort(interval.estimatedGrade)}</b> ` +
      `(${formatGradeShort(interval.gradeLow)} à ${formatGradeShort(interval.gradeHigh)}) · ` +
      `${frNumber(interval.particles, 0)} paillette${interval.particles > 1 ? "s" : ""}` :
    `non détecté (&lt; ${formatGradeShort(interval.gradeHigh)})`;
  return `<div class="interval${interval.detected ? " detected" : ""}">` +
    `<span>${depth}${deposit}</span><span>${measure}</span></div>`;
}

// Rapports d'une cellule, du plus récent au plus ancien.
export function renderProspectReports(results) {
  if (!results.length) return "Aucune prospection sur cette cellule.";
  return results.slice().reverse().map((result) => {
    const report = result.report;
    const head = `<div class="report-head"><b>${escapeHtml(result.label)}</b>` +
      `<span>jours ${frNumber(result.dayStart, 0)}–${frNumber(result.dayEnd, 0)} · ` +
      `${formatDollars(result.cost)}</span></div>`;
    if (report.observation) {
      return `<div class="report">${head}${renderObservation(report.observation)}</div>`;
    }
    const intro = `<div class="report-note">Profondeur atteinte ${formatDepth(report.depthReached)} m · ` +
      `intervalles à ${frNumber(report.confidence * 100, 0)} %</div>`;
    return `<div class="report">${head}${intro}${report.intervals.map(renderInterval).join("")}` +
      `<div class="report-note">${escapeHtml(report.interpretation)}</div></div>`;
  }).join("");
}
