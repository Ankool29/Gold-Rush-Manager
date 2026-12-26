extends Node3D
## Assemble la concession, le bulldozer, la caméra et les commandes.

const NOMS := ["Mousse", "Stérile", "Graviers", "Roche"]

var sol := Sol.new(Donnees.charger("terrain"))
var engin := Bulldozer.new(sol, Donnees.charger("engins").bulldozer)
var sol_vue := SolVue.new(sol)
var vue := BulldozerVue.new()
var cam := Camera3D.new()
var cde := Commandes.new()
var _cap_cam := 0.0
var _tourne := 0.5       ## décalage choisi au doigt
var _plonge := 0.62
var _dist := 16.0
var _sol_cam := 0.0      ## hauteur du sol sous la caméra
var _tache := -1         ## calcul de la terre en cours dans un autre fil


func _ready() -> void:
	_decor()
	add_child(sol_vue)
	add_child(vue)
	vue.montrer(engin)
	vue.reset_physics_interpolation()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 48
	cam.far = 260
	cam.physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	add_child(cam)
	var couche := CanvasLayer.new()
	add_child(couche)
	cde.lame_haut = engin.p.lame_haut_m
	cde.lame_bas = engin.p.lame_bas_m
	cde.charge_max = engin.p.charge_pleine_m3
	couche.add_child(cde)
	cde.batee.connect(_batee)
	cde.camera.connect(func(d: Vector2) -> void:
		_tourne -= d.x * 0.006
		_plonge = clampf(_plonge + d.y * 0.004, 0.2, 1.4))
	cde.zoom.connect(func(k: float) -> void: _dist = clampf(_dist * k, 8.0, 45.0))
	cde.refaire.connect(func() -> void:
		_finir()
		sol.refaire()
		engin.replacer()
		cde.lame = 0.5
		cde.couche = ""
		rafraichir()
		vue.reset_physics_interpolation())


## La terre est calculée dans un autre fil pendant que l'image se dessine ; on lit le résultat au pas suivant.
## Hors de _simuler, ne toucher à `sol` et `engin` qu'après _finir().
func _physics_process(dt: float) -> void:
	_finir()
	cde.charge = lerpf(cde.charge, sol.charge, 0.2)
	cde.part = sol.charge_gravier
	if sol.effort > 0.0:
		cde.couche = NOMS[sol.touche]
	vue.montrer(engin)
	_sol_cam = sol.hauteur(Vector2(cam.position.x, cam.position.z))
	_tache = WorkerThreadPool.add_task(_simuler.bind(dt, cde.gaz, cde.tour, cde.lame), true)


func _simuler(dt: float, gaz: float, tour: float, lame: float) -> void:
	engin.avancer(dt, gaz, tour, lame)
	sol_vue.preparer()


func _finir() -> void:
	if _tache >= 0:
		WorkerThreadPool.wait_for_task_completion(_tache)
		_tache = -1
		sol_vue.recuperer()


## Remet l'affichage au niveau du sol après un changement fait hors du fil de calcul.
func rafraichir() -> void:
	_finir()
	sol_vue.preparer(true)
	sol_vue.recuperer()
	vue.montrer(engin)


func _exit_tree() -> void:
	_finir()


func _process(dt: float) -> void:
	sol_vue.mettre_a_jour()
	_cap_cam = lerp_angle(_cap_cam, engin.cap, 1.0 - exp(-2.5 * dt))
	var a := _cap_cam + _tourne
	var cible := vue.get_global_transform_interpolated().origin + Vector3(0, 0.6, 0)
	var ou := cible + Vector3(sin(a) * cos(_plonge), sin(_plonge), cos(a) * cos(_plonge)) * _dist
	ou.y = maxf(ou.y, _sol_cam + 0.6)
	cam.look_at_from_position(ou, cible)


func _decor() -> void:
	var soleil := DirectionalLight3D.new()
	soleil.rotation = Vector3(-0.75, 0.9, 0)
	soleil.light_color = Color(1.0, 0.94, 0.84)
	soleil.light_energy = 1.25
	soleil.shadow_enabled = true
	soleil.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	soleil.directional_shadow_max_distance = 45
	add_child(soleil)
	var ciel := ProceduralSkyMaterial.new()
	ciel.sky_top_color = Color(0.28, 0.48, 0.75)
	ciel.sky_horizon_color = Color(0.75, 0.82, 0.87)
	ciel.ground_horizon_color = ciel.sky_horizon_color
	ciel.ground_bottom_color = ciel.sky_horizon_color
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ciel
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.62, 0.70, 0.82)
	env.ambient_light_energy = 0.55
	env.fog_enabled = true
	env.fog_light_color = ciel.sky_horizon_color
	env.fog_density = 0.0012
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	# Sapins hors du chantier, un seul appel de dessin.
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 1.5
	cone.height = 6.0
	cone.radial_segments = 7
	cone.rings = 0
	cone.material = BulldozerVue._mat(Color(0.13, 0.25, 0.13), 1.0)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = cone
	mm.instance_count = 260
	var alea := RandomNumberGenerator.new()
	alea.seed = 3
	for i in mm.instance_count:
		var p := Vector2.from_angle(alea.randf() * TAU) * alea.randf_range(75, 130)
		var e := alea.randf_range(0.7, 1.6)
		mm.set_instance_transform(i, Transform3D(Basis().scaled(Vector3(e, e, e)), Vector3(p.x, 2.9 * e, p.y)))
	var foret := MultiMeshInstance3D.new()
	foret.multimesh = mm
	add_child(foret)


## Teste la terre juste devant la lame.
func _batee() -> void:
	_finir()
	var r := sol.batee(engin.pos + engin.avant() * (Bulldozer.LAME_AV + 0.8))
	var quoi: String = NOMS[r.couche]
	if r.meuble:
		quoi = "Terre poussée, %d %% graviers" % roundi(r.gravier * 100.0)
	cde.afficher_batee(quoi, r["or"])
