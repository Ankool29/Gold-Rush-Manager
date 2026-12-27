class_name OutilsVue
extends Node3D
## La pelle dans les mains, le repère au sol et la rampe de lavage.

var p: Prospecteur
var cam: Camera3D
var _pelle := Node3D.new()
var _repere := MeshInstance3D.new()
var _rampe := Node3D.new()
var _tas: MeshInstance3D
var _eau: MeshInstance3D
var _sable: MeshInstance3D


func _init(pro: Prospecteur, camera: Camera3D) -> void:
	p = pro
	cam = camera


func _ready() -> void:
	physics_interpolation_mode = PHYSICS_INTERPOLATION_MODE_OFF
	var bois := Formes.mat(Color(0.50, 0.36, 0.21), 0.85)
	var fer := Formes.mat(Color(0.34, 0.35, 0.36), 0.45, 0.6)
	# Pelle : le manche va vers le joueur (+z), le fer au bout
	Formes.cyl(_pelle, 0.017, 1.05, Vector3(0, 0, 0.35), bois).rotation.x = PI / 2
	Formes.boite(_pelle, Vector3(0.20, 0.012, 0.26), Vector3(0, -0.01, -0.28), fer)
	for x: float in [-0.1, 0.1]:
		Formes.boite(_pelle, Vector3(0.012, 0.035, 0.24), Vector3(x, 0.01, -0.27), fer)
	_tas = Formes.boite(_pelle, Vector3(0.17, 0.06, 0.2), Vector3(0, 0.03, -0.28), Formes.mat(Color(0.30, 0.25, 0.19), 1.0))
	for n in _pelle.get_children():
		(n as GeometryInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cam.add_child(_pelle)
	var t := TorusMesh.new()
	t.inner_radius = 0.24
	t.outer_radius = 0.27
	t.rings = 28
	t.ring_segments = 3
	_repere.mesh = t
	_repere.material_override = Formes.mat(Color(1.0, 0.86, 0.45), 1.0)
	_repere.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_repere)
	# Rampe de 1,5 m : la tête en -z, l'eau coule vers +z
	Formes.boite(_rampe, Vector3(0.42, 0.025, 1.5), Vector3(0, 0, 0), bois)
	for x: float in [-0.2, 0.2]:
		Formes.boite(_rampe, Vector3(0.025, 0.17, 1.5), Vector3(x, 0.08, 0), bois)
		Formes.boite(_rampe, Vector3(0.02, 0.17, 0.34), Vector3(x * 1.3, 0.08, -0.88), bois).rotation.y = signf(x) * 0.4
	Formes.boite(_rampe, Vector3(0.37, 0.012, 1.2), Vector3(0, 0.018, 0.1), Formes.mat(Color(0.10, 0.16, 0.11), 1.0))
	for i in 9:
		Formes.boite(_rampe, Vector3(0.38, 0.03, 0.018), Vector3(0, 0.03, -0.4 + i * 0.125), fer)
	_sable = Formes.boite(_rampe, Vector3(0.36, 0.02, 1.15), Vector3(0, 0.026, 0.1), Formes.mat(Color(0.07, 0.065, 0.06), 1.0))
	_eau = Formes.boite(_rampe, Vector3(0.375, 0.01, 1.48), Vector3(0, 0.065, 0), Formes.mat(Color(0.30, 0.42, 0.44), 0.15))
	var g := MeshInstance3D.new()
	g.name = "Gravier"
	g.mesh = Plantes.galet()
	g.material_override = Formes.mat(Color(0.33, 0.28, 0.21), 1.0)
	g.position = Vector3(0, 0.06, -0.6)
	_rampe.add_child(g)
	add_child(_rampe)


func montrer() -> void:
	var l := p.batee.phase == Batee.VIDE
	var creuse := l and not p.rampe.portee and p.creusable(p.cible)
	var y := p.vallee.hauteur(p.cible)
	_repere.visible = creuse
	_repere.position = Vector3(p.cible.x, y + 0.03, p.cible.y)
	# Geste : planter, lever, verser
	_pelle.visible = creuse or p.attente > 0.0 and l
	var d: float = p.r.pelle.duree
	var t := clampf(1.0 - p.attente / d, 0.0, 1.0)
	var repos := Vector3(0.24, -0.36, -0.62)
	var sol := cam.to_local(Vector3(p.cible.x, y, p.cible.y)).limit_length(1.05)
	var plante := 1.0 - smoothstep(0.12, 0.45, t) if p.attente > 0.0 else 0.0
	var verse := smoothstep(0.5, 0.7, t) * (1.0 - smoothstep(0.75, 1.0, t))
	_pelle.position = repos.lerp(sol + Vector3(0.05, 0.12, 0.25), plante) + Vector3(-0.12, 0.10, 0) * verse
	_pelle.rotation = Vector3(lerpf(0.35, -0.75, plante), lerpf(0.25, 0.0, plante) + verse * 0.5, verse * 1.2)
	_tas.visible = p.attente > 0.0 and t > 0.2 and t < 0.66
	# Rampe : portée, on voit où elle ira
	var r := p.rampe
	var q := p.cible if r.portee else r.pos
	var cap := r.cap
	if r.portee:
		var c := p.vallee.courant(q)
		cap = atan2(c.x, c.y) if c != Vector2.ZERO else 0.0
	var fond := p.vallee.hauteur(q)
	var eau := p.vallee.profondeur(q)
	_rampe.position = Vector3(q.x, fond + maxf(eau - 0.05, 0.05), q.y)
	_rampe.rotation = Vector3(0.07, cap, 0)
	_rampe.scale.z = p.r.rampe.longueur
	_eau.visible = eau > 0.05
	_sable.visible = r.charge > 0.0
	_sable.scale.y = 0.4 + 1.6 * minf(r.charge / r.capacite(), 1.5)
	var g := _rampe.get_node("Gravier") as Node3D
	g.visible = r.file > 0.0
	g.scale = Vector3(1.7, 0.75, 2.2) * (0.5 + 0.12 * r.file)
