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
	_touche(0, c._centre() + Vector2(0, -80), true)
	_touche(1, c._rail().get_center() + Vector2(0, -60), true)
	await _attendre(8)
	var p: Pelle = s.chantier.pelle
	print("engin %d gaz %.2f levier %.2f portee %.2f" % [c.engin, c.gaz, c.leviers[1], p.portee])
	print("TACTILE OK" if c.engin == 1 and c.gaz > 0.8 and p.portee > 7.1 else "TACTILE ÉCHEC")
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
	for i in 5:
		_ordre(60 * 4, clampf(9.0 - p.portee, -1, 1), 0.0, 1.5)
		_ordre(60 * 3, 0.0, 0.0, -4.0)
		_ordre(60 * 1, -1.0, 0.0, -4.0)
		if i == 4:
			break
		p.godet = Charge.new()
	s._tourne = 0.9
	await _voir("a")
	_ordre(60 * 2, 0.0, 0.3, 4.6)
	s._plonge = 0.75
	await _voir("a")
	var v := t.centre_benne() - p.pos
	p.tourelle = atan2(-v.x, -v.y)
	p.portee = v.length()
	t.benne.ajouter(9.0, 0.6, 0.5)
	p.vide = true
	_ordre(12, 0.0, 0.0, 4.6)
	s._tourne = -0.9
	for i in 20:
		s._montrer()
	await _voir("b")
	s.conduire(2)
	t.leve = true
	t.benne.ajouter(9.0, 0.6, 0.5)
	_ordre(60 * 4, 0.0, 0.0, 0.0)
	s._tourne = 0.9
	await _voir("c")
	quit()


func _ordre(n: int, gaz: float, tour: float, levier: float) -> void:
	var h: Chantier = s.chantier
	h.gaz = gaz
	h.tour = tour
	h.levier = levier
	s.cde.leviers[h.actif] = levier
	for i in n:
		h.avancer(1.0 / 60)


func _voir(nom: String) -> void:
	s.rafraichir()
	s._cap_cam = s._cap_vise
	await _attendre(4)
	root.get_texture().get_image().save_png("/tmp/cap_%s.png" % nom)


func _touche(i: int, p: Vector2, appui: bool) -> void:
	var ev := InputEventScreenTouch.new()
	ev.index = i
	ev.pressed = appui
	ev.position = root.get_final_transform() * p
	Input.parse_input_event(ev)


func _attendre(n: int) -> void:
	for i in n:
		await process_frame
