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
var eau: Eau
var noye := [0.0, 0.0, 0.0]  ## secondes d'avis « trop d'eau » restantes, par engin
var engins: Array[Engin]
var conducteurs: Array[Conducteur]
var actif := BULLDOZER
var synchrone := false  ## tests : chercher les chemins sur place, sans autre fil
var au_volant := false   ## le joueur a repris l'engin confié qu'il regarde
var _pair := false
var _ecart := Vector2.ZERO  ## sens qui éloigne du dernier choc mesuré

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
	eau = Eau.new(sol, Donnees.charger("eau"))
	usine.eau = eau
	pelle.eau = eau
	eco = Economie.new(Donnees.charger("economie"))
	engins = [bulldozer, pelle, tombereau]
	conducteurs = [ConducteurBulldozer.new(self, bulldozer), ConducteurPelle.new(self, pelle), ConducteurTombereau.new(self, tombereau)]
	sol.groupe = true


func refaire(graine := 1) -> void:
	actif = BULLDOZER
	eco.replacer(graine)
	for k in conducteurs:
		k.donner({})
	pelle.benne = tombereau
	sol.refaire()
	for e: Engin in [bulldozer, pelle, tombereau]:
		e.call("replacer")
	usine.replacer()
	eau.replacer()
	amenager()


## Bassin laissé par l'ancien exploitant : creusé, en eau, pompe d'usine posée. Faux si la place est prise.
func amenager() -> bool:
	const BASSIN := Rect2(35.5, 12.0, 10.5, 11.0)
	if eau.circuit():
		return false
	for e in engins:
		if BASSIN.grow(3.0).has_point(e.pos):
			return false
	var cases := PackedInt32Array()
	for z in range(roundi((BASSIN.position.y + Sol.DEMI) / Sol.C), roundi((BASSIN.end.y + Sol.DEMI) / Sol.C) + 1):
		for x in range(roundi((BASSIN.position.x + Sol.DEMI) / Sol.C), roundi((BASSIN.end.x + Sol.DEMI) / Sol.C) + 1):
			var i := z * Sol.N + x
			if sol.h[i] > sol.place[i] + 0.01 or sol.creuse_a(i) > 0.1:
				return false
			cases.append(i)
	for i in cases:
		var p := Vector2(i % Sol.N, i / Sol.N) * Sol.C - Vector2.ONE * Sol.DEMI
		var bord := minf(minf(p.x - BASSIN.position.x, BASSIN.end.x - p.x), minf(p.y - BASSIN.position.y, BASSIN.end.y - p.y))
		sol._prendre(i, minf(bord * 1.3, 1.6))
	sol.change = true
	eau.aspire[Eau.USINE] = Vector2(38, 20)
	eau.rejette[Eau.USINE] = Vector2(43, 14)
	eau.reprendre()
	var bas := INF
	for z in range(15, 21):
		for x in range(38, 44):
			bas = minf(bas, eau.fond[(z + 50) * Eau.N + x + 50])
	for z in range(12, 24):
		for x in range(35, 47):
			var i := (z + 50) * Eau.N + x + 50
			eau.e[i] = maxf(bas + 1.0 - eau.fond[i], 0.0)
	eau.reprendre()
	return true


## Le bulldozer confié est-il encore en train de décaper la zone de la pelle ?
func decapage() -> bool:
	var b := conducteurs[BULLDOZER] as ConducteurBulldozer
	var o := conducteurs[PELLE].ordre
	return confie(BULLDOZER) and not b.fini and eco.equipe[PELLE] and o.has("zone") and o.zone.intersects(b.ordre.zone)


## Terrain dont le bulldozer a besoin : sa zone, sa rampe et son tas.
func emprise() -> Rect2:
	var o := conducteurs[BULLDOZER].ordre
	var l: Vector2 = o.sens.abs() * 14.0 + Vector2(5, 5)
	return o.zone.grow_individual(l.x, l.y, l.x, l.y)


## Le joueur rend l'engin à son conducteur, qui reprend son ordre.
func rendre_volant() -> void:
	if au_volant and eco.equipe[actif]:
		conducteurs[actif].recommencer()
	au_volant = false


## Le conducteur de cet engin est-il au travail ?
func confie(i: int) -> bool:
	return eco.equipe[i] and not conducteurs[i].ordre.is_empty() and not (i == actif and au_volant)


func avancer(dt: float) -> void:
	var moteurs := 0
	var touche := gaz != 0.0 or tour != 0.0 or (actif == PELLE and (fleche != 0.0 or godet != 0.0))
	if touche:
		au_volant = true
	for i in engins.size():
		if not eco.dispo(i):
			continue
		var e := engins[i]
		var k := conducteurs[i]
		if confie(i):
			k.decider(dt)
			if k.roule():
				moteurs += 1
			_conduire(i, dt, k.gaz, k.tour, k.lame, k.fleche, k.godet, k.rouler)
		elif i == actif:
			if touche:
				moteurs += 1
			_conduire(i, dt, gaz, tour, lame, fleche, godet, rouler)
		else:
			e.reposer(dt)
	_pair = not _pair
	if _pair:
		sol.ebouler()
	eau.louee = eco.pompe
	eau.avancer(dt)
	var coffre := usine.coffre
	usine.avancer(dt)
	eco.recolte += usine.coffre - coffre
	var avant_dispo := eco.statut.duplicate()
	eco.avancer(dt, moteurs, eau.debits[Eau.FOSSE] > 1.0)
	for i in engins.size():
		if avant_dispo[i] != Economie.ABSENT and not eco.dispo(i):
			_partir(i)


func _conduire(i: int, dt: float, g: float, t: float, l: float, f: float, o: float, r: bool) -> void:
	var e := engins[i]
	var avant := e.etat()
	var choc := _choc(e)
	var gue := eau.profondeur(e.pos)
	match i:
		BULLDOZER:
			bulldozer.avancer(dt, g, t, l)
		PELLE:
			pelle.avancer(dt, g, t, f, o, r)
		TOMBEREAU:
			tombereau.avancer(dt, g, t)
	# On peut toujours s'éloigner d'un autre engin, jamais s'y enfoncer.
	var apres := _choc(e)
	if apres > 0.1 and apres > choc:
		e.restaurer(avant)
		if confie(i):  # flanc contre flanc, ni l'avant ni l'arrière ne dégage : il s'écarte de côté
			e.pos += _ecart * 0.015
	# Trop d'eau devant : il refuse, mais peut toujours remonter.
	var fond := eau.profondeur(e.pos)
	if fond > eau.p.gue_m and fond > gue:
		e.restaurer(avant)
		noye[i] = 3.0
	noye[i] = maxf(noye[i] - dt, 0.0)
	if noye[i] > 0.0:
		conducteurs[i].noyer()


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
		"pompe":
			return eco.louer_pompe(valeur > 0.0)
		"embaucher":
			return eco.embaucher(i)
		"renvoyer":
			conducteurs[i].donner({})
			return eco.renvoyer(i)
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
			var d := Vector2(a.x - b.x, a.y - b.y)
			if a.z + b.z - d.length() > pire:
				pire = a.z + b.z - d.length()
				_ecart = d.normalized()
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
