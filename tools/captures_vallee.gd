extends SceneTree
## Vues de la vallée, puis marche au doigt. LIEUX : 0 cabane, 1 virage, 2 forêt, 3 hauteurs, 4 ruisseau, 5 gué.


func _init() -> void:
	var suf := OS.get_environment("SUFFIXE")
	var s: Node3D = load("res://scenes/vallee.tscn").instantiate()
	var t0 := Time.get_ticks_msec()
	root.add_child(s)
	current_scene = s
	await _attendre(2)
	print("chargement %d ms" % (Time.get_ticks_msec() - t0))
	var v: Vallee = s.monde
	var c := v.cours[0]
	var pts := []
	for i in range(0, c.size(), 5):
		if absf(c[i + 1]) < 400:
			pts.append([Vector2(c[i], c[i + 1]), c[i + 4]])
	var vir: Array = pts.reduce(func(a: Array, b: Array) -> Array: return a if absf(a[1]) > absf(b[1]) else b)
	var r := v.cours[1]
	var k := r.size() / 5 * 3 / 4 * 5
	var lieux := [[v.cabane + Vector2(13, 11), v.cabane, 0.02], [vir[0] + Vector2(signf(vir[1]) * 15, -20), vir[0] + Vector2(signf(vir[1]) * 3, 25), -0.12],
			[Vector2(-250, -60), Vector2(-200, -90), 0.08], [Vector2(345, -250), Vector2(0, 40), -0.14], [Vector2(r[k], r[k + 1]) + Vector2(3, 6), Vector2(r[k - 60], r[k - 59]), -0.10],
			[pts[60][0] + Vector2(8, 0), pts[72][0], -0.06]]
	for i in lieux.size():
		s.joueur.poser(lieux[i][0])
		var d: Vector2 = lieux[i][1] - s.joueur.pos
		s.cap = atan2(-d.x, -d.y)
		s.haut = lieux[i][2]
		s.cde._aide = 1.0 if i == 0 else 0.0
		await _attendre(4)
		root.get_texture().get_image().save_png("/tmp/va%d%s.png" % [i, suf])
		if i == 2 or i == 3:
			print("vue %d : %d dessins, %d k triangles" % [i, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1000])
	# Batée : remplir, laver au pouce, piquet
	var i0 := 0
	for i in range(0, c.size(), 5):
		if absf(c[i + 1]) < 300 and absf(c[i + 4]) > absf(c[i0 + 4]) or i0 == 0 and absf(c[i + 1]) < 300:
			i0 = i
	var bas := i0 + 25
	var dd := (Vector2(c[bas + 5], c[bas + 6]) - Vector2(c[bas - 5], c[bas - 4])).normalized()
	var ded := Vector2(dd.y, -dd.x) * signf(c[i0 + 4])
	s.joueur.poser(Vector2(c[bas], c[bas + 1]) + ded * (c[bas + 3] + 1.0))
	s.cap = atan2(ded.x, ded.y)
	s.haut = -0.25
	await _attendre(3)
	var e: CommandesMarche = s.cde
	_toucher(0, e.place_action(1), true)
	_toucher(0, e.place_action(1), false)
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vb0%s.png" % suf)
	_toucher(0, e.place_action(0), true)
	_toucher(0, e.place_action(0), false)
	await _attendre(4)
	print("LAVAGE ", "OK" if s.batee.phase == Batee.LAVAGE else "ÉCHEC")
	_toucher(0, Vector2(400, 400), true)
	for u in 16:
		var w := u * 0.4
		_glisser(0, Vector2(300, 400) + Vector2.from_angle(w) * 100, Vector2.from_angle(w + PI / 2) * 40)
		await process_frame
	print("TOUR ", "OK" if s.batee.avance > 0.0 and absf(s.plat.tour) > 4.0 else "ÉCHEC", " ", s.plat.tour)
	for u: Array in [[0.3, "vb1"], [0.85, "vb2"]]:
		s.batee.avance = u[0]
		s.batee.allure = 6.0
		await _attendre(1)
		s.batee.avance = u[0]
		await _attendre(1)
		root.get_texture().get_image().save_png("/tmp/%s%s.png" % [u[1], suf])
	s.batee.avance = 0.999
	s.batee.allure = 6.0
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vb3%s.png" % suf)
	_toucher(0, e._bouton(0).get_center(), true)
	_toucher(0, e._bouton(0).get_center(), false)
	await _attendre(2)
	print("PIQUET ", "OK" if s.batee.piquets.size() == 1 and s.batee.phase == Batee.VIDE else "ÉCHEC")
	s.joueur.poser(s.joueur.pos + ded * 4.0)
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vb4%s.png" % suf)
	# Pelle et rampe
	var pro: Prospecteur = s.pro
	var debut := v.cabane + Vector2(2.6, -7.5)
	for etape in 7:
		s.batee.phase = Batee.VIDE
		s.haut = -0.75
		match etape:
			0:  # devant la cabane, la rampe
				s.joueur.poser(debut)
				s.cap = PI + 0.3
				s.haut = -0.3
			1:  # une pelletée au doigt
				s.joueur.poser(Vector2(c[bas], c[bas + 1]) + ded * (c[bas + 3] + 7.0))
				s.cap = atan2(ded.x, ded.y)
				await _attendre(2)
				_toucher(0, e.place_action(0), true)
				await _attendre(2)
				_toucher(0, e.place_action(0), false)
				print("PELLETÉE ", "OK" if pro.seau >= 1 else "ÉCHEC", " ", pro.actions())
				pro.attente = 0.55
				s.set_process(true)
			2:  # un vrai trou
				for q in 34:
					pro.fouille.pelleter(pro.cible, 0.02)
				pro.attente = 0.0
			3:  # vu de plus loin, avec d'autres trous
				for q in 12:
					pro.fouille.pelleter(pro.cible + Vector2(3.0, 1.0), 0.02)
					pro.fouille.pelleter(s.joueur.pos - ded * 5.2 + Vector2(-ded.y, ded.x) * 1.5, 0.02)
				s.joueur.poser(s.joueur.pos + ded * 1.5)
				s.haut = -0.5
				await _attendre(1)
			4:  # porter la rampe
				pro.rampe.portee = true
				var b := Vector2(INF, INF)
				for i in 6400:
					var q: Vector2 = s.joueur.pos + Vector2(i % 80 - 40, i / 80 - 40) * 0.5
					if pro.rampe.juger(q) == Rampe.BON and q.distance_to(s.joueur.pos) < b.distance_to(s.joueur.pos):
						b = q
				var vers: Vector2 = (b - s.joueur.pos).normalized()
				s.joueur.poser(b - vers * 1.7)
				s.cap = atan2(-vers.x, -vers.y)
				s.haut = -0.78
			5:  # posée, en marche
				pro.agir("rampe")
				pro.rampe.verser(4, 0.2)
				pro.rampe.charge = 20
				s.haut = -0.7
			6:  # ancien lit
				var o := Vector2.ZERO
				for i in range(0, 60000):
					var q := Vector2(i % 240 - 120, i / 240 * 2 - 250)
					if v.graviers(q) > 0.8 and s.batee.filons.ancien_lit(q):
						o = q
						break
				s.joueur.poser(o - Vector2(0, 6))
				s.cap = PI
				s.haut = -0.15
		await _attendre(3)
		root.get_texture().get_image().save_png("/tmp/vc%d%s.png" % [etape, suf])
	print("dessins avec trous : %d" % RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME))
	# Comptoir : vendre puis acheter au doigt
	pro.rampe.portee = false
	s.joueur.poser(pro.comptoir.porte + Vector2(2.8, 0.6))
	s.cap = PI / 2
	s.haut = 0.0
	s.batee.or_total = 9.5
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vd0%s.png" % suf)
	_toucher(0, e.place_action(0), true)
	_toucher(0, e.place_action(0), false)
	await _attendre(3)
	for i: int in [-1, 0]:
		_toucher(0, e.place_achat(i).get_center(), true)
		_toucher(0, e.place_achat(i).get_center(), false)
		await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vd1%s.png" % suf)
	print("COMPTOIR ", "OK" if pro.comptoir.achats == ["Second seau"] and s.batee.or_total == 0.0 else "ÉCHEC", " ", pro.comptoir.argent)
	_toucher(0, e.place_achat(-2).get_center(), true)
	_toucher(0, e.place_achat(-2).get_center(), false)
	await _attendre(2)
	pro.seau = 0
	# Marche au doigt
	s.joueur.poser(v.cabane + Vector2(8, 0))
	s.cap = -PI / 2
	var a: Vector2 = s.joueur.pos
	_toucher(0, Vector2(150, 500), true)
	_glisser(0, Vector2(150, 400), Vector2(0, -100))
	await _attendre(12)
	var b: Vector2 = s.joueur.pos
	_toucher(1, Vector2(600, 500), true)
	_glisser(1, Vector2(500, 500), Vector2(-100, 0))
	await _attendre(3)
	var tourne: float = s.cap
	_toucher(0, Vector2(150, 400), false)
	_toucher(1, Vector2(500, 500), false)
	await _attendre(12)
	print("MARCHE ", "OK" if b.x > a.x + 0.3 and absf(b.y - a.y) < 0.5 and tourne > -PI / 2 + 0.2 and s.joueur.vit == Vector2.ZERO else "ÉCHEC", " ", a, " -> ", b, " cap ", tourne)
	s._accueil()
	await _attendre(4)
	print("RETOUR ACCUEIL ", "OK" if current_scene and current_scene.name == "Accueil" else "ÉCHEC")
	if current_scene:
		await _attendre(3)
		root.get_texture().get_image().save_png("/tmp/va6%s.png" % suf)
		var p: Rect2 = current_scene.place(1)
		_toucher(0, p.get_center(), true)
		_toucher(0, p.get_center(), false)
		await _attendre(12)
		print("CHANTIER LIBRE ", "OK" if current_scene and current_scene.name == "Main" else "ÉCHEC")
		await _attendre(3)
		root.get_texture().get_image().save_png("/tmp/va7%s.png" % suf)
	quit()


func _attendre(n: int) -> void:
	for i in n:
		await process_frame


func _toucher(i: int, p: Vector2, oui: bool) -> void:
	var ev := InputEventScreenTouch.new()
	ev.index = i
	ev.position = root.get_final_transform() * p
	ev.pressed = oui
	Input.parse_input_event(ev)


func _glisser(i: int, p: Vector2, d: Vector2) -> void:
	var ev := InputEventScreenDrag.new()
	ev.index = i
	ev.position = root.get_final_transform() * p
	ev.relative = root.get_final_transform().basis_xform(d)
	Input.parse_input_event(ev)
