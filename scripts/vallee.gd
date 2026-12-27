extends Node3D
## La vallée à pied : assemble le monde, le marcheur, la caméra et les commandes.

const PARTIE := "user://vallee.cfg"
const OEIL := 1.68

var monde := Vallee.new()
var joueur := Marcheur.new(monde)
var vue := ValleeVue.new(monde)
var cam := Camera3D.new()
var cde := CommandesMarche.new()
var cap := -PI / 2       ## vers la rivière
var haut := -0.06
var _bas := 0.0          ## accumulateur des pas de simulation
var _avant := Vector3.ZERO
var _ici := Vector3.ZERO
var _depuis := 0.0


func _ready() -> void:
	_ciel()
	add_child(vue)
	cam.near = 0.07
	cam.far = 2200
	cam.physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	add_child(cam)
	cam.make_current()
	var couche := CanvasLayer.new()
	add_child(couche)
	couche.add_child(cde)
	cde.tourner.connect(func() -> void: Ecran.orienter(not cde.paysage()))
	cde.accueil.connect(_accueil)
	get_window().size_changed.connect(_cadrer)
	_cadrer()
	var p := ConfigFile.new()
	if p.load(PARTIE) == OK:
		joueur.poser(p.get_value("joueur", "pos", joueur.pos))
		cap = p.get_value("joueur", "cap", cap)
	_ici = Vector3(joueur.pos.x, joueur.y, joueur.pos.y)
	_avant = _ici


func _cadrer() -> void:
	var large := Ecran.cadrer(get_window())
	cam.keep_aspect = Camera3D.KEEP_HEIGHT
	cam.fov = 58 if large else 82
	cde.lacher()


func _physics_process(dt: float) -> void:
	var d := Vector2(cde.manche.x, cde.manche.y).rotated(-cap)
	joueur.avancer(dt, d)
	_avant = _ici
	_ici = Vector3(joueur.pos.x, joueur.y, joueur.pos.y)
	_depuis += dt
	if _depuis > 30.0:
		_sauver()


func _process(_dt: float) -> void:
	cap = wrapf(cap - cde.regard.x * 0.0046, -PI, PI)
	haut = clampf(haut - cde.regard.y * 0.0046, -1.35, 1.2)
	cde.regard = Vector2.ZERO
	placer()


func placer() -> void:
	var p := _avant.lerp(_ici, Engine.get_physics_interpolation_fraction())
	var allure := clampf(joueur.vit.length() / Marcheur.COURSE, 0.0, 1.0)
	var pas := joueur.pas * (4.2 - 1.9 * allure)
	p.y += OEIL + sin(pas * 2.0) * 0.032 * sqrt(allure)
	cam.position = p + Vector3(cos(cap), 0, -sin(cap)) * sin(pas) * 0.022 * sqrt(allure)
	cam.rotation = Vector3(haut, cap, 0)


func _sauver() -> void:
	_depuis = 0.0
	var p := ConfigFile.new()
	p.set_value("joueur", "pos", joueur.pos)
	p.set_value("joueur", "cap", cap)
	p.save(PARTIE)


func _accueil() -> void:
	_sauver()
	get_tree().change_scene_to_file.call_deferred("res://scenes/accueil.tscn")


func _notification(quoi: int) -> void:
	if not is_node_ready():
		return
	if quoi == NOTIFICATION_WM_GO_BACK_REQUEST:
		_accueil()
	elif quoi in [NOTIFICATION_APPLICATION_PAUSED, NOTIFICATION_WM_CLOSE_REQUEST]:
		_sauver()


func _ciel() -> void:
	var soleil := DirectionalLight3D.new()
	soleil.rotation = Vector3(-0.62, 0.7, 0)
	soleil.light_color = Color(1.0, 0.92, 0.78)
	soleil.light_energy = 1.75
	soleil.shadow_enabled = true
	soleil.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	soleil.directional_shadow_max_distance = 70
	soleil.directional_shadow_split_1 = 0.22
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
