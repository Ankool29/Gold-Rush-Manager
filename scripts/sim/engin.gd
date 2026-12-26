class_name Engin
extends RefCounted
## Base des engins : position, assiette sur le terrain, place occupée. Aucun affichage ici.

const LIMITE := 44.0  ## bord du terrain praticable (m)

var sol: Sol
var p: Dictionary
var pos := Vector2.ZERO
var cap := 0.0              ## 0 : vers -Z
var v := 0.0
var y := 0.0
var tangage := 0.0          ## pente avant/arrière (dy/m)
var roulis := 0.0
var chenille_g := 0.0       ## distance défilée
var chenille_d := 0.0
var _pair := false


static func vers(c: float) -> Vector2:
	return Vector2(-sin(c), -cos(c))


func avant() -> Vector2:
	return vers(cap)


## Place occupée au sol : cercles (x, z, rayon).
func cercles() -> Array[Vector3]:
	return []


## Ce que la sauvegarde retient de l'engin.
func champs() -> Array:
	return ["pos", "cap", "y", "tangage", "roulis"]


## Après une reprise de partie : recalculer ce qui se déduit.
func reprendre() -> void:
	v = 0.0


## Amène l'engin à un endroit, vide et à l'arrêt.
func livrer(ou: Vector2) -> void:
	call("replacer")
	pos = ou
	_poser(1.0)


## Terre transportée, à poser au sol si l'engin repart.
func cargaison() -> Charge:
	return null


## Position complète, pour annuler un mouvement en cas de choc.
func etat() -> Array:
	return [pos, cap]


func restaurer(e: Array) -> void:
	pos = e[0]
	cap = e[1]
	v = 0.0


## Engin à l'arrêt, sans conducteur : il suit seulement le terrain.
func reposer(dt: float) -> void:
	v = 0.0
	_poser(1.0 - exp(-12.0 * dt))


func _poser(_k: float) -> void:
	pass


func _suivre(a: Vector3, k: float) -> void:
	y = lerpf(y, a.x, k)
	tangage = lerpf(tangage, a.y, k)
	roulis = lerpf(roulis, a.z, k)


## Assiette d'un châssis : x = hauteur, y = pente avant/arrière, z = pente gauche/droite.
func assiette(ou: Vector2, c: float, voie: float, long: float) -> Vector3:
	var d := vers(c)
	var cote := Vector2(-d.y, d.x) * voie
	var g := 0.0
	var dr := 0.0
	var av := 0.0
	var ar := 0.0
	for i in 5:
		var t := (i - 2) * 0.5
		var hg := sol.hauteur(ou + d * t * long - cote)
		var hd := sol.hauteur(ou + d * t * long + cote)
		g += hg / 5.0
		dr += hd / 5.0
		if i > 2:
			av += (hg + hd) / 4.0
		elif i < 2:
			ar += (hg + hd) / 4.0
	return Vector3((g + dr) * 0.5, clampf((av - ar) / (long * 1.5), -0.9, 0.9), clampf((dr - g) / (voie * 2.0), -0.7, 0.7))
