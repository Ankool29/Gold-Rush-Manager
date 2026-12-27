class_name Rampe
extends RefCounted
## La rampe de lavage : se porte, se pose dans le courant, retient l'or dans son tapis. Aucun affichage ici.

enum { SEC, PROFOND, FAIBLE, BON, FORT }
const AVIS := ["À sec : elle ne lavera pas", "Trop profond", "Courant trop faible : elle s'engorge", "Bon courant", "Courant trop fort : l'or fin part"]

var v: Vallee
var r: Dictionary
var pos := Vector2.ZERO
var cap := 0.0
var portee := false
var courant := SEC          ## avis sur l'endroit où elle est posée
var file := 0.0             ## pelletées qui attendent dans la trémie
var file_or := 0.0
var charge := 0.0           ## pelletées passées depuis le dernier relevé
var tapis := 0.0            ## or retenu (g)
var perdu := 0.0            ## or parti avec les résidus (g)


func _init(vallee: Vallee, reglages: Dictionary) -> void:
	v = vallee
	r = reglages


func juger(p: Vector2) -> int:
	var f := v.profondeur(p)
	var c := v.courant(p).length()
	if f < r.eau_min or c == 0.0:
		return SEC
	if f > r.eau_max:
		return PROFOND
	return FAIBLE if c < r.courant_min else FORT if c > r.courant_max else BON


func poser(p: Vector2, cap_defaut: float) -> void:
	pos = p
	var c := v.courant(p)
	cap = atan2(c.x, c.y) if c != Vector2.ZERO else cap_defaut
	courant = juger(p)
	portee = false


func place() -> int:
	return floori(r.tremie - file) if courant != SEC else 0


func verser(pelletees: float, g: float) -> void:
	file += pelletees
	file_or += g


## Pelletées que le tapis supporte avant de laisser filer l'or.
func capacite() -> float:
	return r.tapis * (0.5 if courant == FAIBLE else 1.0)


func rendement() -> float:
	var k: float = r.rendement_faible if courant == FAIBLE else r.rendement_fort if courant == FORT else r.rendement
	return k * clampf(1.0 - (charge - capacite()) / capacite(), 0.3, 1.0)


func avancer(dt: float) -> void:
	if file <= 0.0 or portee:
		return
	var n := minf(dt / r.pelletee_s, file)
	var g := file_or * n / file
	var garde := g * rendement()
	tapis += garde
	perdu += g - garde
	file_or -= g
	file -= n
	charge += n
	if file < 0.0001:
		file = 0.0
		file_or = 0.0


func relever() -> float:
	var g := tapis
	tapis = 0.0
	charge = 0.0
	return g


func etat() -> Dictionary:
	return {"pos": pos, "cap": cap, "portee": portee, "courant": courant, "file": file, "file_or": file_or, "charge": charge, "tapis": tapis, "perdu": perdu}


func restaurer(d: Dictionary) -> void:
	for k: String in d:
		set(k, d[k])
