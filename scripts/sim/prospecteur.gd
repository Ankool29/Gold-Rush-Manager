class_name Prospecteur
extends RefCounted
## Le travail à la main : ce qu'on peut faire ici, la pelle, le seau, la rampe et la batée. Aucun affichage ici.

var r: Dictionary = Donnees.charger("outils")
var vallee: Vallee
var joueur: Marcheur
var batee: Batee
var fouille: Fouille
var rampe: Rampe
var comptoir: Comptoir
var au_comptoir := false     ## panneau de la cabane ouvert
var seau := 0                ## pelletées dans le seau
var seau_or := 0.0
var cible := Vector2.ZERO    ## point du sol visé
var attente := 0.0           ## s avant la prochaine pelletée
var roche := false           ## la dernière pelletée a touché la roche


func _init(v: Vallee, m: Marcheur, b: Batee) -> void:
	vallee = v
	joueur = m
	batee = b
	fouille = Fouille.new(v, b.filons, r)
	rampe = Rampe.new(v, r.rampe)
	rampe.poser(v.cabane + Vector2(4.6, -2.6), 0.0)
	cible = m.pos
	comptoir = Comptoir.new(self)


## Où le regard touche le sol, à portée de bras.
func viser(oeil: Vector3, regard: Vector3) -> void:
	var plat := Vector2(regard.x, regard.z).normalized()
	var p := joueur.pos + plat * 1.3
	for i in range(1, 60):
		var q := oeil + regard * (i * 0.07)
		var s := Vector2(q.x, q.z)
		if s.distance_to(joueur.pos) > r.pelle.portee:
			break
		if q.y <= vallee.surface(s):  # sans les trous : la visée ne glisse pas quand on creuse
			p = s
			break
	if p.distance_to(joueur.pos) < 0.55:
		p = joueur.pos + plat * 0.55
	if p.distance_to(cible) > 0.2:
		roche = false
	cible = p


func creusable(p: Vector2) -> bool:
	return vallee.graviers(p) > batee.r.graviers and vallee.profondeur(p) < 0.7 and vallee.degager(p, 0.25) == p


func _pres_rampe() -> bool:
	return not rampe.portee and joueur.pos.distance_to(rampe.pos) < r.rampe.acces


## Actions possibles : [nom, texte, possible].
func actions() -> Array:
	if batee.phase == Batee.PLEINE:
		return [["batee", "Laver", true] if batee.peut_laver(joueur.pos) else ["batee", "Va à l'eau", false]]
	if rampe.portee:
		return [["rampe", "Poser", rampe.juger(cible) != Rampe.PROFOND]]
	var l := []
	if comptoir.ici():
		l.append(["cabane", "Comptoir", true])
	if creusable(cible):
		var direct := _pres_rampe() and rampe.place() > 0
		l.append(["creuser", "Roche" if roche else "Creuser" if direct or seau < r.seau.pelletees else "Seau plein", not roche and (direct or seau < r.seau.pelletees)])
		l.append(["batee", "Batée", true])
	if _pres_rampe():
		if seau > 0 and rampe.courant != Rampe.SEC:
			l.append(["rampe", "Verser", rampe.place() > 0])
		elif rampe.charge > 0.0 or rampe.file > 0.0:
			l.append(["rampe", "Relever", rampe.file == 0.0])
		else:
			l.append(["rampe", "Prendre", true])
	return l


## Une ligne d'aide selon ce qu'on fait : [texte, couleur], ou rien.
func conseil() -> Array:
	var bon := Color(0.6, 0.95, 0.55)
	var moyen := Color(1.0, 0.78, 0.4)
	if batee.phase != Batee.VIDE:
		return []
	if rampe.portee:
		var j := rampe.juger(cible)
		return [Rampe.AVIS[j], bon if j == Rampe.BON else moyen]
	if _pres_rampe() and rampe.courant != Rampe.SEC:
		var t := "Tapis %d %%" % roundi(100.0 * rampe.charge / rampe.capacite())
		if rampe.charge > rampe.capacite():
			return [t + " : relève-le, l'or s'échappe", moyen]
		return [t + "   ·   " + Rampe.AVIS[rampe.courant], bon if rampe.courant == Rampe.BON else moyen]
	var d := fouille.profondeur(cible)
	if d > 0.05 and creusable(cible):
		return [("Trou de %.1f m" % d).replace(".", ",") + (" : roche atteinte, creuse à côté" if roche else ""), Color.WHITE]
	return []


func agir(nom: String) -> void:
	var a: Array = actions().filter(func(q: Array) -> bool: return q[0] == nom and q[2])
	if a.is_empty():
		return
	match a[0][1]:
		"Creuser":
			_creuser()
		"Batée":
			var t := fouille.pelleter(cible, r.pelle.volume)
			batee.remplir(cible, t["or"])
		"Laver":
			batee.laver()
		"Poser":
			rampe.poser(cible, 0.0)
		"Comptoir":
			au_comptoir = true
		"Prendre":
			rampe.portee = true
		"Verser":
			var n := mini(seau, rampe.place())
			var g := seau_or * n / seau
			rampe.verser(n, g)
			seau -= n
			seau_or = seau_or - g if seau > 0 else 0.0
		"Relever":
			batee.concentre(rampe.relever())


func _creuser() -> void:
	if attente > 0.0:
		return
	var noye := vallee.profondeur(cible) > 0.1
	attente = r.pelle.duree_eau if noye else r.pelle.duree
	var t := fouille.pelleter(cible, r.pelle.volume)
	roche = t.volume < r.pelle.volume * 0.4
	if t.volume < r.pelle.volume * 0.1:
		return
	var g: float = t["or"] * (1.0 - r.pelle.perte_eau if noye else 1.0)
	if _pres_rampe() and rampe.place() > 0:
		rampe.verser(1.0, g)
	else:
		seau += 1
		seau_or += g


func avancer(dt: float) -> void:
	attente = maxf(attente - dt, 0.0)
	rampe.avancer(dt)
	comptoir.avancer(dt)
	joueur.poids = r.rampe.poids if rampe.portee else r.seau.poids * seau / r.seau.pelletees


func etat() -> Dictionary:
	return {"seau": seau, "seau_or": seau_or, "rampe": rampe.etat(), "trous": fouille.etat(), "comptoir": comptoir.etat()}


func restaurer(d: Dictionary) -> void:
	seau = d.seau
	seau_or = d.seau_or
	rampe.restaurer(d.rampe)
	fouille.restaurer(d.trous)
	if d.has("comptoir"):
		comptoir.restaurer(d.comptoir)
