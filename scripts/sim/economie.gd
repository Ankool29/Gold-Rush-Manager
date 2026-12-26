class_name Economie
extends RefCounted
## Argent, semaines, cours de l'or, engins loués ou achetés. Valeurs : data/economie.json.
## Les engins sont repérés comme dans Chantier (0 bulldozer, 1 pelle, 2 tombereau).

enum { ABSENT, LOUE, ACHETE }

const CHAMPS := ["argent", "semaine", "temps", "cours", "historique", "statut", "du", "graine", "ventes", "carburant", "achats", "recolte"]

var p: Dictionary
var argent := 0.0
var semaine := 1
var temps := 0.0                      ## secondes écoulées dans la semaine
var cours := 0.0                      ## $ par once
var historique: Array = []            ## cours des semaines passées, la dernière est l'actuelle
var statut: Array = []                ## par engin : ABSENT, LOUE, ACHETE
var du: Array = []                    ## location due cette semaine, même si l'engin est rendu avant
var graine := 1
# Compte de la semaine
var ventes := 0.0
var carburant := 0.0
var achats := 0.0
var recolte := 0.0                    ## g d'or mis au coffre
var bilan := {}                       ## rempli en fin de semaine, vidé une fois montré


func _init(donnees: Dictionary) -> void:
	p = donnees
	replacer()


func replacer(g := 1) -> void:
	graine = g
	argent = p.argent_depart
	semaine = 1
	temps = 0.0
	cours = p.cours_depart
	historique = [cours]
	statut = [ACHETE, LOUE, LOUE]
	bilan = {}
	_nouvelle_semaine()


func _nouvelle_semaine() -> void:
	ventes = 0.0
	carburant = 0.0
	achats = 0.0
	recolte = 0.0
	du = [false, statut[1] == LOUE, statut[2] == LOUE]


func dispo(i: int) -> bool:
	return statut[i] != ABSENT


## Locations et camp à payer en fin de semaine.
func a_payer() -> float:
	return p.camp + locations()


func locations() -> float:
	var t := 0.0
	for i in 3:
		if du[i]:
			t += p.location[i]
	return t


func avancer(dt: float, conduit: bool) -> void:
	if conduit:
		var c: float = p.carburant_min / 60.0 * dt
		carburant += c
		argent -= c
	temps += dt
	if temps >= p.semaine_s:
		_finir_semaine()


func _finir_semaine() -> void:
	var loc := locations()
	argent -= loc + p.camp
	var repartis := false
	if argent < p.decouvert:
		for i in 3:
			if statut[i] == LOUE:
				statut[i] = ABSENT
				repartis = true
	var ancien := cours
	var r := RandomNumberGenerator.new()
	r.seed = graine * 7919 + semaine
	cours = clampf(cours + (p.cours_depart - cours) * p.cours_rappel + r.randfn(0.0, p.cours_ecart), p.cours_bornes[0], p.cours_bornes[1])
	historique.append(cours)
	if historique.size() > 12:
		historique.pop_front()
	bilan = {"semaine": semaine, "recolte": recolte, "ventes": ventes, "carburant": carburant, "locations": loc, "camp": p.camp,
			"achats": achats, "resultat": ventes - carburant - loc - p.camp - achats, "argent": argent, "cours": cours, "ancien": ancien, "repartis": repartis}
	semaine += 1
	temps = 0.0
	_nouvelle_semaine()


## Encaisse la vente de g grammes d'or.
func vendre(g: float) -> void:
	var s := g / Usine.ONCE * cours
	argent += s
	ventes += s


func louer(i: int) -> bool:
	if statut[i] != ABSENT or argent < 0.0:
		return false
	statut[i] = LOUE
	du[i] = true
	return true


func rendre(i: int) -> bool:
	if statut[i] != LOUE:
		return false
	statut[i] = ABSENT
	return true


func acheter(i: int) -> bool:
	if statut[i] == ACHETE or argent < p.achat[i]:
		return false
	argent -= p.achat[i]
	achats += p.achat[i]
	statut[i] = ACHETE
	return true
