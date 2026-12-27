class_name BateeVue
extends Node3D
## La batée devant la caméra (enfant de la caméra) : gravier, sable noir, puis paillettes.

const PORTEE := [Vector3(0.0, 0.0, -0.62), 0.25]      ## position (au bas de l'écran), inclinaison vers le joueur
const LAVEE := [Vector3(0.0, -0.03, -0.62), 0.95]
const CAILLOUX := 34

var b: Batee
var tour := 0.0          ## angle total du pouce
var _boue: ShaderMaterial
var _disque := MeshInstance3D.new()
var _cailloux := MultiMesh.new()
var _or := MultiMesh.new()
var _k := 0.0            ## 0 portée, 1 en lavage


func _init(batee: Batee) -> void:
	b = batee


func _ready() -> void:
	var metal := _mat(0)
	_ajouter(_plat(), metal)
	_boue = _mat(1)
	_boue.set_shader_parameter("grain", SolVue.grain())
	var d := CylinderMesh.new()
	d.top_radius = 0.168
	d.bottom_radius = 0.10
	d.height = 0.002
	_disque.mesh = d
	_disque.material_override = _boue
	_disque.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_disque)
	var alea := RandomNumberGenerator.new()
	alea.seed = 6
	var pierre := _mat(0)
	pierre.set_shader_parameter("teinte", Vector3(0.24, 0.22, 0.20))
	_lot(_cailloux, Plantes.galet(), pierre, CAILLOUX)
	for i in CAILLOUX:
		var e := alea.randf_range(0.12, 0.34)
		_cailloux.set_instance_transform(i, Transform3D(Basis(Vector3.UP, alea.randf() * TAU).scaled(Vector3(e, e, e)),
				Vector3.RIGHT.rotated(Vector3.UP, alea.randf() * TAU) * sqrt(alea.randf()) * 0.135 + Vector3.UP * 0.05))
	var p := SphereMesh.new()
	p.radius = 0.5
	p.height = 0.5
	p.radial_segments = 5
	p.rings = 2
	_lot(_or, p, _mat(2), 60)
	for i in 60:
		var a := alea.randf_range(-1.15, 1.15) - PI / 2
		_or.set_instance_transform(i, Transform3D(Basis(), Vector3(cos(a), 0, -sin(a)) * alea.randf_range(0.045, 0.088) + Vector3.UP * 0.004))
	visible = false


func _mat(genre: int) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/batee.gdshader")
	m.set_shader_parameter("genre", genre)
	return m


func _ajouter(mesh: Mesh, m: Material) -> void:
	var n := MeshInstance3D.new()
	n.mesh = mesh
	n.material_override = m
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(n)


func _lot(mm: MultiMesh, mesh: Mesh, m: Material, n: int) -> void:
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = n
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)


## Plat d'acier à bord évasé, avec les rainures qui retiennent l'or.
func _plat() -> ArrayMesh:
	var s := SurfaceTool.new()
	s.begin(Mesh.PRIMITIVE_TRIANGLES)
	var profil := [Vector2(0.0, 0.0), Vector2(0.105, 0.0), Vector2(0.122, 0.016), Vector2(0.127, 0.015), Vector2(0.138, 0.028), Vector2(0.143, 0.027), Vector2(0.192, 0.066), Vector2(0.200, 0.066)]
	for k in profil.size() - 1:
		var p: Vector2 = profil[k]
		var q: Vector2 = profil[k + 1]
		var n := Vector2(p.y - q.y, q.x - p.x).normalized()
		var c := Color(0.10, 0.115, 0.125) if k % 2 == 0 or k == 6 else Color(0.045, 0.05, 0.055)
		for i in 40:
			var u := Vector2.from_angle(i * TAU / 40)
			var w := Vector2.from_angle((i + 1) * TAU / 40)
			for t: Array in [[p, u], [q, u], [q, w], [p, u], [q, w], [p, w]]:
				s.set_color(c)
				s.set_normal(Vector3(t[1].x * n.x, n.y, t[1].y * n.x))
				s.add_vertex(Vector3(t[1].x * t[0].x, t[0].y, t[1].y * t[0].x))
	return s.commit()


func montrer(dt: float) -> void:
	visible = b.phase != Batee.VIDE
	if not visible:
		_k = 0.0
		return
	var lave := b.phase != Batee.PLEINE
	_k = move_toward(_k, 1.0 if lave else 0.0, dt * 2.5)
	var t := smoothstep(0.0, 1.0, _k)
	var force := clampf(b.allure / 8.0, 0.0, 1.3) if b.phase == Batee.LAVAGE else 0.0
	var bas := PORTEE[0] as Vector3
	bas.y = -tan(deg_to_rad((get_parent() as Camera3D).fov) / 2.0) * 0.62 - 0.02
	position = bas.lerp(LAVEE[0], t) + Vector3(cos(tour), sin(tour) * 0.6, 0) * 0.012 * force
	rotation = Vector3(lerpf(PORTEE[1], LAVEE[1], t) + sin(tour) * 0.07 * force, 0, cos(tour) * 0.07 * force)
	var a := b.avance
	var reste := 1.0 - smoothstep(0.0, 0.62, a)
	var e := lerpf(0.66, 1.0, reste)
	_disque.scale = Vector3(e, 1, e)
	_disque.position.y = lerpf(0.0035, 0.046, reste)
	_boue.set_shader_parameter("avance", a)
	_boue.set_shader_parameter("angle", tour)
	_boue.set_shader_parameter("remous", force)
	for i in CAILLOUX:
		var m := _cailloux.get_instance_transform(i)
		m.origin.y = _disque.position.y + 0.002 if a < 0.5 * (i + 1) / CAILLOUX else -5.0
		_cailloux.set_instance_transform(i, m)
	_or.visible_instance_count = mini(floori(b.paillettes.size() * smoothstep(0.62, 0.97, a)), 60)
	for i in _or.visible_instance_count:
		var m := _or.get_instance_transform(i)
		var g := 0.0085 * pow(b.paillettes[i] / 0.0028, 0.4)
		m.basis = Basis(Vector3.UP, i * 2.1).scaled(Vector3(g, g * 0.5, g * 0.8))
		_or.set_instance_transform(i, m)
