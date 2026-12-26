class_name BulldozerVue
extends Node3D
## Le bulldozer à l'écran, assemblé en formes simples (peu de triangles).

const ECHELLE := 1.32  ## modèle dessiné pour un engin plus petit

var _bras := Node3D.new()
var _lame := Node3D.new()
var _mat_g: ShaderMaterial
var _mat_d: ShaderMaterial


func _ready() -> void:
	var jaune := _mat(Color(0.93, 0.62, 0.07), 0.45)
	var noir := _mat(Color(0.10, 0.10, 0.11), 0.7)
	var acier := _mat(Color(0.45, 0.45, 0.46), 0.4, 0.5)
	var verre := _mat(Color(0.16, 0.25, 0.30), 0.1, 0.3)
	_mat_g = _chenille(-1.0)
	_mat_d = _chenille(1.0)
	_boite(self, Vector3(1.35, 0.55, 2.7), Vector3(0, 0.75, 0.05), noir)
	_boite(self, Vector3(1.15, 0.75, 1.45), Vector3(0, 1.32, -0.75), jaune)
	_boite(self, Vector3(0.95, 0.55, 0.04), Vector3(0, 1.30, -1.49), noir)
	_boite(self, Vector3(1.75, 0.25, 1.35), Vector3(0, 1.12, 0.7), jaune)
	_boite(self, Vector3(1.25, 0.95, 1.05), Vector3(0, 1.72, 0.6), verre)
	for x: float in [-0.62, 0.62]:
		for z: float in [0.08, 1.12]:
			_boite(self, Vector3(0.09, 1.0, 0.09), Vector3(x, 1.72, z), jaune)
	_boite(self, Vector3(1.5, 0.1, 1.3), Vector3(0, 2.26, 0.6), jaune)
	_cyl(self, 0.06, 0.7, Vector3(0.35, 1.95, -0.6), noir)
	add_child(_bras)
	_bras.position.y = 0.42
	add_child(_lame)
	for x: float in [-1.4, 1.4]:
		_boite(_bras, Vector3(0.12, 0.2, 2.3), Vector3(x, 0, -1.15), jaune)
	# Lame bombée : trois panneaux.
	_boite(_lame, Vector3(3.3, 0.42, 0.08), Vector3(0, 0.20, -2.30), acier, -0.30)
	_boite(_lame, Vector3(3.3, 0.42, 0.08), Vector3(0, 0.59, -2.24), jaune, 0.0)
	_boite(_lame, Vector3(3.3, 0.36, 0.08), Vector3(0, 0.94, -2.30), jaune, 0.35)
	for x: float in [-1.65, 1.65]:
		_boite(_lame, Vector3(0.05, 1.05, 0.3), Vector3(x, 0.55, -2.32), jaune)


func montrer(e: Bulldozer) -> void:
	var av := e.avant()
	var f := Vector3(av.x, e.tangage, av.y).normalized()
	var c := Vector3(-av.y, e.roulis, av.x).normalized()
	var haut := c.cross(f).normalized()
	transform = Transform3D(Basis(f.cross(haut).normalized(), haut, -f).scaled(Vector3.ONE * ECHELLE), Vector3(e.pos.x, e.y, e.pos.y))
	# La lame monte droite ; seuls les bras pivotent.
	var bord := e.course() / ECHELLE
	_lame.position.y = bord
	_bras.rotation.x = clampf(bord / 2.3, -0.6, 0.6)
	_mat_g.set_shader_parameter("defile", e.chenille_g / ECHELLE)
	_mat_d.set_shader_parameter("defile", e.chenille_d / ECHELLE)


func _chenille(cote: float) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/chenille.gdshader")
	var noir := _mat(Color(0.16, 0.15, 0.14), 0.8)
	_boite(self, Vector3(0.5, 0.62, 2.5), Vector3(cote * 1.0, 0.36, 0), mat)
	for z: float in [-1.25, 1.25]:
		var r := _cyl(self, 0.31, 0.5, Vector3(cote * 1.0, 0.36, z), mat)
		r.rotation.z = PI / 2
	for z: float in [-0.8, 0.0, 0.8]:
		var r := _cyl(self, 0.17, 0.54, Vector3(cote * 1.0, 0.26, z), noir)
		r.rotation.z = PI / 2
	return mat


static func _mat(c: Color, rugosite: float, metal := 0.0) -> ShaderMaterial:
	var r := ShaderMaterial.new()
	r.shader = preload("res://shaders/uni.gdshader")
	r.set_shader_parameter("couleur", c)
	r.set_shader_parameter("rugosite", rugosite)
	r.set_shader_parameter("metal", metal)
	return r


func _boite(parent: Node3D, t: Vector3, p: Vector3, mat: Material, rx := 0.0) -> MeshInstance3D:
	var b := BoxMesh.new()
	b.size = t
	return _poser(parent, b, p, mat, rx)


func _cyl(parent: Node3D, r: float, l: float, p: Vector3, mat: Material) -> MeshInstance3D:
	var b := CylinderMesh.new()
	b.top_radius = r
	b.bottom_radius = r
	b.height = l
	b.radial_segments = 14
	b.rings = 0
	return _poser(parent, b, p, mat, 0.0)


func _poser(parent: Node3D, mesh: Mesh, p: Vector3, mat: Material, rx: float) -> MeshInstance3D:
	var n := MeshInstance3D.new()
	n.mesh = mesh
	n.material_override = mat
	n.position = p
	n.rotation.x = rx
	parent.add_child(n)
	return n
