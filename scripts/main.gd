extends Node2D
## Étape 1 : vallée générée, caméra au doigt, appui long = sondage de test.

const APPUI_LONG := 0.5  # s

var params: Dictionary
var carte: Carte
var vue: TerrainVue
var cam: Camera2D
var marque: Line2D
var info: Label

var touches := {}  # index du doigt -> position
var appui := false
var appui_t := 0.0
var appui_pos := Vector2.ZERO
var deplace := 0.0


func _ready() -> void:
	RenderingServer.set_default_clear_color(Color(0.1, 0.12, 0.14))
	params = Donnees.charger("terrain")
	cam = Camera2D.new()
	cam.zoom = Vector2(0.6, 0.6)
	add_child(cam)
	vue = TerrainVue.new()
	add_child(vue)
	marque = Line2D.new()
	marque.width = 3.0
	marque.default_color = Color(1.0, 0.85, 0.2)
	marque.z_index = 1000
	add_child(marque)
	_interface()
	_nouvelle_carte(randi() % 100000)


func _nouvelle_carte(g: int) -> void:
	var debut := Time.get_ticks_msec()
	carte = Carte.new(g, params)
	vue.afficher(carte, int(params.morceau))
	cam.position = Iso.point(carte.taille * 0.5, carte.taille * 0.5, carte.niveau_max * 0.3)
	marque.clear_points()
	info.text = "Vallée n° %d (générée en %d ms)\nAppui long sur une case pour la sonder." % [g, Time.get_ticks_msec() - debut]


func _process(delta: float) -> void:
	var taille := get_viewport_rect().size / cam.zoom
	vue.mettre_a_jour(Rect2(cam.position - taille * 0.5, taille).grow(200.0))
	if appui:
		appui_t += delta
		if appui_t >= APPUI_LONG:
			appui = false
			_sonder(get_canvas_transform().affine_inverse() * appui_pos)


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			touches[e.index] = e.position
			appui = touches.size() == 1
			appui_t = 0.0
			appui_pos = e.position
			deplace = 0.0
		else:
			touches.erase(e.index)
			appui = false
	elif e is InputEventScreenDrag:
		if touches.size() == 1:
			cam.position -= e.relative / cam.zoom
			deplace += e.relative.length()
			if deplace > 12.0:
				appui = false
		elif touches.size() == 2:
			for k in touches:
				if k != e.index:
					var avant: float = touches[k].distance_to(touches[e.index])
					var apres: float = touches[k].distance_to(e.position)
					if avant > 0.0:
						cam.zoom = (cam.zoom * apres / avant).clamp(Vector2(0.1, 0.1), Vector2(3, 3))
		touches[e.index] = e.position


func _sonder(p: Vector2) -> void:
	var c := Iso.case_sous(carte, p)
	if c.x < 0:
		return
	var n := carte.niveau(c.x, c.y)
	marque.points = PackedVector2Array([
		Iso.point(c.x, c.y, n), Iso.point(c.x + 1, c.y, n),
		Iso.point(c.x + 1, c.y + 1, n), Iso.point(c.x, c.y + 1, n), Iso.point(c.x, c.y, n)])
	info.text = "Case %d, %d — hauteur %d m\nMousse %.1f m\nStérile %.1f m\nPermafrost %.1f m\nGraviers %.1f m — or %.2f g/m³\nRoche de fond" % [
		c.x, c.y, roundi(n * carte.metres_par_niveau),
		carte.epaisseur("mousse", c.x, c.y), carte.epaisseur("sterile", c.x, c.y),
		carte.epaisseur("permafrost", c.x, c.y), carte.epaisseur("gravier", c.x, c.y),
		carte.teneur[carte.indice(c.x, c.y)]]


func _interface() -> void:
	var couche := CanvasLayer.new()
	add_child(couche)
	var panneau := PanelContainer.new()
	panneau.position = Vector2(16, 16)
	couche.add_child(panneau)
	info = Label.new()
	info.add_theme_font_size_override("font_size", 24)
	panneau.add_child(info)
	var bouton := Button.new()
	bouton.text = "  Nouvelle vallée  "
	bouton.add_theme_font_size_override("font_size", 30)
	couche.add_child(bouton)
	bouton.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT, Control.PRESET_MODE_MINSIZE, 24)
	bouton.pressed.connect(func() -> void: _nouvelle_carte(randi() % 100000))
