class_name PiquetsVue
extends Node3D
## Piquets de prospection : un ruban dont la couleur dit la richesse de l'essai.

var _fait := []


static func couleur(g: float) -> Color:
	return Color(0.55, 0.55, 0.55) if g < 0.012 else Color(0.25, 0.45, 0.85) if g < 0.03 else Color(0.95, 0.75, 0.10) if g < 0.06 else Color(0.90, 0.18, 0.10)


func montrer(vallee: Vallee, piquets: Array) -> void:
	if piquets == _fait:
		return
	_fait = piquets.duplicate()
	for n in get_children():
		n.queue_free()
	for q: Array in piquets:
		var n := Node3D.new()
		n.position = Vector3(q[0].x, vallee.hauteur(q[0]), q[0].y)
		add_child(n)
		Formes.boite(n, Vector3(0.05, 1.3, 0.05), Vector3(0, 0.5, 0), Formes.mat(Color(0.62, 0.46, 0.28), 0.9))
		Formes.boite(n, Vector3(0.07, 0.12, 0.07), Vector3(0, 1.02, 0), Formes.mat(couleur(q[2]), 0.8))
