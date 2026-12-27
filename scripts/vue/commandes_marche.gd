class_name CommandesMarche
extends Control
## Commandes à pied : pouce gauche pour marcher (le manche naît sous le doigt), pouce droit pour regarder.

signal tourner
signal accueil
signal agir(nom: String)             ## un des boutons de Prospecteur.actions()
signal arreter                       ## reposer la batée pleine
signal planter
signal continuer

const R := 88.0
const FOND := Color(0, 0, 0, 0.32)
const BLANC := Color(1, 1, 1, 0.85)

var manche := Vector2.ZERO           ## -1 à 1, y vers le bas de l'écran
var regard := Vector2.ZERO           ## glissement du pouce droit depuis la dernière lecture (px)
var tour := 0.0                      ## angle parcouru par le pouce en lavant (rad), depuis la dernière lecture
var batee: Batee
var pro: Prospecteur
var joueur: Marcheur
var cam: Camera3D
var ips := 0.0
var gpu := 0.0                       ## durée de dessin (ms)
var tenu := ""                       ## bouton gardé appuyé
var _tenu := -1
var _actions := []
var _doigt := -1
var _oeil := -1
var _centre := Vector2.ZERO
var _sens := Vector2.ZERO            ## dernière direction du pouce en lavant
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


## Boutons d'action empilés au-dessus du pouce droit, le plus utile en bas.
func place_action(i: int) -> Vector2:
	return Vector2(size.x - 84, _repos().y - (60 if paysage() else 150) - i * 122)


func _touche(p: Vector2) -> int:
	for i in _actions.size():
		if p.distance_to(place_action(i) + Vector2(0, 10)) < 58.0:
			return i
	return -1


func _carte() -> Rect2:
	var t := Vector2(480, 236)
	return Rect2(Vector2(size.x - t.x - 40, (size.y - t.y) / 2) if paysage() else Vector2(size.x / 2 - 240, size.y - t.y - 150), t)


func _bouton(i: int) -> Rect2:
	var c := _carte()
	return Rect2(c.position + Vector2(20 + i * 226, c.size.y - 74), Vector2(214, 56))


func _process(dt: float) -> void:
	if ips == 0.0:
		ips = 60.0
	ips = lerpf(ips, Engine.get_frames_per_second(), 0.1)
	var vp := get_viewport().get_viewport_rid()
	gpu = lerpf(gpu, RenderingServer.viewport_get_measured_render_time_gpu(vp), 0.1)
	_actions = pro.actions() if batee.phase < Batee.LAVAGE else []
	if _aide > 0.0 and manche != Vector2.ZERO:
		_aide = maxf(_aide - dt * 0.25, 0.0)
	queue_redraw()


func _input(ev: InputEvent) -> void:
	if batee.phase >= Batee.LAVAGE:
		_laver(ev)
		return
	if ev is InputEventScreenTouch and ev.pressed:
		if ev.position.distance_to(_place_accueil()) < 44.0:
			accueil.emit()
		elif ev.position.distance_to(_place_tourner()) < 44.0:
			tourner.emit()
		elif _touche(ev.position) >= 0:
			tenu = _actions[_touche(ev.position)][0]
			_tenu = ev.index
			agir.emit(tenu)
		elif ev.position.x < size.x * 0.5 and _doigt < 0:
			_doigt = ev.index
			_centre = ev.position
		elif _oeil < 0:
			_oeil = ev.index
	elif ev is InputEventScreenTouch:
		if ev.index == _tenu:
			_tenu = -1
			tenu = ""
		elif ev.index == _doigt:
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


## En lavant, tout l'écran sert : on suit le pouce qui tourne, où qu'il soit et dans les deux sens.
func _laver(ev: InputEvent) -> void:
	if ev is InputEventScreenDrag and batee.phase == Batee.LAVAGE:
		if ev.relative.length() > 1.5:
			if _sens != Vector2.ZERO:
				tour += _sens.angle_to(ev.relative)
			_sens = ev.relative
	elif ev is InputEventScreenTouch and ev.pressed:
		_sens = Vector2.ZERO
		if batee.phase == Batee.LAVAGE:
			if ev.position.distance_to(_place_accueil()) < 44.0:
				arreter.emit()
		elif _bouton(0).has_point(ev.position) and not batee.du_tapis:
			planter.emit()
		elif _bouton(1).has_point(ev.position):
			continuer.emit()


func lacher() -> void:
	tenu = ""
	_tenu = -1
	_sens = Vector2.ZERO
	regard = Vector2.ZERO
	_doigt = -1
	_oeil = -1
	manche = Vector2.ZERO


func _draw() -> void:
	_piquets()
	if batee.phase >= Batee.LAVAGE:
		_dessin_lavage()
		return
	for i in _actions.size():
		_dessin_action(place_action(i), _actions[i])
	_dessin_seau()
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
	if batee.essais:
		_texte("Or : %s g" % virgule(batee.or_total), Vector2(size.x / 2, _haut() + 34), 21, Color(1.0, 0.86, 0.45))


func _dessin_action(o: Vector2, a: Array) -> void:
	var k := Color(0.08, 0.07, 0.05) if a[2] else Color(1, 1, 1, 0.45)
	draw_circle(o, 38, Color(0.93, 0.62, 0.07, 0.92) if a[2] else FOND)
	match a[0]:
		"creuser":
			draw_line(o + Vector2(17, -21), o + Vector2(-5, 5), k, 5.0)
			draw_colored_polygon([o + Vector2(-14, -4), o + Vector2(3, 13), o + Vector2(-9, 24), o + Vector2(-20, 20), o + Vector2(-23, 8)], k)
		"batee":
			draw_set_transform(o, 0.0, Vector2(1.0, 0.5))
			draw_circle(Vector2(0, 4), 26, k)
			draw_circle(Vector2(0, -2), 19, Color(0.45, 0.33, 0.16))
			draw_set_transform(Vector2.ZERO)
		"rampe":
			draw_line(o + Vector2(-24, -12), o + Vector2(24, 10), k, 5.0)
			draw_line(o + Vector2(-24, -1), o + Vector2(24, 21), k, 5.0)
			for i in 4:
				draw_line(o + Vector2(-18 + i * 12, -9 + i * 5.5), o + Vector2(-18 + i * 12, 2 + i * 5.5), k, 3.0)
	_texte(a[1], o + Vector2(0, 62), 21)


## Seau et conseil du moment, en bas au centre.
func _dessin_seau() -> void:
	var o := Vector2(size.x / 2, size.y - (60 if paysage() else 120))
	if batee.phase == Batee.VIDE and not pro.rampe.portee and (pro.seau > 0 or _actions.size() > 0):
		var n: int = pro.r.seau.pelletees
		var t := float(pro.seau) / n
		draw_colored_polygon([o + Vector2(-22, -20), o + Vector2(22, -20), o + Vector2(16, 20), o + Vector2(-16, 20)], Color(0, 0, 0, 0.45))
		if pro.seau > 0:
			var y := 18.0 - 34.0 * t
			var l := 16.0 + (20.0 - y) * 0.15 - 2.0
			draw_colored_polygon([o + Vector2(-l, y), o + Vector2(l, y), o + Vector2(14, 18), o + Vector2(-14, 18)], Color(0.55, 0.42, 0.27))
		draw_polyline([o + Vector2(-22, -20), o + Vector2(-16, 20), o + Vector2(16, 20), o + Vector2(22, -20), o + Vector2(-22, -20)], BLANC, 2.5)
		_texte("Seau %d/%d" % [pro.seau, n], o + Vector2(0, 46), 18)
	var i := pro.conseil()
	if i:
		_texte(i[0], o + Vector2(0, -44), 23, i[1])


static func virgule(g: float) -> String:
	return ("%.3f" % g).replace(".", ",")


func _dessin_lavage() -> void:
	var c := Vector2(size.x / 2, size.y * 0.5)
	if batee.phase == Batee.LAVAGE:
		var q := _place_accueil()
		draw_circle(q, 27, FOND)
		draw_line(q + Vector2(-9, -9), q + Vector2(9, 9), BLANC, 4.0)
		draw_line(q + Vector2(9, -9), q + Vector2(-9, 9), BLANC, 4.0)
		_texte("Arrêter", q + Vector2(0, 48), 18)
		var a := batee.allure
		var mot := "Tourne le pouce en rond" if a < 1.0 else "Trop vite : l'or s'en va" if batee.trop_vite() else "Un peu plus vite" if a < 3.5 else "Bien"
		var k := Color(1.0, 0.45, 0.35) if batee.trop_vite() else Color(0.6, 0.95, 0.55) if a >= 3.5 else Color.WHITE
		var y := size.y - (70.0 if paysage() else 260.0)
		_texte(mot, Vector2(c.x, y - 20), 28, k)
		# Lavage accompli
		draw_rect(Rect2(c.x - 170, y, 340, 12), Color(0, 0, 0, 0.45))
		draw_rect(Rect2(c.x - 168, y + 2, 336 * batee.avance, 8), Color(1.0, 0.82, 0.35))
		return
	var r := _carte()
	var s := StyleBoxFlat.new()
	s.bg_color = Color(0.07, 0.10, 0.11, 0.90)
	s.set_corner_radius_all(18)
	draw_style_box(s, r)
	var g := batee.masse()
	var n := batee.paillettes.size()
	_texte("Aucune paillette" if n == 0 else "%d paillette%s" % [n, "s" if n > 1 else ""], r.position + Vector2(240, 48), 32, Color(1.0, 0.86, 0.45) if n else Color.WHITE)
	_texte("%s g" % virgule(g) if batee.du_tapis else "%s g   ·   %s" % [virgule(g), Batee.avis(g)], r.position + Vector2(240, 86), 24)
	if batee.tirees > n:
		var p := batee.tirees - n
		_texte("%d perdue%s en tournant trop vite" % [p, "s" if p > 1 else ""], r.position + Vector2(240, 120), 19, Color(1.0, 0.6, 0.5))
	for i in 2:
		if i == 0 and batee.du_tapis:
			continue
		var b := _bouton(i)
		s = StyleBoxFlat.new()
		s.set_corner_radius_all(12)
		s.bg_color = Color(0.93, 0.62, 0.07) if i == 0 else Color(1, 1, 1, 0.16)
		draw_style_box(s, b)
		_texte("Planter un piquet" if i == 0 else "Continuer", b.get_center() + Vector2(0, 8), 22)


## Résultat au-dessus de chaque piquet proche.
func _piquets() -> void:
	for q: Array in batee.piquets:
		var d := joueur.pos.distance_to(q[0])
		if d > 60.0:
			continue
		var p := Vector3(q[0].x, joueur.vallee.hauteur(q[0]) + 1.35, q[0].y)
		if cam.is_position_behind(p):
			continue
		var k := Color(PiquetsVue.couleur(q[2]).lightened(0.35), 1.0 - smoothstep(40.0, 60.0, d))
		_texte(virgule(q[2]) + " g", cam.unproject_position(p), 22 if d < 20.0 else 17, k)


func _texte(s: String, p: Vector2, t := 22, c := Color.WHITE) -> void:
	var l := _police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x
	draw_string_outline(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 6, Color(0, 0, 0, 0.6 * c.a))
	draw_string(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)
