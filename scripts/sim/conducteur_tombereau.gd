class_name ConducteurTombereau
extends Conducteur
## Navette : se gare au point de chargement, attend d'être plein, va vider dans la trémie.

enum { ATTENDRE_PLACE = -2, SE_GARER, PARTIR_CHARGER, ROULER_CHARGER, CHARGER, PARTIR_VIDER, ROULER_VIDER, VIDER }

const PLEIN := 15.5            ## m³ pour partir

var _troncons: Array = []      ## suites de poses de même sens
var _tache := -1               ## recherche de chemin dans un autre fil
var _trouve := []
var _gene := false
var _eau_gene := false
var gene := false              ## un engin bouche le seul passage : la pelle doit s'écarter
var _echecs := 0               ## recherches de suite sans chemin : on les espace
var _pannes := 0               ## arrêts de suite sur le même trajet
var _attente := 0.0
var sortie := false            ## garé, et sûr de pouvoir repartir chargé
var _pistes := [[], []]        ## points roulés à l'aller et au retour : la pelle n'y creuse pas
var _pieges: Array[Vector3] = []  ## endroits où il s'est figé pendant ce trajet


func recommencer() -> void:
	attendre_chemin()
	super()
	_troncons = []
	_attente = 0.0
	sortie = false
	if not ordre.is_empty() and (e as Tombereau).benne.vol > 8.0:
		_changer(PARTIR_VIDER)


func donner(o: Dictionary) -> void:
	attendre_chemin()
	_pistes = [[], []]
	_echecs = 0
	super(o)


## À appeler avant de quitter ou de changer d'ordre.
func attendre_chemin() -> void:
	if _tache >= 0:
		WorkerThreadPool.wait_for_task_completion(_tache)
		_tache = -1


func _travailler(dt: float) -> void:
	var t := e as Tombereau
	var us := c.usine
	match phase:
		ATTENDRE_PLACE:
			_signaler("Attend la fin du décapage", false)
			if not c.decapage():
				_changer(PARTIR_CHARGER)
		SE_GARER:
			_signaler("Attend la fin du décapage", false)
			_rouler(t, ATTENDRE_PLACE, PARTIR_CHARGER)
		PARTIR_CHARGER:
			if c.decapage():
				# Laisser le champ libre au bulldozer, près de l'usine.
				t.leve = false
				if not c.emprise().has_point(t.pos):
					_changer(ATTENDRE_PLACE)
				elif t.angle < 0.05 and _planifier(dt, us.entree() + Vector2(0, -14.0), 0.0, true):
					_changer(SE_GARER)
				return
			t.leve = false
			sortie = false
			if t.angle < 0.05 and _planifier(dt, ordre.point, 0.0, true):
				_noter(0)
				_changer(ROULER_CHARGER)
		ROULER_CHARGER:
			_signaler("Va charger", false)
			_rouler(t, CHARGER, PARTIR_CHARGER)
		CHARGER:
			var pelle := c.conducteurs[Chantier.PELLE] as ConducteurPelle
			if not sortie:
				sortie = _planifier_sortie(dt)
				return
			_signaler("Se fait charger", false)
			if t.benne.vol >= PLEIN or (pelle.fini and c.eco.equipe[Chantier.PELLE] and t.benne.vol > 2.0):
				sortie = false
				_changer(ROULER_VIDER)
			elif us.bouchee:
				_signaler("Sortie de l'usine bouchée")
			elif pelle.fini and c.eco.equipe[Chantier.PELLE]:
				_signaler("Plus rien à charger")
		PARTIR_VIDER:
			t.leve = false
			if t.angle < 0.05 and _planifier_sortie(dt):
				sortie = false
				_changer(ROULER_VIDER)
		ROULER_VIDER:
			_signaler("Va vider", false)
			_rouler(t, VIDER, PARTIR_VIDER)
		VIDER:
			if us.tremie.vol + t.benne.vol > us.p.tremie_m3 + 1.0 and not t.leve:
				_signaler("Sortie de l'usine bouchée" if us.bouchee else "Trémie pleine", us.bouchee)
				return
			t.leve = t.benne.vol > 0.0
			_signaler("Vide", false)
			if t.tas_plein and _duree > 15.0:
				_signaler("La grille est bouchée")
			if t.benne.vol <= 0.0:
				_changer(PARTIR_CHARGER)


func _planifier_sortie(dt: float) -> bool:
	var grille := c.usine.entree()
	if not _planifier(dt, grille + Vector2(0, -12.0), 0.0, false, true):
		return false
	_noter(1)
	# Dernier bout : marche arrière bien droite jusqu'à la grille.
	_troncons.append([[grille + Vector2(0, -12.0), 0.0, -1], [grille + Vector2(0, -3.7), 0.0, -1]])
	return true


## Sens de la sortie : du milieu de la zone creusée vers le point de chargement.
func _cap_sortie() -> float:
	var o := c.conducteurs[Chantier.PELLE].ordre
	if o.has("zone"):
		var d: Vector2 = ordre.point - o.zone.get_center()
		if d.length() > 3.0 or not ordre.has("sortie"):
			ordre.sortie = cap_vers(d)
	return ordre.get("sortie", INF)


func _noter(i: int) -> void:
	_pistes[i] = []
	for n: Array in _trouve:
		_pistes[i].append_array([n[0], n[0] + Engin.vers(n[1]) * Chemin.AVANT])


func sur_piste(ou: Vector2, marge: float) -> bool:
	for l: Array in _pistes:
		for q: Vector2 in l:
			if q.distance_squared_to(ou) < marge * marge:
				return true
	return false


## Lance la recherche, attend sa réponse ; vrai quand un chemin est prêt.
func _planifier(dt: float, but: Vector2, cap_but: float, libre: bool, charge := false) -> bool:
	if _attente > 0.0:
		_attente -= dt
		return false
	var t := e as Tombereau
	if _tache < 0:
		var obstacles := _autres()
		obstacles.append_array(_pieges)
		var lacs := c.eau.obstacles()
		obstacles.append_array(lacs)
		var sec := c.usine.cercles()
		var fixes := c.usine.cercles()
		fixes.append_array(lacs)
		fixes.append_array(_pieges)
		# Pour aller charger, il ne descend que ce qu'il saura remonter plein.
		var plein: float = t.p.pente_max_charge * 0.92
		var limite: float = plein if charge or libre else lerpf(t.p.pente_max_vide, t.p.pente_max_charge, t.benne.vol / t.p.benne_m3) * 0.92
		var descente := plein if libre else 0.5
		t.renfort = 0.0
		if _echecs >= 2:  # coincé : le bulldozer le tire
			t.renfort = 0.3
			limite += 0.27
			descente = 0.65
		var recul := _cap_sortie() if phase == PARTIR_CHARGER and not c.decapage() else INF
		var h := Chemin.relief(c.sol)
		var ou := t.centre_benne()
		var cap := t.cap2
		var travail := func() -> void:
			_gene = false
			_trouve = []
			if recul != INF:  # se garer nez vers la sortie, comme un vrai chauffeur
				_trouve = Chemin.chercher(h, obstacles, ou, cap, but, recul, false, limite, descente, 0.6)
			if _trouve.is_empty():
				_trouve = Chemin.chercher(h, obstacles, ou, cap, but, cap_but, libre, limite, descente)
			if _trouve.is_empty():
				_trouve = Chemin.chercher(h, fixes, ou, cap, but, cap_but, libre, limite, descente)
				_gene = not _trouve.is_empty()
				_eau_gene = false
				if _trouve.is_empty() and not lacs.is_empty():
					_eau_gene = not Chemin.chercher(h, sec, ou, cap, but, cap_but, libre, limite, descente).is_empty()
		if c.synchrone:
			travail.call()
		else:
			_signaler("Cherche un chemin", false)
			_tache = WorkerThreadPool.add_task(travail)
			return false
	elif not WorkerThreadPool.is_task_completed(_tache):
		return false
	attendre_chemin()
	gene = _gene
	if gene:
		_noter(0 if libre else 1)  # la pelle se poussera de là
		_signaler("Un engin bouche le passage")
		_attente = 5.0
		return false
	if _trouve.is_empty():
		_pieges.clear()
		_signaler("Trop d'eau : pompe la fosse" if _eau_gene else "Pas de chemin : il faut une rampe")
		_echecs += 1
		_attente = minf(8.0 * _echecs, 40.0)
		return false
	if _echecs >= 2:
		_signaler("Tiré par le bulldozer", false)
	_echecs = 0
	_troncons = []
	for n: Array in _trouve:
		if _troncons.is_empty() or _troncons[-1][-1][2] != n[2]:
			_troncons.append([_troncons[-1][-1] if not _troncons.is_empty() else n])
			if _troncons.size() > 1:
				_troncons[-1][0] = [_troncons[-1][0][0], _troncons[-1][0][1], n[2]]
				_troncons[-1].append(n)
		else:
			_troncons[-1].append(n)
	return true


func _rouler(t: Tombereau, arrive: int, echec: int) -> void:
	if _troncons.is_empty():
		if absf(t.v) < 0.05:
			_pieges.clear()
			_pannes = 0
			_changer(arrive)
		return
	var tr: Array = _troncons[0]
	var sens: int = tr[-1][2]
	var b := t.centre_benne()
	var d2 := Engin.vers(t.cap2)
	var fin: Vector2 = tr[-1][0]
	var dir_fin := Engin.vers(tr[-1][1]) * sens
	var reste := (fin - b).dot(dir_fin) if b.distance_to(fin) < 6.0 else b.distance_to(fin)
	if reste < 0.12 and b.distance_to(fin) < 6.0:
		if absf(t.v) < 0.3:
			_troncons.pop_front()
		return
	# Point visé un peu plus loin sur le trajet.
	var vise := fin + dir_fin * 4.0
	var pres := INF
	var proche := 0
	for i in tr.size():
		var d: float = b.distance_to(tr[i][0])
		if d < pres:
			pres = d
			proche = i
	for i in range(proche, tr.size()):
		if b.distance_to(tr[i][0]) > 3.8 and (tr[i][0] - b).dot(d2 * sens) > 0.0:
			vise = tr[i][0]
			break
	if vise == fin + dir_fin * 4.0 and reste > 0.0:
		vise = fin + dir_fin * maxf(4.0 - reste, 0.5)
	if pres > 4.5 or _fige > 4.0:
		if _fige > 4.0:
			var bout := t.pos + t.avant() * 1.5 if sens > 0 else b - d2 * 1.5
			_pieges.append(Vector3(bout.x, bout.y, -1.0))
			_pannes += 1
			gene = c._choc(t) > 0.0  # la pelle le touche : à elle de reculer
			if _pannes > 3:
				_signaler("Pente trop raide : adoucis la rampe" if t.bloque else "Passage bloqué")
				if t.bloque:
					_echecs = 2
				_attente = 8.0
		_attente = maxf(_attente, 1.0)
		_changer(echec)
		return
	# Courbure à prendre, puis pli de l'articulation qui la donne.
	var l := vise - b
	var gauche := Vector2(-cos(t.cap2), sin(t.cap2))
	var k := clampf(2.0 * l.dot(gauche) / maxf(l.length_squared(), 1.0), -0.15, 0.15)
	var pli := 0.0
	for i in 4:
		pli = asin(clampf(k * (Tombereau.AV + Tombereau.AR * cos(pli)), -0.68, 0.68))
	var v_max := lerpf(t.p.vitesse_m_s, t.p.vitesse_charge_m_s, t.benne.vol / t.p.benne_m3)
	var pli_max := lerpf(Tombereau.PLI_MAX, 0.35, clampf(absf(t.v) / t.p.vitesse_m_s, 0.0, 1.0))
	tour = -signf(pli) * pow(clampf(absf(pli) / pli_max, 0.0, 1.0), 2.0 / 3.0)
	var allure := minf(minf(6.0 if absf(k) < 0.04 else 2.6, 2.2 if sens < 0 else 9.0), sqrt(2.4 * maxf(reste, 0.0)) + 0.35)
	gaz = sens * clampf(allure / (v_max * (1.0 if sens > 0 else 0.5)), 0.0, 1.0)
