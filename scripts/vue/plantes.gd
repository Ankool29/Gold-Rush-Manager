class_name Plantes
extends RefCounted
## Maillages légers des arbres, buissons, rochers, herbe : couleur par sommet, trois niveaux de détail.

const VERTS := [Color(0.030, 0.062, 0.030), Color(0.085, 0.140, 0.055)]   ## épicéa : cœur, pointes
const FEUILLES := [Color(0.20, 0.20, 0.035), Color(0.34, 0.27, 0.045)]     ## bouleau d'août


static func _outil() -> SurfaceTool:
	var s := SurfaceTool.new()
	s.begin(Mesh.PRIMITIVE_TRIANGLES)
	return s


static func _tri(s: SurfaceTool, p: Array, n: Array, c: Array) -> void:
	for i in 3:
		s.set_color(c[i])
		s.set_normal(n[i])
		s.add_vertex(p[i])


static func _tronc(s: SurfaceTool, r: float, haut: float, cotes: int, c: Color) -> void:
	for i in cotes:
		var a := Vector3(cos(i * TAU / cotes), 0, sin(i * TAU / cotes))
		var b := Vector3(cos((i + 1) * TAU / cotes), 0, sin((i + 1) * TAU / cotes))
		var h := Vector3.UP * haut
		_tri(s, [a * r - Vector3.UP * 0.4, a * r * 0.45 + h, b * r - Vector3.UP * 0.4], [a, a, b], [c, c, c])
		_tri(s, [b * r - Vector3.UP * 0.4, a * r * 0.45 + h, b * r * 0.45 + h], [b, a, b], [c, c, c])


## Épicéa de 11 m, étroit : étages de branches tombantes, découpées.
static func epicea(etages: int, cotes: int, tronc := true) -> ArrayMesh:
	var s := _outil()
	if tronc:
		_tronc(s, 0.17, 5.0, 5, Color(0.10, 0.075, 0.055))
	for e in etages:
		var t := float(e) / etages
		var bas := 2.5 + 7.9 * t   # on passe et on voit sous les branches
		var haut := bas + 10.2 / etages * (1.15 if etages > 2 else 1.0)
		var r := 1.95 * pow(1.0 - t, 0.85) + 0.18
		var cime := Vector3(0, minf(haut, 11.6), 0)
		for i in cotes:
			var p := []
			var m := []
			for k: int in [i, i + 1]:
				var a := (k % cotes) * TAU / cotes + e * 1.7
				var creux := 0.62 if k % 2 and cotes > 5 else 1.0
				var rr := r * creux * (0.9 + 0.2 * sin(k % cotes * 2.3 + e * 4.1))
				p.append(Vector3(cos(a) * rr, bas - 0.35 * creux * r * 0.5, sin(a) * rr))
				m.append(Vector3(cos(a), 0.75, sin(a)).normalized())
			_tri(s, [cime, p[0], p[1]], [Vector3.UP, m[0], m[1]], [VERTS[0], VERTS[1], VERTS[1]])
	return s.commit()


static func _boule(s: SurfaceTool, c: Vector3, r: Vector3, fin: bool, bas: Color, haut: Color, alea: RandomNumberGenerator, bosse := 0.22, facettes := 0.6) -> void:
	var t := (1.0 + sqrt(5.0)) / 2.0
	var v := [Vector3(-1, t, 0), Vector3(1, t, 0), Vector3(-1, -t, 0), Vector3(1, -t, 0), Vector3(0, -1, t), Vector3(0, 1, t),
			Vector3(0, -1, -t), Vector3(0, 1, -t), Vector3(t, 0, -1), Vector3(t, 0, 1), Vector3(-t, 0, -1), Vector3(-t, 0, 1)]
	var f := [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
			3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
	if not fin:  # octaèdre
		v = [Vector3.UP, Vector3.DOWN, Vector3.RIGHT, Vector3.LEFT, Vector3.BACK, Vector3.FORWARD]
		f = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 4, 2, 1, 3, 4, 1, 5, 3, 1, 2, 5]
	for i in v.size():
		v[i] = v[i].normalized() * (1.0 + alea.randf_range(-bosse, bosse))
	for i in range(0, f.size(), 3):
		var p := [v[f[i]], v[f[i + 2]], v[f[i + 1]]]
		var plat: Vector3 = ((p[0] + p[1] + p[2]) as Vector3).normalized()
		var n := []
		var k := []
		var q := []
		for a: Vector3 in p:
			n.append((plat * facettes + a).normalized())
			k.append(bas.lerp(haut, clampf(a.y * 0.5 + 0.5, 0.0, 1.0)))
			q.append(c + a * r)
		_tri(s, q, n, k)


static func bouleau(niveau: int) -> ArrayMesh:
	var s := _outil()
	var alea := RandomNumberGenerator.new()
	alea.seed = 4
	if niveau < 2:
		_tronc(s, 0.12, 6.5, 5 if niveau == 0 else 3, Color(0.62, 0.60, 0.55))
	var b: Color = FEUILLES[0]
	var h: Color = FEUILLES[1]
	if niveau == 0:
		for k: Array in [[Vector3(0.1, 7.2, 0), Vector3(1.5, 1.9, 1.5)], [Vector3(0.9, 5.4, 0.4), Vector3(1.3, 1.2, 1.2)],
				[Vector3(-0.8, 5.0, -0.5), Vector3(1.3, 1.3, 1.2)], [Vector3(-0.2, 4.1, 0.9), Vector3(1.1, 0.9, 1.1)]]:
			_boule(s, k[0], k[1], true, b, h, alea)
	elif niveau == 1:
		_boule(s, Vector3(0, 6.8, 0), Vector3(1.6, 2.2, 1.6), false, b, h, alea)
		_boule(s, Vector3(0, 4.8, 0), Vector3(2.0, 1.4, 2.0), false, b, h, alea)
	else:
		_boule(s, Vector3(0, 6.0, 0), Vector3(1.8, 3.0, 1.8), false, b, h, alea)
	return s.commit()


static func buisson(fin: bool) -> ArrayMesh:
	var s := _outil()
	var alea := RandomNumberGenerator.new()
	alea.seed = 9
	for k: Array in [[Vector3(0, 0.75, 0), Vector3(0.95, 0.85, 0.95)], [Vector3(0.7, 0.5, 0.35), Vector3(0.7, 0.6, 0.65)], [Vector3(-0.55, 0.5, -0.5), Vector3(0.75, 0.6, 0.7)]]:
		_boule(s, k[0], k[1], fin, Color(0.060, 0.085, 0.030), Color(0.17, 0.20, 0.065), alea)
	return s.commit()


static func rocher() -> ArrayMesh:
	var s := _outil()
	var alea := RandomNumberGenerator.new()
	alea.seed = 21
	_boule(s, Vector3(0, 0.18, 0), Vector3(1.0, 0.72, 0.85), true, Color(0.13, 0.125, 0.115), Color(0.33, 0.325, 0.30), alea, 0.16)
	return s.commit()


static func touffe() -> ArrayMesh:
	var s := _outil()
	var alea := RandomNumberGenerator.new()
	alea.seed = 2
	for i in 7:
		var a := alea.randf() * TAU
		var o := Vector3(cos(a), 0, sin(a)) * alea.randf_range(0.02, 0.16)
		var l := Vector3(-sin(a), 0, cos(a)) * 0.022
		var p := o * 2.0 + Vector3.UP * alea.randf_range(0.2, 0.42)
		_tri(s, [o - l, p, o + l], [Vector3.UP, Vector3.UP, Vector3.UP], [Color(0.6, 0.6, 0.6), Color(1.25, 1.25, 1.25), Color(0.6, 0.6, 0.6)])
	return s.commit()


static func galet() -> ArrayMesh:
	var s := _outil()
	var alea := RandomNumberGenerator.new()
	alea.seed = 5
	_boule(s, Vector3.ZERO, Vector3(0.09, 0.05, 0.07), true, Color(0.75, 0.7, 0.62), Color(1.15, 1.08, 0.96), alea, 0.1, 0.0)
	s.index()
	return s.commit()
