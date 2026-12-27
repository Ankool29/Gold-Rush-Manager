extends Node3D
## La vallée à pied : assemble le monde, le marcheur, la caméra et les commandes.

const PARTIE := "user://vallee.cfg"
const OEIL := 1.68

var monde := Vallee.new()
var joueur := Marcheur.new(monde)
var vue := ValleeVue.new(monde)
var batee := Batee.new(monde)
var pro := Prospecteur.new(monde, joueur, batee)
var trous := FouilleVue.new(pro.fouille, vue)
var piquets := PiquetsVue.new()
var plat := BateeVue.new(batee)
var cam := Camera3D.new()
var outils := OutilsVue.new(pro, cam)
var cde := CommandesMarche.new()
var cap := -PI / 2       ## vers la rivière
var haut := -0.06
var _depuis := 0.0
var _lent := 0.0         ## durée (s) passée sous 55 ips à cause du dessin
var _finesse := 1.0      ## finesse de l'image à l'entrée, rendue en sortant


func _ready() -> void:
	_finesse = get_viewport().scaling_3d_scale
	_ciel()
	add_child(vue)
	add_child(trous)
	add_child(outils)
	cam.near = 0.07
	cam.far = 2200
	cam.physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	add_child(cam)
	cam.make_current()
	cam.add_child(plat)
	add_child(piquets)
	cde.batee = batee
	cde.joueur = joueur
	cde.pro = pro
	cde.cam = cam
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	var couche := CanvasLayer.new()
	add_child(couche)
	couche.add_child(cde)
	cde.tourner.connect(func() -> void: Ecran.orienter(not cde.paysage()))
	cde.accueil.connect(_accueil)
	cde.agir.connect(_agir)
	cde.arreter.connect(func() -> void: batee.phase = Batee.PLEINE)
	cde.planter.connect(_finir.bind(true))
	cde.continuer.connect(_finir.bind(false))
	cde.sauver.connect(_sauver)
	get_window().size_changed.connect(_cadrer)
	_cadrer()
	var p := ConfigFile.new()
	if p.load(PARTIE) == OK:
		joueur.poser(p.get_value("joueur", "pos", joueur.pos))
		cap = p.get_value("joueur", "cap", cap)
		if p.has_section_key("joueur", "batee"):
			batee.restaurer(p.get_value("joueur", "batee"))
		if p.has_section_key("joueur", "travail"):
			pro.restaurer(p.get_value("joueur", "travail"))


func _cadrer() -> void:
	var large := Ecran.cadrer(get_window())
	cam.keep_aspect = Camera3D.KEEP_HEIGHT
	cam.fov = 58 if large else 82
	cde.lacher()


## Le marcheur avance au rythme des images : rien à interpoler, donc pas de saccade.
func _process(dt: float) -> void:
	cap = wrapf(cap - cde.regard.x * 0.0046, -PI, PI)
	haut = clampf(haut - cde.regard.y * 0.0046, -1.35, 1.2)
	cde.regard = Vector2.ZERO
	var n := ceili(minf(dt, 0.1) * 60.0)
	for i in n:
		joueur.avancer(minf(dt, 0.1) / n, cde.manche.rotated(-cap))
	if batee.phase == Batee.LAVAGE:
		plat.tour += cde.tour
		batee.tourner(dt, cde.tour)
		if batee.phase == Batee.RESULTAT:
			_sauver()
	cde.tour = 0.0
	placer()
	pro.viser(cam.position, -cam.basis.z)
	pro.avancer(dt)
	if cde.tenu == "creuser":
		pro.agir("creuser")
	trous.montrer()
	outils.montrer()
	plat.montrer(dt)
	piquets.montrer(monde, batee.piquets)
	_alleger(dt)
	_depuis += dt
	if _depuis > 30.0:
		_sauver()


func _agir(nom: String) -> void:
	pro.agir(nom)
	if pro.au_comptoir:
		cde.lacher()
	if batee.phase == Batee.LAVAGE:
		cde.lacher()
		haut = minf(haut, -0.25)


func _finir(piquet: bool) -> void:
	if piquet:
		batee.planter()
	else:
		batee.ranger()
	_sauver()


## Si le dessin est trop lent, réduire un peu la finesse de l'image, par paliers, jusqu'à 50 %.
func _alleger(dt: float) -> void:
	var vp := get_viewport()
	if not OS.has_feature("mobile") or vp.scaling_3d_scale <= 0.5:
		return
	_lent = _lent + dt if cde.ips < 56.0 and cde.gpu > 9.5 else 0.0
	if _lent > 1.5:
		_lent = 0.0
		vp.scaling_3d_scale = maxf(vp.scaling_3d_scale - 0.05, 0.5)


func _exit_tree() -> void:
	get_viewport().scaling_3d_scale = _finesse


func placer() -> void:
	var b := joueur.balancement()
	cam.position = Vector3(joueur.pos.x, joueur.y + OEIL + b.y, joueur.pos.y) + Vector3(cos(cap), 0, -sin(cap)) * b.x
	cam.rotation = Vector3(haut, cap, 0)


func _sauver() -> void:
	_depuis = 0.0
	var p := ConfigFile.new()
	p.set_value("joueur", "pos", joueur.pos)
	p.set_value("joueur", "cap", cap)
	p.set_value("joueur", "batee", batee.etat())
	p.set_value("joueur", "travail", pro.etat())
	if p.save(PARTIE + ".tmp") == OK:  # jamais de partie à moitié écrite
		DirAccess.rename_absolute(PARTIE + ".tmp", PARTIE)


func _accueil() -> void:
	_sauver()
	get_tree().change_scene_to_file.call_deferred("res://scenes/accueil.tscn")


func _notification(quoi: int) -> void:
	if not is_node_ready():
		return
	if quoi == NOTIFICATION_WM_GO_BACK_REQUEST:
		if pro.au_comptoir:
			pro.au_comptoir = false
		else:
			_accueil()
	elif quoi in [NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_WM_CLOSE_REQUEST]:
		_sauver()


func _ciel() -> void:
	var soleil := DirectionalLight3D.new()
	soleil.rotation = Vector3(-0.62, 0.7, 0)
	soleil.light_color = Color(1.0, 0.92, 0.78)
	soleil.light_energy = 1.75
	soleil.shadow_enabled = true
	soleil.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	soleil.directional_shadow_max_distance = 50
	soleil.shadow_normal_bias = 1.5
	add_child(soleil)
	var ciel := ProceduralSkyMaterial.new()
	ciel.sky_top_color = Color(0.20, 0.40, 0.68)
	ciel.sky_horizon_color = Color(0.72, 0.80, 0.86)
	ciel.sky_curve = 0.12
	ciel.ground_horizon_color = ciel.sky_horizon_color
	ciel.ground_bottom_color = ciel.sky_horizon_color
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ciel
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.60, 0.70, 0.85)
	env.ambient_light_energy = 0.85
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_white = 1.6
	env.fog_enabled = true
	env.fog_light_color = Color(0.66, 0.74, 0.81)
	env.fog_density = 0.0011
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
