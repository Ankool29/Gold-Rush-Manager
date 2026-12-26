class_name Bulldozer
extends Engin
## Conduite, assiette et lame. Aucun affichage ici. Valeurs : data/engins.json.

const VOIE := 1.3           ## demi-écart des chenilles (m)
const LONG := 2.0           ## demi-longueur des chenilles (m)
const LAME_AV := 3.1        ## distance de la lame devant le centre (m)
const LAME_L := 2.15        ## demi-largeur de la lame (m)
const DEPART := Vector2(0, 14)

var lame := 0.5             ## hauteur de lame par rapport au sol (m)
var _ref_y := 0.0           ## niveau amorti qui guide la lame (évite la tôle ondulée)
var _ref_t := 0.0
var _effort := 0.0


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	replacer()


func replacer() -> void:
	pos = DEPART
	cap = 0.0
	v = 0.0
	lame = 0.5
	sol.charge = 0.0
	_effort = 0.0
	_poser(1.0)
	_ref_y = y
	_ref_t = tangage


func cercles() -> Array[Vector3]:
	var d := avant()
	var r: Array[Vector3] = []
	for a: float in [-1.2, 0.8, 2.6]:
		r.append(Vector3(pos.x + d.x * a, pos.y + d.y * a, 1.9))
	return r


func champs() -> Array:
	return super() + ["lame", "_ref_y", "_ref_t"]


## Hauteur du tranchant par rapport au châssis : la lame a une course limitée.
func course() -> float:
	return clampf(_ref_y + _ref_t * LAME_AV + lame - y - tangage * LAME_AV, -0.8, 1.6)


func coupe() -> float:
	return y + tangage * LAME_AV + course()


func avancer(dt: float, gaz: float, tour: float, lame_voulue: float) -> void:
	lame = move_toward(lame, lame_voulue, p.lame_vitesse_m_s * dt)
	var frein := 1.0
	if gaz > 0.0:
		frein = clampf(1.0 - sol.charge / p.charge_max_m3 - _effort * 2.5, 0.15, 1.0)
	v = move_toward(v, gaz * p.vitesse_m_s * frein, 5.0 * dt)
	var w: float = -tour * p.rotation_rad_s * lerpf(0.5, 1.0, frein)
	cap = wrapf(cap + w * dt, -PI, PI)
	var d := avant()
	pos = (pos + d * v * dt).clamp(Vector2(-LIMITE, -LIMITE), Vector2(LIMITE, LIMITE))
	chenille_g += (v - w * VOIE) * dt
	chenille_d += (v + w * VOIE) * dt
	_poser(1.0 - exp(-12.0 * dt))
	var k := 1.0 - exp(-2.5 * dt)
	_ref_y = lerpf(_ref_y, y, k)
	_ref_t = lerpf(_ref_t, tangage, k)
	# Terre : lame et éboulement une image sur deux chacun.
	_pair = not _pair
	if _pair:
		var bouge := absf(v) > 0.03 or absf(w) > 0.05
		var sens := 0.0
		if bouge:
			sens = 1.0 if v > -0.03 else -1.0
		sol.lame(pos + d * LAME_AV, d, LAME_L, coupe(), sens)
		_effort = lerpf(_effort, sol.effort, 0.2)
		if bouge:
			var c := Vector2(-d.y, d.x) * VOIE
			for i in 4:
				var a := d * (i - 1.5) * 1.2
				sol.marquer(pos + a + c)
				sol.marquer(pos + a - c)
	else:
		sol.ebouler_seul()


func _poser(k: float) -> void:
	_suivre(assiette(pos, cap, VOIE, LONG), k)
