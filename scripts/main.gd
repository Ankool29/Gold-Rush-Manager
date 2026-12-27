extends Node3D
## Assemble la concession, les engins, la caméra et les commandes.

const COUCHES := ["Mousse", "Stérile", "Graviers", "Roche"]
const REGLAGES := "user://reglages.cfg"
const DISTANCES := [16.0, 21.0, 20.0]  ## recul de la caméra par engin (m)

var sol := Sol.new(Donnees.charger("terrain"))
var chantier := Chantier.new(sol)
var sol_vue := SolVue.new(sol)
var bulldozer_vue := BulldozerVue.new()
var pelle_vue := PelleVue.new()
var tombereau_vue := TombereauVue.new()
var usine_vue := UsineVue.new()
var eau_vue := EauVue.new()
var _trou := {}          ## mesure du trou où travaille l'engin, faite dans le fil de calcul
var _tic := 0
var _asp := Vector2.INF  ## aspiration choisie, en attente du rejet
var suivi := Node3D.new()   ## point que regarde la caméra
var cam := Camera3D.new()
var cde := Commandes.new()
var _cap_vise := 0.0
var _cap_cam := 0.0
var _tourne := 0.5       ## décalage choisi au doigt
var _plonge := 0.62
var _dist: float = DISTANCES[0]
var _sol_cam := 0.0      ## hauteur du sol sous la caméra
var _paysage := false
var _ecriture := -1      ## sauvegarde en cours dans un autre fil
var _depuis := 0.0       ## secondes depuis la dernière sauvegarde
var _regard := Vector2.ZERO  ## vue de dessus : point regardé
var _recul := 40.0       ## vue de dessus : hauteur (m)
var _zone := Rect2()     ## zone tracée, en attente du côté où pousser
var _lent := 1.0         ## pas réellement calculés par image, lissés
var _tache := -1         ## calcul de la terre en cours dans un autre fil


func _ready() -> void:
	_decor()
	for n: Node in [sol_vue, bulldozer_vue, pelle_vue, tombereau_vue, usine_vue, eau_vue, suivi]:
		add_child(n)
	if Sauvegarde.charger(chantier):
		cde.choisir(chantier.actif)
		cde.lame = clampf(chantier.bulldozer.lame, -0.4, 1.2)
		cde.debit = chantier.usine.debit
		_dist = DISTANCES[chantier.actif]
		rafraichir()
		_cap_cam = _cap_vise
	else:
		chantier.amenager()
		rafraichir()
	_montrer()
	reset_physics_interpolation()
	cam.far = 260
	cam.physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	add_child(cam)
	var couche := CanvasLayer.new()
	add_child(couche)
	var b := chantier.bulldozer.p
	cde.borne = Vector2(b.lame_bas_m, b.lame_haut_m)
	couche.add_child(cde)
	cde.batee.connect(_batee)
	cde.nettoyer.connect(func() -> void:
		_finir()
		chantier.usine.nettoyer())
	cde.toucher.connect(func(ou: Vector2) -> void:
		if usine_vue.zone().intersects_ray(cam.project_ray_origin(ou), cam.project_ray_normal(ou)) != null:
			cde.panneau = true)
	cde.tourner.connect(func() -> void: _orienter(not _paysage))
	get_window().size_changed.connect(_cadrer)
	var r := ConfigFile.new()
	r.load(REGLAGES)
	_orienter(r.get_value("ecran", "paysage", false))
	_cadrer()
	cde.changer.connect(func() -> void: conduire(chantier.suivant()))
	cde.action.connect(_action)
	cde.camera.connect(func(d: Vector2) -> void:
		_tourne -= d.x * 0.006
		_plonge = clampf(_plonge + d.y * 0.004, 0.2, 1.4))
	cde.zoom.connect(func(k: float) -> void:
		if cde.pose >= 0:
			_recul = clampf(_recul * k, 18.0, 75.0)
		else:
			_dist = clampf(_dist * k, 8.0, 45.0))
	cde.regarder.connect(func(d: Vector2) -> void:
		_regard = (_regard - d * _recul / 700.0).clamp(Vector2(-42, -42), Vector2(42, 42)))
	cde.ordonner.connect(_ordonner)
	cde.tracer.connect(_tracer)
	cde.rendre.connect(func() -> void:
		_finir()
		chantier.rendre_volant())
	cde.refaire.connect(func() -> void:
		_finir()
		chantier.refaire(randi() % 100000)
		conduire(Chantier.BULLDOZER)
		cde.debit = chantier.usine.debit
		cde.lame = 0.5
		cde.titre = ""
		rafraichir()
		reset_physics_interpolation()
		_sauver())
	cde.pomper.connect(func(oui: bool) -> void:
		_finir()
		chantier.eau.marche[Eau.FOSSE] = oui)
	cde.continuer.connect(func() -> void:
		cde.bilan = {}
		_sauver())
	cde.commercer.connect(func(ordre: String, valeur: float) -> void:
		_finir()
		if chantier.commercer(ordre, valeur):
			if chantier.actif != cde.engin:
				conduire(chantier.actif)
			_sauver())


## Tourne l'écran et retient le choix.
func _orienter(paysage: bool) -> void:
	_paysage = paysage
	DisplayServer.screen_set_orientation(DisplayServer.SCREEN_SENSOR_LANDSCAPE if paysage else DisplayServer.SCREEN_PORTRAIT)
	var r := ConfigFile.new()
	r.set_value("ecran", "paysage", paysage)
	r.save(REGLAGES)


## Même taille de boutons et même champ de vision utile dans les deux sens.
func _cadrer() -> void:
	var w := get_window()
	var large := w.size.x > w.size.y
	w.content_scale_size = Vector2i(1280, 720) if large else Vector2i(720, 1280)
	cam.keep_aspect = Camera3D.KEEP_HEIGHT if large else Camera3D.KEEP_WIDTH
	cam.fov = 50 if large else 48


## Prend les commandes d'un engin.
func conduire(i: int) -> void:
	_finir()
	chantier.rendre_volant()
	chantier.actif = i
	chantier.rouler = false
	cde.choisir(i)
	_dist = DISTANCES[i]


## Vue de dessus pour tracer l'ordre d'un conducteur.
func _ordonner(i: int) -> void:
	_finir()
	_zone = Rect2()
	_asp = Vector2.INF
	cde.panneau = false
	if i >= Commandes.POMPE:
		var k := i - Commandes.POMPE
		var o := chantier.eau
		_regard = o.aspire[k] if o.aspire[k] != Vector2.INF else (Vector2(22, 18) if k == Eau.USINE else chantier.engins[chantier.actif].pos)
		cde.pose = i
		cde.consigne = ["Usine : appuie dans ton bassin, là où aspirer", "Fosse : appuie au fond, là où aspirer"][k]
		return
	_ordre_engin(i)


## Deux appuis : où aspirer, puis où rejeter.
func _poser_pompe(k: int, q: Vector2) -> void:
	if _asp == Vector2.INF:
		_asp = q
		cde.consigne = ["Appuie à l'autre bout du bassin : l'eau sale y revient", "Appuie là où rejeter l'eau"][k]
		return
	if _asp.distance_to(q) < 4.0:
		cde.consigne = "Trop près : au moins 4 m entre les deux"
		return
	chantier.eau.aspire[k] = _asp
	chantier.eau.rejette[k] = q
	chantier.eau.crepine = 0
	chantier.eau.marche[k] = true
	cde.pose = -1
	eau_vue.montrer(chantier.eau, chantier.usine, 0.0, true)
	_sauver()


func _ordre_engin(i: int) -> void:
	var o := chantier.conducteurs[i].ordre
	_regard = chantier.engins[i].pos
	if o.has("zone"):
		_regard = o.zone.get_center()
	elif o.has("point"):
		_regard = o.point
	cde.pose = i
	cde.consigne = ["Bulldozer : glisse le doigt sur la zone à décaper", "Pelle : glisse le doigt sur la zone à creuser", "Tombereau : appuie là où il se fait charger"][i]


func _au_sol(ecran: Vector2) -> Vector2:
	var o := cam.project_ray_origin(ecran)
	var d := cam.project_ray_normal(ecran)
	var p := o
	for n in 4:  # la vue plonge : quelques reprises suffisent
		p = o + d * ((sol.hauteur(Vector2(p.x, p.z)) - o.y) / minf(d.y, -0.1))
	return Vector2(p.x, p.z).clamp(Vector2(-40, -40), Vector2(40, 40))


func _tracer(a: Vector2, b: Vector2, fini: bool) -> void:
	_finir()
	var i := cde.pose
	var q := _au_sol(b)
	var ordre := {}
	if i >= Commandes.POMPE:
		sol_vue.mat.set_shader_parameter("point_t", q)
		if fini:
			_poser_pompe(i - Commandes.POMPE, q)
		return
	if i == Chantier.TOMBEREAU:
		sol_vue.mat.set_shader_parameter("point_t", q)
		ordre = {"point": q}
	elif _zone.has_area():
		var d := (q - _zone.get_center()) / _zone.size
		var sens := Vector2(signf(d.x), 0) if absf(d.x) > absf(d.y) else Vector2(0, signf(d.y))
		sol_vue.mat.set_shader_parameter("sens_b", sens)
		ordre = {"zone": _zone, "sens": sens}
	else:
		var p := _au_sol(a)
		var z := Rect2(p, (q - p).clamp(Vector2(-20, -20), Vector2(20, 20))).abs()
		sol_vue.mat.set_shader_parameter("zone_p" if i == Chantier.PELLE else "zone_b", Vector4(z.position.x, z.position.y, z.end.x, z.end.y))
		sol_vue.mat.set_shader_parameter("sens_b", Vector2.ZERO)
		cde.consigne = "%d × %d m" % [roundi(z.size.x), roundi(z.size.y)]
		if not fini:
			return
		if minf(z.size.x, z.size.y) < 4.0:
			cde.consigne = "Trop petit : au moins 4 m de côté"
			return
		if i == Chantier.BULLDOZER:
			_zone = z
			cde.consigne = "%d × %d m. Appuie du côté où pousser la terre" % [roundi(z.size.x), roundi(z.size.y)]
			return
		ordre = {"zone": z}
	if fini:
		chantier.au_volant = false
		chantier.conducteurs[i].donner(ordre)
		cde.pose = -1
		_sauver()


## Zones des ordres en cours, dessinées sur le sol.
func _montrer_ordres() -> void:
	var loin := Vector4(1000, 1000, 1000, 1000)
	var z := [loin, loin]
	for i in 2:
		var o := chantier.conducteurs[i].ordre
		if o.has("zone") and cde.pose != i:
			z[i] = Vector4(o.zone.position.x, o.zone.position.y, o.zone.end.x, o.zone.end.y)
	var m := sol_vue.mat
	if cde.pose != Chantier.BULLDOZER:
		m.set_shader_parameter("zone_b", z[0])
		m.set_shader_parameter("sens_b", chantier.conducteurs[0].ordre.get("sens", Vector2.ZERO))
	if cde.pose != Chantier.PELLE:
		m.set_shader_parameter("zone_p", z[1])
	if cde.pose != Chantier.TOMBEREAU and cde.pose < Commandes.POMPE:
		m.set_shader_parameter("point_t", chantier.conducteurs[2].ordre.get("point", Vector2(1000, 1000)))


func _action() -> void:
	_finir()
	chantier.au_volant = true
	chantier.tombereau.leve = not chantier.tombereau.leve


## La terre est calculée dans un autre fil pendant que l'image se dessine ; on lit le résultat au pas suivant.
## Hors de _simuler, ne toucher à `sol` et `chantier` qu'après _finir().
func _physics_process(dt: float) -> void:
	_finir()
	if not chantier.eco.bilan.is_empty():
		cde.bilan = chantier.eco.bilan
		chantier.eco.bilan = {}
	if chantier.actif != cde.engin:  # l'engin loué est reparti
		conduire(chantier.actif)
	if not cde.bilan.is_empty():  # le temps s'arrête pendant la lecture du bilan
		_etat()
		return
	_depuis += dt
	if _depuis > 60.0:
		_sauver()
	_montrer()
	_etat()
	_sol_cam = sol.hauteur(Vector2(cam.position.x, cam.position.z))
	if cde.gaz != 0.0 or cde.tour != 0.0 or cde.fleche != 0.0 or cde.godet != 0.0:
		cde.vitesse = 1
	chantier.usine.debit = cde.debit
	chantier.gaz = cde.gaz
	chantier.tour = cde.tour
	chantier.lame = cde.lame
	chantier.fleche = cde.fleche
	chantier.godet = cde.godet
	chantier.rouler = cde.rouler
	_tache = WorkerThreadPool.add_task(_simuler.bind(dt, cde.vitesse), true)


## Plusieurs pas par image pour accélérer le temps ; moins si le téléphone ne suit pas.
func _simuler(dt: float, pas: int) -> void:
	var debut := Time.get_ticks_usec()
	var n := 0
	while n < pas and (n == 0 or Time.get_ticks_usec() - debut < 10000) and chantier.eco.bilan.is_empty():
		chantier.avancer(dt)
		n += 1
	_lent = lerpf(_lent, n, 0.03)
	eau_vue.preparer(chantier.eau)
	sol_vue.preparer()
	_tic += 1
	if _tic % 45 == 0:
		var e := chantier.engins[chantier.actif]
		var ou := e.pos
		if chantier.actif == Chantier.PELLE:
			ou = chantier.pelle.pointe()
		elif chantier.actif == Chantier.BULLDOZER:
			ou += e.avant() * Bulldozer.LAME_AV
		_trou = sol.trou(ou)


func _finir() -> void:
	if _tache >= 0:
		WorkerThreadPool.wait_for_task_completion(_tache)
		_tache = -1
		sol_vue.recuperer()
		eau_vue.recuperer()


## Copie la partie puis l'écrit dans un autre fil ; `attendre` quand le jeu passe en arrière-plan.
func _sauver(attendre := false) -> void:
	_finir()
	_depuis = 0.0
	if _ecriture >= 0:
		WorkerThreadPool.wait_for_task_completion(_ecriture)
		_ecriture = -1
	var d := Sauvegarde.copier(chantier)
	if attendre:
		Sauvegarde.ecrire(d)
	else:
		_ecriture = WorkerThreadPool.add_task(Sauvegarde.ecrire.bind(d))


func _notification(quoi: int) -> void:
	if quoi in [NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_WM_CLOSE_REQUEST, NOTIFICATION_WM_GO_BACK_REQUEST] and is_node_ready():
		_sauver(true)


## Remet l'affichage au niveau du sol après un changement fait hors du fil de calcul.
func rafraichir() -> void:
	_finir()
	sol_vue.preparer(true)
	sol_vue.recuperer()
	chantier.eau.change = true
	eau_vue.preparer(chantier.eau)
	eau_vue.recuperer()
	eau_vue.montrer(chantier.eau, chantier.usine, 0.0, true)
	_montrer()
	_etat()


func _montrer() -> void:
	bulldozer_vue.montrer(chantier.bulldozer)
	pelle_vue.montrer(chantier.pelle)
	tombereau_vue.montrer(chantier.tombereau)
	pelle_vue.visible = chantier.eco.dispo(Chantier.PELLE)
	tombereau_vue.visible = chantier.eco.dispo(Chantier.TOMBEREAU)
	eau_vue.montrer(chantier.eau, chantier.usine, 1.0 / 60)
	usine_vue.montrer(chantier.usine, sol.hauteur(chantier.usine.sortie()))
	var e := chantier.engins[chantier.actif]
	var ou := e.pos
	_cap_vise = e.cap
	if chantier.actif == Chantier.PELLE:
		_cap_vise = chantier.pelle.cap_cabine()
		ou = ou.lerp(chantier.pelle.pointe(), 0.45)
	elif chantier.actif == Chantier.TOMBEREAU:
		ou = ou.lerp(chantier.tombereau.centre_benne(), 0.5)
	sol_vue.mat.set_shader_parameter("vise", chantier.pelle.pointe() if chantier.actif == Chantier.PELLE else Vector2(1000, 1000))
	suivi.position = Vector3(ou.x, e.y + 0.8, ou.y)
	_montrer_ordres()


## Ce que l'écran dit de l'engin conduit.
func _etat() -> void:
	_etat_usine()
	_etat_engin()
	var i := chantier.actif
	cde.confie = chantier.eco.equipe[i] and not chantier.conducteurs[i].ordre.is_empty()
	cde.au_volant = chantier.au_volant
	cde.reelle = _lent
	cde.trou = _trou
	sol_vue.mat.set_shader_parameter("grille", cde.metre or cde.pose >= 0)
	if chantier.confie(i):
		cde.titre = chantier.conducteurs[i].avis
	elif chantier.noye[i] > 0.0:
		cde.titre = "Trop d'eau : pompe la fosse"
	elif i == Chantier.PELLE and chantier.pelle.creuse and chantier.eau.profondeur(chantier.pelle.pointe()) > 0.3:
		cde.titre = "Sous l'eau : l'or file"


func _etat_engin() -> void:
	match chantier.actif:
		Chantier.BULLDOZER:
			cde.charge = lerpf(cde.charge, sol.charge, 0.2)
			cde.charge_max = chantier.bulldozer.p.charge_pleine_m3
			cde.part = sol.charge_gravier
			if sol.effort > 0.0:
				cde.titre = COUCHES[sol.touche]
		Chantier.PELLE:
			var g := chantier.pelle.godet
			cde.charge = g.vol
			cde.charge_max = chantier.pelle.p.godet_m3
			cde.part = g.part
			if g.vol > 0.05 and chantier.tombereau.dessous(chantier.pelle.pointe()):
				cde.titre = "Prêt à vider"
			else:
				cde.titre = "Godet plein" if g.vol > cde.charge_max * 0.97 else COUCHES[sol.couche(sol.indice(chantier.pelle.pointe()))]
		Chantier.TOMBEREAU:
			var t := chantier.tombereau
			cde.charge = t.benne.vol
			cde.charge_max = t.p.benne_m3
			cde.part = t.benne.part
			cde.benne_levee = t.leve
			cde.titre = "Pente trop raide" if t.bloque else "Avance un peu" if t.tas_plein else ("Benne pleine" if t.benne.vol > cde.charge_max * 0.97 else "")


func _etat_usine() -> void:
	var u := chantier.usine
	var e := u.pertes()
	var avis := "Réglage idéal"
	if u.nettoyage > 0.0:
		avis = "Nettoyage des tapis…"
	elif u.bouchee:
		avis = "Sortie bouchée : dégage le tas"
	elif u.debit <= 0.0:
		avis = "Usine arrêtée"
	elif u.reel < u.debit * 0.9 and u.marche:
		avis = "Manque d'eau : voir l'onglet Eau"
	elif chantier.eau.perte() > 0.03:
		avis = "Eau trop sale : voir l'onglet Eau"
	elif u.tremie.vol <= 0.0:
		avis = "Verse des graviers dans la trémie"
	elif maxf(e.x, maxf(e.y, e.z)) > 0.03:
		avis = ["Débit trop fort", "Trop de stérile dans la trémie", "Tapis pleins : nettoie"][e.max_axis_index()]
	cde.u = {"tremie": u.tremie.vol, "tremie_max": u.p.tremie_m3, "part": u.tremie.part, "tapis": u.tapis, "tapis_max": u.p.tapis_g,
			"taux": u.taux, "coffre": u.coffre, "nettoyage": u.nettoyage, "nettoyage_max": u.p.nettoyage_s,
			"debit_max": u.p.debit_max, "debit_conseille": u.p.debit_conseille, "avis": avis}
	var o := chantier.eau
	var fond := o.profondeur(o.aspire[0]) if o.circuit() else 0.0
	cde.eau = {"circuit": o.circuit(), "secours": o.secours, "debit": o.debits[0], "fond": fond, "perte": o.perte(), "trouble": o.trouble / o.p.sale,
			"mini": o.p.fond_mini_m, "louee": o.louee, "posee": o.aspire[1] != Vector2.INF, "marche": o.marche[1], "pompe": o.debits[1]}
	var k := chantier.eco
	cde.eco = {"argent": k.argent, "semaine": k.semaine, "temps": k.temps, "duree": k.p.semaine_s, "cours": k.cours, "historique": k.historique.duplicate(),
			"statut": k.statut.duplicate(), "location": k.p.location, "achat": k.p.achat, "a_payer": k.a_payer(),
			"equipe": k.equipe.duplicate(), "salaire": k.p.salaire, "pompe_location": k.p.pompe_location, "pompe_carburant": k.p.pompe_carburant_min,
			"avis": range(3).map(func(i: int) -> String: return _avis(i)), "alerte": range(3).map(func(i: int) -> bool: return _alerte(i))}
	if u.pesee > 0.0:
		cde.afficher("Pesée : %s d'or" % Commandes.onces(u.pesee), "Coffre : %s" % Commandes.onces(u.coffre), 1.0)
		u.pesee = 0.0


func _avis(i: int) -> String:
	if chantier.conducteurs[i].ordre.is_empty():
		return "Attend un ordre"
	return "Tu conduis" if not chantier.confie(i) else chantier.conducteurs[i].avis


func _alerte(i: int) -> bool:
	return chantier.eco.equipe[i] and (chantier.conducteurs[i].ordre.is_empty() or (chantier.confie(i) and chantier.conducteurs[i].alerte))


## Casques et bulles suivent les engins à l'écran.
func _bulles() -> void:
	cde.bulles = []
	for i in 3:
		if cde.eco.is_empty() or not cde.eco.equipe[i]:
			continue
		var e := chantier.engins[i]
		var p := Vector3(e.pos.x, e.y + 4.6, e.pos.y)
		if not cam.is_position_behind(p):
			cde.bulles.append([cam.unproject_position(p), cde.eco.avis[i], cde.eco.alerte[i]])


func _process(dt: float) -> void:
	sol_vue.mettre_a_jour()
	eau_vue.mettre_a_jour()
	_bulles()
	if cde.pose >= 0:
		var c := Vector3(_regard.x, 0, _regard.y)
		cam.look_at_from_position(c + Vector3(0, _recul, _recul * 0.18), c)
		return
	_cap_cam = lerp_angle(_cap_cam, _cap_vise, 1.0 - exp(-2.5 * dt))
	var a := _cap_cam + _tourne
	var cible := suivi.get_global_transform_interpolated().origin
	var ou := cible + Vector3(sin(a) * cos(_plonge), sin(_plonge), cos(a) * cos(_plonge)) * _dist
	ou.y = maxf(ou.y, _sol_cam + 0.6)
	cam.look_at_from_position(ou, cible)


func _exit_tree() -> void:
	_finir()
	(chantier.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau).attendre_chemin()
	if _ecriture >= 0:
		WorkerThreadPool.wait_for_task_completion(_ecriture)


func _decor() -> void:
	var soleil := DirectionalLight3D.new()
	soleil.rotation = Vector3(-0.75, 0.9, 0)
	soleil.light_color = Color(1.0, 0.94, 0.84)
	soleil.light_energy = 1.25
	soleil.shadow_enabled = true
	soleil.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	soleil.directional_shadow_max_distance = 45
	add_child(soleil)
	var ciel := ProceduralSkyMaterial.new()
	ciel.sky_top_color = Color(0.28, 0.48, 0.75)
	ciel.sky_horizon_color = Color(0.75, 0.82, 0.87)
	ciel.ground_horizon_color = ciel.sky_horizon_color
	ciel.ground_bottom_color = ciel.sky_horizon_color
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ciel
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.62, 0.70, 0.82)
	env.ambient_light_energy = 0.55
	env.fog_enabled = true
	env.fog_light_color = ciel.sky_horizon_color
	env.fog_density = 0.0012
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	# Sapins hors du chantier, un seul appel de dessin.
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 1.5
	cone.height = 6.0
	cone.radial_segments = 7
	cone.rings = 0
	cone.material = Formes.mat(Color(0.13, 0.25, 0.13), 1.0)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = cone
	mm.instance_count = 260
	var alea := RandomNumberGenerator.new()
	alea.seed = 3
	for i in mm.instance_count:
		var p := Vector2.from_angle(alea.randf() * TAU) * alea.randf_range(75, 130)
		var e := alea.randf_range(0.7, 1.6)
		mm.set_instance_transform(i, Transform3D(Basis().scaled(Vector3(e, e, e)), Vector3(p.x, 2.9 * e, p.y)))
	var foret := MultiMeshInstance3D.new()
	foret.multimesh = mm
	add_child(foret)


func _batee() -> void:
	_finir()
	var r := chantier.batee()
	var quoi: String = COUCHES[r.couche]
	if r.meuble:
		quoi = "%s, %d %% graviers" % [r.ou, roundi(r.gravier * 100.0)]
	cde.afficher(quoi, ("%.2f g/m³" % r["or"]).replace(".", ","), r["or"])
