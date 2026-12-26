class_name PelleVue
extends Node3D
## La pelle à l'écran : châssis incliné, tourelle, bras calculé depuis la pointe du godet.

var _chassis := Node3D.new()
var _tour := Node3D.new()
var _godet := Node3D.new()
var _terre: MeshInstance3D
var _mat_terre := Formes.mat(Color.BROWN, 1.0)
var _mat_g: ShaderMaterial
var _mat_d: ShaderMaterial
var _barres: Array[MeshInstance3D] = []
var _pli := 0.0  ## orientation du godet, lissée


func _ready() -> void:
	var jaune := Formes.jaune()
	var noir := Formes.noir()
	var acier := Formes.acier()
	add_child(_chassis)
	_mat_g = Formes.chenille(_chassis, -1.35, 0.65, 0.9, 3.6)
	_mat_d = Formes.chenille(_chassis, 1.35, 0.65, 0.9, 3.6)
	Formes.boite(_chassis, Vector3(2.2, 0.4, 2.4), Vector3(0, 0.75, 0), noir)
	Formes.cyl(_chassis, 0.9, 0.35, Vector3(0, 1.1, 0), noir)
	add_child(_tour)
	Formes.boite(_tour, Vector3(2.8, 0.3, 4.2), Vector3(0, 1.4, 0.7), noir)
	Formes.boite(_tour, Vector3(2.8, 1.15, 2.0), Vector3(0, 2.1, 1.8), jaune)
	Formes.boite(_tour, Vector3(1.0, 0.8, 1.7), Vector3(0.9, 1.95, -0.1), jaune)
	Formes.boite(_tour, Vector3(1.0, 1.6, 1.7), Vector3(-0.9, 2.35, -0.25), Formes.verre())
	Formes.boite(_tour, Vector3(1.1, 0.1, 1.8), Vector3(-0.9, 3.2, -0.25), jaune)
	Formes.cyl(_tour, 0.08, 0.7, Vector3(0.9, 2.95, 1.6), noir)
	for e: Vector2 in [Vector2(0.55, 0.75), Vector2(0.5, 0.65), Vector2(0.4, 0.55), Vector2(0.18, 0.18), Vector2(0.16, 0.16)]:
		_barres.append(Formes.boite(_tour, Vector3(e.x, e.y, 1.0), Vector3.ZERO, acier if e.x < 0.3 else jaune))
	# Godet : origine au poignet, pointe vers -Y, ouverture vers l'arrière (+Z = vers la pelle).
	_tour.add_child(_godet)
	Formes.boite(_godet, Vector3(1.7, 1.35, 0.08), Vector3(0, -0.75, -0.55), noir, 0.25)
	Formes.boite(_godet, Vector3(1.7, 0.08, 0.95), Vector3(0, -0.15, -0.25), noir)
	for x: float in [-0.85, 0.85]:
		Formes.boite(_godet, Vector3(0.06, 1.2, 0.9), Vector3(x, -0.72, -0.2), noir)
	for x: float in [-0.68, -0.23, 0.23, 0.68]:
		Formes.boite(_godet, Vector3(0.14, 0.35, 0.1), Vector3(x, -1.5, -0.3), acier, 0.5)
	_terre = Formes.boite(_godet, Vector3(1.6, 1.1, 0.95), Vector3(0, -0.7, -0.05), _mat_terre)


func montrer(e: Pelle) -> void:
	_chassis.transform = Formes.repere(e.pos, e.y, e.cap, e.tangage, e.roulis)
	_mat_g.set_shader_parameter("defile", e.chenille_g)
	_mat_d.set_shader_parameter("defile", e.chenille_d)
	_tour.transform = Transform3D(Basis(Vector3.UP, e.cap_cabine()), Vector3(e.pos.x, e.y, e.pos.y))
	# Godet : ouvert pour vider, droit pour creuser, refermé quand il porte.
	var but := 0.15
	if e.vide:
		but = -0.9
	elif e.godet.vol > 0.1 and not e.creuse:
		but = 1.15
	_pli = move_toward(_pli, but, 0.05)
	var pointe := Vector2(e.portee, e.haut)
	var poignet := pointe + Vector2(sin(_pli), cos(_pli)) * 1.55
	var axe := Pelle.AXE
	var d := clampf(axe.distance_to(poignet), 2.9, Pelle.FLECHE + Pelle.BALANCIER - 0.01)
	var a := acos(clampf((Pelle.FLECHE ** 2 + d * d - Pelle.BALANCIER ** 2) / (2.0 * Pelle.FLECHE * d), -1.0, 1.0))
	var base := (poignet - axe).angle()
	var coude := axe + Vector2.from_angle(base + a) * Pelle.FLECHE
	var bosse := axe.lerp(coude, 0.5) + (coude - axe).normalized().orthogonal() * -0.9
	if bosse.y < axe.lerp(coude, 0.5).y:
		bosse = axe.lerp(coude, 0.5) * 2.0 - bosse
	_barre(0, axe, bosse)
	_barre(1, bosse, coude)
	_barre(2, coude + (coude - poignet).normalized() * 0.7, poignet)
	_barre(3, axe + Vector2(0.7, -0.5), bosse)
	_barre(4, bosse + Vector2(0, 0.5), coude + (coude - poignet).normalized() * 0.6)
	_godet.position = Vector3(0, poignet.y, -poignet.x)
	_godet.rotation.x = -_pli
	var plein: float = e.godet.vol / e.p.godet_m3
	_terre.visible = plein > 0.03
	_terre.scale = Vector3(1, 1, maxf(plein, 0.05))
	Formes.teinter(_mat_terre, e.godet.part)


func _barre(i: int, a: Vector2, b: Vector2) -> void:
	var m := (a + b) * 0.5
	var v := b - a
	_barres[i].transform = Transform3D(Basis(Vector3.RIGHT, v.angle()) * Basis.from_scale(Vector3(1, 1, v.length())), Vector3(0, m.y, -m.x))
