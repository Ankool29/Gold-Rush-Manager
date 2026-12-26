class_name Chantier
extends RefCounted
## Les engins de la concession. Un seul est conduit ; les autres restent où on les a laissés.

enum { BULLDOZER, PELLE, TOMBEREAU }

const LIVRAISON := [Vector2.ZERO, Vector2(25, -2), Vector2(25, 11)]  ## où arrive un engin loué ou acheté

var sol: Sol
var bulldozer: Bulldozer
var pelle: Pelle
var tombereau: Tombereau
var usine: Usine
var eco: Economie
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
	eco = Economie.new(Donnees.charger("economie"))
	engins = [bulldozer, pelle, tombereau]


func refaire(graine := 1) -> void:
	actif = BULLDOZER
	eco.replacer(graine)
	pelle.benne = tombereau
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
	for i in engins.size():
		if i != actif and eco.dispo(i):
			engins[i].reposer(dt)
	var coffre := usine.coffre
	usine.avancer(dt)
	eco.recolte += usine.coffre - coffre
	var avant_dispo := eco.statut.duplicate()
	eco.avancer(dt, gaz != 0.0 or tour != 0.0 or (actif == PELLE and (fleche != 0.0 or godet != 0.0)))
	for i in engins.size():
		if avant_dispo[i] != Economie.ABSENT and not eco.dispo(i):
			_partir(i)


## L'engin quitte la concession ; sa terre reste au sol.
func _partir(i: int) -> void:
	var t := engins[i].cargaison()
	if t and t.vol > 0.0:
		sol.verser(engins[i].pos, engins[i].avant(), 1.5, 1.5, t.vol, t.part, t.or_m)
		t.vol = 0.0
	if i == TOMBEREAU:
		pelle.benne = null
	if actif == i:
		actif = BULLDOZER


## Prochain engin présent sur la concession.
func suivant() -> int:
	for k: int in [1, 2, 3]:
		var i := (actif + k) % engins.size()
		if eco.dispo(i):
			return i
	return BULLDOZER


## Ordres d'argent : « vendre » (valeur = part du coffre), « louer », « rendre », « acheter » (valeur = engin).
func commercer(ordre: String, valeur: float) -> bool:
	var i := int(valeur)
	match ordre:
		"vendre":
			var g := usine.coffre * valeur
			usine.coffre -= g
			eco.vendre(g)
			return g > 0.0
		"rendre":
			if eco.rendre(i):
				_partir(i)
				return true
		"louer", "acheter":
			var la := eco.dispo(i)
			if eco.louer(i) if ordre == "louer" else eco.acheter(i):
				if not la:
					engins[i].livrer(LIVRAISON[i])
				pelle.benne = tombereau if eco.dispo(TOMBEREAU) else null
				return true
	return false


## Enfoncement dans un autre engin ou l'usine (m), 0 si libre.
func _choc(e: Engin) -> float:
	var pire := 0.0
	var obstacles := usine.cercles()
	for i in engins.size():
		var autre := engins[i]
		if autre != e and eco.dispo(i):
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
