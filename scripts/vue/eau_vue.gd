class_name EauVue
extends Node3D
## L'eau et les pompes à l'écran : une nappe de 1 m de maille, deux pompes et leurs tuyaux.

const BOUTS := 18  ## tronçons par tuyau

var _tex: ImageTexture
var _pretes: Image
var _en_cours: Image
var _tuyaux: Array[MultiMeshInstance3D] = []
var _corps: Array[Node3D] = []
var _dit := 0.0


func _init() -> void:
	_tex = ImageTexture.create_from_image(Image.create(Eau.N, Eau.N, false, Image.FORMAT_RGBAH))


func _ready() -> void:
	var m := ShaderMaterial.new()
	m.shader = preload("res://shaders/eau.gdshader")
	m.set_shader_parameter("eau", _tex)
	m.set_shader_parameter("grain", _bruit())
	var plan := PlaneMesh.new()
	plan.size = Vector2.ONE * 25.0
	plan.subdivide_width = 24
	plan.subdivide_depth = 24
	for z in 4:
		for x in 4:
			var t := MeshInstance3D.new()
			t.mesh = plan
			t.material_override = m
			t.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			t.position = Vector3(x * 25.0 - 37.5, 0, z * 25.0 - 37.5)
			t.custom_aabb = AABB(Vector3(-12.5, -8, -12.5), Vector3(25, 12, 25))
			add_child(t)
	# Usine : bassin -> usine, usine -> bassin ; fosse : aspiration -> rejet
	var couleurs := [Color(0.16, 0.36, 0.52), Color(0.36, 0.26, 0.17), Color(0.85, 0.55, 0.08)]
	for k in 3:
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.11
		cyl.bottom_radius = 0.11
		cyl.height = 1.0
		cyl.radial_segments = 6
		cyl.rings = 0
		cyl.material = Formes.mat(couleurs[k], 0.5)
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = cyl
		mm.instance_count = BOUTS
		var n := MultiMeshInstance3D.new()
		n.multimesh = mm
		n.visible = false
		add_child(n)
		_tuyaux.append(n)
	for k in 2:
		var c := Node3D.new()
		add_child(c)
		Formes.boite(c, Vector3(1.0, 0.7, 1.5), Vector3(0, 0.55, 0), Formes.jaune())
		Formes.boite(c, Vector3(0.7, 0.35, 0.6), Vector3(0, 1.05, -0.3), Formes.noir())
		Formes.boite(c, Vector3(1.2, 0.2, 1.7), Vector3(0, 0.1, 0), Formes.noir())
		c.visible = false
		_corps.append(c)


## Appelé dans le fil de calcul.
func preparer(o: Eau) -> void:
	if o.change:
		o.change = false
		var im := Image.create_from_data(Eau.N, Eau.N, false, Image.FORMAT_RGBAF, o.image.to_byte_array())
		im.convert(Image.FORMAT_RGBAH)
		_en_cours = im


func recuperer() -> void:
	if _en_cours:
		_pretes = _en_cours
		_en_cours = null


func mettre_a_jour() -> void:
	if _pretes:
		_tex.update(_pretes)
		_pretes = null


## Calcul terminé : pompes et tuyaux, reposés deux fois par seconde pour suivre le terrain.
func montrer(o: Eau, u: Usine, dt: float, force := false) -> void:
	_dit -= dt
	if _dit > 0.0 and not force:
		return
	_dit = 0.5
	var c := Vector2(u.p.x, u.p.z_tremie)
	var ferme := o.circuit()
	var cote := signf(o.aspire[0].x - c.x) if ferme else -1.0
	_tuyau(0, ferme, o.sol, o.aspire[0], c + Vector2(3.2 * cote, 7.6))
	_tuyau(1, ferme, o.sol, c + Vector2(2.6 * cote, 14.0), o.rejette[0])
	var fosse: bool = o.louee and o.aspire[1] != Vector2.INF and o.rejette[1] != Vector2.INF
	var ici: Vector2 = o.aspire[1]
	if fosse and o.crepine > 0 and o.debits[1] > 1.0:
		ici = Vector2(o.crepine % Eau.N - 50, o.crepine / Eau.N - 50)
	_tuyau(2, fosse, o.sol, ici, o.rejette[1])
	_corps[0].visible = ferme
	_corps[1].visible = fosse
	for k in 2:
		if _corps[k].visible:
			# Le corps de pompe reste au sec, un peu en arrière sur le tuyau.
			var a: Vector2 = o.aspire[k]
			var b: Vector2 = o.rejette[1] if k == 1 else c + Vector2(3.2 * cote, 7.6)
			var q := a
			for n in 14:
				if o.profondeur(q) < 0.05 and o.sol.hauteur(q) > o.sol.hauteur(a) + 0.6 or q.distance_to(b) < 2.0:
					break
				q = q.move_toward(b, 1.0)
			_corps[k].position = Vector3(q.x, o.sol.hauteur(q), q.y)
			_corps[k].rotation.y = Engin.vers(0.0).angle_to(b - a) * -1.0


func _tuyau(k: int, vu: bool, sol: Sol, a: Vector2, b: Vector2) -> void:
	_tuyaux[k].visible = vu
	if not vu:
		return
	var p := Vector3(a.x, sol.hauteur(a) + 0.12, a.y)
	for i in BOUTS:
		var v := a.lerp(b, (i + 1.0) / BOUTS)
		var q := Vector3(v.x, sol.hauteur(v) + 0.12, v.y)
		var d := q - p
		var haut := d.normalized() if d.length() > 0.01 else Vector3.UP
		var cote := haut.cross(Vector3.RIGHT if absf(haut.x) < 0.9 else Vector3.BACK).normalized()
		_tuyaux[k].multimesh.set_instance_transform(i, Transform3D(Basis(cote, haut * (d.length() + 0.1), cote.cross(haut)), (p + q) * 0.5))
		p = q


func _bruit() -> ImageTexture:
	const T := 128
	var b := FastNoiseLite.new()
	b.frequency = 0.05
	b.fractal_octaves = 2
	var g := b.get_seamless_image(T, T).get_data()
	var o := PackedByteArray()
	o.resize(T * T * 2)
	for y in T:
		for x in T:
			var i := y * T + x
			o[i * 2] = clampi(128 + (g[y * T + (x + 1) % T] - g[i]) * 9, 0, 255)
			o[i * 2 + 1] = clampi(128 + (g[(y + 1) % T * T + x] - g[i]) * 9, 0, 255)
	var im := Image.create_from_data(T, T, false, Image.FORMAT_RG8, o)
	im.generate_mipmaps()
	return ImageTexture.create_from_image(im)
