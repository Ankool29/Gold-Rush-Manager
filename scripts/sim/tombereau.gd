class_name Tombereau
extends RefCounted
## Fait les allers-retours entre la pelle et les tas.

enum Etat { ARRET, VERS_PELLE, CHARGEMENT, VERS_TAS, VIDAGE }

var pos := Vector2.ZERO          # en cases (centre de case = +0,5)
var direction := Vector2(1, 0)
var etat := Etat.ARRET
var charge := 0.0                # m³
var categorie := ""              # "sterile" ou "gravier"
var or_g := 0.0
var voyages := 0
var capacite: float
var vitesse: float               # cases par minute
var vidage_min: float
var _chemin: Array[Vector2i] = []
var _attente := 0.0


func _init(p: Dictionary, case_m: float, depart: Vector2i) -> void:
	capacite = p.capacite_m3
	vitesse = float(p.vitesse_km_h) * 1000.0 / 60.0 / case_m
	vidage_min = p.vidage_min
	pos = Vector2(depart) + Vector2(0.5, 0.5)


func case_actuelle() -> Vector2i:
	return Vector2i(pos.floor())


func partir(chemin: Array[Vector2i], nouvel_etat: Etat) -> void:
	_chemin = chemin
	etat = nouvel_etat


## Avance d'une minute. Renvoie true à l'arrivée au bout du chemin.
func rouler() -> bool:
	var budget := vitesse
	while budget > 0.0 and not _chemin.is_empty():
		var cible := Vector2(_chemin[0]) + Vector2(0.5, 0.5)
		var d := cible - pos
		if d.length() <= budget:
			pos = cible
			budget -= d.length()
			_chemin.pop_front()
		else:
			direction = d.normalized()
			pos += direction * budget
			budget = 0.0
	return _chemin.is_empty()


## Vide la benne en vidage_min minutes. Renvoie true quand c'est fini.
func vider() -> bool:
	_attente += 1.0
	if _attente < vidage_min:
		return false
	_attente = 0.0
	return true
