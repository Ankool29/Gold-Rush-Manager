class_name Tombereau
extends Engin
## Tombereau articulé : `pos` / `cap` = cabine, `cap2` = benne. Valeurs : data/engins.json.

const AV := 1.5             ## cabine -> articulation (m)
const AR := 3.9             ## articulation -> centre de la benne (m)
const PLI_MAX := 0.75       ## angle maximal d'articulation (rad)
const DEMI_BENNE := 2.7
const DEMI_LARGE := 1.4
const DEPART := Vector2(10, 16)

var benne := Charge.new()
var renfort := 0.0     ## pente en plus quand le bulldozer le tire de la fosse
var leve := false           ## ordre : benne levée
var angle := 0.0            ## 0 à 1
var bloque := false         ## pente refusée
var tas_plein := false      ## le tas bouche la sortie de la benne
var cap2 := 0.0
var y2 := 0.0
var tangage2 := 0.0
var roulis2 := 0.0


func _init(s: Sol, donnees: Dictionary) -> void:
	sol = s
	p = donnees
	replacer()


func replacer() -> void:
	pos = DEPART
	cap = 0.0
	cap2 = 0.0
	v = 0.0
	angle = 0.0
	leve = false
	benne = Charge.new()
	_poser(1.0)


func centre_benne() -> Vector2:
	return pos - avant() * AV - vers(cap2) * AR


func cercles() -> Array[Vector3]:
	var b := centre_benne()
	var d := vers(cap2)
	return [Vector3(pos.x + avant().x * 0.4, pos.y + avant().y * 0.4, 1.7),
			Vector3(b.x + d.x * 1.3, b.y + d.y * 1.3, 1.6), Vector3(b.x - d.x * 1.3, b.y - d.y * 1.3, 1.6)]


func etat() -> Array:
	return [pos, cap, cap2]


func restaurer(e: Array) -> void:
	super(e)
	cap2 = e[2]


func champs() -> Array:
	return super() + ["cap2", "y2", "tangage2", "roulis2", "angle", "leve", "benne"]


func cargaison() -> Charge:
	return benne


## Le point est-il au-dessus de la benne ?
func dessous(ou: Vector2, marge := 0.0) -> bool:
	var e := ou - centre_benne()
	var d := vers(cap2)
	return absf(e.dot(d)) < DEMI_BENNE + marge and absf(e.cross(d)) < DEMI_LARGE + marge


func haut_benne() -> float:
	return y2 + 3.35


## Reçoit de la terre ; le surplus tombe au pied, du côté droit.
func recevoir(vol: float, part: float, o: float) -> void:
	var q := minf(vol, maxf(p.benne_m3 - benne.vol, 0.0))
	benne.ajouter(q, part, o)
	if vol > q:
		var d := vers(cap2)
		sol.verser(centre_benne() + Vector2(-d.y, d.x) * (DEMI_LARGE + 0.9), d, 0.4, 1.5, vol - q, part, o)


func avancer(dt: float, gaz: float, tour: float) -> void:
	var plein: float = benne.vol / p.benne_m3
	var v_max: float = lerpf(p.vitesse_m_s, p.vitesse_charge_m_s, plein) if angle < 0.05 else 2.0
	var limite: float = lerpf(p.pente_max_vide, p.pente_max_charge, plein) + renfort
	var sens := signf(gaz)
	var monte := maxf(tangage * sens, tangage2 * sens)
	var vise := gaz * v_max * clampf(1.0 - 0.7 * maxf(monte, 0.0) / limite, 0.2, 1.0) * (1.0 if gaz > 0.0 else 0.5)
	# Il accélère doucement et freine franchement dès qu'on lâche ou qu'on inverse.
	v = move_toward(v, vise, (3.0 if absf(vise) > absf(v) and v * gaz >= 0.0 else 6.5) * dt)
	# Direction douce au centre du manche, et moins de braquage quand il va vite.
	var pli_max := lerpf(PLI_MAX, 0.35, clampf(absf(v) / p.vitesse_m_s, 0.0, 1.0))
	var pli := wrapf(cap - cap2, -PI, PI)
	var pli_avant := pli
	pli = move_toward(pli, -tour * sqrt(absf(tour)) * pli_max, 0.7 * dt)
	var avant_choc := etat()
	# Les vérins poussent les deux moitiés l'une contre l'autre : la cabine tourne aussi.
	cap = wrapf(cap + (v * sin(pli) * dt + AR * (pli - pli_avant)) / (AV * cos(pli) + AR), -PI, PI)
	cap2 = wrapf(cap - pli, -PI, PI)
	pos = (pos + avant() * v * dt).clamp(Vector2(-LIMITE, -LIMITE), Vector2(LIMITE, LIMITE))
	# Talus trop raide devant les roues qui mènent : il refuse.
	bloque = false
	if absf(v) > 0.01:
		var pente := _talus(signf(v))
		if pente > limite:
			var apres := etat()
			var vitesse := v
			restaurer(avant_choc)
			if pente >= _talus(signf(vitesse)):
				bloque = true
			else:  # déjà sur le talus : il peut en redescendre
				restaurer(apres)
				v = vitesse
	chenille_g += v * dt
	_benne(dt)
	_poser(1.0 - exp(-10.0 * dt))
	_pair = not _pair
	if _pair:
		if absf(v) > 0.1:
			var b := centre_benne()
			for c: Array in [[pos, cap], [b + vers(cap2) * 1.0, cap2], [b - vers(cap2) * 1.0, cap2]]:
				var d := vers(c[1])
				sol.marquer(c[0] + Vector2(-d.y, d.x) * 1.2)
				sol.marquer(c[0] - Vector2(-d.y, d.x) * 1.2)
	else:
		sol.ebouler_seul()


## Pente montante sous l'essieu qui mène (avant, ou dernier essieu en reculant).
func _talus(sens: float) -> float:
	if sens > 0.0:
		return assiette(pos, cap, 1.2, 1.4).y
	return -assiette(centre_benne() - vers(cap2), cap2, 1.2, 1.4).y


func reposer(dt: float) -> void:
	super(dt)
	_benne(dt)


func _benne(dt: float) -> void:
	angle = move_toward(angle, 1.0 if leve else 0.0, dt / p.levage_s)
	tas_plein = false
	if angle < 0.4 or benne.vol <= 0.0:
		return
	var d := vers(cap2)
	var ou := centre_benne() - d * (DEMI_BENNE + 0.9)
	# Tas plus haut que le seuil de la benne : il faut avancer un peu.
	if sol.hauteur(ou) > y2 + 1.6:
		tas_plein = true
		return
	sol.verser(ou, d, 1.2, 0.7, benne.retirer(p.vidage_m3_s * angle * dt), benne.part, benne.or_m)


## L'arrière est tenu par l'articulation d'un côté et par ses roues de l'autre.
func _poser(k: float) -> void:
	var a := assiette(pos, cap, 1.2, 1.3)
	var b := assiette(centre_benne(), cap2, 1.2, 1.3)
	# À l'arrêt, la terre qui coule contre les roues ne soulève pas le camion.
	if absf(v) < 0.05 and k < 1.0:
		a = Vector3(minf(a.x, y), tangage, roulis)
		b = Vector3(minf(b.x, y2), 0.0, roulis2)
	_suivre(a, k)
	y2 = lerpf(y2, b.x, k)
	roulis2 = lerpf(roulis2, b.z, k)
	tangage2 = clampf((y - tangage * AV - y2) / AR, -0.6, 0.6)
