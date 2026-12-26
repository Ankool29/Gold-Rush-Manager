class_name Chantier
extends RefCounted
## Les engins de la concession. Un seul est conduit ; les autres restent où on les a laissés.

enum { BULLDOZER, PELLE, TOMBEREAU }

var sol: Sol
var bulldozer: Bulldozer
var pelle: Pelle
var tombereau: Tombereau
var usine: Usine
var engins: Array[Engin]
var actif := BULLDOZER

# Ordres du joueur
var gaz := 0.0
var tour := 0.0
var lame := 0.5     ## bulldozer
var fleche := 0.0   ## pelle, manche droit
var godet := 0.0
var rouler := false  ## pelle : le manche conduit les chenilles


func _init(s: Sol) -> void:
	sol = s
	var d := Donnees.charger("engins")
	bulldozer = Bulldozer.new(sol, d.bulldozer)
	pelle = Pelle.new(sol, d.pelle)
	tombereau = Tombereau.new(sol, d.tombereau)
	pelle.benne = tombereau
	usine = Usine.new(sol, Donnees.charger("usine"))
	engins = [bulldozer, pelle, tombereau]


func refaire() -> void:
	sol.refaire()
	for e: Engin in [bulldozer, pelle, tombereau]:
		e.call("replacer")
	usine.replacer()


func avancer(dt: float) -> void:
	var e := engins[actif]
	var avant := e.etat()
	var choc := _choc(e)
	match actif:
		BULLDOZER:
			bulldozer.avancer(dt, gaz, tour, lame)
		PELLE:
			pelle.avancer(dt, gaz, tour, fleche, godet, rouler)
		TOMBEREAU:
			tombereau.avancer(dt, gaz, tour)
	# On peut toujours s'éloigner d'un autre engin, jamais s'y enfoncer.
	var apres := _choc(e)
	if apres > 0.0 and apres > choc:
		e.restaurer(avant)
	for autre in engins:
		if autre != e:
			autre.reposer(dt)
	usine.avancer(dt)


## Enfoncement dans un autre engin ou l'usine (m), 0 si libre.
func _choc(e: Engin) -> float:
	var pire := 0.0
	var obstacles := usine.cercles()
	for autre in engins:
		if autre != e:
			obstacles.append_array(autre.cercles())
	for a in e.cercles():
		for b in obstacles:
			pire = maxf(pire, a.z + b.z - Vector2(a.x, a.y).distance_to(Vector2(b.x, b.y)))
	return pire


## Batée : godet ou benne s'ils contiennent quelque chose, sinon la terre devant l'engin.
func batee() -> Dictionary:
	var c: Charge = [null, pelle.godet, tombereau.benne][actif]
	if c and c.vol > 0.05:
		return {"or": c.or_m, "gravier": c.part, "meuble": true, "couche": 0, "ou": ["", "Godet", "Benne"][actif]}
	var e := engins[actif]
	var r := sol.batee(pelle.pointe() if actif == PELLE else e.pos + e.avant() * 3.9)
	r.ou = "Terre remuée"
	return r
