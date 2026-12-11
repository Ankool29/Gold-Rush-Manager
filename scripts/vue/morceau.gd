class_name Morceau
extends RefCounted
## Construit le maillage d'un morceau de carte : dessus des cases, flancs, arbres.
## Tuiles provisoires dessinées par code, en attendant les graphismes PixelLab.

const COULEURS := {
	Carte.Surface.FORET: Color(0.24, 0.36, 0.2),
	Carte.Surface.MOUSSE: Color(0.55, 0.56, 0.33),
	Carte.Surface.GRAVIER: Color(0.62, 0.58, 0.5),
	Carte.Surface.EAU: Color(0.27, 0.47, 0.66),
}
const TOUNDRA := Color(0.72, 0.68, 0.55)
const TERRE := Color(0.46, 0.34, 0.24)
const SAPIN_CLAIR := Color(0.16, 0.3, 0.17)
const SAPIN_SOMBRE := Color(0.1, 0.2, 0.12)

static var _v := PackedVector2Array()
static var _c := PackedColorArray()


static func construire(carte: Carte, cx: int, cy: int, m: int) -> ArrayMesh:
	_v = PackedVector2Array()
	_c = PackedColorArray()
	# Diagonale par diagonale, de l'arrière vers l'avant, pour que l'avant recouvre l'arrière.
	for s in 2 * m - 1:
		for lx in range(maxi(0, s - m + 1), mini(s, m - 1) + 1):
			_case(carte, cx * m + lx, cy * m + s - lx)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = _v
	arrays[Mesh.ARRAY_COLOR] = _c
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


static func _case(carte: Carte, x: int, y: int) -> void:
	var n := carte.niveau(x, y)
	var h := absi(hash(Vector2i(x, y) + Vector2i(carte.graine, 0)))
	# Ombrage du relief, lumière venant de la gauche de l'écran.
	var pente := _n(carte, x + 1, y) - _n(carte, x - 1, y) + _n(carte, x, y - 1) - _n(carte, x, y + 1)
	var k := 0.94 + float(h % 13) / 100.0 + clampf(pente * 0.09, -0.35, 0.35)
	var base: Color = COULEURS[carte.surface[carte.indice(x, y)]]
	# Les hauteurs tirent vers la toundra claire : le fond de vallée se lit d'un coup d'œil.
	base = base.lerp(TOUNDRA, pow(float(n) / maxf(carte.niveau_max, 1.0), 1.5) * 0.45)
	base = Color(base.r * k, base.g * k, base.b * k)
	var a := Iso.point(x, y, n)
	var b := Iso.point(x + 1, y, n)
	var c := Iso.point(x + 1, y + 1, n)
	var d := Iso.point(x, y + 1, n)
	_quad(a, b, c, d, base)
	# Flancs vers l'avant, jusqu'à la hauteur de la case voisine (bord de carte : jusqu'à 0).
	var nd := carte.niveau(x + 1, y) if x + 1 < carte.taille else 0
	if nd < n:
		_quad(b, c, Iso.point(x + 1, y + 1, nd), Iso.point(x + 1, y, nd), TERRE.darkened(0.25))
	var ng := carte.niveau(x, y + 1) if y + 1 < carte.taille else 0
	if ng < n:
		_quad(d, c, Iso.point(x + 1, y + 1, ng), Iso.point(x, y + 1, ng), TERRE.darkened(0.45))
	if carte.surface[carte.indice(x, y)] == Carte.Surface.FORET and h % 10 < 6:
		var p := Iso.point(x + 0.5, y + 0.5, n) + Vector2(float(h % 9) - 4.0, float(h / 9 % 5) - 2.0)
		var haut := p + Vector2(0, -18.0 - float(h % 7))
		_tri(p + Vector2(-7, 0), haut, p + Vector2(0, 2), SAPIN_CLAIR)
		_tri(p + Vector2(0, 2), haut, p + Vector2(7, 0), SAPIN_SOMBRE)


static func _n(carte: Carte, x: int, y: int) -> int:
	return carte.niveau(clampi(x, 0, carte.taille - 1), clampi(y, 0, carte.taille - 1))


static func _tri(a: Vector2, b: Vector2, c: Vector2, col: Color) -> void:
	_v.append_array([a, b, c])
	_c.append_array([col, col, col])


static func _quad(a: Vector2, b: Vector2, c: Vector2, d: Vector2, col: Color) -> void:
	_tri(a, b, c, col)
	_tri(a, c, d, col)
