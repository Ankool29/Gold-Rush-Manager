class_name Filons
extends RefCounted
## Où est l'or de la vallée : déduit de la rivière, jamais au hasard pur. Aucun affichage ici.

var v: Vallee
var r: Dictionary


func _init(vallee: Vallee, reglages: Dictionary) -> void:
	v = vallee
	r = reglages


## Point du cours d'eau le plus proche : indice dans le tableau (pas de 5).
static func proche(c: PackedFloat32Array, p: Vector2) -> int:
	var k := 0
	var m := INF
	for i in range(0, c.size(), 5):
		var d := Vector2(c[i], c[i + 1]).distance_squared_to(p)
		if d < m:
			m = d
			k = i
	return k


## Or moyen d'une batée ou d'une pelletée prise en surface ici (g).
func teneur(p: Vector2) -> float:
	var c := v.cours[0]
	var i := proche(c, p)
	var o := Vector2(c[i], c[i + 1])
	var a := maxi(i - 5, 0)
	var b := mini(i + 5, c.size() - 5)
	var aval := Vector2(c[b] - c[a], c[b + 1] - c[a + 1]).normalized()
	var e := p.distance_to(o) - c[i + 3]           # distance au bord de l'eau, négative dans le lit
	var g: float = r.hors_lit
	var bande := 1.0 - smoothstep(r.banc * 0.55, r.banc * 1.1, e)
	if bande > 0.0:
		g += r.fond * bande
		# Intérieur des virages, surtout la moitié aval : la courbure est lue un peu en amont
		var q := maxi(i - 5 * roundi(r.aval / 4.0), 0)
		var courbe := maxf(absf(c[q + 4]), absf(c[i + 4]) * 0.7) * signf(c[q + 4])
		var dedans := signf((p.x - o.x) * aval.y - (p.y - o.y) * aval.x) * signf(courbe)
		var serre := pow(smoothstep(r.virage_min, r.virage_max, absf(courbe)), 1.3)
		var place := smoothstep(-c[i + 3], -0.5, e) * bande
		g += r.virage * serre * place if dedans > 0.0 else 0.0
		# L'or tombe dans l'eau calme, juste derrière un gros rocher
		for k in range(0, v.rochers.size(), 4):
			var t := v.rochers[k + 2]
			var d := p - Vector2(v.rochers[k], v.rochers[k + 1])
			if t > 0.6 and absf(d.x) < 8.0 and absf(d.y) < 8.0:
				var long := d.dot(aval)
				if long > 0.0 and long < t * 2.5 + 1.2 and absf(d.cross(aval)) < t + 0.4:
					g += r.rocher
					break
		if dedans < 0.0:
			g *= lerpf(1.0, r.dehors, clampf(serre * 2.0, 0.0, 1.0))
	for n in range(1, v.cours.size()):
		var s := v.cours[n]
		var bout := Vector2(s[s.size() - 5], s[s.size() - 4])
		g += r.confluence * (1.0 - smoothstep(r.confluence_rayon * 0.4, r.confluence_rayon, p.distance_to(bout)))
		var j := proche(s, p)
		if p.distance_to(Vector2(s[j], s[j + 1])) < s[j + 3] + 1.5:
			g += r.ruisseau
			if _alea((p / 3.0).floor()) < r.poche_part:  # fissure de la roche
				g += r.poche
	if ancien_lit(p):
		g += r.ancien
	return g * (0.45 + 1.1 * taches(p, 2.7))


static func _alea(p: Vector2) -> float:
	return fposmod(sin(p.x * 12.9898 + p.y * 78.233) * 43758.5453, 1.0)


## Taches de quelques mètres, 0 à 1.
static func taches(p: Vector2, taille: float) -> float:
	var q := p / taille
	var i := q.floor()
	var f := q - i
	f = f * f * (Vector2(3, 3) - 2.0 * f)
	return lerpf(lerpf(_alea(i), _alea(i + Vector2(1, 0)), f.x), lerpf(_alea(i + Vector2(0, 1)), _alea(i + Vector2(1, 1)), f.x), f.y)


## Ancien lit : des graviers loin de l'eau d'aujourd'hui.
func ancien_lit(p: Vector2) -> bool:
	if v.graviers(p) < 0.3:
		return false
	for c in v.cours:
		var i := proche(c, p)
		if p.distance_to(Vector2(c[i], c[i + 1])) < c[i + 3] + 6.0 + (24.0 if c == v.cours[0] else 0.0):
			return false
	return true


## Part de l'or au-dessus de la profondeur t (0 surface, 1 roche), pour une teneur de surface de 1.
## Rivière : 1 en haut, 2,3 au ras de la roche. Ancien lit : presque rien en haut, tout au fond.
static func cumul(t: float, vieux: bool) -> float:
	return 0.15 * t + 0.85 * pow(t, 4.0) if vieux else t + 0.325 * pow(t, 4.0)
