// Vues des lots pour l'interface V2 (GRM-GAME-03B).
// Module pur, sans DOM : il ne reçoit que les vues publiques des lots
// (`ExtractionSession.getPublicLots()`), qui ne contiennent jamais d'or.

import { formatVolume, frNumber } from "./format.js";

export const PENDING_PAGE_SIZE = 20;
export const RECENT_LOT_COUNT = 5;

const GRAVEL = "gravel";

// Volume d'un lot : quatre décimales pour les très petits lots.
export function displayVolume(value) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return frNumber(value, 4) + " m³";
  return formatVolume(value);
}
const TAILINGS = "tailings";
const PLACED = "placed";

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

// Lots de gravier non lavés, du plus ancien au plus récent (ordre de création).
export function pendingWashLots(publicLots) {
  return publicLots.filter((lot) => lot.location === GRAVEL);
}

// Derniers lots créés, du plus récent au plus ancien.
export function recentLots(publicLots, count = RECENT_LOT_COUNT) {
  return publicLots.slice(-count).reverse();
}

function lotLabel(lot) {
  return `<b>${escapeHtml(lot.id)}</b><span>Cellule ${escapeHtml(lot.provenance.cell)} · ${displayVolume(lot.bulkVolume)}</span>`;
}

function lotState(lot) {
  if (lot.location === TAILINGS) return "Lavé";
  if (lot.location === GRAVEL) return "À laver";
  if (lot.location === PLACED) return "Déversé";
  return "";
}

// GRM-GEO-05 : bouton de déversement sur la cellule sélectionnée.
function dumpButton(lot, { busy, canDump }) {
  if (canDump === undefined) return "";
  const disabled = busy || !canDump ? " disabled" : "";
  return `<button type="button" data-dump="${escapeHtml(lot.id)}"${disabled}>Déverser ici</button>`;
}

// Résidus de lavage à évacuer, du plus ancien au plus récent.
export function tailingsLots(publicLots) {
  return publicLots.filter((lot) => lot.location === TAILINGS);
}

export function renderTailingsLots(publicLots, { busy = false, canDump = false } = {}) {
  const tailings = tailingsLots(publicLots);
  if (!tailings.length) return { count: 0, html: "Aucun résidu à évacuer." };
  return {
    count: tailings.length,
    html: tailings.map((lot) => `<div class="lot">${lotLabel(lot)}${dumpButton(lot, { busy, canDump })}</div>`).join(""),
  };
}

// Liste paginée des lots à laver. `limit` : nombre de lots affichés.
export function renderPendingLots(publicLots, { limit = PENDING_PAGE_SIZE, busy = false, canDump } = {}) {
  const pending = pendingWashLots(publicLots);
  if (!pending.length) {
    return { count: 0, shown: 0, html: "Aucun gravier à laver." };
  }
  const shown = Math.min(pending.length, Math.max(PENDING_PAGE_SIZE, limit));
  const disabled = busy ? " disabled" : "";
  const rows = pending.slice(0, shown).map((lot) =>
    `<div class="lot">${lotLabel(lot)}<button type="button" data-wash="${escapeHtml(lot.id)}"${disabled}>Laver</button>` +
    `${dumpButton(lot, { busy, canDump })}</div>`
  );
  const remaining = pending.length - shown;
  if (remaining > 0) {
    const next = Math.min(PENDING_PAGE_SIZE, remaining);
    rows.push(`<button type="button" class="more" data-more-pending${disabled}>` +
      `Afficher ${next} de plus (${remaining} restant${remaining > 1 ? "s" : ""})</button>`);
  }
  return { count: pending.length, shown, html: rows.join("") };
}

// Derniers lots créés, en consultation seule (pas de bouton de lavage).
export function renderRecentLots(publicLots, count = RECENT_LOT_COUNT) {
  const recent = recentLots(publicLots, count);
  if (!recent.length) return "Aucun lot extrait.";
  return recent.map((lot) =>
    `<div class="lot">${lotLabel(lot)}<span class="lot-state">${lotState(lot)}</span></div>`
  ).join("");
}
