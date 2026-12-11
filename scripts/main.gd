extends Node2D
## Étapes 1-2 : vallée, caméra au doigt, sondage (appui long), ordre de creusage et engins.

const APPUI_LONG := 0.5  # s
const TOUCHER_MAX := 0.35  # s
const VITESSES := [0, 1, 10, 60]  # minutes de jeu par seconde

enum Mode { NORMAL, ZONE_A, ZONE_B, TAS }

var terrain: Dictionary
var engins: Dictionary
var monde: Monde
var vue: TerrainVue
var engins_vue: EnginsVue
var cam: Camera2D
var marque: Line2D
var trace_zone: Line2D
var trace_tas: Line2D
var trace_stock: Line2D
var info: Label
var etat: Label

var mode := Mode.NORMAL
var coin_a := Vector2i.ZERO
var vitesse := 1
var reste := 0.0
var engin_choisi := ""

var touches := {}  # index du doigt -> position
var appui := false
var appui_t := 0.0
var appui_pos := Vector2.ZERO
var deplace := 0.0


func _ready() -> void:
	RenderingServer.set_default_clear_color(Color(0.1, 0.12, 0.14))
	terrain = Donnees.charger("terrain")
	engins = Donnees.charger("engins")
	cam = Camera2D.new()
	cam.zoom = Vector2(0.6, 0.6)
	add_child(cam)
	vue = TerrainVue.new()
	add_child(vue)
	engins_vue = EnginsVue.new()
	engins_vue.z_index = 500
	add_child(engins_vue)
	marque = _trace(Color(1.0, 0.85, 0.2))
	trace_zone = _trace(Color(1.0, 0.5, 0.1))
	trace_tas = _trace(Color(0.95, 0.95, 0.95))
	trace_stock = _trace(Color(1.0, 0.85, 0.2))
	_interface()
	_nouvelle_carte(randi() % 100000)


func _trace(col: Color) -> Line2D:
	var l := Line2D.new()
	l.width = 3.0
	l.default_color = col
	l.z_index = 1000
	add_child(l)
	return l


func _nouvelle_carte(g: int) -> void:
	var debut := Time.get_ticks_msec()
	monde = Monde.new(g, terrain, engins)
	vue.afficher(monde.carte, int(terrain.morceau))
	engins_vue.monde = monde
	cam.position = Iso.point(monde.pelle.x, monde.pelle.y, monde.carte.niveau(monde.pelle.x, monde.pelle.y))
	for l: Line2D in [marque, trace_zone, trace_tas, trace_stock]:
		l.clear_points()
	mode = Mode.NORMAL
	engin_choisi = ""
	info.text = "Vallée n° %d (générée en %d ms)\nTouche « Creuser » pour lancer un chantier." % [g, Time.get_ticks_msec() - debut]


func _process(delta: float) -> void:
	var taille := get_viewport_rect().size / cam.zoom
	vue.mettre_a_jour(Rect2(cam.position - taille * 0.5, taille).grow(200.0))
	reste += delta * VITESSES[vitesse]
	var pas := 0
	while reste >= 1.0 and pas < 300:
		monde.avancer()
		reste -= 1.0
		pas += 1
	_maj_textes()
	if appui:
		appui_t += delta
		if appui_t >= APPUI_LONG:
			appui = false
			_sonder(_monde_sous(appui_pos))


func _maj_textes() -> void:
	var m := monde.minutes
	var statut := "Aucun chantier"
	if monde.termine:
		statut = "Chantier terminé"
	elif monde.a_un_chantier():
		statut = "Chantier en cours — %d m³ creusés" % roundi(monde.volume_creuse)
	elif monde.zone.has_area():
		statut = "Choisis où déposer le stérile"
	etat.text = "Jour %d, %02d h %02d — %s" % [m / 1440 + 1, m / 60 % 24, m % 60, statut]
	if engin_choisi == "pelle":
		info.text = "Pelle hydraulique\n%s\nVolume creusé : %d m³" % [
			"Creuse" if monde.tombereau.etat == Tombereau.Etat.CHARGEMENT else "Attend le tombereau",
			roundi(monde.volume_creuse)]
	elif engin_choisi == "tombereau":
		var t := monde.tombereau
		var quoi: String = ["À l'arrêt", "Va vers la pelle", "Se fait charger", "Va vider", "Vide sa benne"][t.etat]
		info.text = "Tombereau articulé\n%s\nCharge : %d / %d m³ %s\nVoyages : %d" % [
			quoi, roundi(t.charge), roundi(t.capacite), "(%s)" % t.categorie if t.charge > 0 else "", t.voyages]


func _monde_sous(ecran: Vector2) -> Vector2:
	return get_canvas_transform().affine_inverse() * ecran


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventScreenTouch:
		if e.pressed:
			touches[e.index] = e.position
			appui = touches.size() == 1
			appui_t = 0.0
			appui_pos = e.position
			deplace = 0.0
		else:
			if appui and appui_t < TOUCHER_MAX and deplace <= 12.0:
				_toucher(_monde_sous(e.position))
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


## Toucher bref : selon le mode, coin de zone, case du tas ou choix d'un engin.
func _toucher(p: Vector2) -> void:
	var c := Iso.case_sous(monde.carte, p)
	match mode:
		Mode.NORMAL:
			engin_choisi = engins_vue.engin_sous(p)
			if engin_choisi == "":
				info.text = "Appui long sur une case pour la sonder."
		Mode.ZONE_A:
			if c.x >= 0:
				coin_a = c
				_cadre(trace_zone, Rect2i(c, Vector2i.ONE))
				mode = Mode.ZONE_B
				info.text = "Touche le coin opposé de la zone."
		Mode.ZONE_B:
			if c.x >= 0:
				monde.definir_zone(coin_a, c)
				_cadre(trace_zone, monde.zone)
				_cadre(trace_stock, Rect2i(monde.stock, Vector2i.ONE))
				mode = Mode.NORMAL
				info.text = "Zone choisie. Touche « Déposer » puis la case du tas de stérile." if monde.tas.x < 0 \
					else "Zone choisie : les engins se mettent au travail."
		Mode.TAS:
			if c.x >= 0:
				monde.definir_tas(c)
				_cadre(trace_tas, Rect2i(c, Vector2i.ONE))
				mode = Mode.NORMAL
				info.text = "Tas choisi : les engins se mettent au travail." if monde.zone.has_area() \
					else "Tas choisi. Touche « Creuser » pour choisir la zone."


## Contour d'un rectangle de cases, posé à la hauteur de son premier coin.
func _cadre(l: Line2D, r: Rect2i) -> void:
	var n := monde.carte.niveau(r.position.x, r.position.y)
	l.points = PackedVector2Array([Iso.point(r.position.x, r.position.y, n), Iso.point(r.end.x, r.position.y, n),
		Iso.point(r.end.x, r.end.y, n), Iso.point(r.position.x, r.end.y, n), Iso.point(r.position.x, r.position.y, n)])


func _sonder(p: Vector2) -> void:
	var c := Iso.case_sous(monde.carte, p)
	if c.x < 0:
		return
	var carte := monde.carte
	var i := carte.indice(c.x, c.y)
	_cadre(marque, Rect2i(c, Vector2i.ONE))
	engin_choisi = ""
	var lignes := ["Case %d, %d — hauteur %d m" % [c.x, c.y, roundi(carte.niveau(c.x, c.y) * carte.metres_par_niveau)]]
	var noms := {"deblai": "Tas de stérile", "stock": "Tas de graviers", "mousse": "Mousse", "sterile": "Stérile",
		"permafrost": "Permafrost", "gravier": "Graviers"}
	for couche in Carte.COUCHES:
		var e: float = carte.epaisseurs[couche][i]
		if e > 0.05 or couche in ["sterile", "gravier"]:
			var ligne: String = "%s %.1f m" % [noms[couche], e]
			if couche == "gravier":
				ligne += " — or %.2f g/m³" % carte.teneur[i]
			lignes.append(ligne)
	lignes.append("Roche de fond")
	info.text = "\n".join(lignes)


func _interface() -> void:
	var couche := CanvasLayer.new()
	add_child(couche)
	var panneau := PanelContainer.new()
	panneau.position = Vector2(16, 64)
	couche.add_child(panneau)
	info = Label.new()
	info.add_theme_font_size_override("font_size", 24)
	panneau.add_child(info)
	etat = Label.new()
	etat.position = Vector2(16, 12)
	etat.add_theme_font_size_override("font_size", 26)
	etat.add_theme_color_override("font_outline_color", Color.BLACK)
	etat.add_theme_constant_override("outline_size", 6)
	couche.add_child(etat)
	var barre := HBoxContainer.new()
	barre.add_theme_constant_override("separation", 12)
	couche.add_child(barre)
	barre.anchor_top = 1.0
	barre.anchor_right = 1.0
	barre.anchor_bottom = 1.0
	barre.offset_left = 16
	barre.offset_right = -16
	barre.offset_top = -88
	barre.offset_bottom = -16
	_bouton(barre, "Creuser", func() -> void:
		mode = Mode.ZONE_A
		info.text = "Touche un premier coin de la zone à creuser.")
	_bouton(barre, "Déposer", func() -> void:
		mode = Mode.TAS
		info.text = "Touche la case où faire le tas de stérile.")
	var vide := Control.new()
	vide.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	barre.add_child(vide)
	var groupe := ButtonGroup.new()
	for k in VITESSES.size():
		var b := _bouton(barre, "Pause" if k == 0 else "×%d" % VITESSES[k], func() -> void: vitesse = k)
		b.toggle_mode = true
		b.button_group = groupe
		b.button_pressed = k == vitesse
	_bouton(barre, "Nouvelle vallée", func() -> void: _nouvelle_carte(randi() % 100000))


func _bouton(parent: Control, texte: String, action: Callable) -> Button:
	var b := Button.new()
	b.text = "  %s  " % texte
	b.custom_minimum_size.y = 72
	b.add_theme_font_size_override("font_size", 28)
	b.pressed.connect(action)
	parent.add_child(b)
	return b
