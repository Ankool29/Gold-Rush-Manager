extends SceneTree
## Coût relatif de chaque élément de la vallée : temps par image quand on le retire (rendu logiciel).


func _init() -> void:
	var s: Node3D = load("res://scenes/vallee.tscn").instantiate()
	root.add_child(s)
	Engine.max_fps = 0
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	await _attendre(2)
	s.set_process(false)
	var v: Vallee = s.monde
	var c := v.cours[0]
	var i := 60 * 5
	while maxf(absf(c[i]), absf(c[i + 1])) > 300.0:
		i += 5
	var d := (Vector2(c[i + 25], c[i + 26]) - Vector2(c[i], c[i + 1])).normalized()
	var groupes := {}
	for n in s.vue.get_children():
		if n is GeometryInstance3D and n.material_override is ShaderMaterial:
			var g: String = n.material_override.shader.resource_path.get_file().get_basename()
			if not groupes.has(g):
				groupes[g] = []
			groupes[g].append(n)
	var soleil: DirectionalLight3D = s.find_children("*", "DirectionalLight3D", true, false)[0]
	for lieu: Array in [["eau", Vector2(c[i], c[i + 1]) + d.orthogonal() * (c[i + 3] + 1.0), d, -0.25], ["forêt", Vector2(-250, -60), Vector2(1, -0.5).normalized(), 0.0]]:
		s.joueur.poser(lieu[1])
		s.cam.position = Vector3(s.joueur.pos.x, s.joueur.y + 1.68, s.joueur.pos.y)
		s.cam.rotation = Vector3(lieu[3], atan2(-lieu[2].x, -lieu[2].y), 0)
		await _attendre(3)
		var tout := await _temps()
		var l := "%s : %.0f ms ;" % [lieu[0], tout]
		for g: String in groupes:
			for n: Node3D in groupes[g]:
				n.visible = false
			l += " %s %.0f" % [g, tout - await _temps()]
			for n: Node3D in groupes[g]:
				n.visible = true
		soleil.shadow_enabled = false
		l += " ombres %.0f" % (tout - await _temps())
		soleil.shadow_enabled = true
		print(l, " | %d k triangles, %d dessins" % [RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1000, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME)])
	quit()


func _attendre(n: int) -> void:
	for i in n:
		await process_frame


func _temps() -> float:
	await _attendre(2)
	var t := Time.get_ticks_usec()
	await _attendre(6)
	return (Time.get_ticks_usec() - t) / 6000.0
