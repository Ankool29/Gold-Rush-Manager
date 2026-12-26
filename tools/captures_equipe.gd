extends "res://tools/captures.gd"
## Embauche et ordres au doigt, puis équipe au travail en accéléré.


func _init() -> void:
	s = load("res://scenes/main.tscn").instantiate()
	root.add_child(s)
	await _attendre(3)
	var c: Commandes = s.cde
	var h: Chantier = s.chantier
	h.eco.argent = 60000.0
	c.panneau = true
	c.onglet = 2
	await _attendre(3)
	for i in 3:
		for t: Array in c._touches():
			if t[1] == "Embaucher":
				_appui(t[0].get_center())
				break
		await _attendre(4)
	print("EMBAUCHE ", "OK" if h.eco.equipe == [true, true, true] else "ÉCHEC")
	await _photo("a")
	await _ordre_de(0)
	_glisser(Vector2(150, 480) if not c._paysage() else Vector2(420, 220), Vector2(480, 800) if not c._paysage() else Vector2(800, 540))
	await _attendre(4)
	await _photo("b")
	_appui(Vector2(60, 640) if not c._paysage() else Vector2(200, 380))
	await _attendre(4)
	var z: Dictionary = h.conducteurs[0].ordre
	print("ORDRE BULLDOZER ", "OK" if z.has("sens") and z.sens == Vector2(-1, 0) and c.pose == -1 else "ÉCHEC", " ", z)
	await _ordre_de(1)
	_glisser(Vector2(200, 480) if not c._paysage() else Vector2(420, 220), Vector2(500, 800) if not c._paysage() else Vector2(800, 540))
	await _attendre(4)
	print("ORDRE PELLE ", "OK" if h.conducteurs[1].ordre.has("zone") else "ÉCHEC")
	await _ordre_de(2)
	_appui(Vector2(380, 600) if not c._paysage() else Vector2(640, 380))
	await _attendre(4)
	print("ORDRE TOMBEREAU ", "OK" if h.conducteurs[2].ordre.has("point") else "ÉCHEC")
	for i in 2:
		_appui(c._place_vitesse())
	await _attendre(240)
	print("vitesse ×%d, réelle ×%.1f, semaine à %.0f s" % [c.vitesse, s._lent, h.eco.temps])
	s._dist = 40.0
	await _photo("c")
	# Prendre puis rendre le volant
	_touche(3, c._centre() + Vector2(0, -80), true)
	await _attendre(8)
	var pris := h.au_volant and c.vitesse == 1
	_touche(3, c._centre(), false)
	await _attendre(4)
	await _photo("d")
	_appui(c._place_volant())
	await _attendre(4)
	print("VOLANT ", "OK" if pris and not h.au_volant else "ÉCHEC")
	quit()


func _ordre_de(i: int) -> void:
	s.cde.panneau = true
	await _attendre(3)
	var n := 0
	for t: Array in s.cde._touches():
		if t[1] == "Ordre":
			if n == i:
				_appui(t[0].get_center())
			n += 1
	await _attendre(5)


func _appui(p: Vector2) -> void:
	_touche(4, p, true)
	_touche(4, p, false)


func _glisser(a: Vector2, b: Vector2) -> void:
	_touche(4, a, true)
	var ev := InputEventScreenDrag.new()
	ev.index = 4
	ev.position = root.get_final_transform() * b
	Input.parse_input_event(ev)
	_touche(4, b, false)


func _photo(nom: String) -> void:
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/eq_%s%s.png" % [nom, OS.get_environment("SUFFIXE")])
