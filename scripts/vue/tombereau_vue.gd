class_name TombereauVue
extends Node3D
## Le tombereau articulé à l'écran : cabine, châssis arrière et benne qui bascule.

var _cabine := Node3D.new()
var _arriere := Node3D.new()
var _benne := Node3D.new()
var _terre: MeshInstance3D
var _mat_terre := Formes.mat(Color.BROWN, 1.0)


func _ready() -> void:
	var jaune := Formes.jaune()
	var noir := Formes.noir()
	add_child(_cabine)
	Formes.boite(_cabine, Vector3(1.5, 0.5, 3.0), Vector3(0, 0.95, 0), noir)
	Formes.boite(_cabine, Vector3(2.3, 0.95, 1.7), Vector3(0, 1.65, -1.1), jaune)
	Formes.boite(_cabine, Vector3(1.6, 0.6, 0.05), Vector3(0, 1.6, -1.97), noir)
	Formes.boite(_cabine, Vector3(1.5, 1.35, 1.2), Vector3(0, 2.35, 0.25), Formes.verre())
	Formes.boite(_cabine, Vector3(1.65, 0.1, 1.35), Vector3(0, 3.05, 0.25), jaune)
	Formes.boite(_cabine, Vector3(2.8, 0.1, 1.6), Vector3(0, 1.62, -0.1), jaune)
	add_child(_arriere)
	Formes.boite(_arriere, Vector3(1.0, 0.45, 6.3), Vector3(0, 0.95, -0.95), noir)
	for e: Array in [[_cabine, -0.1], [_arriere, -1.0], [_arriere, 1.0]]:
		for x: float in [-1.15, 1.15]:
			Formes.cyl(e[0], 0.82, 0.62, Vector3(x, 0.82, e[1]), noir).rotation.z = PI / 2
			Formes.cyl(e[0], 0.38, 0.66, Vector3(x, 0.82, e[1]), jaune).rotation.z = PI / 2
	# Benne : charnière à l'arrière.
	_arriere.add_child(_benne)
	_benne.position = Vector3(0, 1.72, 2.2)
	Formes.boite(_benne, Vector3(2.7, 0.12, 5.2), Vector3(0, 0.15, -2.2), jaune, 0.04)
	Formes.boite(_benne, Vector3(2.8, 1.5, 0.12), Vector3(0, 0.95, -4.85), jaune)
	for x: float in [-1.4, 1.4]:
		Formes.boite(_benne, Vector3(0.1, 1.35, 5.3), Vector3(x, 0.85, -2.2), jaune)
	var dome := SphereMesh.new()
	dome.radius = 1.0
	dome.height = 2.0
	dome.radial_segments = 16
	dome.rings = 8
	_terre = Formes._placer(_benne, dome, Vector3(0, 0.2, -2.3), _mat_terre, 0.0)


func montrer(e: Tombereau) -> void:
	_cabine.transform = Formes.repere(e.pos, e.y, e.cap, e.tangage, e.roulis)
	_arriere.transform = Formes.repere(e.centre_benne(), e.y2, e.cap2, e.tangage2, e.roulis2)
	_benne.rotation.x = e.angle * 1.15
	var plein: float = e.benne.vol / e.p.benne_m3
	_terre.visible = plein > 0.01
	_terre.scale = Vector3(1.33, (0.25 + 1.75 * plein) * (1.0 - 0.6 * e.angle), 2.0 + 0.5 * plein)
	Formes.teinter(_mat_terre, e.benne.part)
