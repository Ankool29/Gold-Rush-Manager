class_name Fouille
extends RefCounted
## Les trous creusés à la main : profondeur sous le relief d'origine, au pas de 25 cm, par cases de 8 m.
## Ce qui est pris ne revient pas : volume et or viennent toujours de la terre réellement enlevée.

const PAS := 0.25
const N := 32              ## nœuds par côté de case
const COTE := 8.0
const RAYON := 1.6

var v: Vallee
var filons: Filons
var r: Dictionary
var cases := {}            ## Vector2i -> profondeurs (m), N × N
var nappes := {}           ## Vector2i -> niveau de l'eau dans les trous (m), -99 loin de l'eau
var changees := {}         ## cases à redessiner


func _init(vallee: Vallee, f: Filons, reglages: Dictionary) -> void:
	v = vallee
	filons = f
	r = reglages
	v.fouille = self


static func case_de(p: Vector2) -> Vector2i:
	return Vector2i((p / COTE).floor())


func creux(ix: int, iz: int) -> float:
	var c: Variant = cases.get(Vector2i(ix >> 5, iz >> 5))
	return c[(iz & 31) * N + (ix & 31)] if c != null else 0.0


func profondeur(p: Vector2) -> float:
	if not cases.has(case_de(p)):
		return 0.0
	var q := p / PAS
	var i := Vector2i(q.floor())
	var f := q - Vector2(i)
	return lerpf(lerpf(creux(i.x, i.y), creux(i.x + 1, i.y), f.x), lerpf(creux(i.x, i.y + 1), creux(i.x + 1, i.y + 1), f.x), f.y)


## Profondeur de la roche sous la surface (m).
func roche(p: Vector2) -> float:
	return lerpf(r.trou.roche_min, r.trou.roche_max, Filons.taches(p, 7.0))


func nappe(c: Vector2i) -> float:
	if not nappes.has(c):
		nappes[c] = v.niveau_proche((Vector2(c) + Vector2(0.5, 0.5)) * COTE)
	return nappes[c]


func _toucher(ix: int, iz: int, y: float) -> void:
	var c := Vector2i(ix >> 5, iz >> 5)
	_ouvrir(c)
	var t: PackedFloat32Array = cases[c]
	t[(iz & 31) * N + (ix & 31)] = y
	cases[c] = t
	# Un nœud de bord se voit aussi dans la case d'à côté
	for d: Vector2i in [Vector2i(-1, 0), Vector2i(0, -1), Vector2i(-1, -1)]:
		if (d.x == 0 or ix & 31 == 0) and (d.y == 0 or iz & 31 == 0):
			_ouvrir(c + d)


func _ouvrir(c: Vector2i) -> void:
	if not cases.has(c):
		var t := PackedFloat32Array()
		t.resize(N * N)
		cases[c] = t
	changees[c] = true


## Une pelletée : un cône qui s'approfondit en s'évasant, arrêté par la roche. Rend le volume (m³) et l'or (g).
func pelleter(p: Vector2, volume: float) -> Dictionary:
	var noeuds := []
	var o := Vector2i((p / PAS).round())
	var k := ceili(RAYON / PAS)
	var total := 0.0
	for z in range(o.y - k, o.y + k + 1):
		for x in range(o.x - k, o.x + k + 1):
			var q := Vector2(x, z) * PAS
			var d := q.distance_to(p)
			if d < RAYON:
				noeuds.append([x, z, d * r.trou.talus, creux(x, z), roche(q)])
	var bas := 0.0
	var haut: float = roche(p) + 0.2 * r.trou.talus  # au fond, 20 cm de roche nue : pour la suite, viser à côté
	for essai in 16:
		var m := (bas + haut) / 2.0
		total = 0.0
		for n: Array in noeuds:
			total += maxf(minf(n[4], m - n[2]) - n[3], 0.0)
		if total * PAS * PAS > volume:
			haut = m
		else:
			bas = m
	var richesse: float = filons.teneur(p) / r.pelle.volume
	var vieux := filons.ancien_lit(p)
	var pris := 0.0
	var g := 0.0
	for n: Array in noeuds:
		var y := minf(n[4], bas - n[2])
		if y > n[3] + 0.0005:
			pris += (y - n[3]) * PAS * PAS
			g += richesse * n[4] * (Filons.cumul(y / n[4], vieux) - Filons.cumul(n[3] / n[4], vieux)) * PAS * PAS
			_toucher(n[0], n[1], y)
	return {"volume": pris, "or": g}


## Pour la sauvegarde : centimètres, un octet par nœud.
func etat() -> Dictionary:
	var d := {}
	for c: Vector2i in cases:
		var b := PackedByteArray()
		b.resize(N * N)
		for i in N * N:
			b[i] = roundi(cases[c][i] * 100.0)
		d[c] = b
	return d


func restaurer(d: Dictionary) -> void:
	for c: Vector2i in d:
		_ouvrir(c)
		var t := PackedFloat32Array()
		t.resize(N * N)
		for i in N * N:
			t[i] = d[c][i] / 100.0
		cases[c] = t
