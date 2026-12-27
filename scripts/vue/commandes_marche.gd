class_name CommandesMarche
extends Control
## Commandes à pied : pouce gauche pour marcher (le manche naît sous le doigt), pouce droit pour regarder.

signal tourner
signal accueil

const R := 88.0
const FOND := Color(0, 0, 0, 0.32)
const BLANC := Color(1, 1, 1, 0.85)

var manche := Vector2.ZERO           ## -1 à 1, y vers le bas de l'écran
var regard := Vector2.ZERO           ## glissement du pouce droit depuis la dernière lecture (px)
var ips := 0.0
var gpu := 0.0
var _cpu := 0.0                      ## durées mesurées par image (ms), pour les réglages
var _doigt := -1
var _oeil := -1
var _centre := Vector2.ZERO
var _aide := 1.0                     ## l'aide s'efface après les premiers pas
var _police := ThemeDB.fallback_font


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE


func paysage() -> bool:
	return size.x > size.y


func _haut() -> float:
	return 56.0 if paysage() else 100.0


func _repos() -> Vector2:
	return Vector2(150, size.y - (185 if paysage() else 230))


func _place_accueil() -> Vector2:
	return Vector2(50, _haut())


func _place_tourner() -> Vector2:
	return Vector2(size.x - 56, _haut())


func _process(dt: float) -> void:
	if ips == 0.0:
		ips = 60.0
	ips = lerpf(ips, Engine.get_frames_per_second(), 0.1)
	var vp := get_viewport().get_viewport_rid()
	_cpu = lerpf(_cpu, RenderingServer.viewport_get_measured_render_time_cpu(vp) + RenderingServer.get_frame_setup_time_cpu(), 0.1)
	gpu = lerpf(gpu, RenderingServer.viewport_get_measured_render_time_gpu(vp), 0.1)
	if _aide > 0.0 and manche != Vector2.ZERO:
		_aide = maxf(_aide - dt * 0.25, 0.0)
	queue_redraw()


func _input(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch and ev.pressed:
		if ev.position.distance_to(_place_accueil()) < 44.0:
			accueil.emit()
		elif ev.position.distance_to(_place_tourner()) < 44.0:
			tourner.emit()
		elif ev.position.x < size.x * 0.5 and _doigt < 0:
			_doigt = ev.index
			_centre = ev.position
		elif _oeil < 0:
			_oeil = ev.index
	elif ev is InputEventScreenTouch:
		if ev.index == _doigt:
			_doigt = -1
			manche = Vector2.ZERO
		elif ev.index == _oeil:
			_oeil = -1
	elif ev is InputEventScreenDrag:
		if ev.index == _doigt:
			var d: Vector2 = ev.position - _centre
			if d.length() > R:  # le manche suit un pouce qui déborde
				_centre = ev.position - d.normalized() * R
			manche = d.limit_length(R) / R
		elif ev.index == _oeil:
			regard += ev.relative


func lacher() -> void:
	_doigt = -1
	_oeil = -1
	manche = Vector2.ZERO


func _draw() -> void:
	var c := _centre if _doigt >= 0 else _repos()
	draw_circle(c, R, Color(0, 0, 0, 0.18 if _doigt < 0 else 0.26))
	draw_arc(c, R, 0, TAU, 48, Color(1, 1, 1, 0.28), 2.0)
	draw_circle(c + manche * R, 34, Color(1, 1, 1, 0.55 if _doigt < 0 else 0.8))
	if _aide > 0.0:
		var k := Color(1, 1, 1, _aide)
		_texte("Marcher", c + Vector2(0, R + 34), 22, k)
		_texte("À fond : courir", c + Vector2(0, R + 60), 17, k)
		var o := Vector2(size.x - 160, c.y)
		draw_arc(o, 26, 0, TAU, 32, k * Color(1, 1, 1, 0.8), 3.0)
		draw_circle(o, 9, k)
		for s: float in [-1.0, 1.0]:
			draw_colored_polygon([o + Vector2(s * 54, 0), o + Vector2(s * 40, -9), o + Vector2(s * 40, 9)], k)
		_texte("Glisser : regarder", o + Vector2(0, R + 34), 22, k)
	# Accueil
	c = _place_accueil()
	draw_circle(c, 27, FOND)
	draw_colored_polygon([c + Vector2(-14, 0), c + Vector2(0, -13), c + Vector2(14, 0)], BLANC)
	draw_rect(Rect2(c + Vector2(-9, 0), Vector2(18, 11)), BLANC)
	_texte("Accueil", c + Vector2(0, 48), 18)
	# Portrait ou paysage
	c = _place_tourner()
	draw_circle(c, 27, FOND)
	draw_rect(Rect2(c - (Vector2(7, 11) if paysage() else Vector2(11, 7)), Vector2(14, 22) if paysage() else Vector2(22, 14)), BLANC, false, 3.0)
	_texte("Portrait" if paysage() else "Paysage", c + Vector2(-6, 48), 18)
	_texte("%d ips" % roundi(ips), Vector2(size.x / 2, _haut() + 6), 18, Color(1, 1, 1, 0.8))
	_texte("calcul %.0f ms   dessin %.0f ms   finesse %.0f %%" % [_cpu, gpu, get_viewport().scaling_3d_scale * 100.0], Vector2(size.x / 2, _haut() + 28), 15, Color(1, 1, 1, 0.65))


func _texte(s: String, p: Vector2, t := 22, c := Color.WHITE) -> void:
	var l := _police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x
	draw_string_outline(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 6, Color(0, 0, 0, 0.6 * c.a))
	draw_string(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)
