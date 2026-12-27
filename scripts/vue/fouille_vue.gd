class_name FouilleVue
extends Node3D
## Les trous à l'écran : une case fine de 8 m remplace le relief là où on a creusé.

var f: Fouille
var vue: ValleeVue
var _maille: ArrayMesh
var _cases := {}          ## Vector2i -> ImageTexture
var _ouvertes := Image.create_empty(128, 128, false, Image.FORMAT_R8)
var _ouvertes_t: ImageTexture
var _creuse := Image.create_empty(1025, 1025, false, Image.FORMAT_R8)  ## là où l'herbe et les galets ont disparu
var _creuse_t: ImageTexture
var _trous: ShaderMaterial


func _init(fouille: Fouille, valleevue: ValleeVue) -> void:
	f = fouille
	vue = valleevue


func _ready() -> void:
	physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	_maille = vue.tuile(32, Fouille.COTE)
	_ouvertes_t = ImageTexture.create_from_image(_ouvertes)
	_creuse_t = ImageTexture.create_from_image(_creuse)
	_trous = vue.mat("vallee_trous", vue.sol)
	_trous.set_shader_parameter("ouvertes", _ouvertes_t)
	for m in vue.proches:
		m.set_shader_parameter("creuse", _creuse_t)


func montrer() -> void:
	if f.changees.is_empty():
		return
	var neuve := false
	for c: Vector2i in f.changees:
		if absi(c.x) > 63 or absi(c.y) > 63:
			continue
		if not _cases.has(c):
			_ajouter(c)
			neuve = true
		(_cases[c] as ImageTexture).update(_image(c))
		var o := Vector2i(c * 32)
		for z in range(0, 9):
			for x in range(0, 9):
				_creuse.set_pixel(c.x * 8 + x + 512, c.y * 8 + z + 512, Color.WHITE if _entame(o + Vector2i(x, z) * 4) else Color.BLACK)
	f.changees.clear()
	_creuse_t.update(_creuse)
	if neuve:
		_ouvertes_t.update(_ouvertes)


## Un trou à moins de 75 cm : ni herbe ni galets.
func _entame(n: Vector2i) -> bool:
	for z in range(-3, 4):
		for x in range(-3, 4):
			if f.creux(n.x + x, n.y + z) > 0.02:
				return true
	return false


func _image(c: Vector2i) -> Image:
	var t := PackedFloat32Array()
	t.resize(35 * 35 * 2)
	var o := c * 32 - Vector2i.ONE
	for z in 35:
		for x in 35:
			var i := (z * 35 + x) * 2
			t[i] = f.creux(o.x + x, o.y + z)
			t[i + 1] = f.roche(Vector2(o.x + x, o.y + z) * Fouille.PAS) if t[i] > 0.0 else 1.0
	return Image.create_from_data(35, 35, false, Image.FORMAT_RGF, t.to_byte_array())


func _ajouter(c: Vector2i) -> void:
	_ouvertes.set_pixel(c.x + 64, c.y + 64, Color.WHITE)
	_cases[c] = ImageTexture.create_from_image(_image(c))
	var o := Vector2(c) * Fouille.COTE
	var m := vue.mat("fouille", vue.sol)
	m.set_shader_parameter("trous", _cases[c])
	var n := MeshInstance3D.new()
	n.mesh = _maille
	n.material_override = m
	n.position = Vector3(o.x, 0, o.y)
	var y := f.v.hauteur(o + Vector2(4, 4))
	n.custom_aabb = AABB(Vector3(0, y - 14, 0), Vector3(8, 28, 8))
	n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(n)
	vue.percer(o, _trous)
	if f.nappe(c) > -50.0:
		var p := PlaneMesh.new()
		p.size = Vector2(8, 8)
		var e := MeshInstance3D.new()
		e.mesh = p
		e.material_override = vue.mat("eau_trou", {"fond": vue.fond, "trous": _cases[c]})
		e.position = Vector3(o.x + 4, f.nappe(c), o.y + 4)
		e.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(e)
