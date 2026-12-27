class_name ValleeVue
extends Node3D
## La vallée à l'écran : tuiles de relief à trois finesses, eau, forêt en lots de 64 m, herbe autour du joueur.

const T := 64.0
const PRES := 105.0     ## m : relief fin
const MOYEN := 270.0
const ARBRE := 50.0     ## m : arbres détaillés
const ARBRE2 := 170.0

var v: Vallee
var sol: Dictionary                ## textures du relief
var fond: ImageTexture
var proches: Array[ShaderMaterial] = []  ## herbe et galets
var _tuiles := []                  ## par tuile, ses trois finesses
var _bas := PackedFloat32Array()  ## hauteurs extrêmes par tuile
var _haut := PackedFloat32Array()


func _init(vallee: Vallee) -> void:
	v = vallee


func _ready() -> void:
	physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	var hauteurs := ImageTexture.create_from_image(Image.create_from_data(v.n, v.n, false, Image.FORMAT_RF, v.h.to_byte_array()))
	var im := Image.create_from_data(v.n, v.n, false, Image.FORMAT_RGBA8, v.masque)
	im.generate_mipmaps()
	var masque := ImageTexture.create_from_image(im)
	var grain := SolVue.grain()
	sol = {"hauteurs": hauteurs, "masque": masque, "grain": grain}
	fond = ImageTexture.create_from_image(Image.create_from_data(v.n, v.n, false, Image.FORMAT_R8, v.fond))
	_relief()
	_lointain()
	_eau(grain)
	_foret()
	_proche(hauteurs, masque)
	_cabane()


func mat(fichier: String, d: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/%s.gdshader" % fichier)
	for k: String in d:
		m.set_shader_parameter(k, d[k])
	return m


## Carré avec une jupe sur le pourtour.
func tuile(coupes: int, cote := T) -> ArrayMesh:
	var s := PackedVector3Array()
	var f := PackedInt32Array()
	var c := coupes + 3
	for z in c:
		for x in c:
			var bord := x == 0 or z == 0 or x == c - 1 or z == c - 1
			s.append(Vector3(clampi(x - 1, 0, coupes) * cote / coupes, -6.0 if bord else 0.0, clampi(z - 1, 0, coupes) * cote / coupes))
	for z in c - 1:
		for x in c - 1:
			var i := z * c + x
			f.append_array([i, i + 1, i + c, i + 1, i + c + 1, i + c])
	var a := []
	a.resize(Mesh.ARRAY_MAX)
	a[Mesh.ARRAY_VERTEX] = s
	a[Mesh.ARRAY_INDEX] = f
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	return m


func _relief() -> void:
	var mat := mat("vallee", sol)
	var finesses := [[tuile(64), 0.0, PRES], [tuile(32), PRES, MOYEN], [tuile(16), MOYEN, 0.0]]
	for tz in 16:
		for tx in 16:
			var bas := INF
			var haut := -INF
			for z in range(tz * 64, tz * 64 + 65, 4):
				for x in range(tx * 64, tx * 64 + 65, 4):
					bas = minf(bas, v.h[z * v.n + x])
					haut = maxf(haut, v.h[z * v.n + x])
			_bas.append(bas - 7.0)
			_haut.append(haut + 2.0)
			_tuiles.append([])
			for k: Array in finesses:
				var m := MeshInstance3D.new()
				m.mesh = k[0]
				_tuiles[-1].append(m)
				m.material_override = mat
				m.position = Vector3(tx * T - 512.0, 0, tz * T - 512.0)
				m.custom_aabb = AABB(Vector3(0, bas - 7.0, 0), Vector3(T, haut - bas + 9.0, T))
				m.visibility_range_begin = k[1]
				m.visibility_range_end = k[2]
				m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				add_child(m)


## La tuile qui contient ce point laisse voir les cases creusées.
func percer(p: Vector2, m: ShaderMaterial) -> void:
	for t: MeshInstance3D in _tuiles[int((p.y + 512.0) / T) * 16 + int((p.x + 512.0) / T)]:
		t.material_override = m


## Montagnes au-delà de la carte, en un seul maillage.
func _lointain() -> void:
	var c := int(v.info.loin_n)
	var pas: float = v.info.loin_pas
	var o := -(c - 1) * pas / 2.0
	var s := SurfaceTool.new()
	s.begin(Mesh.PRIMITIVE_TRIANGLES)
	for z in c:
		for x in c:
			var y := v.loin[z * c + x]
			var gx := (v.loin[z * c + mini(x + 1, c - 1)] - v.loin[z * c + maxi(x - 1, 0)]) / (2.0 * pas)
			var gz := (v.loin[mini(z + 1, c - 1) * c + x] - v.loin[maxi(z - 1, 0) * c + x]) / (2.0 * pas)
			var n := Vector3(-gx, 1, -gz).normalized()
			var t := fposmod(sin(x * 12.9 + z * 78.2) * 437.5, 1.0)
			var k := Color(0.050, 0.078, 0.036).lerp(Color(0.16, 0.165, 0.075), smoothstep(110.0, 170.0, y + t * 40.0))
			k = k.lerp(Color(0.25, 0.245, 0.235), smoothstep(165.0, 230.0, y + t * 25.0))
			k = k.lerp(Color(0.80, 0.83, 0.88), smoothstep(262.0, 292.0, y + t * 18.0) * smoothstep(0.62, 0.8, n.y))
			s.set_color(k)
			s.set_normal(n)
			s.add_vertex(Vector3(o + x * pas, y, o + z * pas))
	for z in c - 1:
		for x in c - 1:
			var m := Vector2(o + (x + 0.5) * pas, o + (z + 0.5) * pas)
			if maxf(absf(m.x), absf(m.y)) < Vallee.D - pas:
				continue
			var i := z * c + x
			for k: int in [i, i + 1, i + c, i + 1, i + c + 1, i + c]:
				s.add_index(k)
	var mi := MeshInstance3D.new()
	mi.mesh = s.commit()
	mi.material_override = mat("plante", {})
	mi.position.y = -0.6
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)


func _eau(grain: Texture2D) -> void:
	var mat := mat("riviere", {"fond": fond, "grain": grain})
	for q in v.cours.size():
		var c := v.cours[q]
		var n := c.size() / 5
		var large := 8.0 if q == 0 else 1.6   # au-delà du lit : le relief coupe le ruban
		var pas := 4.0 if q == 0 else 3.0
		for debut in range(0, n - 1, 40):     # tronçons, pour n'afficher que l'utile
			var s := SurfaceTool.new()
			s.begin(Mesh.PRIMITIVE_TRIANGLES)
			var fin := mini(debut + 40, n - 1)
			for i in range(debut, fin + 1):
				var a := maxi(i - 1, 0) * 5
				var b := mini(i + 1, n - 1) * 5
				var d := Vector2(c[b] - c[a], c[b + 1] - c[a + 1]).normalized()
				for k: float in [-1.0, -0.5, 0.0, 0.5, 1.0]:
					var t := (c[i * 5 + 3] + large) * k
					s.set_uv(Vector2(t, i * pas))
					s.set_normal(Vector3.UP)
					s.add_vertex(Vector3(c[i * 5] + d.y * t, c[i * 5 + 2], c[i * 5 + 1] - d.x * t))
			for i in fin - debut:
				for k in 4:
					var j := i * 5 + k
					for w: int in [j, j + 5, j + 1, j + 1, j + 5, j + 6]:
						s.add_index(w)
			var m := MeshInstance3D.new()
			m.mesh = s.commit()
			m.material_override = mat
			m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(m)


func _foret() -> void:
	var lots := {}
	for i in range(0, v.arbres.size(), 4):
		var p := Vector2(v.arbres[i], v.arbres[i + 1])
		_ranger(lots, int(v.arbres[i + 3]), p, v.arbres[i + 2], fposmod(p.x * 7.7 + p.y * 3.1, TAU))
	for i in range(0, v.rochers.size(), 4):
		_ranger(lots, 3, Vector2(v.rochers[i], v.rochers[i + 1]), v.rochers[i + 2], v.rochers[i + 3])
	var feuille := mat("plante", {"vent": 1.0})
	var fixe := mat("plante", {})
	# [maillage, début, fin, matériau, ombre] par genre
	var formes := [
		[[Plantes.epicea(8, 12), 0.0, ARBRE, feuille, true], [Plantes.epicea(4, 6), ARBRE, ARBRE2, feuille, false], [Plantes.epicea(1, 4, false), ARBRE2, 0.0, fixe, false]],
		[[Plantes.bouleau(0), 0.0, ARBRE, feuille, true], [Plantes.bouleau(1), ARBRE, ARBRE2, feuille, false], [Plantes.bouleau(2), ARBRE2, 0.0, fixe, false]],
		[[Plantes.buisson(true), 0.0, ARBRE, feuille, true], [Plantes.buisson(false), ARBRE, 260.0, fixe, false]],
		[[Plantes.rocher(), 0.0, 240.0, fixe, true]],
	]
	for cle: Vector3i in lots:
		var tr: Array = lots[cle]
		for f: Array in formes[cle.x]:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.mesh = f[0]
			mm.instance_count = tr.size()
			for i in tr.size():
				mm.set_instance_transform(i, tr[i])
			var n := MultiMeshInstance3D.new()
			n.multimesh = mm
			n.material_override = f[3]
			n.position = Vector3(cle.y * T - 512.0, 0, cle.z * T - 512.0)
			var j := cle.z * 16 + cle.y
			n.custom_aabb = AABB(Vector3(-3, _bas[j], -3), Vector3(T + 6, _haut[j] - _bas[j] + 20.0, T + 6))
			n.visibility_range_begin = f[1]
			n.visibility_range_end = f[2]
			n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if f[4] else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(n)


func _ranger(lots: Dictionary, genre: int, p: Vector2, t: float, angle: float) -> void:
	var cle := Vector3i(genre, clampi(int((p.x + 512.0) / T), 0, 15), clampi(int((p.y + 512.0) / T), 0, 15))
	if not lots.has(cle):
		lots[cle] = []
	var b := Basis(Vector3.UP, angle).scaled(Vector3(t, t, t))
	lots[cle].append(Transform3D(b, Vector3(p.x - cle.y * T + 512.0, v.hauteur(p), p.y - cle.z * T + 512.0)))


## Herbe et galets : le shader les replace autour de la caméra.
func _proche(hauteurs: Texture2D, masque: Texture2D) -> void:
	var alea := RandomNumberGenerator.new()
	alea.seed = 8
	for k: Array in [[Plantes.touffe(), 40.0, 68, false], [Plantes.galet(), 22.0, 52, true]]:
		var c: int = k[2]
		var pas: float = k[1] / c
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = k[0]
		mm.instance_count = c * c
		for i in c * c:
			var e := alea.randf_range(0.6, 1.5) * (alea.randf_range(0.7, 1.8) if k[3] else 1.0)
			var o := Vector3((i % c + alea.randf()) * pas, 0, (i / c + alea.randf()) * pas)
			mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, alea.randf() * TAU).scaled(Vector3(e, e, e)), o))
		var n := MultiMeshInstance3D.new()
		n.multimesh = mm
		proches.append(mat("herbe", {"hauteurs": hauteurs, "masque": masque, "cote": k[1], "galets": k[3]}))
		n.material_override = proches[-1]
		n.custom_aabb = AABB(Vector3(-600, -50, -600), Vector3(1200, 400, 1200))
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(n)


## Cabane de rondins, porte vers la rivière (+x).
func _cabane() -> void:
	var c := Node3D.new()
	c.position = Vector3(v.cabane.x, v.hauteur(v.cabane), v.cabane.y)
	add_child(c)
	var bois := Formes.mat(Color(0.30, 0.20, 0.12), 0.9)
	var bout := Formes.mat(Color(0.42, 0.31, 0.20), 0.9)
	var toit := Formes.mat(Color(0.16, 0.17, 0.12), 1.0)
	var noir := Formes.noir()
	for i in 9:
		var y := 0.12 + i * 0.26
		for x: float in [-1.9, 1.9]:
			Formes.cyl(c, 0.14, 6.3, Vector3(x, y, 0), bois if i % 2 else bout).rotation.x = PI / 2
		for z: float in [-2.9, 2.9]:
			Formes.cyl(c, 0.14, 4.3, Vector3(0, y + 0.13, z), bois if i % 2 else bout).rotation.z = PI / 2
	for z: float in [-2.9, 2.9]:  # pignons
		for i in 5:
			Formes.cyl(c, 0.14, 3.7 - i * 0.75, Vector3(0, 2.5 + i * 0.26, z), bois).rotation.z = PI / 2
	for q: float in [-1.0, 1.0]:
		Formes.boite(c, Vector3(2.75, 0.14, 7.4), Vector3(q * 1.22, 3.12, 0), toit).rotation.z = -q * 0.56
	Formes.boite(c, Vector3(0.12, 1.95, 0.95), Vector3(2.03, 1.0, 0.9), Formes.mat(Color(0.22, 0.13, 0.08), 0.8))
	Formes.boite(c, Vector3(0.14, 0.7, 0.9), Vector3(2.02, 1.45, -1.3), Formes.mat(Color(0.75, 0.55, 0.25), 0.3))
	Formes.boite(c, Vector3(0.16, 0.06, 1.0), Vector3(2.04, 1.45, -1.3), bois)
	Formes.boite(c, Vector3(0.16, 0.8, 0.06), Vector3(2.04, 1.45, -1.3), bois)
	Formes.cyl(c, 0.11, 1.7, Vector3(-0.8, 3.7, -1.6), noir)
	for i in 7:  # tas de bûches
		Formes.cyl(c, 0.12, 0.9, Vector3(2.5, 0.12 + (0.22 if i > 3 else 0.0), 2.0 + (i % 4) * 0.25), bout if i % 2 else bois).rotation.z = PI / 2
