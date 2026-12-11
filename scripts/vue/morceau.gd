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
## Couleur de chaque couche quand elle est à nu (fosse, tas, flanc).
const COUCHE_COULEURS := {
	"deblai": Color(0.52, 0.43, 0.33),
	"stock": Color(0.68, 0.6, 0.42),
	"mousse": Color(0.42, 0.45, 0.27),
	"sterile": Color(0.47, 0.35, 0.24),
	"permafrost": Color(0.5, 0.55, 0.62),
	"gravier": Color(0.62, 0.57, 0.47),
	"": Color(0.36, 0.36, 0.4),
}
const TOUNDRA := Color(0.72, 0.68, 0.55)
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
	var i := carte.indice(x, y)
	var base: Color = COULEURS[carte.surface[i]] if carte.surface[i] != Carte.Surface.CREUSE \
		else COUCHE_COULEURS[carte.couche_dessus(i)]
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
		_flanc(carte, i, n, nd, Vector2(x + 1, y), Vector2(x + 1, y + 1), 0.25)
	var ng := carte.niveau(x, y + 1) if y + 1 < carte.taille else 0
	if ng < n:
		_flanc(carte, i, n, ng, Vector2(x, y + 1), Vector2(x + 1, y + 1), 0.45)
	if carte.surface[carte.indice(x, y)] == Carte.Surface.FORET and h % 10 < 6:
		var p := Iso.point(x + 0.5, y + 0.5, n) + Vector2(float(h % 9) - 4.0, float(h / 9 % 5) - 2.0)
		var haut := p + Vector2(0, -18.0 - float(h % 7))
		_tri(p + Vector2(-7, 0), haut, p + Vector2(0, 2), SAPIN_CLAIR)
		_tri(p + Vector2(0, 2), haut, p + Vector2(7, 0), SAPIN_SOMBRE)


## Flanc vertical entre les niveaux haut et bas, découpé en bandes selon les couches de la colonne.
static func _flanc(carte: Carte, i: int, haut: int, bas: int, p1: Vector2, p2: Vector2, ombre: float) -> void:
	var z := (carte.altitude(i) - carte.alt_min) / carte.metres_par_niveau
	for c in Carte.COUCHES:
		var e: float = carte.epaisseurs[c][i] / carte.metres_par_niveau
		if e <= 0.0:
			continue
		_bande(p1, p2, minf(z, haut), maxf(z - e, bas), COUCHE_COULEURS[c].darkened(ombre))
		z -= e
		if z <= bas:
			return
	_bande(p1, p2, minf(z, haut), bas, COUCHE_COULEURS[""].darkened(ombre))


static func _bande(p1: Vector2, p2: Vector2, z1: float, z2: float, col: Color) -> void:
	if z1 > z2:
		_quad(Iso.point(p1.x, p1.y, z1), Iso.point(p2.x, p2.y, z1), Iso.point(p2.x, p2.y, z2), Iso.point(p1.x, p1.y, z2), col)


static func _n(carte: Carte, x: int, y: int) -> int:
	return carte.niveau(clampi(x, 0, carte.taille - 1), clampi(y, 0, carte.taille - 1))


static func _tri(a: Vector2, b: Vector2, c: Vector2, col: Color) -> void:
	_v.append_array([a, b, c])
	_c.append_array([col, col, col])


static func _quad(a: Vector2, b: Vector2, c: Vector2, d: Vector2, col: Color) -> void:
	_tri(a, b, c, col)
	_tri(a, c, d, col)
