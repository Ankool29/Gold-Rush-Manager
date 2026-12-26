class_name BulldozerVue
extends Node3D
## Le bulldozer à l'écran, assemblé en formes simples (peu de triangles).

const ECHELLE := 1.32  ## modèle dessiné pour un engin plus petit

var _bras := Node3D.new()
var _lame := Node3D.new()
var _mat_g: ShaderMaterial
var _mat_d: ShaderMaterial


func _ready() -> void:
	var jaune := Formes.jaune()
	var noir := Formes.noir()
	var acier := Formes.acier()
	var verre := Formes.verre()
	_mat_g = Formes.chenille(self, -1.0)
	_mat_d = Formes.chenille(self, 1.0)
	Formes.boite(self, Vector3(1.35, 0.55, 2.7), Vector3(0, 0.75, 0.05), noir)
	Formes.boite(self, Vector3(1.15, 0.75, 1.45), Vector3(0, 1.32, -0.75), jaune)
	Formes.boite(self, Vector3(0.95, 0.55, 0.04), Vector3(0, 1.30, -1.49), noir)
	Formes.boite(self, Vector3(1.75, 0.25, 1.35), Vector3(0, 1.12, 0.7), jaune)
	Formes.boite(self, Vector3(1.25, 0.95, 1.05), Vector3(0, 1.72, 0.6), verre)
	for x: float in [-0.62, 0.62]:
		for z: float in [0.08, 1.12]:
			Formes.boite(self, Vector3(0.09, 1.0, 0.09), Vector3(x, 1.72, z), jaune)
	Formes.boite(self, Vector3(1.5, 0.1, 1.3), Vector3(0, 2.26, 0.6), jaune)
	Formes.cyl(self, 0.06, 0.7, Vector3(0.35, 1.95, -0.6), noir)
	add_child(_bras)
	_bras.position.y = 0.42
	add_child(_lame)
	for x: float in [-1.4, 1.4]:
		Formes.boite(_bras, Vector3(0.12, 0.2, 2.3), Vector3(x, 0, -1.15), jaune)
	# Lame bombée : trois panneaux.
	Formes.boite(_lame, Vector3(3.3, 0.42, 0.08), Vector3(0, 0.20, -2.30), acier, -0.30)
	Formes.boite(_lame, Vector3(3.3, 0.42, 0.08), Vector3(0, 0.59, -2.24), jaune, 0.0)
	Formes.boite(_lame, Vector3(3.3, 0.36, 0.08), Vector3(0, 0.94, -2.30), jaune, 0.35)
	for x: float in [-1.65, 1.65]:
		Formes.boite(_lame, Vector3(0.05, 1.05, 0.3), Vector3(x, 0.55, -2.32), jaune)


func montrer(e: Bulldozer) -> void:
	transform = Formes.repere(e.pos, e.y, e.cap, e.tangage, e.roulis, ECHELLE)
	# La lame monte droite ; seuls les bras pivotent.
	var bord := e.course() / ECHELLE
	_lame.position.y = bord
	_bras.rotation.x = clampf(bord / 2.3, -0.6, 0.6)
	_mat_g.set_shader_parameter("defile", e.chenille_g / ECHELLE)
	_mat_d.set_shader_parameter("defile", e.chenille_d / ECHELLE)
