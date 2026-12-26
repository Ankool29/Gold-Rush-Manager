class_name UsineVue
extends Node3D
## L'usine à l'écran : grille de trémie, tapis montant, tambour, table à tapis, sortie des résidus, bassin.

var _tambour := Node3D.new()
var _chute: MeshInstance3D
var _jet: MeshInstance3D
var _mat_or := Formes.mat(Color(0.2, 0.3, 0.2), 0.6)
var _mat_chute := Formes.mat(Color(0.5, 0.42, 0.32), 1.0)


func _ready() -> void:
	var bleu := Formes.mat(Color(0.16, 0.36, 0.52), 0.5)
	var gris := Formes.mat(Color(0.42, 0.43, 0.45), 0.6, 0.3)
	var noir := Formes.noir()
	var jaune := Formes.jaune()
	var eau := Formes.mat(Color(0.22, 0.42, 0.45), 0.08, 0.2)
	# Trémie au ras du sol (origine du nœud : son centre)
	Formes.boite(self, Vector3(5.4, 0.06, 4.2), Vector3(0, 0.03, 0), noir)
	for x in 9:
		Formes.boite(self, Vector3(0.12, 0.12, 4.2), Vector3(-2.4 + x * 0.6, 0.08, 0), gris)
	for x: float in [-2.75, 2.75]:
		Formes.boite(self, Vector3(0.2, 0.35, 4.4), Vector3(x, 0.17, 0), jaune)
	Formes.boite(self, Vector3(5.7, 0.9, 0.25), Vector3(0, 0.45, 2.25), jaune)
	# Tapis montant
	Formes.boite(self, Vector3(1.2, 0.2, 5.6), Vector3(0, 2.3, 4.6), noir, -0.72)
	Formes.boite(self, Vector3(0.2, 2.8, 0.2), Vector3(0, 1.4, 5.0), gris)
	# Tambour et bâti
	for z: float in [6.6, 13.0]:
		for x: float in [-1.3, 1.3]:
			Formes.boite(self, Vector3(0.25, 3.0, 0.25), Vector3(x, 1.5, z), bleu)
	Formes.boite(self, Vector3(2.9, 0.25, 7.0), Vector3(0, 2.7, 9.8), bleu)
	add_child(_tambour)
	_tambour.position = Vector3(0, 3.9, 9.8)
	Formes.cyl(_tambour, 1.05, 6.4, Vector3.ZERO, gris).rotation.x = PI / 2
	for z: float in [-2.6, 0.0, 2.6]:
		Formes.cyl(_tambour, 1.15, 0.25, Vector3(0, 0, z), jaune).rotation.x = PI / 2
	for a in 4:
		var b := Formes.boite(_tambour, Vector3(0.12, 0.12, 6.2), Vector3.ZERO, noir)
		b.position = Vector3(cos(a * PI / 2), sin(a * PI / 2), 0) * 1.05
	# Table à tapis : elle dore quand l'or s'accumule
	Formes.boite(self, Vector3(1.7, 0.2, 7.0), Vector3(-2.3, 1.55, 10.5), bleu, 0.09)
	Formes.boite(self, Vector3(1.4, 0.06, 6.8), Vector3(-2.3, 1.68, 10.5), _mat_or, 0.09)
	for x: float in [-3.1, -1.5]:
		Formes.boite(self, Vector3(0.1, 0.4, 7.0), Vector3(x, 1.75, 10.5), bleu, 0.09)
	_jet = Formes.boite(self, Vector3(1.3, 0.03, 6.8), Vector3(-2.3, 1.74, 10.5), eau, 0.09)
	for z: float in [7.6, 13.4]:
		Formes.boite(self, Vector3(1.6, 1.4, 0.15), Vector3(-2.3, 0.7, z), gris)
	# Sortie des résidus
	Formes.boite(self, Vector3(1.0, 0.18, 6.0), Vector3(0, 3.2, 16.4), noir, -0.16)
	Formes.boite(self, Vector3(0.2, 3.0, 0.2), Vector3(0, 1.5, 15.2), gris)
	_chute = Formes.boite(self, Vector3(0.6, 1.0, 0.5), Vector3(0, 3.0, 19.4), _mat_chute)
	# Bassin et pompe
	Formes.cyl(self, 3.0, 0.08, Vector3(6.2, 0.05, 9.5), eau).scale = Vector3(1, 1, 1.5)
	Formes.boite(self, Vector3(1.0, 0.8, 1.2), Vector3(3.4, 0.4, 9.5), jaune)
	Formes.cyl(self, 0.1, 2.6, Vector3(2.1, 1.9, 9.5), gris).rotation.z = 0.7


func montrer(u: Usine, sol_y: float) -> void:
	position = Vector3(u.p.x, 0, u.p.z_tremie)
	if u.marche:
		_tambour.rotation.z = wrapf(_tambour.rotation.z + 0.02 + u.debit * 0.004, -PI, PI)
		Formes.teinter(_mat_chute, u.tremie.part)
	_chute.visible = u.marche
	_jet.visible = u.marche
	# La chute descend du tapis jusqu'au sommet du tas.
	var haut := maxf(3.6 - sol_y, 0.1)
	_chute.position.y = 3.6 - haut / 2
	_chute.scale.y = haut
	_mat_or.set_shader_parameter("couleur", Color(0.16, 0.26, 0.18).lerp(Color(0.95, 0.74, 0.2), clampf(u.tapis / u.p.tapis_g, 0.0, 1.0)))


## Boîte à toucher pour ouvrir le panneau.
func zone() -> AABB:
	return AABB(position + Vector3(-3.5, 0, 3.0), Vector3(7, 5.2, 13))
