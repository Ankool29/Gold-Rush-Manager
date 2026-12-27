"""Génère la vallée : python3 tools/genere_vallee.py  ->  data/vallee.bin + data/vallee.json
x : travers de la vallée ; z : aval. Hauteurs en mètres, grille de 1 m sur 1 024 m, plus un lointain au pas de 24 m."""
import gzip, json, sys
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

GRAINE = 7
N, D = 1025, 512
rng = np.random.default_rng(GRAINE)


def bruit(x, z, pas, graine, octaves=4):
    """Bruit de valeur lissé, -1 à 1."""
    t, a, s = 0.0, 1.0, 0.0
    for o in range(octaves):
        g = np.random.default_rng(graine * 100 + o).uniform(-1, 1, (256, 256))
        u, v = (x / pas + 1000.3) % 256, (z / pas + 1000.7) % 256
        t = t + a * map_coordinates(g, [v, u], order=3, mode="grid-wrap")
        s += a
        a *= 0.5
        pas /= 2.03
    return t / s * 1.6


def lisse(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --- Rivière : courbe « sinus-générée » (Langbein et Leopold), la forme naturelle des méandres
def riviere():
    s = np.arange(0, 7000.0)
    phase = np.cumsum(2 * np.pi / (225 + 60 * np.sin(s / 260.0 + 1) + 35 * np.sin(s / 97.0)))
    omega = 1.02 + 0.34 * np.sin(s / 157.0 + 0.6) + 0.22 * np.sin(s / 71.0 + 2.0)
    cap = omega * np.sin(phase) + 0.12 * np.sin(s / 520.0)
    x, z = np.cumsum(np.sin(cap)), np.cumsum(np.cos(cap))
    x -= np.interp(z, z[::1] if np.all(np.diff(z) > 0) else np.maximum.accumulate(z), gaussian_filter(x, 420)) * 0.85
    z -= 1900
    k = (z > -1650) & (z < 1650)
    x, z = x[k], z[k]
    x -= x[np.argmin(np.abs(z))] * 0.5
    dx, dz = np.gradient(x), np.gradient(z)
    cap = np.unwrap(np.arctan2(dx, dz))
    courbe = gaussian_filter(np.gradient(cap), 4)      # > 0 : tourne vers +x
    s = np.arange(len(x), dtype=float)
    milieu = s[np.argmin(np.abs(z))]
    eau = 10.0 - 0.0075 * (s - milieu)
    large = 4.9 + 0.7 * np.sin(s / 61.0) + 0.4 * np.sin(s / 23.0)
    return np.stack([x, z, eau, large, courbe], 1)


R = riviere()
ARBRE_R = cKDTree(R[:, :2])
ORDRE = np.argsort(R[:, 1])
AXE_Z = np.arange(-1600, 1601, 4.0)
AXE_X = gaussian_filter(np.interp(AXE_Z, np.maximum.accumulate(R[:, 1]), R[:, 0]), 30)
BASE = gaussian_filter(np.interp(AXE_Z, np.maximum.accumulate(R[:, 1]), R[:, 2]), 20)


def terrain(x, z):
    d, i = ARBRE_R.query(np.stack([x.ravel(), z.ravel()], 1))
    d, i = d.reshape(x.shape), i.reshape(x.shape)
    eau, w = R[i, 2], R[i, 3]
    # Le banc se forme un peu en aval du milieu du virage.
    courbe = R[np.maximum(i - 12, 0), 4]
    tx, tz = np.gradient(R[:, 0])[i], np.gradient(R[:, 1])[i]
    cote = np.sign((x - R[i, 0]) * tz - (z - R[i, 1]) * tx)   # +1 : côté +x
    vers_dedans = np.where(cote * courbe > 0, 1.0, -1.0)
    virage = np.clip(np.abs(courbe) / 0.026, 0, 1)
    dedans = virage * (vers_dedans > 0)
    dehors = virage * (vers_dedans < 0)
    # Lit : gué dans les parties droites, creux contre la rive extérieure
    u = np.clip(d / w, 0, 1)
    fond = (0.38 + 1.25 * np.clip(np.abs(R[i, 4]) / 0.026, 0, 1)) * (1 - u ** 2.4) * (1 - 0.55 * u * vers_dedans * virage)
    lit = eau - fond + 0.06 * bruit(x, z, 3.0, 11, 2)
    # Rives
    h1 = 1.35 + 0.35 * bruit(x, z, 40, 12, 2)
    banc = 3.0 + 17.0 * dedans - 1.2 * dehors
    e = np.maximum(d - w, 0)
    rive = eau + h1 * np.where(dedans > 0.05, np.clip(e / banc, 0, 1) ** (1 + 0.5 * dedans), lisse(0, banc, e))
    # Fond de vallée, terrasses, versants
    axe = np.interp(z, AXE_Z, AXE_X)
    base = np.interp(z, AXE_Z, BASE)
    dv = x - axe
    a = np.abs(dv) + 26 * bruit(x, z, 130, 13, 3)
    droite = lisse(-20, 20, dv)
    plaine = base + 1.5 + 0.45 * bruit(x, z, 45, 14, 3) + 0.006 * a
    t1 = lisse(0, 11, a - (105 - 22 * droite) + 14 * bruit(x, z, 55, 18, 3)) * (4.2 + 1.6 * droite)
    t2 = lisse(0, 16, a - (165 + 20 * droite) + 20 * bruit(x, z, 70, 19, 3)) * 6.5
    crete = 1 - np.abs(bruit(x, z, 260, 15, 5))
    mont = lisse(165, 560, a) ** 1.15 * (70 + 62 * crete) + lisse(480, 1300, a) * (150 * crete + 60 * bruit(x, z, 420, 16, 4))
    mont += lisse(180, 330, a) * 5.0 * bruit(x, z, 38, 17, 4)
    # Les bouts de la vallée se referment au loin
    mont += lisse(700, 1500, np.abs(z + 0.25 * x)) * lisse(60, 420, a) * 90 * crete
    haut = plaine + t1 + t2 + mont
    k = lisse(4, 26, e - np.maximum(banc - 6, 0))
    h = np.where(d < w, lit, rive * (1 - k) + haut * k)
    gravier = np.clip(np.where(d < w, 1.0, 1 - lisse(banc * 0.55, banc * 0.95 + 1.0, e)), 0, 1)
    return h, d, i, e, banc, gravier, a


def ruisseau(depart, arrivee_z, graine, h, niveau):
    """Descend du versant à la rivière ; creuse un ravin. Rend les points (x, z, eau, demi-largeur, 0)."""
    j = np.argmin(np.abs(R[:, 1] - arrivee_z) + 0.2 * np.abs(R[:, 0] - depart[0]))
    fin = R[j, :2]
    n = int(np.hypot(*(fin - depart)) * 1.05)
    t = np.linspace(0, 1, n)
    x = depart[0] + (fin[0] - depart[0]) * t
    z = depart[1] + (fin[1] - depart[1]) * t
    env = np.sin(np.pi * t) ** 0.6
    bz = env * (26 * bruit(t * n, t * 0 + graine, 85, graine, 3))
    bx = env * (9 * bruit(t * n, t * 0 + graine + 9, 40, graine + 1, 3))
    x, z = x + bx, z + bz
    sol = map_coordinates(gaussian_filter(h, 4), [z + D, x + D], order=1, mode="nearest")
    y = gaussian_filter(np.minimum.accumulate(sol), 6) - 0.55
    y = np.maximum(np.minimum.accumulate(y), R[j, 2] + 0.02)
    p = np.stack([x, z, y, 1.05 + 0.2 * np.sin(t * n / 9), t * 0], 1)
    X, Z = np.meshgrid(np.arange(-D, D + 1.0), np.arange(-D, D + 1.0))
    dd, ii = cKDTree(p[:, :2]).query(np.stack([X.ravel(), Z.ravel()], 1), distance_upper_bound=40)
    dd, ii = dd.reshape(X.shape), np.minimum(ii.reshape(X.shape), n - 1)
    ok = dd < 40
    larg, lev = p[ii, 3], p[ii, 2]
    creux = lev - 0.3 + np.maximum(dd - larg * 0.6, 0) * 0.42 + np.maximum(dd - 6, 0) * 0.35
    hors_riviere = niveau[1] > R[niveau[2], 3] + 0.5
    m = ok & (creux < h) & hors_riviere
    h = np.where(m, creux, h)
    return h, p, np.where(ok, dd, 99.0), np.where(ok, lev, -99.0)


X, Z = np.meshgrid(np.arange(-D, D + 1.0), np.arange(-D, D + 1.0))
h, d, i, e, banc, gravier, a = terrain(X, Z)
plat = lisse(6, 14, e - banc)
h = h * (1 - plat) + gaussian_filter(h, 2.2) * plat
niveau = (R[i, 2], d, i)
eau = np.where(d < R[i, 3] + 9, R[i, 2], -99.0)
petits = []
dr = np.full(h.shape, 99.0)
for depart, az, g in [((-470.0, -190.0), -60.0, 31), ((455.0, 60.0), 215.0, 41)]:
    h, p, dd, lev = ruisseau(np.array(depart), az, g, h, niveau)
    petits.append(p)
    eau = np.where((dd < 3.0) & (eau < -50), lev, eau)
    dr = np.minimum(dr, dd)
eau = np.where(eau > h + 0.01, eau, -99.0)
gravier = np.maximum(gravier, 1 - lisse(1.4, 3.4, dr))
gz, gx = np.gradient(h)
pente = np.hypot(gx, gz)
# Anciens lits : rubans de graviers nus sur les terrasses, riches seulement en profondeur
lit = 134 + 9 * np.sin(Z / 38) + 5 * np.sin(Z / 15)
ancien = (1 - lisse(3, 6, np.abs(a - lit))) * lisse(-0.15, 0.25, bruit(X, Z, 45, 61, 3)) * (1 - lisse(0.3, 0.45, pente)) * lisse(36, 44, e) * lisse(7, 10, dr)
gravier = np.maximum(gravier, 0.85 * ancien)
n = np.sqrt(gx ** 2 + gz ** 2 + 1)

# --- Forêt : dense sur les versants, clairières et bosquets au fond
f = bruit(X, Z, 95, 21, 4)
foret = lisse(-0.25, 0.25, f + 0.55 * lisse(120, 260, a) - 0.18)
foret *= lisse(5, 14, e - banc) * lisse(3, 7, dr) * (1 - lisse(0.75, 1.0, pente))
foret *= 1 - 0.75 * lisse(95, 125, h)
foret *= 1 - lisse(0.05, 0.4, ancien)
cab_j = np.argmin(np.abs(R[:, 1] - 120) + 0.3 * np.abs(R[:, 0]))
# Cabane : sur la plaine, à une vingtaine de mètres de l'eau, au plus plat
cand = (e > 15) & (e < 26) & (np.abs(Z - R[cab_j, 1]) < 60) & (dr > 25) & (a < 90)
rug = gaussian_filter(pente, 5) + 0.02 * np.abs(Z - R[cab_j, 1]) / 60 + np.where(cand, 0, 9)
cz, cx = np.unravel_index(np.argmin(rug), rug.shape)
cabane = np.array([cx - D, cz - D], float)
dc = np.hypot(X - cabane[0], Z - cabane[1])
m = 1 - lisse(5, 9, dc)
h = h * (1 - m) + h[cz, cx] * m
foret *= lisse(11, 24, dc)
gz, gx = np.gradient(h)
n = np.sqrt(gx ** 2 + gz ** 2 + 1)


def semer(pas, dens, graine):
    r = np.random.default_rng(graine)
    q = np.arange(-D + 3, D - 3, pas)
    x, z = np.meshgrid(q, q)
    x = (x + r.uniform(-0.45, 0.45, x.shape) * pas).ravel()
    z = (z + r.uniform(-0.45, 0.45, z.shape) * pas).ravel()
    p = map_coordinates(dens, [z + D, x + D], order=1)
    k = r.uniform(0, 1, x.shape) < p
    return x[k], z[k], r


x, z, r = semer(4.6, foret * 0.86, 51)
vieux = map_coordinates(bruit(X, Z, 60, 22, 2), [z + D, x + D], order=1)
t = np.clip(r.normal(1.0, 0.24, x.shape) + 0.22 * vieux, 0.45, 1.75)
bas = map_coordinates(1 - lisse(60, 150, a), [z + D, x + D], order=1)
genre = (r.uniform(0, 1, x.shape) < 0.30 * bas).astype(float)       # 0 épicéa, 1 bouleau
arbres = np.stack([x, z, t, genre], 1)
# Buissons d'aulnes et de saules le long de l'eau
bord = lisse(1, 4, e - banc) * (1 - lisse(9, 18, e - banc)) + lisse(2.2, 3.5, dr) * (1 - lisse(5, 9, dr))
x, z, r = semer(3.4, np.clip(bord, 0, 1) * lisse(-0.4, 0.5, bruit(X, Z, 30, 23, 3)) * lisse(9, 14, dc) * 0.5, 52)
arbres = np.concatenate([arbres, np.stack([x, z, np.clip(r.normal(1, 0.3, x.shape), 0.4, 1.8), x * 0 + 2], 1)])
# Rochers : lit et bancs, éboulis des versants
dens = 0.014 * (gravier > 0.5) * (d < 40) + 0.05 * (dr < 5) + 0.012 * lisse(0.55, 0.9, pente) + 0.0012 * (e > 10)
x, z, r = semer(3.0, dens * lisse(7, 12, dc), 53)
rochers = np.stack([x, z, np.clip(r.lognormal(-0.75, 0.6, x.shape), 0.22, 2.4), r.uniform(0, 6.28, x.shape)], 1)

# --- Lointain
q = np.arange(-1536, 1537, 24.0)
LX, LZ = np.meshgrid(q, q)
loin, ld, li, *_ = terrain(LX, LZ)
loin = np.where(ld < 34, np.minimum(loin, R[li, 2] - 1.5), loin)
bord_ok = (np.abs(LX) <= D) & (np.abs(LZ) <= D)
loin = np.where(bord_ok, map_coordinates(h, [np.clip(LZ, -D, D) + D, np.clip(LX, -D, D) + D], order=1), loin)

masque = np.stack([gx / n * 127 + 128, gz / n * 127 + 128, gravier * 255, foret * 255], 2).clip(0, 255).astype(np.uint8)
chemin = R[::4].copy()
# Profondeur d'eau en 8 bits, prolongée sur les berges : (niveau de l'eau la plus proche - relief + 0,5 m) / 3 m
j = distance_transform_edt(eau < -50, return_distances=False, return_indices=True)
fond = ((eau[j[0], j[1]] - h + 0.5) / 3.0 * 255).clip(0, 255).round().astype(np.uint8)

blocs = [("fond", fond), ("h", np.round(h, 2)), ("eau", np.round(eau, 2)), ("masque", masque), ("loin", np.round(loin, 1)), ("arbres", np.round(arbres, 2)),
         ("rochers", np.round(rochers, 2)), ("riviere", np.round(chemin, 3)), ("ruisseau0", np.round(petits[0][::3], 3)), ("ruisseau1", np.round(petits[1][::3], 3))]
brut, info, o = b"", {}, 0
for nom, t in blocs:
    b = t.tobytes() if t.dtype == np.uint8 else t.astype("<f4").tobytes()
    info[nom] = [o, len(b)]
    o += len(b)
    brut += b
open("data/vallee.bin", "wb").write(gzip.compress(brut, 9, mtime=0))
json.dump({"n": N, "blocs": info, "cabane": cabane.tolist(), "loin_pas": 24, "loin_n": len(q)}, open("data/vallee.json", "w"), indent="\t")
dans = (np.abs(R[:, 0]) < D) & (np.abs(R[:, 1]) < D)
print("rivière %.0f m, courbure max %.3f (rayon %.0f m), x %.0f à %.0f" % (dans.sum(), np.abs(R[dans, 4]).max(), 1 / np.abs(R[dans, 4]).max(), R[dans, 0].min(), R[dans, 0].max()))
print("hauteurs %.1f à %.1f ; profondeur max %.2f ; arbres %d (%d buissons), rochers %d ; cabane %s ; fichier %.1f Mo, brut %.1f" % (
    h.min(), h.max(), np.where(eau > -50, eau - h, 0).max(), (arbres[:, 3] < 2).sum(), (arbres[:, 3] == 2).sum(), len(rochers), cabane, len(gzip.compress(brut, 1)) / 1e6, len(brut) / 1e6))
if len(sys.argv) > 1:
    from PIL import Image
    o = np.clip(0.72 + 0.5 * (gx * 0.6 + gz * 0.4) / n * 1.3, 0.2, 1.3)[..., None]
    c = np.array([118, 134, 78.0]) * (1 - gravier[..., None]) + np.array([176, 164, 142.0]) * gravier[..., None]
    c = c * (1 - 0.35 * foret[..., None]) * o
    c[eau > -50] = [60, 104, 122]
    im = Image.fromarray(c.clip(0, 255).astype(np.uint8))
    px = im.load()
    for x, z, t, g in arbres:
        px[int(x + D), int(z + D)] = [(28, 56, 32), (128, 142, 54), (86, 112, 52)][int(g)]
    for x, z, t, g in rochers:
        px[int(x + D), int(z + D)] = (120, 118, 114)
    for q in range(-4, 5):
        for w in range(-4, 5):
            px[int(cabane[0] + D + q), int(cabane[1] + D + w)] = (200, 40, 30)
    im.save(sys.argv[1])
