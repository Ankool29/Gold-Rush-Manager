class_name Usine
extends RefCounted
## Usine de lavage : trémie au ras du sol, or dans les tapis, résidus en tas derrière. Valeurs : data/usine.json.

const CHAMPS := ["debit", "tremie", "_attente", "tapis", "coffre", "nettoyage"]
const ONCE := 31.1035          ## g
const TREMIE := Vector2(2.6, 2.0)  ## demi-largeur, demi-longueur (m)

var sol: Sol
var eau: Eau                   ## sans elle (essais), l'eau ne manque jamais
var p: Dictionary
var debit := 0.0               ## réglage (m³ meubles par minute)
var tremie := Charge.new()
var tapis := 0.0               ## g d'or dans les tapis
var coffre := 0.0              ## g d'or récoltés
var taux := 0.0                ## part de l'or récupérée en ce moment
var reel := 0.0                ## m³/min vraiment lavés
var marche := false            ## des graviers passent dans l'usine
var bouchee := false           ## le tas de résidus touche la sortie
var nettoyage := 0.0           ## secondes restantes
var pesee := 0.0               ## g du dernier nettoyage, à annoncer
var _cases := PackedInt32Array()
var _attente := Charge.new()   ## résidus en route vers le tas
var _tic := 0


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	debit = p.debit_depart
	_cases = sol.cases(entree(), Vector2(0, 1), TREMIE.x, TREMIE.y)


func replacer() -> void:
	tremie = Charge.new()
	_attente = Charge.new()
	tapis = 0.0
	coffre = 0.0
	nettoyage = 0.0
	pesee = 0.0


func entree() -> Vector2:
	return Vector2(p.x, p.z_tremie)


func sortie() -> Vector2:
	return Vector2(p.x, p.z_sortie)


## Bâti de l'usine, infranchissable pour les engins.
func cercles() -> Array[Vector3]:
	var r: Array[Vector3] = []
	for z: float in [13.0, 16.0, 19.0, 22.0]:
		r.append(Vector3(p.x, z, 2.2))
	return r


## Pertes de chaque cause (0 à 1) : débit, stérile, tapis.
func pertes() -> Vector3:
	var d := clampf((debit - p.debit_conseille) / (p.debit_max - p.debit_conseille), 0.0, 1.0)
	var s := clampf((1.0 - tremie.part - p.sterile_tolere) / (p.sterile_max - p.sterile_tolere), 0.0, 1.0)
	var t := clampf(tapis / p.tapis_g - 1.0, 0.0, 1.0)
	return Vector3(p.perte_debit * pow(d, 1.5), p.perte_sterile * s if tremie.vol > 0.0 else 0.0, p.perte_tapis * t)


func nettoyer() -> void:
	if nettoyage <= 0.0 and tapis > 0.0:
		nettoyage = p.nettoyage_s


func avancer(dt: float) -> void:
	_tic += 1
	if _tic % 4 == 0:  # la terre posée sur la grille tombe dans la trémie
		sol.prendre_cases(_cases, 0.0, tremie, p.tremie_m3)
	var e := pertes()
	taux = p.recuperation * (1.0 - e.x) * (1.0 - e.y) * (1.0 - e.z) * (1.0 - (eau.perte() if eau else 0.0))
	marche = false
	if nettoyage > 0.0:
		nettoyage -= dt
		if nettoyage <= 0.0:
			pesee = tapis
			coffre += tapis
			tapis = 0.0
		return
	if _tic % 10 == 0:
		bouchee = sol.hauteur(sortie()) > p.hauteur_sortie_m
	if bouchee or debit <= 0.0 or tremie.vol <= 0.0:
		return
	var o := tremie.or_m
	var vise := minf(debit / 60.0 * dt, tremie.vol)
	var q := tremie.retirer(eau.laver(vise) if eau else vise)
	reel = lerpf(reel, q / dt * 60.0, 0.02)
	if q <= 0.0:
		return
	marche = true
	tapis += q * o * taux
	# La boue fine part avec l'eau ; l'or perdu reste dans les résidus.
	var reste: float = q * (1.0 - eau.p.boue_part) if eau and eau.circuit() else q
	_attente.ajouter(reste, tremie.part, q * o * (1.0 - taux) / reste)
	if _attente.vol > 0.05 or tremie.vol <= 0.0:
		sol.verser(sortie(), Vector2(0, 1), 0.8, 0.8, _attente.vol, _attente.part, _attente.or_m)
		_attente = Charge.new()


## Or encore dans l'usine, pour les bilans (g).
func or_total() -> float:
	return tapis + coffre + tremie.vol * tremie.or_m + _attente.vol * _attente.or_m


func volume_total() -> float:
	return tremie.vol + _attente.vol
