class_name Pelle
extends Engin
## Pelle sur chenilles, commandée comme une vraie (norme ISO) :
## manche gauche = tourelle et balancier, manche droit = flèche et godet. Valeurs : data/engins.json.

const VOIE := 1.35
const LONG := 2.1
const AXE := Vector2(0.5, 2.2)  ## pied de flèche : avance, hauteur (m)
const FLECHE := 7.0
const BALANCIER := 4.3
const GODET := 1.55
const DEMI_GODET := 0.85
## Butées : angle de flèche, angle flèche-balancier, angle balancier-godet (rad)
const BUTEES := [Vector2(-0.75, 1.2), Vector2(0.55, 2.75), Vector2(-2.6, 0.7)]
const REPOS := [0.75, 1.5, -1.48]
const DEPART := Vector2(-10, 14)

var godet := Charge.new()
var benne: Tombereau        ## tombereau que l'on peut charger
var eau: Eau
var tourelle := 0.0         ## angle de la cabine par rapport aux chenilles
var angles := PackedFloat32Array(REPOS)  ## flèche, balancier, godet
var portee := 7.0           ## distance de la pointe à l'axe (m), déduite des angles
var haut := 2.0             ## hauteur de la pointe au-dessus de la pelle (m), déduite des angles
var creuse := false         ## la pointe est dans la terre
var _vt := 0.0
var _vr := 0.0
var _w := PackedFloat32Array([0.0, 0.0, 0.0])  ## vitesses des articulations


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	replacer()


func replacer() -> void:
	pos = DEPART
	cap = 0.0
	v = 0.0
	tourelle = 0.0
	angles = PackedFloat32Array(REPOS)
	_w.fill(0.0)
	_mesurer()
	_vt = 0.0
	_vr = 0.0
	godet = Charge.new()
	_poser(1.0)


func cercles() -> Array[Vector3]:
	return [Vector3(pos.x, pos.y, 2.4)]


func champs() -> Array:
	return super() + ["tourelle", "angles", "godet"]


func reprendre() -> void:
	super()
	_mesurer()


func cargaison() -> Charge:
	return godet


func cap_cabine() -> float:
	return cap + tourelle


func pointe() -> Vector2:
	return pos + vers(cap_cabine()) * portee


func coude() -> Vector2:
	return AXE + Vector2.from_angle(angles[0]) * FLECHE


func poignet() -> Vector2:
	return coude() + Vector2.from_angle(angles[0] + angles[1] - PI) * BALANCIER


## Inclinaison du godet : 0 = dents vers le bas, positif = refermé, négatif = ouvert.
func pli() -> float:
	return PI / 2 - angles[0] - angles[1] - angles[2]


func _mesurer() -> void:
	var q := poignet() - Vector2(sin(pli()), cos(pli())) * GODET
	portee = q.x
	haut = q.y


## `gaz` / `tour` : manche gauche. `fleche` / `godet_cmd` : manche droit (haut = baisser la flèche, droite = ouvrir).
func avancer(dt: float, gaz: float, tour: float, fleche: float, godet_cmd: float, rouler: bool) -> void:
	if rouler:
		v = move_toward(v, gaz * p.vitesse_m_s, 3.0 * dt)
		var w: float = -tour * p.rotation_rad_s
		cap = wrapf(cap + w * dt, -PI, PI)
		pos = (pos + avant() * v * dt).clamp(Vector2(-LIMITE, -LIMITE), Vector2(LIMITE, LIMITE))
		chenille_g += (v - w * VOIE) * dt
		chenille_d += (v + w * VOIE) * dt
		_bras(dt, 0.0, 0.0, 0.0, 0.0)
	else:
		v = 0.0
		_bras(dt, gaz, tour, fleche, godet_cmd)
	_poser(1.0 - exp(-10.0 * dt))
	_pair = not _pair
	if not _pair:
		sol.ebouler_seul()
		return
	var d := vers(cap_cabine())
	creuse = false
	if godet.vol < p.godet_m3 and _vr < 0.3 and pli() > -0.35:
		var avant_vol := godet.vol
		var avant_or := godet.vol * godet.or_m
		sol.creuser(pointe(), d, DEMI_GODET, 0.3, y + haut, godet, p.godet_m3)
		creuse = godet.vol > avant_vol
		if creuse and eau and eau.profondeur(pointe()) > 0.3:
			_laver(godet.vol - avant_vol, godet.vol * godet.or_m - avant_or, d)
	_renverser(2.0 * dt, d)
	if absf(v) > 0.05:
		var a := avant()
		for i in 4:
			for c: float in [-VOIE, VOIE]:
				sol.marquer(pos + a * (i - 1.5) * 1.2 + Vector2(-a.y, a.x) * c)


## Creuser sous l'eau : une part de l'or fin file et retombe au fond avec un peu de terre.
func _laver(vol: float, g: float, d: Vector2) -> void:
	var perdu: float = g * eau.p.or_lave
	var q := vol * 0.1
	if perdu <= 0.0 or godet.vol <= q:
		return
	var reste := godet.vol * godet.or_m - perdu
	godet.vol -= q
	godet.or_m = reste / godet.vol
	sol.verser(pointe(), d, DEMI_GODET, 0.3, q, godet.part, perdu / q)


func _bras(dt: float, gaz: float, tour: float, fleche: float, godet_cmd: float) -> void:
	var force := 0.65 if creuse else 1.0
	_vt = move_toward(_vt, -tour * p.tourelle_rad_s, 2.5 * dt)
	_w[0] = move_toward(_w[0], -fleche * p.fleche_rad_s, 3.0 * dt)
	_w[1] = move_toward(_w[1], gaz * p.balancier_rad_s * force, 4.0 * dt)
	_w[2] = move_toward(_w[2], godet_cmd * p.godet_rad_s * force, 8.0 * dt)
	var avant_a := angles.duplicate()
	var avant_t := tourelle
	var r := portee
	tourelle = wrapf(tourelle + _vt * dt, -PI, PI)
	for i in 3:
		angles[i] = clampf(angles[i] + _w[i] * dt, BUTEES[i].x, BUTEES[i].y)
	_mesurer()
	# Trop près de la cabine : le bras s'arrête.
	if portee < p.portee_min_m and portee < r:
		angles = avant_a.duplicate()
		_mesurer()
	# La terre porte le godet : la flèche se soulève, ou le mouvement attend si la paroi est trop haute.
	var leve: float = p.fleche_rad_s * 1.3 * dt
	var manque := _manque()
	if manque > 0.0:
		var da := manque / maxf(portee - AXE.x, 2.0)
		if da > leve + maxf(avant_a[0] - angles[0], 0.0):
			# Ce qui bute s'arrête, le reste continue : d'abord la rotation, puis tout sauf la flèche qui monte.
			tourelle = avant_t
			_vt = 0.0
			var monte := maxf(angles[0], avant_a[0])
			if _manque() / maxf(portee - AXE.x, 2.0) > leve + maxf(avant_a[0] - angles[0], 0.0):
				angles = avant_a.duplicate()
				angles[0] = monte
			_mesurer()
			da = minf(maxf(_manque(), 0.0) / maxf(portee - AXE.x, 2.0), leve)
		angles[0] = minf(angles[0] + da, BUTEES[0].y)
		_mesurer()
	_vr = (portee - r) / dt


## De combien le godet est trop bas (m).
func _manque() -> float:
	var q := poignet()
	var ou := pos + vers(cap_cabine()) * q.x
	return maxf(_plancher(pointe()) - y - haut, sol.hauteur(ou) + 0.35 - y - q.y)


## Hauteur la plus basse permise à la pointe : bord de la benne, ou sol moins l'épaisseur mordue.
func _plancher(ou: Vector2) -> float:
	var d := vers(cap_cabine())
	var c := Vector2(-d.y, d.x) * 0.6
	var s := maxf(sol.hauteur(ou), maxf(sol.hauteur(ou + c), sol.hauteur(ou - c)))
	if benne and benne.dessous(ou, 0.7):
		return maxf(s, benne.haut_benne() + 0.2)
	# On ne mord ni godet plein ou ouvert, ni en poussant, ni en balayant de côté.
	if godet.vol >= p.godet_m3 or pli() < -0.35 or _vr > 0.1 or absf(_vt) > 0.2:
		return s
	return s - (0.05 if sol.couche(sol.indice(ou)) == Sol.Couche.ROCHE else p.morsure_m)


## Le godet garde ce que son inclinaison permet ; le reste coule.
func _renverser(dt: float, d: Vector2) -> void:
	if creuse:
		return
	var garde: float = p.godet_m3 * clampf((pli() + 0.35) / 0.7, 0.0, 1.0)
	var part := godet.part
	var o := godet.or_m
	var q := godet.retirer(clampf(godet.vol - garde, 0.0, p.vidage_m3_s * dt))
	if q <= 0.0:
		return
	if benne and benne.dessous(pointe(), 0.3):
		benne.recevoir(q, part, o)
	else:
		sol.verser(pointe(), d, DEMI_GODET, 0.5, q, part, o)


func _poser(k: float) -> void:
	_suivre(assiette(pos, cap, VOIE, LONG), k)
