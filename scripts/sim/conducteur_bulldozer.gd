class_name ConducteurBulldozer
extends Conducteur
## Décape une zone couloir par couloir, pousse le stérile d'un côté et s'arrête sur les graviers.

enum { CHOISIR, REJOINDRE, SE_TOURNER, POUSSER, SE_RANGER }

const COULOIR := 3.5
const RAMPE := 8.0     ## descente creusée avant la zone, pour y entrer de plain-pied (m)

var fini := false
var _coin := Vector2.ZERO
var _axe := 0.0        ## position du couloir en travers du sens de poussée
var _passes := 0
var _meilleur := INF   ## plus petit reste vu, pour repérer un travail qui n'avance plus
var _sans_progres := 0
var _inutiles := {}    ## passes sans effet, par couloir
var _k := 0
var _avant_passe := 0.0


func recommencer() -> void:
	super()
	fini = false
	_passes = 0
	_meilleur = INF
	_sans_progres = 0
	_inutiles.clear()
	_avant_passe = INF


func _sens() -> Vector2:
	return ordre.sens


func _travers() -> Vector2:
	return Vector2(-_sens().y, _sens().x)


## Étendue de la zone le long d'une direction (x = début, y = fin).
func _etendue(d: Vector2) -> Vector2:
	var z: Rect2 = ordre.zone
	var a := z.position.dot(d)
	var b := z.end.dot(d)
	return Vector2(minf(a, b), maxf(a, b))


## Épaisseur moyenne à enlever dans un couloir (m).
func _reste(axe: float) -> float:
	var l := _etendue(_sens())
	var s := c.sol
	var t := 0.0
	var n := 0
	var a := l.x + 0.4
	while a < l.y:
		for k: float in [-1.2, 0.0, 1.2]:
			var i := s.indice(_sens() * a + _travers() * (axe + k))
			if not s.fixe[i]:
				t += maxf(s.h[i] - s.z_gravier[i] - 0.06, 0.0)
				n += 1
		a += 0.8
	return t / n if n > 0 else 0.0


func _travailler(_dt: float) -> void:
	var b := e as Bulldozer
	var l := _etendue(_sens())
	lame = 0.8
	match phase:
		CHOISIR:
			var camion := c.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau
			if not fini:
				_choisir()
			elif camion.gene and camion.sur_piste(e.pos, 5.0):
				_finir()
		SE_RANGER:
			if _aller(_coin) or _duree > 40.0:
				_changer(CHOISIR)
		REJOINDRE:
			if _aller(_sens() * (l.x - RAMPE - Bulldozer.LAME_AV) + _travers() * _axe):
				_changer(SE_TOURNER)
			elif _fige > 6.0:
				_signaler("Passage bloqué")
				if _fige > 9.0:
					_changer(CHOISIR)
		SE_TOURNER:
			if _aligner(cap_vers(_sens())) or _duree > 8.0:
				_changer(POUSSER)
		POUSSER:
			_signaler("Décape", false)
			var ou := e.pos.dot(_sens()) + Bulldozer.LAME_AV
			var vise := _sens() * (ou + 4.0) + _travers() * _axe
			tour = clampf(-wrapf(cap_vers(vise - e.pos) - e.cap, -PI, PI) * 2.5, -1.0, 1.0)
			gaz = 1.0
			lame = 0.1
			if ou < l.y:
				# Mordre jusqu'à une bonne charge, sans jamais entamer les graviers.
				var i := c.sol.indice(e.pos + e.avant() * Bulldozer.LAME_AV)
				var y := maxf(c.sol.z_gravier[i] - 0.02 + 0.19 * maxf(l.x - ou, 0.0), c.sol.place[i] - (0.35 if c.sol.charge < 12.0 else 0.02))
				lame = clampf(y - b._ref_y - b._ref_t * Bulldozer.LAME_AV, b.p.lame_bas_m, 0.6)
			# Le tas s'étale un peu plus loin à chaque passe.
			if ou > l.y + minf(4.0 + _passes * 0.25, 16.0) or _fige > 2.5:
				_passes += 1
				_changer(CHOISIR)


func _choisir() -> void:
	var t := _etendue(_travers())
	var n := maxi(1, ceili((t.y - t.x) / COULOIR))
	var pire := 0.0
	var total := 0.0
	var note := 0.0
	var restes := []
	for k in n:
		var axe := t.x + (k + 0.5) * (t.y - t.x) / n
		restes.append(_reste(axe))
		total += restes[k] / n
	if _avant_passe != INF and restes[_k] > _avant_passe - 0.03:
		_inutiles[_k] = _inutiles.get(_k, 0) + 1
	for k in n:
		var r: float = restes[k]
		pire = maxf(pire, r)
		if r * pow(0.7, _inutiles.get(k, 0)) > note:
			note = r * pow(0.7, _inutiles.get(k, 0))
			_k = k
			_axe = t.x + (k + 0.5) * (t.y - t.x) / n
	_avant_passe = restes[_k]
	if total < _meilleur - 0.004:
		_meilleur = total
		_sans_progres = 0
	else:
		_sans_progres += 1
	if pire < 0.09 or (_sans_progres > 3 * n and total < 0.2):
		_signaler("Zone terminée")
		_finir()
	elif _sans_progres > 4 * n:
		_signaler("Le tas bloque : pousse ailleurs")
		_finir()
	else:
		_changer(REJOINDRE)


## Laisse la place à la pelle et au camion.
func _finir() -> void:
	fini = true
	_coin = _coin_libre(ordre.zone.grow(9.0))
	_changer(SE_RANGER)
