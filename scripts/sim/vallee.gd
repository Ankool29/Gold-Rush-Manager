class_name Vallee
extends RefCounted
## La vallée : relief, eau, arbres et rochers, générés hors du jeu par tools/genere_vallee.py. Aucun affichage ici.

const D := 512.0         ## demi-côté (m), grille de 1 m
const BORD := 500.0      ## limite de la marche
const MAILLE := 4.0      ## rangement des obstacles

var n := 1025
var h := PackedFloat32Array()        ## relief (m)
var niveau := PackedFloat32Array()   ## surface de l'eau (m), -99 au sec
var masque := PackedByteArray()      ## normale x, normale z, graviers, forêt
var fond := PackedByteArray()        ## profondeur prolongée sur les berges, pour l'affichage
var loin := PackedFloat32Array()
var arbres := PackedFloat32Array()   ## x, z, taille, genre (0 épicéa, 1 bouleau, 2 buisson)
var rochers := PackedFloat32Array()  ## x, z, taille, angle
var cours: Array[PackedFloat32Array] = []  ## rivière puis ruisseaux : x, z, niveau, demi-largeur, courbure
var cabane := Vector2.ZERO
var info: Dictionary
var _obstacles := {}                 ## maille -> [Vector3(x, z, rayon)]


func _init() -> void:
	info = Donnees.charger("vallee")
	n = int(info.n)
	cabane = Vector2(info.cabane[0], info.cabane[1])
	var brut := FileAccess.get_file_as_bytes("res://data/vallee.bin").decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP)
	h = _bloc(brut, "h").to_float32_array()
	niveau = _bloc(brut, "eau").to_float32_array()
	masque = _bloc(brut, "masque")
	fond = _bloc(brut, "fond")
	loin = _bloc(brut, "loin").to_float32_array()
	arbres = _bloc(brut, "arbres").to_float32_array()
	rochers = _bloc(brut, "rochers").to_float32_array()
	for nom: String in ["riviere", "ruisseau0", "ruisseau1"]:
		cours.append(_bloc(brut, nom).to_float32_array())
	for i in range(0, arbres.size(), 4):
		if arbres[i + 3] < 2.0:
			_gener(Vector3(arbres[i], arbres[i + 1], 0.22 * arbres[i + 2]))
	for i in range(0, rochers.size(), 4):
		if rochers[i + 2] > 0.6:
			_gener(Vector3(rochers[i], rochers[i + 1], rochers[i + 2] * 0.85))
	for x: float in [-2.0, 0.0, 2.0]:
		for z: float in [-1.0, 1.0]:
			_gener(Vector3(cabane.x + z * 1.1, cabane.y + x, 1.35))


func _bloc(brut: PackedByteArray, nom: String) -> PackedByteArray:
	var b: Array = info.blocs[nom]
	return brut.slice(int(b[0]), int(b[0]) + int(b[1]))


func _maille(p: Vector2) -> Vector2i:
	return Vector2i((p / MAILLE).floor())


func _gener(o: Vector3) -> void:
	var m := _maille(Vector2(o.x, o.y))
	if not _obstacles.has(m):
		_obstacles[m] = []
	_obstacles[m].append(o)


func _lire(t: PackedFloat32Array, p: Vector2) -> float:
	var x := clampf(p.x + D, 0.0, n - 1.001)
	var z := clampf(p.y + D, 0.0, n - 1.001)
	var i := int(z) * n + int(x)
	var fx := x - int(x)
	return lerpf(lerpf(t[i], t[i + 1], fx), lerpf(t[i + n], t[i + n + 1], fx), z - int(z))


func hauteur(p: Vector2) -> float:
	return _lire(h, p)


## Profondeur d'eau (m), 0 au sec.
func profondeur(p: Vector2) -> float:
	var i := clampi(roundi(p.y + D), 0, n - 1) * n + clampi(roundi(p.x + D), 0, n - 1)
	return maxf(niveau[i] - hauteur(p), 0.0) if niveau[i] > -50.0 else 0.0


## Part de graviers en surface, 0 à 1.
func graviers(p: Vector2) -> float:
	return masque[(clampi(roundi(p.y + D), 0, n - 1) * n + clampi(roundi(p.x + D), 0, n - 1)) * 4 + 2] / 255.0


## Écarte un marcheur des troncs, rochers et murs.
func degager(p: Vector2, rayon: float) -> Vector2:
	var m := _maille(p)
	for z in range(-1, 2):
		for x in range(-1, 2):
			for o: Vector3 in _obstacles.get(m + Vector2i(x, z), []):
				var d := p - Vector2(o.x, o.y)
				var r := o.z + rayon
				if d.length_squared() < r * r:
					p = Vector2(o.x, o.y) + (d.normalized() if d.length() > 0.001 else Vector2.RIGHT) * r
	return p
