class_name Charge
extends RefCounted
## Terre transportée (godet, benne) : volume meuble, part de graviers, or.

var vol := 0.0   ## m³ meubles
var part := 0.0  ## part de graviers (0 à 1)
var or_m := 0.0  ## g par m³ meuble


func ajouter(v: float, p: float, o: float) -> void:
	if v <= 0.0:
		return
	var t := vol + v
	part = (part * vol + p * v) / t
	or_m = (or_m * vol + o * v) / t
	vol = t


## Retire au plus v m³ et renvoie le volume retiré ; la composition ne change pas.
func retirer(v: float) -> float:
	var q := minf(v, vol)
	vol -= q
	if vol < 0.001:
		q += vol
		vol = 0.0
	return q
