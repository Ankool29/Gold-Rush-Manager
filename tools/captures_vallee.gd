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
	_toucher(0, e._place_agir(), true)
	_toucher(0, e._place_agir(), false)
	await _attendre(3)
	root.get_texture().get_image().save_png("/tmp/vb0%s.png" % suf)
	_toucher(0, e._place_agir(), true)
	_toucher(0, e._place_agir(), false)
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
