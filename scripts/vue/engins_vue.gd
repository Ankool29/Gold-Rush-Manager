class_name EnginsVue
extends Node2D
## Engins provisoires dessinés par code : boîtes isométriques orientées dans leur direction.

const JAUNE := Color(0.95, 0.75, 0.15)
const NOIR := Color(0.15, 0.15, 0.15)

var monde: Monde


func _process(_d: float) -> void:
	queue_redraw()


func _draw() -> void:
	if monde == null:
		return
	var c := monde.carte
	# Pelle : caisse tournée vers le tombereau, avec un bras.
	var pp := Vector2(monde.pelle) + Vector2(0.5, 0.5)
	var np := float(c.niveau(monde.pelle.x, monde.pelle.y))
	var vers := (monde.tombereau.pos - pp)
	vers = vers.normalized() if vers.length() > 0.1 else Vector2(1, 0)
	_boite(pp, vers, 1.1, 0.9, np, 1.2, NOIR)
	_boite(pp, vers, 0.9, 0.9, np + 1.2, 2.2, JAUNE)
	var epaule := Iso.point(pp.x, pp.y, np + 3.4)
	var godet := Iso.point(pp.x + vers.x * 1.6, pp.y + vers.y * 1.6, np + 1.0)
	draw_line(epaule, godet, JAUNE.darkened(0.2), 4.0)
	draw_circle(godet, 4.0, NOIR)
	# Tombereau : cabine à l'avant, benne à l'arrière (remplie selon la charge).
	var t := monde.tombereau
	var nt := float(c.niveau(t.case_actuelle().x, t.case_actuelle().y))
	var d := t.direction
	_boite(t.pos + d * 0.55, d, 0.5, 0.7, nt, 2.4, JAUNE)
	_boite(t.pos - d * 0.25, d, 1.0, 0.8, nt, 2.0, JAUNE.darkened(0.1))
	if t.charge > 0.0:
		var plein: Color = Morceau.COUCHE_COULEURS["gravier" if t.categorie == "gravier" else "sterile"]
		_boite(t.pos - d * 0.25, d, 0.85, 0.65, nt + 2.0, 0.4 * t.charge / t.capacite + 0.1, plein)


## Boîte posée au niveau `sol`, longue de `l` cases dans la direction `d`, large de `w`, haute de `h` niveaux.
func _boite(centre: Vector2, d: Vector2, l: float, w: float, sol: float, h: float, col: Color) -> void:
	var n := Vector2(-d.y, d.x)
	var coins := [centre + d * l * 0.5 + n * w * 0.5, centre + d * l * 0.5 - n * w * 0.5,
		centre - d * l * 0.5 - n * w * 0.5, centre - d * l * 0.5 + n * w * 0.5]
	for k in 4:
		var a: Vector2 = coins[k]
		var b: Vector2 = coins[(k + 1) % 4]
		var normale: Vector2 = (a + b) * 0.5 - centre
		if normale.x + normale.y > 0.0:  # face tournée vers le joueur
			draw_colored_polygon(PackedVector2Array([Iso.point(a.x, a.y, sol + h), Iso.point(b.x, b.y, sol + h),
				Iso.point(b.x, b.y, sol), Iso.point(a.x, a.y, sol)]), col.darkened(0.35 if normale.x > normale.y else 0.2))
	var dessus := PackedVector2Array()
	for p: Vector2 in coins:
		dessus.append(Iso.point(p.x, p.y, sol + h))
	draw_colored_polygon(dessus, col)


## Engin sous un point du monde : "pelle", "tombereau" ou "".
func engin_sous(p: Vector2) -> String:
	var c := monde.carte
	var t := monde.tombereau
	if p.distance_to(Iso.point(t.pos.x, t.pos.y, c.niveau(t.case_actuelle().x, t.case_actuelle().y) + 2)) < 40.0:
		return "tombereau"
	var pp := Vector2(monde.pelle) + Vector2(0.5, 0.5)
	if p.distance_to(Iso.point(pp.x, pp.y, c.niveau(monde.pelle.x, monde.pelle.y) + 2)) < 40.0:
		return "pelle"
	return ""
