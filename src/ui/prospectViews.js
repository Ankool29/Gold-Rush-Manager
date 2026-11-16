// Vues de la prospection, de la trésorerie et du calendrier (GRM-GAME-03C).
// Module pur, sans DOM : il ne reçoit que des données publiques
// (`getPublicEconomy()`, `getPublicProspectReports()`), sans aucun or exact.

import { PROSPECTION_METHODS } from "../game/constants.js";
import { frNumber } from "./format.js";
import { escapeHtml } from "./lotViews.js";

// Règle de présentation (GRM-GAME-03D, D-24) : une tranche dont le volume
// analysé est inférieur à 10 % du volume nominal de la méthode (une tranche
// complète de sondage ou un échantillon complet) a une limite de détection au
// moins dix fois moins bonne que celle pour laquelle la méthode est conçue.
// Elle est signalée comme peu informative ; ses valeurs restent affichées.
export const LOW_INFORMATION_VOLUME_RATIO = 0.1;

export function nominalVolume(method) {
  const spec = PROSPECTION_METHODS[method];
  if (!spec || !spec.destructive) return null;
  return spec.sampleArea * (spec.binDepth ?? spec.maxDepth);
}

export function isLowInformation(interval, method) {
  const nominal = nominalVolume(method);
  return nominal !== null && interval.volume < LOW_INFORMATION_VOLUME_RATIO * nominal;
}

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

// Profondeur isolée : une décimale si elle ne s'écarte pas de plus d'un
// demi-millimètre de sa valeur arrondie, sinon au millimètre.
export function formatDepth(value) {
  return frNumber(value, Math.abs(value - Number(value.toFixed(1))) < 0.0005 ? 1 : 3);
}

function formatThicknessMm(meters) {
  const mm = meters * 1000;
  return `${frNumber(mm, mm < 1 ? 2 : 1)} mm`;
}

// Intervalle de profondeur : la précision suit l'épaisseur réelle, de sorte
// qu'une tranche d'épaisseur positive n'apparaisse jamais comme nulle. Les
// tranches de moins de 10 cm indiquent en plus leur épaisseur.
export function formatDepthRange(from, to) {
  const thickness = to - from;
  let decimals = thickness >= 0.1 ? 1 : thickness >= 0.01 ? 2 : 3;
  let low = frNumber(from, decimals);
  let high = frNumber(to, decimals);
  while (low === high && decimals < 3) {
    decimals++;
    low = frNumber(from, decimals);
    high = frNumber(to, decimals);
  }
  const range = low === high ? `à ${low} m` : `${low}–${high} m`;
  return thickness < 0.1 ? `${range} (épaisseur ${formatThicknessMm(thickness)})` : range;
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
  // GRM-UI-04 : ce que le prospecteur voit autour de la parcelle.
  for (const clue of Array.isArray(observation.clues) ? observation.clues : []) {
    lines.push(escapeHtml(clue));
  }
  return lines.map((line) => `<div>${line}</div>`).join("");
}

export function renderInterval(interval, method = "drill") {
  const depth = formatDepthRange(interval.fromDepth, interval.toDepth);
  const deposit = interval.deposit ?
    ` · ${escapeHtml(interval.deposit.process)} / ${escapeHtml(interval.deposit.lithology)}` : "";
  const lowInformation = isLowInformation(interval, method);
  let measure;
  if (interval.detected) {
    measure = `<b>${formatGradeShort(interval.estimatedGrade)}</b> ` +
      `(${formatGradeShort(interval.gradeLow)} à ${formatGradeShort(interval.gradeHigh)}) · ` +
      `${frNumber(interval.particles, 0)} paillette${interval.particles > 1 ? "s" : ""}`;
    if (lowInformation) measure += " · volume trop faible : teneur très imprécise";
  } else if (lowInformation) {
    measure = `Échantillon trop faible pour conclure (non détecté, limite ${formatGradeShort(interval.gradeHigh)})`;
  } else {
    measure = `non détecté (&lt; ${formatGradeShort(interval.gradeHigh)})`;
  }
  const classes = ["interval"];
  if (interval.detected) classes.push("detected");
  if (lowInformation) classes.push("low-info");
  return `<div class="${classes.join(" ")}">` +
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
    const intervals = report.intervals.map((interval) => renderInterval(interval, result.method)).join("");
    return `<div class="report">${head}${intro}${intervals}` +
      `<div class="report-note">${escapeHtml(report.interpretation)}</div></div>`;
  }).join("");
}
