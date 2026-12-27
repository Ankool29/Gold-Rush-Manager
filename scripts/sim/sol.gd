class_name Sol
extends RefCounted
## Le sol de la concession. Aucun affichage ici.
## Chaque point : un sol en place (roche, graviers, stérile, mousse, limites fixes) et, dessus, de la terre
## meuble qui garde sa composition (part de graviers, or). Volume en place et or sont conservés.

enum Couche { MOUSSE, STERILE, GRAVIER, ROCHE }

const N := 401             ## points par côté
const C := 0.25            ## taille d'une case (m)
const DEMI := 50.0         ## demi-terrain (m)
const BLOC := 10           ## cases par bloc d'éboulement
const NB := 40             ## blocs par côté
const PENTE_MEUBLE := 0.17 ## dénivelé tenu par case, terre meuble (~34°)
const PENTE_FERME := 0.5   ## dénivelé tenu par case, sol en place (~63°)
const HAUT_LAME := 2.4        ## hauteur de terre retenue devant la lame (m), au-delà elle déborde
const PAS := 8               ## points de déversement par couloir devant la lame
const PRISE := [0.14, 0.12, 0.09, 0.012]  ## épaisseur raclée au plus par passe, selon la couche

var h := PackedFloat32Array()        ## surface (m)
var place := PackedFloat32Array()    ## dessus du sol en place ; au-dessus : terre meuble
var part := PackedFloat32Array()     ## part de graviers dans la terre meuble (0 à 1)
var or_m := PackedFloat32Array()     ## or dans la terre meuble (g par m³ meuble)
var z_roche := PackedFloat32Array()  ## limites des couches d'origine
var z_gravier := PackedFloat32Array()
var z_sterile := PackedFloat32Array()
var teneur := PackedFloat32Array()   ## richesse locale (g par m³ en place)
var fixe := PackedByteArray()        ## 1 : sol en place intouchable (sous l'usine)
var eveil := {}                      ## blocs à ébouler -> passes restantes
var groupe := false
var change := true                   ## l'affichage doit être mis à jour

# Résultat du dernier coup de lame
var charge := 0.0         ## m³ meubles devant la lame
var charge_gravier := 0.0 ## part de graviers dans la charge
var effort := 0.0         ## m³ de sol en place arrachés
var touche := Couche.MOUSSE

var _p: Dictionary
var _foison := 1.25
var _grattable := 0.5
var _haut := 0.0
var _bas := 0.0
# Terre en main (évite d'allouer à chaque transfert)
var _vol := 0.0
var _part := 0.0
var _or := 0.0
# Points où la lame peut verser, recalculés à chaque passe
var _couloirs := PackedInt32Array()
var _bords := PackedInt32Array()
var _demi_couloirs := 0


func _init(p: Dictionary) -> void:
	_p = p
	_foison = p.foisonnement
	_grattable = p.roche_grattable_m
	_haut = p.or_g_m3.part_haut
	_bas = p.or_g_m3.part_bas
	for a: PackedFloat32Array in [h, place, part, or_m, z_roche, z_gravier, z_sterile, teneur]:
		a.resize(N * N)
	fixe.resize(N * N)
	refaire()


## Réglages de génération, gardés dans la sauvegarde.
func reglages() -> Dictionary:
	return _p


func regler(donnees: Dictionary) -> void:
	if donnees != _p:
		_p = donnees
		_foison = _p.foisonnement
		_grattable = _p.roche_grattable_m
		_haut = _p.or_g_m3.part_haut
		_bas = _p.or_g_m3.part_bas
	refaire()


## Terrain d'origine, toujours le même pour une même graine.
func refaire() -> void:
	var g: int = _p.graine
	var b_relief := _bruit(g, 0.018)
	var b_sol := _bruit(g + 1, 0.05)
	var b_lit := _bruit(g + 2, 0.012)
	var lit: Dictionary = _p.ancien_lit
	var dalle: Dictionary = _p.dalle
	eveil.clear()
	part.fill(0.0)
	or_m.fill(0.0)
	var i := 0
	for z in N:
		var pz := z * C - DEMI
		var axe: float = b_lit.get_noise_1d(pz) * lit.meandre_m
		for x in N:
			var px := x * C - DEMI
			var bord := smoothstep(0.0, 7.0, DEMI - maxf(absf(px), absf(pz)))
			var s := b_sol.get_noise_2d(px, pz) * 0.5 + 0.5
			var e: float = (px - axe) / lit.largeur_m
			var paleo := exp(-e * e)
			var y: float = (b_relief.get_noise_2d(px, pz) * _p.relief_m - paleo * lit.creux_surface_m) * bord
			var hors := maxf(absf(px - dalle.x) - dalle.demi_x, absf(pz - dalle.z) - dalle.demi_z)
			y *= smoothstep(0.0, dalle.fondu_m, hors)
			fixe[i] = 1 if absf(px - dalle.x) < dalle.fixe_demi_x and pz > dalle.fixe_z[0] and pz < dalle.fixe_z[1] else 0
			var mousse: float = lerpf(_p.mousse_m[0], _p.mousse_m[1], s)
			var sterile: float = lerpf(_p.sterile_m[0], _p.sterile_m[1], 1.0 - s)
			var gravier: float = lerpf(_p.gravier_m[0], _p.gravier_m[1], s) + paleo * lit.creux_roche_m
			h[i] = y
			place[i] = y
			z_sterile[i] = y - mousse
			z_gravier[i] = y - mousse - sterile
			z_roche[i] = y - mousse - sterile - gravier
			teneur[i] = _p.or_g_m3.fond * (0.5 + s) + _p.or_g_m3.ancien_lit * paleo * (0.7 + 0.6 * s)
			i += 1
	change = true


func _bruit(g: int, f: float) -> FastNoiseLite:
	var b := FastNoiseLite.new()
	b.seed = g
	b.frequency = f
	return b


func indice(p: Vector2) -> int:
	return clampi(roundi((p.y + DEMI) / C), 3, N - 4) * N + clampi(roundi((p.x + DEMI) / C), 3, N - 4)


func hauteur(p: Vector2) -> float:
	var x := clampf((p.x + DEMI) / C, 0.0, N - 1.001)
	var z := clampf((p.y + DEMI) / C, 0.0, N - 1.001)
	var i := int(z) * N + int(x)
	var fx := x - int(x)
	return lerpf(lerpf(h[i], h[i + 1], fx), lerpf(h[i + N], h[i + N + 1], fx), z - int(z))


func couche(i: int) -> Couche:
	var y := place[i] - 0.001
	if y < z_roche[i]:
		return Couche.ROCHE
	if y < z_gravier[i]:
		return Couche.GRAVIER
	return Couche.STERILE if y < z_sterile[i] else Couche.MOUSSE


## Or en place sous la hauteur y (g par m²). L'or se concentre au contact de la roche.
func _or_sous(i: int, y: float) -> float:
	var r := z_roche[i]
	if y <= r:
		# Fissures de la roche : richesse du contact, qui s'épuise en profondeur.
		var k := clampf((y - r + _grattable) / _grattable, 0.0, 1.0)
		return teneur[i] * _bas * _grattable * 0.5 * k * k
	var ep := z_gravier[i] - r
	var u := minf((y - r) / ep, 1.0)
	var v := 1.0 - u
	return teneur[i] * (_bas * _grattable * 0.5 + ep * (_haut * u + (_bas - _haut) * 0.25 * (1.0 - v * v * v * v)))


## Enlève une épaisseur q en surface : meuble d'abord, puis sol en place (qui foisonne).
func _prendre(i: int, q: float) -> void:
	var meuble := h[i] - place[i]
	if q <= meuble:
		h[i] -= q
		_vol = q
		_part = part[i]
		_or = or_m[i]
		return
	var y1 := place[i]
	var y0 := y1 if fixe[i] else maxf(h[i] - q, minf(z_roche[i] - _grattable, y1))
	var pris := (y1 - y0) * _foison
	_vol = meuble + pris
	if _vol <= 0.0:
		return
	var grav := clampf(z_gravier[i] - y0, 0.0, y1 - y0) * _foison
	_part = (part[i] * meuble + grav) / _vol
	_or = (or_m[i] * meuble + _or_sous(i, y1) - _or_sous(i, y0)) / _vol
	h[i] = y0
	place[i] = y0


## Dépose la terre en main.
func _poser(i: int) -> void:
	if _vol <= 0.0:
		return
	var meuble := h[i] - place[i]
	var t := meuble + _vol
	part[i] = (part[i] * meuble + _part * _vol) / t
	or_m[i] = (or_m[i] * meuble + _or * _vol) / t
	h[i] += _vol


func reveiller(i: int) -> void:
	eveil[mini(i / N / BLOC, NB - 1) * NB + mini(i % N / BLOC, NB - 1)] = 6


## Godet : prend dans un rectangle ce qui dépasse de la hauteur y, tant qu'il reste de la place.
func creuser(centre: Vector2, dir: Vector2, demi_l: float, demi_a: float, bas: float, dans: Charge, capacite: float) -> void:
	prendre_cases(cases(centre, dir, demi_l, demi_a), bas, dans, capacite)


func prendre_cases(points: PackedInt32Array, bas: float, dans: Charge, capacite: float) -> void:
	for i in points:
		var q := minf(h[i] - bas, (capacite - dans.vol) / (C * C))
		if q <= 0.001:
			continue
		_prendre(i, q)
		dans.ajouter(_vol * C * C, _part, _or)
		reveiller(i)
		change = true


## Verse un volume (m³) dans un rectangle, toujours au plus creux.
func verser(centre: Vector2, dir: Vector2, demi_l: float, demi_a: float, volume: float, p: float, o: float) -> void:
	var points := cases(centre, dir, demi_l, demi_a)
	var reste := volume / (C * C)
	while reste > 0.0:
		var b := points[0]
		for i in points:
			if h[i] < h[b]:
				b = i
		_vol = minf(reste, 0.12)
		_part = p
		_or = o
		reste -= _vol
		_poser(b)
		reveiller(b)
	change = true


## Points de la grille dans un rectangle orienté.
func cases(centre: Vector2, dir: Vector2, demi_l: float, demi_a: float) -> PackedInt32Array:
	var cote := Vector2(-dir.y, dir.x)
	var r := demi_l + demi_a
	var o := PackedInt32Array()
	for z in range(clampi(int((centre.y - r + DEMI) / C), 4, N - 5), clampi(int((centre.y + r + DEMI) / C) + 1, 4, N - 5) + 1):
		for x in range(clampi(int((centre.x - r + DEMI) / C), 4, N - 5), clampi(int((centre.x + r + DEMI) / C) + 1, 4, N - 5) + 1):
			var e := Vector2(x * C - DEMI, z * C - DEMI) - centre
			if absf(e.dot(cote)) <= demi_l and absf(e.dot(dir)) <= demi_a:
				o.append(z * N + x)
	if o.is_empty():
		o.append(indice(centre))
	return o


## Racle au-dessus de `coupe` et pousse la terre du côté où va la lame (`sens` : 1, -1, ou 0 à l'arrêt).
func lame(centre: Vector2, dir: Vector2, demi_l: float, coupe: float, sens: float) -> void:
	var cote := Vector2(-dir.y, dir.x)
	var r := demi_l + 1.4
	var m := centre + dir * 1.2
	var x0 := clampi(int((m.x - r + DEMI) / C), 4, N - 5)
	var x1 := clampi(int((m.x + r + DEMI) / C) + 1, 4, N - 5)
	var z0 := clampi(int((m.y - r + DEMI) / C), 4, N - 5)
	var z1 := clampi(int((m.y + r + DEMI) / C) + 1, 4, N - 5)
	var v_tout := 0.0
	var v_grav := 0.0
	var compte := [0, 0, 0, 0]
	effort = 0.0
	if sens != 0.0:
		_preparer_couloirs(centre, dir, cote, demi_l, sens)
	for z in range(z0, z1 + 1):
		var ez := z * C - DEMI - centre.y
		for x in range(x0, x1 + 1):
			var ex := x * C - DEMI - centre.x
			if absf(ex * cote.x + ez * cote.y) > demi_l:
				continue
			var f := ex * dir.x + ez * dir.y
			if f < -0.35 or f > 3.2:
				continue
			var i := z * N + x
			var trop := h[i] - coupe
			if trop <= 0.0:
				continue
			if f > 0.1:
				var meuble := minf(h[i] - place[i], trop)
				v_tout += meuble
				v_grav += meuble * part[i]
				continue
			if sens == 0.0:
				continue
			var libre := h[i] - place[i]
			if trop > libre:
				var k := couche(i)
				compte[k] += 1
				var dur: float = minf(trop - libre, PRISE[k])
				if k == Couche.ROCHE:
					dur = minf(dur, maxf(place[i] - z_roche[i] + _grattable, 0.0))
				trop = libre + dur
				effort += dur
			if trop <= 0.0:
				continue
			# Par petites pelletées : une colonne entière versée d'un coup ferait un pic.
			var couloir := clampi(roundi((ex * cote.x + ez * cote.y) / C) + _demi_couloirs, 1, 2 * _demi_couloirs - 1)
			while trop > 0.001:
				var q := minf(trop, 0.25)
				trop -= q
				var b := _ou_verser(couloir, coupe + HAUT_LAME)
				if b < 0:
					break
				_prendre(i, q)
				_poser(b)
				reveiller(b)
			reveiller(i)
			change = true
	charge = v_tout * C * C
	charge_gravier = v_grav / v_tout if v_tout > 0.0 else 0.0
	effort *= C * C
	var mieux: int = compte.max()
	if mieux > 0:
		touche = compte.find(mieux) as Couche


func _preparer_couloirs(centre: Vector2, dir: Vector2, cote: Vector2, demi_l: float, sens: float) -> void:
	_demi_couloirs = roundi(demi_l / C) + 1
	_couloirs.resize((2 * _demi_couloirs + 1) * PAS)
	var i := 0
	for l in range(-_demi_couloirs, _demi_couloirs + 1):
		for k in PAS:
			var p := centre + dir * ((0.4 if sens > 0.0 else 0.65) + k * 0.33) * sens + cote * l * C
			_couloirs[i] = roundi((p.y + DEMI) / C) * N + roundi((p.x + DEMI) / C)
			i += 1
	_bords.resize(2 * 30)
	i = 0
	for s: float in [-1.0, 1.0]:
		for k in 5:
			for m in 6:
				var p := centre + dir * (k * 0.4 - 0.4) * sens + cote * s * (demi_l + 0.35 + m * 0.3)
				_bords[i] = roundi((p.y + DEMI) / C) * N + roundi((p.x + DEMI) / C)
				i += 1


## La terre poussée roule sur le tas, là où le talus est le plus creux. Lame pleine (`plafond`) : elle
## s'échappe sur les côtés en cordon. Côtés pleins aussi : -1, elle passe par-dessus la lame.
func _ou_verser(couloir: int, plafond: float) -> int:
	var mieux := INF
	var b := -1
	for c in range(couloir - 1, couloir + 2):
		for k in PAS:
			var j := _couloirs[c * PAS + k]
			var niveau := h[j] + k * 0.2
			if niveau < mieux:
				mieux = niveau
				b = j
	if mieux < plafond:
		return b
	mieux = plafond + 0.3
	b = -1
	var debut := 0 if couloir < _demi_couloirs else 30
	for n in range(debut, debut + 30):
		var j := _bords[n]
		if h[j] < mieux:
			mieux = h[j]
			b = j
	return b


## Les chenilles arrachent la mousse en surface.
func marquer(p: Vector2) -> void:
	var i := indice(p)
	for j: int in [i, i + 1, i + N]:
		if h[j] == place[j] and place[j] > z_sterile[j]:
			_prendre(j, 0.03)
			_poser(j)
			change = true


## Batée : teneur (g/m³) et nature de la terre de surface sur un petit carré.
func batee(p: Vector2) -> Dictionary:
	var i0 := indice(p)
	var g := 0.0
	var grav := 0.0
	var meuble := 0
	for dz in [-1, 0, 1]:
		for dx in [-1, 0, 1]:
			var i: int = i0 + dz * N + dx
			if h[i] - place[i] > 0.05:
				g += or_m[i]
				grav += part[i]
				meuble += 1
			else:
				var y := place[i]
				var bas := maxf(y - 0.1, minf(z_roche[i] - _grattable, y))
				if y - bas > 0.001:
					g += (_or_sous(i, y) - _or_sous(i, bas)) / (y - bas)
				grav += 1.0 if y <= z_gravier[i] else 0.0
	return {"or": g / 9.0, "gravier": grav / 9.0, "meuble": meuble > 4, "couche": couche(i0)}


## Appelé par un engin conduit seul ; sur un chantier, c'est Chantier qui fait ébouler une fois pour tous.
func ebouler_seul() -> void:
	if not groupe:
		ebouler()


## Une passe d'éboulement sur les blocs réveillés.
func ebouler() -> void:
	for b: int in eveil.keys():
		var bx := b % NB
		var bz := b / NB
		if _bloc(bx, bz):
			for v: Vector2i in [Vector2i(0, 0), Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
				var vx := bx + v.x
				var vz := bz + v.y
				if vx >= 0 and vx < NB and vz >= 0 and vz < NB:
					eveil[vz * NB + vx] = maxi(eveil.get(vz * NB + vx, 0), 3)
			change = true
		else:
			eveil[b] -= 1
			if eveil[b] <= 0:
				eveil.erase(b)


func _bloc(bx: int, bz: int) -> bool:
	var bouge := false
	for z in range(maxi(bz * BLOC, 3), mini(bz * BLOC + BLOC, N - 4)):
		for x in range(maxi(bx * BLOC, 3), mini(bx * BLOC + BLOC, N - 4)):
			var i := z * N + x
			var hi := h[i]
			for k in 4:
				var j := i + 1
				var large := 1.0
				if k == 1:
					j = i + N
				elif k == 2:
					j = i + N + 1
					large = 1.414
				elif k == 3:
					j = i + N - 1
					large = 1.414
				var ecart := hi - h[j]
				if absf(ecart) <= PENTE_MEUBLE * large:
					continue
				var haut := i
				var bas := j
				if ecart < 0.0:
					haut = j
					bas = i
					ecart = -ecart
				var meuble := h[haut] - place[haut]
				var q := 0.0
				if meuble > 0.002:
					q = minf((ecart - PENTE_MEUBLE * large) * 0.22, meuble)
				elif place[haut] > z_roche[haut] and not fixe[haut]:
					q = (ecart - PENTE_FERME * large) * 0.2
				if q <= 0.0005:
					continue
				_prendre(haut, q)
				_poser(bas)
				hi = h[i]
				if q > 0.002:
					bouge = true
	return bouge


## Bilan pour les tests : x = volume ramené au sol en place (m³), y = or total (g).
func bilan() -> Vector2:
	var v := 0.0
	var g := 0.0
	for i in N * N:
		var meuble := h[i] - place[i]
		v += place[i] + meuble / _foison
		g += _or_sous(i, place[i]) + meuble * or_m[i]
	return Vector2(v, g) * C * C


## Profondeur sous le terrain d'origine (m), à l'épaisseur de mousse près.
func creuse_a(i: int) -> float:
	return z_sterile[i] + 0.25 - h[i]


## Mesure le trou où se trouve un point : côtés, fond, volume. Vide s'il n'y a pas de trou.
func trou(ou: Vector2) -> Dictionary:
	const SEUIL := 0.4
	const PAS := 2      # une case sur deux : 50 cm
	const M := 200
	var d := indice(ou)
	var depart := clampi(d / N / PAS, 1, M - 2) * M + clampi(d % N / PAS, 1, M - 2)
	var vus := {depart: true}
	var file := PackedInt32Array([depart])
	var a := Vector2i(M, M)
	var b := Vector2i.ZERO
	var fond := 0.0
	var vol := 0.0
	var k := 0
	while k < file.size() and k < 6400:
		var c := file[k]
		k += 1
		var x := c % M
		var z := c / M
		var y := creuse_a(z * PAS * N + x * PAS)
		if y < SEUIL:
			continue
		a = Vector2i(mini(a.x, x), mini(a.y, z))
		b = Vector2i(maxi(b.x, x), maxi(b.y, z))
		fond = maxf(fond, y)
		vol += y * 0.25
		if x < 2 or z < 2 or x > M - 3 or z > M - 3:
			continue
		for v: int in [c - 1, c + 1, c - M, c + M]:
			if not vus.has(v):
				vus[v] = true
				file.append(v)
	if vol < 1.0:
		return {}
	return {"cotes": Vector2(b.x - a.x + 1, b.y - a.y + 1) * 0.5, "fond": fond, "vol": vol, "ici": maxf(creuse_a(d), 0.0)}
