class_name Comptoir
extends RefCounted
## La cabane : vendre l'or au cours du jour, acheter du matériel. Aucun affichage ici.

var r: Dictionary = Donnees.charger("comptoir")
var pro: Prospecteur
var porte: Vector2
var argent := 0.0
var vendu := 0.0           ## or vendu depuis le début (g)
var achats: Array = []     ## noms des articles
var cours := 0.0           ## $ l'once
var _duree := 0.0
var alea := RandomNumberGenerator.new()


func _init(p: Prospecteur) -> void:
	pro = p
	porte = p.vallee.cabane + Vector2(2.6, 0.9)
	cours = r.cours_depart
	alea.randomize()


func ici() -> bool:
	return pro.joueur.pos.distance_to(porte) < r.acces


## Ce que l'acheteur paie un gramme.
func prix_g() -> float:
	return cours / r.once_g * (1.0 - r.commission)


func vendre() -> void:
	var g := pro.batee.or_total
	argent += roundf(g * prix_g())
	vendu += g
	pro.batee.or_total = 0.0


func peut(i: int) -> bool:
	return not r.articles[i].nom in achats and argent >= r.articles[i].prix


func acheter(i: int) -> void:
	if peut(i):
		argent -= r.articles[i].prix
		achats.append(r.articles[i].nom)
		_equiper(r.articles[i])


func _equiper(a: Dictionary) -> void:
	for outil: String in a.change:
		pro.r[outil].merge(a.change[outil], true)


## Le cours bouge toutes les dix minutes de jeu et revient doucement vers sa moyenne.
func avancer(dt: float) -> void:
	_duree += dt
	if _duree >= r.cours_duree_s:
		_duree = 0.0
		cours = clampf(cours + (r.cours_depart - cours) * r.cours_rappel + alea.randfn(0.0, r.cours_ecart), r.cours_bornes[0], r.cours_bornes[1])


func etat() -> Dictionary:
	return {"argent": argent, "vendu": vendu, "achats": achats, "cours": cours, "duree": _duree}


func restaurer(d: Dictionary) -> void:
	argent = d.argent
	vendu = d.vendu
	achats = d.achats
	cours = d.cours
	_duree = d.duree
	for a: Dictionary in r.articles:
		if a.nom in achats:
			_equiper(a)
