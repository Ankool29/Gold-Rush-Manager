class_name SolVue
extends Node3D
## Le terrain à l'écran : tuiles plates partagées, relief lu par le shader dans la grille du sol.
## Rien à reconstruire quand on creuse : seules les textures changent.

const TUILE := 10.0
const LOIN := 32.0   ## au-delà, maillage deux fois moins dense

var sol: Sol
var mat: ShaderMaterial
var _saute := false
var _en_cours: Array[Image] = []
var _pretes: Array[Image] = []
var _tex_h: ImageTexture
var _tex_place: ImageTexture
var _tex_part: ImageTexture


func _init(s: Sol) -> void:
	sol = s


func _ready() -> void:
	_tex_h = ImageTexture.create_from_image(_image(sol.h))
	_tex_place = ImageTexture.create_from_image(_image(sol.place))
	_tex_part = ImageTexture.create_from_image(_image(sol.part))
	mat = ShaderMaterial.new()
	mat.shader = preload("res://shaders/sol.gdshader")
	mat.set_shader_parameter("hauteurs", _tex_h)
	mat.set_shader_parameter("en_place", _tex_place)
	mat.set_shader_parameter("part_gravier", _tex_part)
	mat.set_shader_parameter("lim_roche", ImageTexture.create_from_image(_image(sol.z_roche)))
	mat.set_shader_parameter("lim_gravier", ImageTexture.create_from_image(_image(sol.z_gravier)))
	mat.set_shader_parameter("lim_sterile", ImageTexture.create_from_image(_image(sol.z_sterile)))
	mat.set_shader_parameter("grain", grain())
	var pres := _plan(39)
	var loin := _plan(19)
	var n := int(Sol.DEMI * 2.0 / TUILE)
	for z in n:
		for x in n:
			var c := Vector3((x + 0.5) * TUILE - Sol.DEMI, 0, (z + 0.5) * TUILE - Sol.DEMI)
			var a := _tuile(pres, mat, c)
			a.visibility_range_end = LOIN
			var b := _tuile(loin, mat, c)
			b.visibility_range_begin = LOIN
			b.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Fond brun sous le terrain : cache les fentes entre maillages dense et léger.
	var fond := PlaneMesh.new()
	fond.size = Vector2.ONE * (Sol.DEMI * 2.0 - 1.0)
	_tuile(fond, Formes.mat(Color(0.3, 0.27, 0.16), 1.0), Vector3(0, -7.5, 0)).custom_aabb = AABB()
	# Toundra autour : quatre bandes, rien sous le terrain creusé.
	var pre: ShaderMaterial = mat.duplicate()
	pre.set_shader_parameter("plat", true)
	var d := Sol.DEMI
	for r: Rect2 in [Rect2(-d - 150, -d - 150, 2 * d + 300, 150), Rect2(-d - 150, d, 2 * d + 300, 150),
			Rect2(-d - 150, -d, 150, 2 * d), Rect2(d, -d, 150, 2 * d)]:
		var q := PlaneMesh.new()
		q.size = r.size + Vector2.ONE  # léger recouvrement : pas de fente au bord
		var m := _tuile(q, pre, Vector3(r.get_center().x, -0.02, r.get_center().y))
		m.custom_aabb = AABB()
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


## Appelé dans le fil de calcul : copie l'état du sol en images.
func preparer(force := false) -> void:
	# Une fois sur deux suffit : la terre n'avance qu'à ce rythme.
	_saute = not _saute
	if not force and (_saute or not sol.change):
		return
	sol.change = false
	_en_cours = [_image(sol.h), _image(sol.place), _image(sol.part)]


## Appelé dans le fil principal, calcul terminé.
func recuperer() -> void:
	if not _en_cours.is_empty():
		_pretes = _en_cours
		_en_cours = []


func mettre_a_jour() -> void:
	if _pretes.is_empty():
		return
	_tex_h.update(_pretes[0])
	_tex_place.update(_pretes[1])
	_tex_part.update(_pretes[2])
	_pretes = []


func _plan(coupes: int) -> PlaneMesh:
	var p := PlaneMesh.new()
	p.size = Vector2.ONE * TUILE
	p.subdivide_width = coupes
	p.subdivide_depth = coupes
	return p


func _tuile(mesh: Mesh, mat: Material, c: Vector3) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.material_override = mat
	m.position = c
	m.custom_aabb = AABB(Vector3(-TUILE / 2, -8, -TUILE / 2), Vector3(TUILE, 16, TUILE))
	add_child(m)
	return m


func _image(d: PackedFloat32Array) -> Image:
	return Image.create_from_data(Sol.N, Sol.N, false, Image.FORMAT_RF, d.to_byte_array())


## Une seule texture : pente des mottes (rouge, vert), mottes (bleu), grandes taches (alpha).
static func grain() -> ImageTexture:
	const T := 256
	var b := FastNoiseLite.new()
	b.frequency = 0.045
	b.fractal_octaves = 4
	var fin := b.get_seamless_image(T, T).get_data()
	b.seed = 5
	b.frequency = 0.015
	var gros := b.get_seamless_image(T, T).get_data()
	var o := PackedByteArray()
	o.resize(T * T * 4)
	for y in T:
		for x in T:
			var i := y * T + x
			o[i * 4] = clampi(128 + (fin[y * T + (x + 1) % T] - fin[y * T + (x + T - 1) % T]) * 3, 0, 255)
			o[i * 4 + 1] = clampi(128 + (fin[(y + 1) % T * T + x] - fin[(y + T - 1) % T * T + x]) * 3, 0, 255)
			o[i * 4 + 2] = fin[i]
			o[i * 4 + 3] = gros[i]
	var im := Image.create_from_data(T, T, false, Image.FORMAT_RGBA8, o)
	im.generate_mipmaps()
	return ImageTexture.create_from_image(im)
