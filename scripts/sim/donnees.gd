class_name Donnees
extends RefCounted
## Lit les valeurs de jeu dans data/<nom>.json.

static func charger(nom: String) -> Dictionary:
	var f := FileAccess.open("res://data/%s.json" % nom, FileAccess.READ)
	return JSON.parse_string(f.get_as_text())
