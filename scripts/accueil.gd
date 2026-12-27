extends Control
## Écran d'accueil : la vallée à pied, ou le chantier avec les engins.

const CHOIX := [["La vallée", "À pied, au bord de la rivière", "res://scenes/vallee.tscn"], ["Chantier libre", "Engins, usine et équipe", "res://scenes/main.tscn"]]

var _police := ThemeDB.fallback_font
var _parti := -1


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	Ecran.orienter(Ecran.paysage())
	get_window().size_changed.connect(_cadrer)
	_cadrer()


func _cadrer() -> void:
	Ecran.cadrer(get_window())
	queue_redraw()


func place(i: int) -> Rect2:
	if size.x > size.y:
		return Rect2(size.x / 2 - 400 + i * 415, size.y * 0.60, 385, 120)
	return Rect2(size.x / 2 - 260, size.y * 0.56 + i * 150, 520, 124)


func _input(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch and ev.pressed and _parti < 0:
		for i in CHOIX.size():
			if place(i).has_point(ev.position):
				_partir(i)


func _partir(i: int) -> void:
	_parti = i
	queue_redraw()
	for k in 3:  # montrer « Chargement » avant le travail
		await get_tree().process_frame
	get_tree().change_scene_to_file(CHOIX[i][2])


func _notification(quoi: int) -> void:
	if quoi == NOTIFICATION_WM_GO_BACK_REQUEST:
		get_tree().quit()


func _draw() -> void:
	var w := size.x
	var h := size.y
	draw_polygon([Vector2.ZERO, Vector2(w, 0), Vector2(w, h * 0.62), Vector2(0, h * 0.62)],
			[Color(0.17, 0.27, 0.42), Color(0.17, 0.27, 0.42), Color(0.96, 0.74, 0.47), Color(0.96, 0.74, 0.47)])
	draw_circle(Vector2(w * 0.68, h * 0.36), 46, Color(1.0, 0.90, 0.68))
	var plans := [[0.40, 0.13, Color(0.42, 0.44, 0.53), 3.1], [0.48, 0.10, Color(0.24, 0.31, 0.36), 5.3], [0.57, 0.05, Color(0.11, 0.17, 0.15), 9.7]]
	for p: Array in plans:
		var l := PackedVector2Array()
		for i in 61:
			var t := i / 60.0
			var y := absf(sin(t * p[3] * 1.7 + p[3])) * 0.6 + absf(sin(t * p[3] * 4.1)) * 0.3 + sin(t * p[3] * 11.0) * 0.08
			l.append(Vector2(w * t, h * (p[0] + p[1] * (1.0 - y))))
		l.append(Vector2(w, h))
		l.append(Vector2(0, h))
		draw_colored_polygon(l, p[2])
	for i in 34:  # lisière
		var x := w * (i + 0.5) / 34.0
		var t := 40.0 + 34.0 * absf(sin(i * 2.7))
		draw_colored_polygon([Vector2(x - t * 0.24, h * 0.64), Vector2(x, h * 0.64 - t * 1.5), Vector2(x + t * 0.24, h * 0.64)], Color(0.07, 0.12, 0.10))
	_texte("Gold Rush", Vector2(w / 2, h * 0.19), 76, Color(1.0, 0.86, 0.45))
	_texte("De la batée à la mine", Vector2(w / 2, h * 0.19 + 44), 26, Color(1, 1, 1, 0.9))
	for i in CHOIX.size():
		var r := place(i)
		var s := StyleBoxFlat.new()
		s.bg_color = Color(0.93, 0.62, 0.07, 0.95) if i == 0 else Color(0.10, 0.14, 0.15, 0.88)
		s.set_corner_radius_all(18)
		draw_style_box(s, r)
		var c := Color(0.08, 0.07, 0.05) if i == 0 else Color.WHITE
		var o := r.position + Vector2(62, r.size.y / 2)
		if i == 0:  # batée et paillettes
			draw_set_transform(o, 0.0, Vector2(1.0, 0.5))
			draw_circle(Vector2.ZERO, 32, c)
			draw_circle(Vector2(0, 4), 22, Color(0.45, 0.33, 0.16))
			draw_set_transform(Vector2.ZERO)
			for k: Vector2 in [Vector2(-8, 2), Vector2(4, 5), Vector2(10, -1)]:
				draw_circle(o + k, 2.6, Color(1.0, 0.88, 0.3))
		else:  # bulldozer
			var j := Color(0.93, 0.62, 0.07)
			draw_rect(Rect2(o + Vector2(-24, 0), Vector2(38, 13)), j)
			draw_rect(Rect2(o + Vector2(-20, -18), Vector2(17, 18)), j)
			draw_line(o + Vector2(26, -10), o + Vector2(26, 16), j, 6.0)
			draw_line(o + Vector2(10, 8), o + Vector2(26, 8), j, 4.0)
			draw_line(o + Vector2(-22, 18), o + Vector2(14, 18), Color(0.6, 0.6, 0.6), 6.0)
		draw_string(_police, r.position + Vector2(112, r.size.y / 2 - 4), "Chargement…" if _parti == i else CHOIX[i][0], HORIZONTAL_ALIGNMENT_LEFT, -1, 32, c)
		draw_string(_police, r.position + Vector2(112, r.size.y / 2 + 28), CHOIX[i][1], HORIZONTAL_ALIGNMENT_LEFT, -1, 19, Color(c, 0.8))


func _texte(s: String, p: Vector2, t: int, c: Color) -> void:
	var l := _police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x
	draw_string_outline(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 8, Color(0, 0, 0, 0.45))
	draw_string(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)
