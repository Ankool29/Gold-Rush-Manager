extends SceneTree
## Captures (xvfb, rendu Mobile) : doigt simulé, puis pelle qui creuse, qui charge, tombereau qui vide.

var s: Node


func _init() -> void:
	s = load("res://scenes/main.tscn").instantiate()
	root.add_child(s)
	await _attendre(3)
	var c: Commandes = s.cde
	_touche(5, c._place_engin(), true)
	_touche(5, c._place_engin(), false)
	await _attendre(2)
	var p: Pelle = s.chantier.pelle
	var r0 := p.portee
	var h0 := p.haut
	_touche(0, c._centre() + Vector2(0, -80), true)
	_touche(1, c._centre_droit() + Vector2(0, 80), true)
	await _attendre(8)
	print("engin %d gaz %.2f fleche %.2f portee %.2f haut %.2f" % [c.engin, c.gaz, c.fleche, p.portee, p.haut])
	print("TACTILE OK" if c.engin == 1 and c.gaz > 0.8 and c.fleche < -0.8 and p.portee > r0 and p.haut > h0 else "TACTILE ÉCHEC")
	_touche(0, c._centre(), false)
	_touche(1, c._centre(), false)
	await _attendre(2)
	s.set_physics_process(false)
	s._finir()
	var t: Tombereau = s.chantier.tombereau
	var b: Bulldozer = s.chantier.bulldozer
	b.pos = Vector2(8, -4)
	b.cap = 1.0
	b.reposer(1.0)
	t.pos = Vector2(-16.5, 5)
	t.reposer(1.0)
	# tendre, baisser jusqu'au sol, ramener en creusant
	_ordre(50, 1.0, 0.0, 0.0, 0.6)
	_ordre(150, 0.0, 0.0, 1.0, 0.0)
	_ordre(70, -1.0, 0.0, 1.0, 0.0)
	print("godet %.1f m³" % p.godet.vol)
	s._tourne = 0.9
	s._plonge = 0.5
	await _voir("a")
	_ordre(30, 0.0, 0.0, -1.0, -1.0)
	_ordre(120, 0.0, 0.0, -1.0, 0.0)
	var v := t.centre_benne() - p.pos
	p.tourelle = atan2(-v.x, -v.y)
	t.benne.ajouter(9.0, 0.6, 0.5)
	_ordre(25, 0.0, 0.0, 0.0, 1.0)
	s._tourne = -0.9
	await _voir("b")
	s.conduire(2)
	t.pos = Vector2(8, 12)
	t.reposer(1.0)
	t.benne.ajouter(18.0 - t.benne.vol, 0.6, 0.5)
	t.leve = true
	_ordre(400, 0.0, 0.0, 0.0, 0.0)
	_ordre(260, 0.25, 0.0, 0.0, 0.0)
	_ordre(300, -1.0, 0.0, 0.0, 0.0)
	# Usine en marche, puis les trois onglets et le bilan de semaine
	var u: Usine = s.chantier.usine
	t.replacer()
	t.pos = u.entree() + Vector2(0, -9)
	t.reposer(1.0)
	u.tremie.ajouter(25.0, 0.9, 0.9)
	u.debit = 14.0
	u.coffre = 38.0
	_ordre(60 * 60, 0.0, 0.0, 0.0, 0.0)
	s._tourne = 2.5
	s._dist = 34.0
	s._montrer()
	s._cap_cam = s._cap_vise
	await _attendre(3)
	var ou: Vector2 = s.cam.unproject_position(s.usine_vue.zone().get_center())
	_touche(7, ou, true)
	_touche(7, ou, false)
	await _attendre(2)
	print("APPUI USINE OK" if s.cde.panneau else "APPUI USINE ÉCHEC")
	u.tremie = Charge.new()
	await _voir("a")
	s.chantier.eco.historique = [3650.0, 3710.0, 3590.0, 3480.0, 3620.0, 3850.0]
	s.chantier.eco.cours = 3850.0
	_touche(8, s.cde._cadre().position + Vector2(160, 30), true)
	await _voir("b")
	# Vendre tout au doigt
	var avant: float = s.chantier.eco.argent
	_touche(9, s.cde._touches()[1][0].get_center(), true)
	await _attendre(2)
	print("VENTE OK" if s.chantier.eco.argent > avant + 4000.0 and u.coffre < 0.01 else "VENTE ÉCHEC")
	_touche(8, s.cde._cadre().position + Vector2(280, 30), true)
	await _voir("c")
	s.chantier.eco.temps = 1199.999
	_ordre(1, 0.0, 0.0, 0.0, 0.0)
	s.cde.bilan = s.chantier.eco.bilan
	await _voir("d")
	quit()


func _ordre(n: int, gaz: float, tour: float, fleche: float, godet: float) -> void:
	var h: Chantier = s.chantier
	h.gaz = gaz
	h.tour = tour
	h.fleche = fleche
	h.godet = godet
	for i in n:
		h.avancer(1.0 / 60)


func _voir(nom: String) -> void:
	s.rafraichir()
	s._cap_cam = s._cap_vise
	await _attendre(4)
	root.get_texture().get_image().save_png("/tmp/cap_%s%s.png" % [nom, OS.get_environment("SUFFIXE")])


func _touche(i: int, p: Vector2, appui: bool) -> void:
	var ev := InputEventScreenTouch.new()
	ev.index = i
	ev.pressed = appui
	ev.position = root.get_final_transform() * p
	Input.parse_input_event(ev)


func _attendre(n: int) -> void:
	for i in n:
		await process_frame
