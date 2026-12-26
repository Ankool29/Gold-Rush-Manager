class_name Commandes
extends Control
## Manche (conduite), levier de lame, batée, bouton « remettre le terrain », caméra au doigt.

signal refaire
signal batee
signal camera(glisse: Vector2)
signal zoom(rapport: float)

const R := 88.0

var gaz := 0.0
var tour := 0.0
var lame := 0.5
var lame_haut := 1.2
var lame_bas := -0.4
var charge := 0.0
var charge_max := 17.0
var part := 0.0       ## part de graviers dans la charge
var couche := ""
var message := ""
var message_or := 0.0 ## teneur du dernier essai (g/m³)
var _reste := 0.0
var _doigts := {}   ## index -> "manche" | "lame" | "camera"
var _places := {}
var _manche := Vector2.ZERO
var _confirme := 0.0
var _police := ThemeDB.fallback_font


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE


func _process(dt: float) -> void:
	_confirme = maxf(0.0, _confirme - dt)
	_reste = maxf(0.0, _reste - dt)
	queue_redraw()


func afficher_batee(texte: String, teneur: float) -> void:
	message = texte
	message_or = teneur
	_reste = 5.0


func _place_batee() -> Vector2:
	return Vector2(size.x - 80, size.y - 470)


func _centre() -> Vector2:
	return Vector2(140, size.y - 230)


func _rail() -> Rect2:
	return Rect2(size.x - 92, size.y - 390, 24, 260)


func _bouton() -> Vector2:
	return Vector2(size.x - 50, 100)


func _input(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch:
		if not ev.pressed:
			if _doigts.get(ev.index) == "manche":
				_bouger_manche(_centre())
			_doigts.erase(ev.index)
			_places.erase(ev.index)
			return
		var p: Vector2 = ev.position
		if p.distance_to(_bouton()) < 44.0:
			if _confirme > 0.0:
				_confirme = 0.0
				refaire.emit()
			else:
				_confirme = 3.0
			return
		if p.distance_to(_place_batee()) < 42.0:
			batee.emit()
			return
		_places[ev.index] = p
		if p.distance_to(_centre()) < R * 1.6:
			_doigts[ev.index] = "manche"
			_bouger_manche(p)
		elif _rail().grow_individual(60, 40, 70, 40).has_point(p):
			_doigts[ev.index] = "lame"
			_bouger_lame(p)
		else:
			_doigts[ev.index] = "camera"
	elif ev is InputEventScreenDrag and _doigts.has(ev.index):
		match _doigts[ev.index]:
			"manche":
				_bouger_manche(ev.position)
			"lame":
				_bouger_lame(ev.position)
			"camera":
				var autres := _doigts.keys().filter(
						func(i: int) -> bool: return i != ev.index and _doigts[i] == "camera")
				if autres.is_empty():
					camera.emit(ev.position - _places[ev.index])
				else:
					var o: Vector2 = _places[autres[0]]
					zoom.emit(maxf(o.distance_to(_places[ev.index]), 1.0) / maxf(o.distance_to(ev.position), 1.0))
		_places[ev.index] = ev.position


func _bouger_manche(p: Vector2) -> void:
	_manche = ((p - _centre()) / R).limit_length(1.0)
	gaz = _zone_morte(-_manche.y)
	tour = _zone_morte(_manche.x)


func _zone_morte(a: float) -> float:
	return signf(a) * clampf((absf(a) - 0.18) / 0.75, 0.0, 1.0)


func _bouger_lame(p: Vector2) -> void:
	var r := _rail()
	lame = lerpf(lame_haut, lame_bas, clampf((p.y - r.position.y) / r.size.y, 0.0, 1.0))
	if absf(lame) < 0.05:
		lame = 0.0  # cran au niveau du sol


func _draw() -> void:
	var blanc := Color(1, 1, 1, 0.85)
	var fond := Color(0, 0, 0, 0.32)
	# Manche
	var c := _centre()
	draw_circle(c, R, fond)
	draw_arc(c, R, 0, TAU, 48, Color(1, 1, 1, 0.35), 2.0, true)
	for a in 4:
		var d := Vector2.UP.rotated(a * PI / 2)
		var n := Vector2(-d.y, d.x)
		draw_colored_polygon([c + d * 78, c + d * 64 + n * 9, c + d * 64 - n * 9], Color(1, 1, 1, 0.55))
	draw_circle(c + _manche * R * 0.6, 34, Color(1, 1, 1, 0.75))
	_texte("Conduire", c + Vector2(0, R + 30))
	# Levier de lame
	var r := _rail()
	draw_rect(r, fond)
	var sol_y := remap(0.0, lame_haut, lame_bas, r.position.y, r.end.y)
	draw_rect(Rect2(r.position.x, sol_y, r.size.x, r.end.y - sol_y), Color(0.55, 0.33, 0.16, 0.8))
	draw_line(Vector2(r.position.x - 12, sol_y), Vector2(r.end.x + 12, sol_y), blanc, 2.0)
	_texte("sol", Vector2(r.end.x + 32, sol_y + 6), 18)
	var y := remap(lame, lame_haut, lame_bas, r.position.y, r.end.y)
	var o := Vector2(r.get_center().x, y)
	draw_circle(o, 30, Color(0.93, 0.62, 0.07))
	draw_arc(o + Vector2(12, -2), 17, PI * 0.72, PI * 1.28, 10, Color.BLACK, 5.0, true)
	draw_line(o + Vector2(0, -2), o + Vector2(15, -2), Color.BLACK, 4.0)
	_texte("Lame", Vector2(o.x, r.end.y + 56))
	# Lame : couche raclée, volume poussé et mélange (brun : stérile, doré : graviers)
	var m := Vector2(size.x / 2 + 12, size.y - 190)
	if couche != "":
		_texte(couche, m)
	_texte("%.0f m³" % charge, m + Vector2(0, 30), 20)
	var l := 150.0 * clampf(charge / charge_max, 0.0, 1.0)
	draw_rect(Rect2(m.x - 75, m.y + 42, 150, 10), fond)
	draw_rect(Rect2(m.x - 75, m.y + 42, l, 10), Color(0.42, 0.26, 0.15))
	draw_rect(Rect2(m.x - 75, m.y + 42, l * part, 10), Color(0.93, 0.74, 0.35))
	# Batée
	var ba := _place_batee()
	draw_circle(ba, 27, fond)
	draw_set_transform(ba, 0.0, Vector2(1.0, 0.5))
	draw_circle(Vector2.ZERO, 19, Color(0.62, 0.64, 0.66))
	draw_circle(Vector2(0, 2), 14, Color(0.25, 0.22, 0.2))
	draw_set_transform(Vector2.ZERO)
	for q: Vector2 in [Vector2(-5, 1), Vector2(2, 4), Vector2(6, -1)]:
		draw_circle(ba + q, 2.4, Color(1.0, 0.82, 0.2))
	_texte("Batée", ba + Vector2(0, 46), 18)
	if _reste > 0.0:
		var c0 := Vector2(size.x / 2, 190)
		draw_rect(Rect2(c0.x - 200, c0.y - 34, 400, 84), Color(0, 0, 0, 0.45))
		_texte(message, c0)
		_texte("%s g/m³" % ("%.2f" % message_or).replace(".", ","), c0 + Vector2(0, 34), 24,
				Color(0.8, 0.8, 0.8).lerp(Color(1.0, 0.82, 0.2), clampf(message_or, 0.0, 1.0)))
	# Remettre le terrain
	var b := _bouton()
	draw_circle(b, 27, Color(0.75, 0.2, 0.15, 0.8) if _confirme > 0.0 else fond)
	draw_arc(b, 13, -PI * 0.35, PI * 1.35, 24, blanc, 3.0, true)
	var t := b + Vector2.from_angle(-PI * 0.35) * 13
	draw_colored_polygon([t + Vector2(-9, -4), t + Vector2(4, -8), t + Vector2(3, 6)], blanc)
	if _confirme > 0.0:
		_texte("Encore : terrain à neuf", b + Vector2(-140, 7))
	_texte("%d ips" % Engine.get_frames_per_second(), Vector2(56, 107), 20)


func _texte(s: String, p: Vector2, t := 22, c := Color.WHITE) -> void:
	var l := _police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x
	draw_string_outline(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 6, Color(0, 0, 0, 0.6))
	draw_string(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)
