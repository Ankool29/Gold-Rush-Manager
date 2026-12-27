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
		s._ici = Vector3(s.joueur.pos.x, s.joueur.y, s.joueur.pos.y)
		s._avant = s._ici
		s.cde._aide = 1.0 if i == 0 else 0.0
		await _attendre(4)
		root.get_texture().get_image().save_png("/tmp/va%d%s.png" % [i, suf])
		if i == 2 or i == 3:
			print("vue %d : %d dessins, %d k triangles" % [i, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1000])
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
