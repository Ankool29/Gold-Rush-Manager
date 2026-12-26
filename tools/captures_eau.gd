extends "res://tools/captures_equipe.gd"
## Fosse noyée, pompes posées au doigt, usine en circuit fermé.


func _init() -> void:
	s = load("res://scenes/main.tscn").instantiate()
	root.add_child(s)
	await _attendre(3)
	var c: Commandes = s.cde
	var h: Chantier = s.chantier
	s._finir()
	s.set_physics_process(false)
	var o := h.sol
	_trou(o, Rect2(-7, -18, 13, 13), func(i: int) -> float: return o.z_roche[i] + 0.2)
	_trou(o, Rect2(9, 12, 11, 11), func(_i: int) -> float: return -1.7)
	h.eau.reprendre()
	for n in 60 * 60 * 14:
		h.eau.avancer(1.0 / 60)
	h.pelle.pos = Vector2(-10, -3)
	h.pelle.reposer(1.0)
	h.tombereau.pos = Vector2(2, 10)
	h.tombereau.reposer(1.0)
	s.set_physics_process(true)
	s.rafraichir()
	c.panneau = true
	c.onglet = 3
	await _attendre(3)
	await _bouton("Louer")
	await _bouton("Poser", 1)
	_appui(s.cam.unproject_position(Vector3(0, -2.5, -11)))
	await _attendre(3)
	_appui(s.cam.unproject_position(Vector3(-16, 0, -8)))
	await _attendre(3)
	print("POMPE DE FOSSE ", "OK" if h.eau.louee and h.eau.aspire[1].distance_to(Vector2(0, -11)) < 2.0 and c.pose == -1 else "ÉCHEC", " ", h.eau.aspire, h.eau.rejette)
	c.panneau = true
	await _bouton("Poser")
	_appui(s.cam.unproject_position(Vector3(12, -1.5, 20)))
	await _attendre(3)
	await _photo("a")
	_appui(s.cam.unproject_position(Vector3(17, -1.5, 14)))
	await _attendre(3)
	print("CIRCUIT ", "OK" if h.eau.circuit() else "ÉCHEC", " ", h.eau.aspire, h.eau.rejette)
	s._finir()
	s.set_physics_process(false)
	for n in 60 * 60 * 6:
		if h.usine.tremie.vol < 5.0:
			h.usine.tremie.ajouter(20.0, 1.0, 1.0)
		h.avancer(1.0 / 60)
	print("fond %.2f trouble %.3f reel %.1f secours %.2f pompe %.1f" % [h.eau.profondeur(h.eau.aspire[0]), h.eau.trouble, h.usine.reel, h.eau.secours, h.eau.debits[1]])
	h.bulldozer.pos = Vector2(4, 4)
	h.bulldozer.cap = 0.3
	h.bulldozer.reposer(1.0)
	s._dist = 27.0
	s._plonge = 0.75
	s.rafraichir()
	s._cap_cam = s._cap_vise
	c.panneau = false
	await _photo("b")
	s._tourne = -1.2
	s._dist = 24.0
	s.rafraichir()
	await _photo("c")
	c.panneau = true
	c.onglet = 3
	h.bulldozer.pos = Vector2(5, 17)
	h.bulldozer.reposer(1.0)
	s._tourne = -1.0
	s.rafraichir()
	await _photo("d")
	quit()


func _trou(sol: Sol, r: Rect2, fond: Callable) -> void:
	for z in range(roundi((r.position.y + 50) * 4), roundi((r.end.y + 50) * 4)):
		for x in range(roundi((r.position.x + 50) * 4), roundi((r.end.x + 50) * 4)):
			var i := z * Sol.N + x
			sol._prendre(i, maxf(sol.h[i] - fond.call(i), 0.0))
			sol.reveiller(i)
	for n in 300:
		sol.ebouler()


func _bouton(nom: String, rang := 0) -> void:
	await _attendre(2)
	var n := 0
	for t: Array in s.cde._touches():
		if t[1] == nom:
			if n == rang or (rang > 0 and t == s.cde._touches()[-1]):
				_appui(t[0].get_center())
				break
			n += 1
	await _attendre(4)
