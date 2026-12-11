class_name TerrainVue
extends Node2D
## Dessine seulement les morceaux de carte proches de la caméra.

const PAR_IMAGE := 4  # morceaux construits au plus par image, pour éviter les à-coups

var carte: Carte
var m := 32
var morceaux := {}  # Vector2i -> MeshInstance2D
var a_refaire := {}  # morceaux dont la carte a changé


func afficher(c: Carte, taille_morceau: int) -> void:
	for mi: MeshInstance2D in morceaux.values():
		mi.queue_free()
	morceaux.clear()
	carte = c
	m = taille_morceau
	a_refaire.clear()
	carte.case_modifiee.connect(_case_modifiee)


## Une case change : son morceau, et celui des voisines arrière dont le flanc en dépend.
func _case_modifiee(x: int, y: int) -> void:
	for p: Vector2i in [Vector2i(x, y), Vector2i(x - 1, y), Vector2i(x, y - 1)]:
		if p.x >= 0 and p.y >= 0:
			a_refaire[p / m] = true


func mettre_a_jour(vue: Rect2) -> void:
	var nb := carte.taille / m
	var construits := 0
	for k: Vector2i in a_refaire.keys():
		if morceaux.has(k):
			morceaux[k].mesh = Morceau.construire(carte, k.x, k.y, m)
		a_refaire.erase(k)
	for cx in nb:
		for cy in nb:
			var k := Vector2i(cx, cy)
			var visible := _bornes(cx, cy).intersects(vue)
			if visible and not morceaux.has(k) and construits < PAR_IMAGE:
				var mi := MeshInstance2D.new()
				mi.mesh = Morceau.construire(carte, cx, cy, m)
				mi.z_index = cx + cy
				add_child(mi)
				morceaux[k] = mi
				construits += 1
			elif not visible and morceaux.has(k):
				morceaux[k].queue_free()
				morceaux.erase(k)


func _bornes(cx: int, cy: int) -> Rect2:
	var gauche := Iso.point(cx * m, (cy + 1) * m, 0).x
	var droite := Iso.point((cx + 1) * m, cy * m, 0).x
	var haut := Iso.point(cx * m, cy * m, carte.niveau_max).y - 30.0
	var bas := Iso.point((cx + 1) * m, (cy + 1) * m, 0).y
	return Rect2(gauche, haut, droite - gauche, bas - haut)
