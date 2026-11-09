export function createLedger(seed, params) {
  const stages = [];
  const t0 = Date.now();
  return {
    seed,
    params: JSON.parse(JSON.stringify(params)),
    createdAt: new Date(t0).toISOString(),
    stages,
    gold: null,
    addStage(name, stats, hashes) {
      stages.push({ name, stats, hashes });
    },
    snapshot() {
      return {
        generator: "Gold Rush Manager — prototype GÉO-01",
        version: "0.1.0",
        seed: this.seed,
        createdAt: this.createdAt,
        params: this.params,
        rules: RULES,
        stages: this.stages,
        gold: this.gold,
        disclaimer:
          "Prototype expérimental non validé scientifiquement. Les valeurs sont issues d'un modèle simplifié, à des fins de jeu et de diagnostic.",
      };
    },
  };
}

export function hashArray(arr, round = 1e4) {
  let h = 0x811c9dc5;
  for (let i = 0; i < arr.length; i++) {
    let v = Math.round(arr[i] * round) | 0;
    h ^= v & 0xff; h = Math.imul(h, 16777619);
    h ^= (v >>> 8) & 0xff; h = Math.imul(h, 16777619);
    h ^= (v >>> 16) & 0xff; h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function sumOf(arr) {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s;
}

const RULES = {
  relief:
    "Bruit fractal (fbm 4 octaves) pour les hauts plateaux; vallée principale ouest->est creusée avec profil longitudinal concave (loi (1-t)^1.45), affluents latéraux confluant au thalweg; lissage 2 passes.",
  hydro:
    "Remplissage des dépressions par priorité-flood (epsilon), directions d'écoulement D8 sur surface corrigée, accumulation de flux par tri décroissant des altitudes.",
  erosion:
    "Incision de type stream-power (k * sqrt(accumulation) * pente) dans les chenaux + diffusion de versant (laplacien), 30 itérations sur la roche mère.",
  channels:
    "Trois phases de chenaux (P1>P2>P3) à niveaux de base décroissants au-dessus du thalweg, tracés sinusoïdaux bornés au fond de vallée; les phases anciennes deviennent terrasses et chenaux abandonnés.",
  deposition:
    "Chaque phase dépose un paquet alluvial (surface = niveau de base + bruit faciès); les phases ultérieures incisent et laissent des terrasses; couronne de colluvions sur les versants.",
  goldSources:
    "Veines placées dans le bassin versant (hors vallée), masse finie par source, facteur de libération 0.85; or résiduel tracé dans la roche mère des halos.",
  goldTransport:
    "Marche D8 sur la roche mère jusqu'à la vallée puis marche le long du chenal de la phase active; fraction déposée par pas = f(pente->vitesse, géométrie de la roche mère (laplacien), courbure de berges); fuite colluviale sur les versants; recyclage des dépôts de la phase précédente (60%).",
  columns:
    "5 couches/cellule en tableaux typés: roche mère, saprolite, gravier de base (pay), graviers/sables de barre, limon/sol; teneur = masse d'or / (épaisseur * surface de cellule).",
  determinism:
    "PRNG sfc32 seedé par cyrb128 (graine + étiquette de sous-flux); aucun Math.random; hachage FNV-1a des tableaux arrondis pour l'audit.",
};
