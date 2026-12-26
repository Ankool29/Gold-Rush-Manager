class_name ConducteurPelle
extends Conducteur
## Creuse une zone jusqu'à la roche et charge le tombereau garé à portée.

enum { CHERCHER, ROULER, TENDRE, RAMENER, LEVER, ATTENDRE, VIDER }

const LOIN_CAMION := 5.0  ## distance gardée autour du point de chargement (m)

var fini := false
var _cible := Vector2.ZERO
var _poste := Vector2.ZERO
var _epuises := {}        ## points qui ne donnent plus rien
var _mauvais := Vector2.INF  ## poste d'où la benne ne s'atteint pas (trop près et trop bas)
var _decales := 0          ## fois où le point de chargement a suivi le front de taille
var _arrive := false      ## vient de rejoindre un poste
var _deja := 0.0          ## terre déjà dans le godet avant de creuser
var _pret := 0.0          ## temps passé avec un camion garé sans pouvoir verser
var _refus := {}          ## postes inaccessibles


func recommencer() -> void:
	super()
	fini = false
	_decales = 0
	_epuises.clear()
	_refus.clear()
	_mauvais = Vector2.INF


## Où se gare le tombereau : point de son ordre, sinon là où il est.
func _charge() -> Vector2:
	var t := c.conducteurs[Chantier.TOMBEREAU]
	if not c.eco.dispo(Chantier.TOMBEREAU):
		return Vector2.INF
	var confie: bool = c.eco.equipe[Chantier.TOMBEREAU] and not t.ordre.is_empty()
	return t.ordre.point if confie and t.phase != ConducteurTombereau.CHARGER else c.tombereau.centre_benne()


## Points de la zone où il reste de quoi creuser : [x, z, épaisseur au-dessus de la roche].
func _points() -> PackedVector3Array:
	var z: Rect2 = ordre.zone
	var s := c.sol
	var libre := c.bulldozer.cercles()
	var charge := _charge()
	var camion := c.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau
	var o := PackedVector3Array()
	var x := z.position.x + 0.5
	while x < z.end.x:
		var y := z.position.y + 0.5
		while y < z.end.y:
			var i := s.indice(Vector2(x, y))
			var r := s.h[i] - s.z_roche[i]
			if r > 0.3 and not s.fixe[i] and not _epuises.has(Vector2i(roundi(x), roundi(y))):
				var pris := Vector2(x, y).distance_to(charge) < LOIN_CAMION or camion.sur_piste(Vector2(x, y), 3.5)
				for k in libre:
					pris = pris or Vector2(x - k.x, y - k.y).length() < k.z + 1.5
				if not pris:
					o.append(Vector3(x, y, r))
			y += 1.0
		x += 1.0
	return o


func _travailler(dt: float) -> void:
	var p := e as Pelle
	var tas := c.sol.hauteur
	if c.decapage() and phase in [CHERCHER, ROULER]:
		_signaler("Attend la fin du décapage", false)
		if phase != ROULER or c.emprise().has_point(_poste):
			_poste = _coin_libre(c.emprise())
			_changer(ROULER)
		rouler = true
		if _poste.distance_to(p.pos) > 1.0:
			_aller(_poste, 1.0)
		return
	var camion := c.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau
	if camion.gene and c.confie(Chantier.TOMBEREAU) and phase in [CHERCHER, ATTENDRE] and (camion.sur_piste(p.pos, 4.4) or c._choc(p) > 0.0):
		camion.gene = false
		fini = false
		_mauvais = p.pos
		_changer(CHERCHER)
	match phase:
		CHERCHER:
			_chercher(p)
		ROULER:
			rouler = true
			if _aller(_poste, 0.3):
				_epuises.clear()
				_arrive = not fini
				_changer(CHERCHER)
			elif _fige > 5.0 or _duree > 60.0:
				_refus[Vector2i(_poste.round())] = true
				_changer(CHERCHER)
		TENDRE:
			var d := _cible - p.pos
			var r := clampf(d.length() + 1.2, 6.0, 9.6)
			var ou := p.pos + d.normalized() * r
			if viser(p, cap_vers(d) - p.cap, r, tas.call(ou) - p.y + 0.3, 0.0) or _duree > 12.0:
				_deja = p.godet.vol
				_changer(RAMENER)
		RAMENER:
			gaz = -1.0
			fleche = 1.0
			if p.godet.vol > p.p.godet_m3 * 0.96 or p.portee < maxf(4.3, _cible.distance_to(p.pos) - 3.5) or _duree > 7.0:
				if p.godet.vol - _deja < minf(0.6, (p.p.godet_m3 - _deja) * 0.5):
					_epuises[Vector2i(_cible.round())] = true
				_changer(LEVER)
		LEVER:
			godet = -1.0 if p.pli() < 1.0 else 0.0
			fleche = -1.0
			_pret = 0.0
			if p.haut > maxf(1.5, tas.call(p.pointe()) - p.y + 1.0) or _duree > 8.0:
				_changer(ATTENDRE if p.godet.vol > 1.2 else CHERCHER)
		ATTENDRE:
			var b := _benne()
			var t := c.tombereau
			var gare: bool = absf(t.v) < 0.05 and t.angle < 0.02 and t.benne.vol < ConducteurTombereau.PLEIN and (not c.confie(Chantier.TOMBEREAU) or c.conducteurs[Chantier.TOMBEREAU].sortie)
			_pret = _pret + dt if gare else 0.0
			if b == Vector2.INF:
				_signaler("Attend le tombereau", false)
				# Garé, mais trop loin : c'est à la pelle de se rapprocher.
				if _pret > 3.0:
					_changer(CHERCHER)
					return
				viser(p, cap_vers(_charge() - p.pos) - p.cap - 0.7 if _charge() != Vector2.INF else p.tourelle, 7.0, 4.8, 1.0)
			elif viser(p, cap_vers(b - p.pos) - p.cap, b.distance_to(p.pos), c.tombereau.haut_benne() - p.y + 1.1, 1.0):
				_changer(VIDER)
			elif _pret > 15.0:
				_mauvais = p.pos
				_changer(CHERCHER)
		VIDER:
			var b := _benne()
			if p.godet.vol < 0.05 or _duree > 8.0:
				if p.godet.vol > 0.5:
					_mauvais = p.pos
				_changer(CHERCHER)
			elif b == Vector2.INF:
				_changer(ATTENDRE)
			else:
				viser(p, cap_vers(b - p.pos) - p.cap, b.distance_to(p.pos), c.tombereau.haut_benne() - p.y + 0.9, -0.85)


## Centre de la benne si le tombereau est prêt à être chargé, sinon INF.
func _benne() -> Vector2:
	var t := c.tombereau
	if not c.eco.dispo(Chantier.TOMBEREAU) or (c.confie(Chantier.TOMBEREAU) and not c.conducteurs[Chantier.TOMBEREAU].sortie) or absf(t.v) > 0.05 or t.angle > 0.02 or t.benne.vol > t.p.benne_m3 - 1.5:
		return Vector2.INF
	var b := t.centre_benne()
	var d := b.distance_to(e.pos)
	return b if d > 4.6 and d < 9.8 else Vector2.INF


func _chercher(p: Pelle) -> void:
	var charge := _charge()
	if charge == Vector2.INF:
		_signaler("Il faut un tombereau")
		return
	if fini:
		return
	var pts := _points()
	var mieux := 0.0
	if p.pos.distance_to(_mauvais) > 1.0 and _atteint(p.pos, p.y, charge):
		for q in pts:
			var ou := Vector2(q.x, q.y)
			var d := ou.distance_to(p.pos)
			if d < 4.8 or d > 9.0:
				continue
			# Finir jusqu'à la roche ce qui est entamé : l'or est au fond.
			var i := c.sol.indice(ou)
			var note := 2.0 * maxf(c.sol.z_gravier[i] - c.sol.h[i], 0.0) + 0.5 * q.z + 1.0 + 0.15 * ou.distance_to(charge) - 0.3 * absf(wrapf(cap_vers(ou - p.pos) - p.cap_cabine(), -PI, PI))
			if note > mieux:
				mieux = note
				_cible = ou
	if mieux > 0.0:
		_signaler("Creuse", false)
		_arrive = false
		_changer(TENDRE)
		return
	if _arrive:
		_arrive = false
		_refus[Vector2i(_poste.round())] = true
	# Plus rien d'ici : chercher un autre poste autour du point de chargement.
	var note_max := 3.0
	for r: float in [6.0, 7.0, 8.0]:
		for a in 20:
			var s := charge + Vector2.from_angle(a * TAU / 20) * r
			if _refus.has(Vector2i(s.round())) or absf(s.x) > 42.0 or absf(s.y) > 42.0 or s.distance_to(p.pos) < 1.0 or s.distance_to(_mauvais) < 2.0:
				continue
			var inc := p.assiette(s, 0.0, Pelle.VOIE, Pelle.LONG)
			if absf(inc.y) > 0.3 or absf(inc.z) > 0.3 or c.eau.profondeur(s) > 0.5 or _occupe(s) or (c.confie(Chantier.TOMBEREAU) and c.conducteurs[Chantier.TOMBEREAU].sur_piste(s, 4.4)) or not _atteint(s, inc.x - 0.25, charge):
				continue
			var note := -0.1 * s.distance_to(p.pos)
			for q in pts:
				var ou := Vector2(q.x, q.y)
				var d := ou.distance_to(s)
				if d > 4.8 and d < 9.0:
					note += q.z * (1.0 + 0.1 * ou.distance_to(charge))  # le plus loin d'abord, puis reculer vers le camion
			if note > note_max:
				note_max = note
				_poste = s
	if note_max > 3.0:
		_signaler("Change de place", false)
		_changer(ROULER)
		return
	if _rapprocher(pts):
		return
	fini = true
	_se_ranger(p)
	if pts.size() > 0.25 * ordre.zone.get_area():
		_signaler("Rapproche le point de chargement")
	else:
		_signaler("Zone terminée")


## La flèche peut-elle passer au-dessus de la benne depuis ce poste ?
func _atteint(s: Vector2, y: float, charge: Vector2) -> bool:
	var r := s.distance_to(charge)
	var haut := c.tombereau.haut_benne() if charge.distance_to(c.tombereau.centre_benne()) < 2.0 else c.sol.hauteur(charge) + 3.35
	return r > 4.6 and r < 9.6 and _angles(r, haut - y + 1.1, 1.0).x < 1.12 and _angles(r, haut - y + 0.9, -0.85).x < 1.12


## Angles flèche, balancier, godet qui mettent la pointe à (portée, hauteur).
static func _angles(r: float, h: float, pli: float) -> Vector3:
	var q := Vector2(r, h) + Vector2(sin(pli), cos(pli)) * Pelle.GODET - Pelle.AXE
	var d := clampf(q.length(), 3.2, 11.2)
	var a1 := q.angle() + acos(clampf((Pelle.FLECHE ** 2 + d * d - Pelle.BALANCIER ** 2) / (2 * Pelle.FLECHE * d), -1, 1))
	var a2 := acos(clampf((Pelle.FLECHE ** 2 + Pelle.BALANCIER ** 2 - d * d) / (2 * Pelle.FLECHE * Pelle.BALANCIER), -1, 1))
	return Vector3(a1, a2, PI / 2 - pli - a1 - a2)


## Le front de taille recule : le tombereau vient se garer plus près de ce qui reste.
func _rapprocher(pts: PackedVector3Array) -> bool:
	if pts.size() < 0.1 * ordre.zone.get_area() or _decales >= 10 or not c.confie(Chantier.TOMBEREAU):
		return false
	var camion := c.conducteurs[Chantier.TOMBEREAU]
	var milieu := Vector2.ZERO
	for q in pts:
		milieu += Vector2(q.x, q.y) / pts.size()
	if milieu.distance_to(camion.ordre.point) < 1.0:
		return false
	camion.ordre.point = camion.ordre.point.move_toward(milieu, 3.0)
	camion.recommencer()
	_decales += 1
	_refus.clear()
	_mauvais = Vector2.INF
	_signaler("Fait approcher le tombereau", false)
	return true


## Travail fini : dégager la piste du camion.
func _se_ranger(p: Pelle) -> void:
	var camion := c.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau
	if not camion.sur_piste(p.pos, 4.4):
		return
	for r: float in [5.0, 8.0, 11.0, 14.0]:
		for a in 16:
			var s := p.pos + Vector2.from_angle(a * TAU / 16) * r
			var inc := p.assiette(s, 0.0, Pelle.VOIE, Pelle.LONG)
			if absf(s.x) < 42.0 and absf(s.y) < 42.0 and absf(inc.y) < 0.3 and absf(inc.z) < 0.3 and not _occupe(s) and not camion.sur_piste(s, 4.6):
				_poste = s
				_changer(ROULER)
				return


func _occupe(s: Vector2) -> bool:
	for k in _autres():
		if s.distance_to(Vector2(k.x, k.y)) < k.z + 4.0:
			return true
	return false


## Pousse les deux manches pour amener la pointe à (portée, hauteur), godet incliné de `pli` ; vrai une fois arrivé.
func viser(p: Pelle, tourelle: float, r: float, h: float, pli: float) -> bool:
	var dt := wrapf(tourelle - p.tourelle, -PI, PI)
	# Tourner bras levé, au-dessus de la benne.
	var haut_libre := c.tombereau.haut_benne() - p.y + 0.7
	if absf(dt) > 0.3 and c.eco.dispo(Chantier.TOMBEREAU) and c.tombereau.centre_benne().distance_to(p.pos) < 12.0:
		h = maxf(h, haut_libre)
	var a := _angles(r, h, pli)
	tour = clampf(-dt * 3.0, -1, 1)
	fleche = clampf(-(a.x - p.angles[0]) * 6.0, -1, 1)
	gaz = clampf((a.y - p.angles[1]) * 6.0, -1, 1)
	godet = clampf((a.z - p.angles[2]) * 6.0, -1, 1)
	return absf(dt) < 0.08 and absf(a.x - p.angles[0]) < 0.08 and absf(a.y - p.angles[1]) < 0.1 and absf(a.z - p.angles[2]) < 0.15
