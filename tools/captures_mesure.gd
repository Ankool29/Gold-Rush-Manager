extends "res://tools/captures_equipe.gd"
## Nouvelle partie : bassin offert, mètre, mesure du trou, zone chiffrée.


func _init() -> void:
	s = load("res://scenes/main.tscn").instantiate()
	root.add_child(s)
	await _attendre(4)
	var c: Commandes = s.cde
	var h: Chantier = s.chantier
	print("BASSIN ", "OK" if h.eau.circuit() else "ÉCHEC")
	s._finir()
	for z in range(140, 180):
		for x in range(184, 220):
			var i := z * Sol.N + x
			h.sol._prendre(i, 1.4)
			h.sol.reveiller(i)
	h.bulldozer.pos = Vector2(0, -3)
	h.bulldozer.reposer(1.0)
	h.sol.change = true
	await _attendre(100)
	await _photo("a")
	_appui(c._place_metre())
	await _attendre(4)
	print("METRE ", "OK" if c.metre and not c.trou.is_empty() else "ÉCHEC", " ", c.trou)
	await _photo("b")
	h.eco.equipe[0] = true
	s._ordonner(0)
	await _attendre(4)
	_touche(4, Vector2(200, 480) if not c._paysage() else Vector2(420, 220), true)
	var ev := InputEventScreenDrag.new()
	ev.index = 4
	ev.position = root.get_final_transform() * (Vector2(480, 760) if not c._paysage() else Vector2(760, 500))
	Input.parse_input_event(ev)
	await _attendre(4)
	print("ZONE ", "OK" if " × " in c.consigne else "ÉCHEC", " ", c.consigne)
	await _photo("c")
	c.pose = -1
	c._doigts.clear()
	h.pelle.pos = Vector2(33, 28)
	h.pelle.reposer(1.0)
	s.conduire(1)
	s._dist = 26.0
	s._tourne = -0.6
	s.rafraichir()
	s._cap_cam = s._cap_vise
	c.metre = false
	await _attendre(60)
	await _photo("d")
	quit()
