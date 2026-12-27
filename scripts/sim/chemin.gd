class_name Chemin
extends RefCounted
## Cherche un trajet que le tombereau peut vraiment suivre : arcs de cercle, marche arrière, pentes, obstacles.
## La pose suivie est le centre de la benne et son cap. Peut tourner dans un autre fil : ne lit que ses arguments.

const N := 101            ## relief au pas de 1 m
const PAS := 2.25         ## longueur d'un morceau de trajet (m)
const COURBE := 0.115     ## courbure la plus serrée (1/m)
const CAPS := 24
const AVANT := 5.4        ## de la benne à la cabine (m)
const BORD := 42.0


## Relief au pas de 1 m, copié du sol.
static func relief(s: Sol) -> PackedFloat32Array:
	var o := PackedFloat32Array()
	o.resize(N * N)
	var i := 0
	for z in N:
		for x in N:
			o[i] = s.h[z * 4 * Sol.N + x * 4]
			i += 1
	return o


static func _case(p: Vector2) -> int:
	return clampi(roundi(p.y) + 50, 1, N - 2) * N + clampi(roundi(p.x) + 50, 1, N - 2)


## Poses [position, cap, sens] du départ au but, ou [] sans chemin. `libre` : cap d'arrivée quelconque.
static func chercher(h: PackedFloat32Array, obstacles: Array[Vector3], depart: Vector2, cap: float, but: Vector2, cap_but: float, libre: bool, monte_max: float, descend_max := 0.5, marge_cap := 0.2) -> Array:
	var gx := PackedFloat32Array()
	var gz := PackedFloat32Array()
	var pris := PackedByteArray()
	gx.resize(N * N)
	gz.resize(N * N)
	pris.resize(N * N)
	for z in range(1, N - 1):
		for x in range(1, N - 1):
			var i := z * N + x
			gx[i] = (h[i + 1] - h[i - 1]) * 0.5
			gz[i] = (h[i + N] - h[i - N]) * 0.5
	_marquer(pris, obstacles, 2.2)
	# Distance au but sur la grille, pour guider la recherche.
	var loin := _distances(gx, gz, pris, _case(but))
	if loin[_case(depart)] > 9000.0:
		return []
	var poses := [[depart, cap, 1, -1, 0.0]]   # position, cap, sens, précédent, coût
	var vus := {}
	var seaux: Array = []
	var bas := 0
	_ranger(seaux, int(loin[_case(depart)] * 2.0), 0)
	var essais := 0
	while bas < seaux.size() and essais < 30000:
		if seaux[bas] == null or seaux[bas].is_empty():
			bas += 1
			continue
		var i: int = seaux[bas].pop_back()
		var n: Array = poses[i]
		var p: Vector2 = n[0]
		var a: float = n[1]
		var cle := (roundi(p.y * 0.6) + 40) * 100000 + (roundi(p.x * 0.6) + 40) * 1000 + posmod(roundi(a / TAU * CAPS), CAPS) * 2 + (1 if n[2] > 0 else 0)
		if vus.has(cle):
			continue
		vus[cle] = true
		essais += 1
		if p.distance_to(but) < 1.3 and (libre or absf(wrapf(a - cap_but, -PI, PI)) < marge_cap):
			var o := []
			while i >= 0:
				o.push_front([poses[i][0], poses[i][1], poses[i][2]])
				i = poses[i][3]
			return o
		for sens: int in [1, -1]:
			for k: float in [0.0, COURBE, -COURBE]:
				var da := k * PAS * sens
				var q := p + Engin.vers(a + da * 0.5) * PAS * sens
				if absf(q.x) > BORD or absf(q.y) > BORD:
					continue
				var b := a + da
				var d := Engin.vers(b)
				if not _passe(gx, gz, pris, q, d, sens, monte_max, descend_max):
					continue
				var g: float = n[4] + PAS * (1.0 if sens > 0 else 1.5) + (0.3 if k != 0.0 else 0.0) + (6.0 if sens != n[2] and n[3] >= 0 else 0.0)
				var reste := loin[_case(q)]
				if reste > 9000.0:
					continue
				poses.append([q, b, sens, i, g])
				_ranger(seaux, maxi(int((g + reste * 1.2) * 2.0), bas), poses.size() - 1)
	return []


## Détour en ligne brisée pour un engin sur chenilles, ou [] s'il n'y en a pas.
static func detour(h: PackedFloat32Array, obstacles: Array[Vector3], depart: Vector2, but: Vector2, marge: float) -> Array[Vector2]:
	var plat := PackedFloat32Array()
	plat.resize(N * N)
	var pris := PackedByteArray()
	pris.resize(N * N)
	_marquer(pris, obstacles, marge)
	for z in range(1, N - 1):
		for x in range(1, N - 1):
			var i := z * N + x
			if absf(h[i + 1] - h[i - 1]) > 1.6 or absf(h[i + N] - h[i - N]) > 1.6:
				pris[i] = 1
	for z in range(-3, 4):  # pouvoir se dégager de là où l'on est
		for x in range(-3, 4):
			pris[_case(depart + Vector2(x, z))] = 0
	var loin := _distances(plat, plat, pris, _case(but))
	var o: Array[Vector2] = []
	var i := _case(depart)
	for n in 300:
		var j := i
		for v: int in [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1]:
			if loin[i + v] < loin[j]:
				j = i + v
		if j == i:
			break
		i = j
		if n % 3 == 2:
			o.append(Vector2(i % N - 50, i / N - 50))
	if loin[i] > 1.5:
		return []
	o.append(but)
	return o


static func _marquer(pris: PackedByteArray, obstacles: Array[Vector3], marge: float) -> void:
	for k in obstacles:
		var r := k.z + marge
		for z in range(maxi(0, floori(k.y - r) + 50), mini(N, ceili(k.y + r) + 51)):
			for x in range(maxi(0, floori(k.x - r) + 50), mini(N, ceili(k.x + r) + 51)):
				if Vector2(x - 50 - k.x, z - 50 - k.y).length() < r:
					pris[z * N + x] = 1


static func _ranger(seaux: Array, f: int, i: int) -> void:
	if f >= seaux.size():
		seaux.resize(f + 40)
	if seaux[f] == null:
		seaux[f] = []
	seaux[f].append(i)


## Le camion tient-il ici ? On regarde sous la cabine, sous la benne et à l'arrière.
static func _passe(gx: PackedFloat32Array, gz: PackedFloat32Array, pris: PackedByteArray, q: Vector2, d: Vector2, sens: int, monte_max: float, descend_max: float) -> bool:
	for a: float in [AVANT + 1.0, 2.6, 0.0, -1.8]:
		var i := _case(q + d * a)
		if pris[i]:
			return false
		var pente := (gx[i] * d.x + gz[i] * d.y) * sens
		if pente > monte_max or pente < -descend_max or absf(gx[i] * -d.y + gz[i] * d.x) > 0.45:
			return false
	return true


static func _distances(gx: PackedFloat32Array, gz: PackedFloat32Array, pris: PackedByteArray, but: int) -> PackedFloat32Array:
	var o := PackedFloat32Array()
	o.resize(N * N)
	o.fill(9999.0)
	o[but] = 0.0
	var file := PackedInt32Array([but])
	var k := 0
	while k < file.size():
		var i := file[k]
		k += 1
		var x := i % N
		var z := i / N
		if x < 2 or z < 2 or x > N - 3 or z > N - 3:
			continue
		for v: int in [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1]:
			var j := i + v
			var g := o[i] + (1.0 if absi(v) == 1 or absi(v) == N else 1.414)
			if g < o[j] - 0.01 and not pris[j] and absf(gx[j]) < 0.6 and absf(gz[j]) < 0.6:
				o[j] = g
				file.append(j)
	return o
