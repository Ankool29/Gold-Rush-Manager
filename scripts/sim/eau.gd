class_name Eau
extends RefCounted
## L'eau de la concession, sur une grille de 1 m : nappe, écoulement, boue en suspension, pompes.
## Un pas d'eau s'étale sur 8 images. Volume suivi : `entrees` - `sorties` = eau présente. Valeurs : data/eau.json.

const N := 101
const IMAGES := 8
const FILM := 0.0005     ## en dessous, une case est sèche (m)
const CHAMPS := ["e", "boue", "depot", "aspire", "rejette", "marche", "citerne", "trouble"]
enum { USINE, FOSSE }

var sol: Sol
var p: Dictionary
var e := PackedFloat32Array()      ## hauteur d'eau (m), donc m³ par case
var boue := PackedFloat32Array()   ## boue en suspension (m³)
var depot := PackedFloat32Array()  ## boue déposée, pas encore versée sur le sol (m³)
var fond := PackedFloat32Array()   ## sol moyen de la case
var nappe := PackedFloat32Array()
# Pompes : points posés par le joueur (INF = pas posée)
var aspire := [Vector2.INF, Vector2.INF]
var rejette := [Vector2.INF, Vector2.INF]
var marche := [true, true]
var louee := false                 ## la pompe de fosse est sur le chantier
var crepine := 0                   ## case où plonge la pompe de fosse
var debits := [0.0, 0.0]           ## m³/min mesurés
var citerne := 3.0                 ## réserve de l'usine (m³)
var trouble := 0.0                 ## boue par m³ d'eau dans la citerne
var secours := 0.0                 ## part de l'eau de l'usine venue du secours, lissée
var entrees := 0.0
var sorties := 0.0
var image := PackedFloat32Array()  ## pour l'affichage : niveau, hauteur d'eau, trouble, 0
var change := true
var _fx := PackedFloat32Array()
var _fz := PackedFloat32Array()
var _bx := PackedFloat32Array()
var _bz := PackedFloat32Array()
var _mouille := PackedInt32Array() ## cases mouillées par rangée
var _creux := PackedInt32Array()   ## cases sous la nappe par rangée
var _eau_usee := 0.0
var _boue_usee := 0.0
var _tic := 0
var _rang := 0


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	for a: PackedFloat32Array in [e, boue, depot, fond, nappe, _fx, _fz, _bx, _bz]:
		a.resize(N * N)
	image.resize(N * N * 4)
	_mouille.resize(N)
	_creux.resize(N)
	replacer()


func replacer() -> void:
	for a: PackedFloat32Array in [e, boue, depot]:
		a.fill(0.0)
	aspire = [Vector2.INF, Vector2.INF]
	rejette = [Vector2.INF, Vector2.INF]
	marche = [true, true]
	louee = false
	crepine = 0
	citerne = 3.0
	trouble = 0.0
	entrees = 3.0
	sorties = 0.0
	reprendre()


## Recalcule tout ce qui se déduit du sol (nouvelle partie, partie chargée).
func reprendre() -> void:
	for a: PackedFloat32Array in [_fx, _fz, _bx, _bz]:
		a.fill(0.0)
	_eau_usee = 0.0
	_boue_usee = 0.0
	for z in N:
		for x in N:
			nappe[z * N + x] = sol.z_sterile[mini(z * 4, Sol.N - 1) * Sol.N + mini(x * 4, Sol.N - 1)] - p.nappe_sous_mousse_m
		_sonder(z)
	for z in N:
		_montrer(z)
	entrees = volume() + sorties
	change = true


func volume() -> float:
	var t := citerne + _eau_usee
	for q in e:
		t += q
	return t


## Boue hors du sol (m³), pour les bilans.
func boue_total() -> float:
	var t := _boue_usee + citerne * trouble
	for i in N * N:
		t += boue[i] + depot[i]
	return t


func _sonder(z: int) -> void:
	var c := 0
	var m := 0
	var h := sol.h
	for x in N:
		var i := z * N + x
		var j := clampi(z * 4, 1, Sol.N - 2) * Sol.N + clampi(x * 4, 1, Sol.N - 2)
		fond[i] = (h[j] * 2.0 + h[j - Sol.N - 1] + h[j - Sol.N + 1] + h[j + Sol.N - 1] + h[j + Sol.N + 1]) / 6.0
		if fond[i] < nappe[i]:
			c += 1
		if e[i] > FILM:
			m += 1
	_creux[z] = c
	_mouille[z] = m


func case_de(ou: Vector2) -> int:
	return clampi(roundi(ou.y) + 50, 1, N - 2) * N + clampi(roundi(ou.x) + 50, 1, N - 2)


## Hauteur d'eau au-dessus du sol en un point (m).
func profondeur(ou: Vector2) -> float:
	var i := case_de(ou)
	if e[i] <= 0.02:
		return 0.0
	return maxf(fond[i] + e[i] - sol.hauteur(ou), 0.0)


func circuit() -> bool:
	return aspire[USINE] != Vector2.INF and rejette[USINE] != Vector2.INF


## Part d'or perdue à cause de l'eau sale.
func perte() -> float:
	return p.perte_max * clampf((trouble - p.propre) / (p.sale - p.propre), 0.0, 1.0)


## L'usine lave au plus `vol` m³ de graviers ; rend ce que l'eau disponible permet.
func laver(vol: float) -> float:
	var q := minf(vol, citerne / p.par_m3)
	var a: float = q * p.par_m3
	citerne -= a
	if circuit():
		_eau_usee += a
		_boue_usee += a * trouble + q * p.boue_part
	else:
		sorties += a
		_boue_usee += a * trouble  # reste de boue si le circuit vient d'être retiré
	return q


func avancer(dt: float) -> void:
	var pas := dt * IMAGES
	match _tic % IMAGES:
		0:
			_couler(1, 34, pas)
		1:
			_couler(34, 67, pas)
		2:
			_couler(67, N - 1, pas)
		3:
			_bouger(1, 50, pas)
		4:
			_bouger(50, N - 1, pas)
		5:
			_pomper(pas)
		6:
			for k in 13:
				_sonder(_rang)
				_rang = (_rang + 1) % N
		7:
			for z in range(1, N - 1):
				if _mouille[z - 1] + _mouille[z] + _mouille[z + 1] > 0 or image[z * N * 4 + 3] > 0.0:
					_montrer(z)
			change = true
	_tic += 1


## Débits entre cases voisines (méthode des tuyaux virtuels), et la boue qu'ils emportent.
func _couler(z0: int, z1: int, dt: float) -> void:
	var lim := 0.24 / dt
	var g := dt * 2.9
	for z in range(z0, z1):
		if _mouille[z] == 0 and _mouille[z + 1] == 0:
			continue
		for x in range(1, N - 1):
			var i := z * N + x
			var a := e[i]
			var b := e[i + 1]
			var c := e[i + N]
			if a <= FILM and b <= FILM and c <= FILM:
				_fx[i] = 0.0
				_fz[i] = 0.0
				_bx[i] = 0.0
				_bz[i] = 0.0
				continue
			var s := fond[i] + a
			var f := clampf(_fx[i] * 0.97 + g * clampf(s - fond[i + 1] - b, -1.0, 1.0), -b * lim, a * lim)
			_fx[i] = f if x < N - 2 else 0.0
			_bx[i] = _fx[i] * (boue[i] / a if f > 0.0 else (boue[i + 1] / b if b > 0.0 else 0.0))
			f = clampf(_fz[i] * 0.97 + g * clampf(s - fond[i + N] - c, -1.0, 1.0), -c * lim, a * lim)
			_fz[i] = f if z < N - 2 else 0.0
			_bz[i] = _fz[i] * (boue[i] / a if f > 0.0 else (boue[i + N] / c if c > 0.0 else 0.0))


## Applique les débits, puis suintement de la nappe, infiltration et dépôt de la boue.
func _bouger(z0: int, z1: int, dt: float) -> void:
	var infiltre: float = p.infiltre_m_s * dt
	var tombe: float = dt / p.decante_s
	for z in range(z0, z1):
		if _mouille[z - 1] + _mouille[z] + _mouille[z + 1] + _creux[z] == 0:
			continue
		var m := 0
		for x in range(1, N - 1):
			var i := z * N + x
			var a := e[i] + dt * (_fx[i - 1] - _fx[i] + _fz[i - N] - _fz[i])
			var s := fond[i] + a
			var n := nappe[i]
			if s < n:
				var paroi := fond[i - 1] > n or fond[i + 1] > n or fond[i - N] > n or fond[i + N] > n
				var q: float = (n - s) * dt * (p.suinte_paroi if paroi else p.suinte_fond)
				a += q
				entrees += q
			elif a > 0.0:
				var q := minf(a, infiltre)
				a -= q
				sorties += q
			else:
				continue
			if x == 1 or z == 1 or x == N - 2 or z == N - 2:  # le bord de la carte laisse filer
				sorties += a * 0.3
				a *= 0.7
			e[i] = a
			if a > FILM:
				m += 1
			var b := boue[i] + dt * (_bx[i - 1] - _bx[i] + _bz[i - N] - _bz[i])
			if b > 0.0:
				var d := b * tombe if a > FILM else b
				b -= d
				depot[i] += d
				if depot[i] > 0.04:
					sol.verser(Vector2(x - 50, z - 50), Vector2(0, 1), 0.5, 0.5, depot[i], 0.0, 0.0)
					depot[i] = 0.0
			boue[i] = maxf(b, 0.0)
		_mouille[z] = m


func _pomper(dt: float) -> void:
	var plein: float = p.pompe_m3_min / 60.0 * dt
	# Usine : d'abord son bassin, puis le secours.
	var q := 0.0
	var place := 3.0 - citerne
	if circuit():
		# Plus le bassin est plein, plus il fournit ; le secours complète, ce qui le remplit au départ.
		var fournit := clampf((profondeur(aspire[USINE]) - 0.4) / 0.6, 0.0, 1.0)
		var r := _aspirer(case_de(aspire[USINE]), minf(plein * fournit, place))
		q = r.x
		trouble = (trouble * citerne + r.y) / maxf(citerne + q, 0.001)
		citerne += q
	debits[USINE] = lerpf(debits[USINE], q / dt * 60.0, 0.1)
	var s := minf(3.0 - citerne, p.secours_m3_min / 60.0 * dt)
	if s > 0.0:
		trouble *= citerne / (citerne + s)
		citerne += s
		entrees += s
	if place > 0.001:
		secours = lerpf(secours, s / (q + s) if q + s > 0.0 else 1.0, 0.05)
	if circuit():
		_rejeter(rejette[USINE], _eau_usee, _boue_usee)
	else:
		sorties += _eau_usee
	_eau_usee = 0.0
	_boue_usee = 0.0
	# Fosse
	var f := Vector2.ZERO
	if louee and marche[FOSSE] and aspire[FOSSE] != Vector2.INF and rejette[FOSSE] != Vector2.INF:
		if _tic % (IMAGES * 8) == 5 or crepine == 0:
			crepine = _point_bas(aspire[FOSSE])
		f = _aspirer(crepine, plein)
		_rejeter(rejette[FOSSE], f.x, f.y)
	debits[FOSSE] = lerpf(debits[FOSSE], f.x / dt * 60.0, 0.1)


## Case la plus profonde à moins de 6 m : on traîne la crépine au point bas.
func _point_bas(ou: Vector2) -> int:
	var c := case_de(ou)
	var m := c
	for z in range(-6, 7):
		for x in range(-6, 7):
			var j := case_de(ou + Vector2(x, z))
			if e[j] > e[m] + 0.02:
				m = j
	return m


## Prend au plus q m³ autour d'une case ; rend l'eau et la boue prises.
func _aspirer(c: int, q: float) -> Vector2:
	var t := 0.0
	for z in [-N, 0, N]:
		for x in [-1, 0, 1]:
			t += e[c + z + x]
	q = minf(q, t * 0.4)
	if t < 0.25 or q <= 0.0:  # la crépine prend l'air
		return Vector2.ZERO
	var b := 0.0
	for z in [-N, 0, N]:
		for x in [-1, 0, 1]:
			var i: int = c + z + x
			b += boue[i] * q / t
			boue[i] -= boue[i] * q / t
			e[i] -= e[i] * q / t
	return Vector2(q, b)


func _rejeter(ou: Vector2, q: float, b: float) -> void:
	if q <= 0.0:
		return
	var c := case_de(ou)
	for z in [-N, 0, N]:
		for x in [-1, 0, 1]:
			e[c + z + x] += q / 9.0
			boue[c + z + x] += b / 9.0
		_mouille[(c + z) / N] = maxi(_mouille[(c + z) / N], 1)


## Rangée à montrer : une case sèche au bord de l'eau prolonge le niveau sous le terrain.
func _montrer(z: int) -> void:
	var vu := 0.0
	for x in N:
		var i := z * N + x
		var a := e[i]
		var k := i * 4
		if a > 0.01:
			image[k] = fond[i] + a
			image[k + 1] = a
			image[k + 2] = boue[i] / a
			vu = 1.0
			continue
		var n := -9.0
		var t := 0.0
		if x > 0 and x < N - 1 and z > 0 and z < N - 1:
			for j: int in [i - 1, i + 1, i - N, i + N, i - N - 1, i - N + 1, i + N - 1, i + N + 1]:
				if e[j] > 0.01 and fond[j] + e[j] > n:
					n = fond[j] + e[j]
					t = boue[j] / e[j]
		image[k] = minf(n, fond[i] - 0.05)
		image[k + 1] = 0.0
		image[k + 2] = t
		vu = 1.0 if n > -9.0 else vu
	image[z * N * 4 + 3] = vu


## Cases trop profondes pour rouler, à éviter par les trajets.
func obstacles() -> Array[Vector3]:
	var o: Array[Vector3] = []
	for z in range(1, N - 1):
		if _mouille[z] == 0:
			continue
		for x in range(1, N - 1):
			if e[z * N + x] > p.gue_m - 0.2:
				o.append(Vector3(x - 50, z - 50, -1.4))
	return o
