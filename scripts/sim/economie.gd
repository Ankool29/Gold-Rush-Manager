class_name Economie
extends RefCounted
## Argent, semaines, cours de l'or, engins loués ou achetés. Valeurs : data/economie.json.
## Les engins sont repérés comme dans Chantier (0 bulldozer, 1 pelle, 2 tombereau).

enum { ABSENT, LOUE, ACHETE }

const CHAMPS := ["argent", "semaine", "temps", "cours", "historique", "statut", "du", "graine", "ventes", "carburant", "achats", "recolte", "equipe", "gages", "pompe", "pompe_due"]

var p: Dictionary
var argent := 0.0
var semaine := 1
var temps := 0.0                      ## secondes écoulées dans la semaine
var cours := 0.0                      ## $ par once
var historique: Array = []            ## cours des semaines passées, la dernière est l'actuelle
var statut: Array = []                ## par engin : ABSENT, LOUE, ACHETE
var du: Array = []                    ## location due cette semaine, même si l'engin est rendu avant
var equipe: Array = []                ## par engin : un conducteur est embauché
var gages: Array = []                 ## salaire dû cette semaine, même s'il est renvoyé avant
var pompe := false                    ## pompe de fosse louée
var pompe_due := false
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
	equipe = [false, false, false]
	pompe = false
	bilan = {}
	_nouvelle_semaine()


func _nouvelle_semaine() -> void:
	ventes = 0.0
	carburant = 0.0
	achats = 0.0
	recolte = 0.0
	du = [false, statut[1] == LOUE, statut[2] == LOUE]
	gages = equipe.duplicate()
	pompe_due = pompe


func dispo(i: int) -> bool:
	return statut[i] != ABSENT


## Locations et camp à payer en fin de semaine.
func a_payer() -> float:
	return p.camp + locations() + salaires()


func salaires() -> float:
	return gages.count(true) * p.salaire


func locations() -> float:
	var t: float = p.pompe_location if pompe_due else 0.0
	for i in 3:
		if du[i]:
			t += p.location[i]
	return t


## `moteurs` : nombre d'engins qui travaillent ; `pompage` : la pompe de fosse tourne.
func avancer(dt: float, moteurs: int, pompage := false) -> void:
	if moteurs > 0 or pompage:
		var c: float = (moteurs * p.carburant_min + (p.pompe_carburant_min if pompage else 0.0)) / 60.0 * dt
		carburant += c
		argent -= c
	temps += dt
	if temps >= p.semaine_s:
		_finir_semaine()


func _finir_semaine() -> void:
	var loc := locations()
	var sal := salaires()
	argent -= loc + sal + p.camp
	var repartis := false
	if argent < p.decouvert:
		pompe = false
		for i in 3:
			if statut[i] == LOUE:
				statut[i] = ABSENT
				equipe[i] = false
				repartis = true
	var ancien := cours
	var r := RandomNumberGenerator.new()
	r.seed = graine * 7919 + semaine
	cours = clampf(cours + (p.cours_depart - cours) * p.cours_rappel + r.randfn(0.0, p.cours_ecart), p.cours_bornes[0], p.cours_bornes[1])
	historique.append(cours)
	if historique.size() > 12:
		historique.pop_front()
	bilan = {"semaine": semaine, "recolte": recolte, "ventes": ventes, "carburant": carburant, "locations": loc, "salaires": sal, "camp": p.camp,
			"achats": achats, "resultat": ventes - carburant - loc - sal - p.camp - achats, "argent": argent, "cours": cours, "ancien": ancien, "repartis": repartis}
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
	equipe[i] = false
	return true


func louer_pompe(oui: bool) -> bool:
	if pompe == oui or (oui and argent < 0.0):
		return false
	pompe = oui
	pompe_due = pompe_due or oui
	return true


func embaucher(i: int) -> bool:
	if equipe[i] or statut[i] == ABSENT or argent < 0.0:
		return false
	equipe[i] = true
	gages[i] = true
	return true


func renvoyer(i: int) -> bool:
	var la: bool = equipe[i]
	equipe[i] = false
	return la


func acheter(i: int) -> bool:
	if statut[i] == ACHETE or argent < p.achat[i]:
		return false
	argent -= p.achat[i]
	achats += p.achat[i]
	statut[i] = ACHETE
	return true
