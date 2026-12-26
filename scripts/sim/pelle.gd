class_name Pelle
extends Engin
## Pelle sur chenilles. On commande la pointe du godet : rotation, portée, hauteur.
## L'orientation du godet et le remplissage sont automatiques. Valeurs : data/engins.json.

const VOIE := 1.35
const LONG := 2.1
const AXE := Vector2(0.5, 2.2)  ## pied de flèche : avance, hauteur (m)
const FLECHE := 7.0
const BALANCIER := 4.3
const DEMI_GODET := 0.85
const DEPART := Vector2(-10, 14)

var godet := Charge.new()
var benne: Tombereau        ## tombereau que l'on peut charger
var tourelle := 0.0         ## angle de la cabine par rapport aux chenilles
var portee := 7.0           ## distance de la pointe à l'axe (m)
var haut := 2.0             ## hauteur de la pointe par rapport au sol sous la pelle (m)
var vide := false           ## vidage en cours
var creuse := false         ## la pointe est dans la terre
var _vt := 0.0
var _vr := 0.0


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	replacer()


func replacer() -> void:
	pos = DEPART
	cap = 0.0
	v = 0.0
	tourelle = 0.0
	portee = 7.0
	haut = 2.0
	vide = false
	_vt = 0.0
	_vr = 0.0
	godet = Charge.new()
	_poser(1.0)


func cercles() -> Array[Vector3]:
	return [Vector3(pos.x, pos.y, 2.4)]


func cap_cabine() -> float:
	return cap + tourelle


func pointe() -> Vector2:
	return pos + vers(cap_cabine()) * portee


func avancer(dt: float, gaz: float, tour: float, levier: float, rouler: bool) -> void:
	if rouler:
		_vt = 0.0
		_vr = 0.0
		v = move_toward(v, gaz * p.vitesse_m_s, 3.0 * dt)
		var w: float = -tour * p.rotation_rad_s
		cap = wrapf(cap + w * dt, -PI, PI)
		pos = (pos + avant() * v * dt).clamp(Vector2(-LIMITE, -LIMITE), Vector2(LIMITE, LIMITE))
		chenille_g += (v - w * VOIE) * dt
		chenille_d += (v + w * VOIE) * dt
		_bras(dt, 0.0, 0.0, maxf(haut, 1.5))
	else:
		v = 0.0
		_bras(dt, gaz, tour, levier)
	_poser(1.0 - exp(-10.0 * dt))
	_pair = not _pair
	if not _pair:
		sol.ebouler()
		return
	var d := vers(cap_cabine())
	creuse = false
	if not vide and godet.vol < p.godet_m3 and _vr < 0.3:
		var avant_vol := godet.vol
		sol.creuser(pointe(), d, DEMI_GODET, 0.3, y + haut, godet, p.godet_m3)
		creuse = godet.vol > avant_vol
	if vide:
		_vider(2.0 * dt, d)
	if absf(v) > 0.05:
		var a := avant()
		for i in 4:
			for c: float in [-VOIE, VOIE]:
				sol.marquer(pos + a * (i - 1.5) * 1.2 + Vector2(-a.y, a.x) * c)


func _bras(dt: float, gaz: float, tour: float, levier: float) -> void:
	var pas: float = p.bras_m_s * dt
	_vt = move_toward(_vt, -tour * p.tourelle_rad_s, 2.5 * dt)
	_vr = move_toward(_vr, gaz * p.bras_m_s * (0.65 if creuse else 1.0), 9.0 * dt)
	var t := wrapf(tourelle + _vt * dt, -PI, PI)
	var r := clampf(portee + _vr * dt, p.portee_min_m, p.portee_max_m)
	var h := move_toward(haut, levier, pas)
	if not _atteint(r, h):
		if _atteint(portee, h):
			r = portee
		else:
			# En bout de bras, descendre ramène la pointe vers la pelle.
			r = maxf(portee - pas, p.portee_min_m)
			if not _atteint(r, h):
				h = haut
	var mini_h := _plancher(pos + vers(cap + t) * r) - y
	if h < mini_h:
		if mini_h > haut + pas:
			# Paroi trop haute : la pointe monte d'abord, le bras attend.
			t = tourelle
			r = portee
			_vt = 0.0
			mini_h = minf(maxf(_plancher(pointe()) - y, haut + pas), haut + pas)
		h = mini_h
		if not _atteint(r, h):
			r = maxf(portee - pas, p.portee_min_m)
	tourelle = t
	portee = r
	haut = h


## Hauteur la plus basse permise à la pointe : bord de la benne, ou sol moins l'épaisseur mordue.
func _plancher(ou: Vector2) -> float:
	var d := vers(cap_cabine())
	var c := Vector2(-d.y, d.x) * 0.6
	var s := maxf(sol.hauteur(ou), maxf(sol.hauteur(ou + c), sol.hauteur(ou - c)))
	if benne and benne.dessous(ou, 0.7):
		return maxf(s, benne.haut_benne() + 0.35)
	# On ne mord qu'en ramenant ou en descendant, godet pas plein, sans balayer de côté.
	if godet.vol >= p.godet_m3 or vide or _vr > 0.1 or absf(_vt) > 0.2:
		return s
	return s - (0.05 if sol.couche(sol.indice(ou)) == Sol.Couche.ROCHE else p.morsure_m)


## Poignet du godet, dans le plan du bras (avance, hauteur), pour le godet en position de creuser.
func _atteint(r: float, h: float) -> bool:
	return AXE.distance_to(Vector2(r + 0.6, h + 1.4)) < FLECHE + BALANCIER - 0.15


func _vider(dt: float, d: Vector2) -> void:
	var part := godet.part
	var o := godet.or_m
	var q := godet.retirer(p.vidage_m3_s * dt)
	if q > 0.0:
		if benne and benne.dessous(pointe()):
			benne.recevoir(q, part, o)
		else:
			sol.verser(pointe(), d, DEMI_GODET, 0.5, q, part, o)
	if godet.vol <= 0.0:
		vide = false


func _poser(k: float) -> void:
	_suivre(assiette(pos, cap, VOIE, LONG), k)
