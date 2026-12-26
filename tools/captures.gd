extends SceneTree
## Captures (xvfb, rendu Mobile) : doigt simulé, chantier vu de derrière, coupe des strates, vue large.


func _init() -> void:
	var s: Node = load("res://scenes/main.tscn").instantiate()
	root.add_child(s)
	await _attendre(3)
	var c: Commandes = s.cde
	_touche(0, c._centre() + Vector2(0, -80), true)
	_touche(1, c._rail().get_center() + Vector2(0, 95), true)
	await _attendre(8)
	print("gaz %.2f lame %.2f pos %s" % [c.gaz, c.lame, s.engin.pos])
	print("TACTILE OK" if c.gaz > 0.8 and c.lame < 0.0 and s.engin.pos.y < 13.9 else "TACTILE ÉCHEC")
	_touche(0, c._centre(), false)
	_touche(1, c._centre(), false)
	s.set_physics_process(false)
	s._finir()
	var e: Bulldozer = s.engin
	for passe in 25:
		e.pos = Vector2([-3.4, 0.0, 3.4][passe % 3], 10)
		e.cap = 0.0
		for i in 30:
			e.avancer(1.0 / 60, 0.0, 0.0, 0.6)
		for i in 60 * 30:
			e.avancer(1.0 / 60, 1.0, 0.0, 0.1 if e.pos.y < -4.0 else (-0.35 if s.sol.charge < 11.0 else -0.02))
			if e.pos.y < (-13.0 - passe * 0.45 if passe < 24 else 1.0):
				break
	for passe in 5:
		e.replacer()
		e.pos = Vector2(-15, 20)
		e.cap = 0.35
		for i in 60 * 10:
			e.avancer(1.0 / 60, 1.0, 0.3 if i > 420 else 0.0, -0.4)
	s._cap_cam = e.cap
	c.lame = e.lame
	c.charge = s.sol.charge
	c.part = s.sol.charge_gravier
	c.couche = s.NOMS[s.sol.touche]
	s.rafraichir()
	_touche(2, c._place_batee(), true)
	await _attendre(4)
	_prendre("a")
	s._tourne = 0.0
	s._plonge = 1.1
	await _attendre(4)
	_prendre("b")
	s._tourne = 1.9
	s._plonge = 0.4
	s._dist = 14.0
	for i in 80:
		e.avancer(1.0 / 60, 0.0, 0.0, 1.2)
	c.lame = 1.2
	s.rafraichir()
	s._tourne = 0.8
	s._plonge = 0.75
	s._dist = 42.0
	await _attendre(4)
	_prendre("c")
	quit()


func _touche(i: int, p: Vector2, appui: bool) -> void:
	var ev := InputEventScreenTouch.new()
	ev.index = i
	ev.pressed = appui
	ev.position = root.get_final_transform() * p
	Input.parse_input_event(ev)


func _attendre(n: int) -> void:
	for i in n:
		await process_frame


func _prendre(nom: String) -> void:
	root.get_texture().get_image().save_png("/tmp/cap_%s.png" % nom)
