class_name Formes
extends RefCounted
## Formes simples pour dessiner les engins (peu de triangles).


static func jaune() -> ShaderMaterial:
	return mat(Color(0.93, 0.62, 0.07), 0.45)


static func noir() -> ShaderMaterial:
	return mat(Color(0.10, 0.10, 0.11), 0.7)


static func verre() -> ShaderMaterial:
	return mat(Color(0.16, 0.25, 0.30), 0.1, 0.3)


static func acier() -> ShaderMaterial:
	return mat(Color(0.45, 0.45, 0.46), 0.4, 0.5)


## Une chenille ; le matériau renvoyé porte le paramètre « defile ».
static func chenille(parent: Node3D, x: float, larg := 0.5, haut := 0.62, long := 2.5) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = preload("res://shaders/chenille.gdshader")
	var y := haut * 0.58
	boite(parent, Vector3(larg, haut, long), Vector3(x, y, 0), m)
	for z: float in [-long / 2, long / 2]:
		cyl(parent, haut / 2, larg, Vector3(x, y, z), m).rotation.z = PI / 2
	for z: float in [-0.32, 0.0, 0.32]:
		cyl(parent, haut * 0.27, larg + 0.04, Vector3(x, y * 0.72, z * long), noir()).rotation.z = PI / 2
	return m


## Repère d'un châssis posé sur le terrain.
static func repere(ou: Vector2, y: float, cap: float, tangage: float, roulis: float, echelle := 1.0) -> Transform3D:
	var av := Engin.vers(cap)
	var f := Vector3(av.x, tangage, av.y).normalized()
	var c := Vector3(-av.y, roulis, av.x).normalized()
	var haut := c.cross(f).normalized()
	return Transform3D(Basis(f.cross(haut).normalized(), haut, -f).scaled(Vector3.ONE * echelle), Vector3(ou.x, y, ou.y))


## Couleur de la terre transportée selon sa part de graviers.
static func teinter(m: ShaderMaterial, part: float) -> void:
	m.set_shader_parameter("couleur", Color(0.24, 0.18, 0.14).lerp(Color(0.62, 0.48, 0.32), part))


static func mat(c: Color, rugosite: float, metal := 0.0) -> ShaderMaterial:
	var r := ShaderMaterial.new()
	r.shader = preload("res://shaders/uni.gdshader")
	r.set_shader_parameter("couleur", c)
	r.set_shader_parameter("rugosite", rugosite)
	r.set_shader_parameter("metal", metal)
	return r


static func boite(parent: Node3D, t: Vector3, p: Vector3, m: Material, rx := 0.0) -> MeshInstance3D:
	var b := BoxMesh.new()
	b.size = t
	return _placer(parent, b, p, m, rx)


static func cyl(parent: Node3D, r: float, l: float, p: Vector3, m: Material) -> MeshInstance3D:
	var b := CylinderMesh.new()
	b.top_radius = r
	b.bottom_radius = r
	b.height = l
	b.radial_segments = 14
	b.rings = 0
	return _placer(parent, b, p, m, 0.0)


static func _placer(parent: Node3D, mesh: Mesh, p: Vector3, m: Material, rx: float) -> MeshInstance3D:
	var n := MeshInstance3D.new()
	n.mesh = mesh
	n.material_override = m
	n.position = p
	n.rotation.x = rx
	parent.add_child(n)
	return n
