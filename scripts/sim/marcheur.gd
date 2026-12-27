class_name Marcheur
extends RefCounted
## Le personnage : marche, course, pentes et eau. Aucun affichage ici.

const MARCHE := 1.6      ## m/s
const COURSE := 4.2
const PENTE_MAX := 1.0   ## 45°
const GUE := 0.85        ## profondeur franchissable (m)
const RAYON := 0.35

var vallee: Vallee
var pos := Vector2.ZERO
var vit := Vector2.ZERO
var y := 0.0             ## hauteur des pieds, lissée
var poids := 0.0         ## part de l'allure perdue à porter
var foulee := 0.0        ## avancée du pas (rad), pour le balancement


func _init(v: Vallee) -> void:
	vallee = v
	poser(v.cabane + Vector2(4.5, 1.5))


func poser(p: Vector2) -> void:
	pos = vallee.degager(p.clampf(-Vallee.BORD, Vallee.BORD), RAYON)
	vit = Vector2.ZERO
	y = _pied(pos)


## Sous l'eau, on marche sur le fond.
func _pied(p: Vector2) -> float:
	return vallee.hauteur(p)


## `ordre` : direction dans le monde, longueur = poussée du manche (0 à 1). À fond, il court.
func avancer(dt: float, ordre: Vector2) -> void:
	var f := minf(ordre.length(), 1.0)
	var vise := Vector2.ZERO
	if f > 0.05:
		var d := ordre.normalized()
		var allure := MARCHE * minf(f / 0.8, 1.0) if f < 0.9 else COURSE
		var montee := (vallee.hauteur(pos + d * 0.8) - vallee.hauteur(pos)) / 0.8
		allure *= 1.0 - 0.55 * clampf(montee, 0.0, 1.0)
		allure *= 1.0 - poids
		allure *= 1.0 - 0.6 * clampf(vallee.profondeur(pos) / GUE, 0.0, 1.0)
		vise = d * allure
	vit = vit.move_toward(vise, 12.0 * dt)
	if vit.length() < 0.01:
		vit = Vector2.ZERO
	else:
		var avant := pos
		for v: Vector2 in [vit, Vector2(vit.x, 0), Vector2(0, vit.y)]:  # sinon, glisser le long
			var q := vallee.degager(pos + v * dt, RAYON).clampf(-Vallee.BORD, Vallee.BORD)
			if _passe(pos, q):
				pos = q
				break
		foulee = fmod(foulee + avant.distance_to(pos) * (4.2 - 1.9 * _elan()), TAU)
	y = lerpf(y, _pied(pos), 1.0 - exp(-14.0 * dt))


func _elan() -> float:
	return clampf(vit.length() / COURSE, 0.0, 1.0)


## Déplacement de la tête (m) : x de côté, y en hauteur. S'éteint à l'arrêt.
func balancement() -> Vector2:
	return Vector2(sin(foulee) * 0.022, sin(foulee * 2.0) * 0.032) * smoothstep(0.0, 0.35, _elan())


func _passe(a: Vector2, b: Vector2) -> bool:
	var d := b - a
	if d.length() < 0.0001:
		return false
	var devant := a + d.normalized() * 0.5
	# On sort toujours de son propre trou
	var raide := 1.8 if vallee.fouille and vallee.fouille.profondeur(a) > 0.03 else PENTE_MAX
	if (vallee.hauteur(devant) - vallee.hauteur(a)) / 0.5 > raide:
		return false
	var f := vallee.profondeur(b)
	return f < GUE or f < vallee.profondeur(a)
