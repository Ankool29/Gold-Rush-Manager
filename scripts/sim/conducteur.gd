class_name Conducteur
extends RefCounted
## Un conducteur pousse les mêmes commandes que le joueur, un peu moins vite.
## `decider` remplit les commandes ; Chantier les applique à l'engin.

const ALLURE := 0.75

var c: Chantier
var e: Engin
var ordre := {}        ## vide : pas d'ordre. « zone » : Rect2 (x, z), « sens » : Vector2, « point » : Vector2
var avis := ""         ## ce qu'il fait ou ce qui le bloque
var alerte := false    ## il a besoin du joueur
var phase := 0
# Commandes
var gaz := 0.0
var tour := 0.0
var lame := 0.8
var fleche := 0.0
var godet := 0.0
var rouler := false
var _route: Array[Vector2] = []  ## détour en cours
var _recul := 0.0
var _sens_recul := 1.0
var _duree := 0.0      ## temps passé dans la phase
var _fige := 0.0       ## temps sans avancer alors qu'il pousse le manche
var _avant := Vector2.ZERO


func _init(chantier: Chantier, engin: Engin) -> void:
	c = chantier
	e = engin


func donner(o: Dictionary) -> void:
	ordre = o
	recommencer()


## Reprendre l'ordre depuis le début (nouvel ordre, volant rendu, partie rechargée).
func recommencer() -> void:
	alerte = false
	avis = ""
	_changer(0)


func decider(dt: float) -> void:
	gaz = 0.0
	tour = 0.0
	fleche = 0.0
	godet = 0.0
	rouler = false
	_duree += dt
	if e.pos.distance_to(_avant) > 0.15:
		_avant = e.pos
		_fige = 0.0
	else:
		_fige += dt
	_travailler(dt)
	gaz *= ALLURE
	fleche *= ALLURE
	godet *= ALLURE


func _travailler(_dt: float) -> void:
	pass


func roule() -> bool:
	return gaz != 0.0 or tour != 0.0 or fleche != 0.0 or godet != 0.0


func _changer(p: int) -> void:
	phase = p
	_route = []
	_recul = 0.0
	_duree = 0.0
	_fige = 0.0


func _signaler(texte: String, besoin := true) -> void:
	avis = texte
	alerte = besoin


func noyer() -> void:
	if c.confie(c.engins.find(e)):
		_signaler("Trop d'eau : pompe la fosse")


static func cap_vers(d: Vector2) -> float:
	return atan2(-d.x, -d.y)


## Tourne sur place (chenilles) ; vrai une fois aligné.
func _aligner(cap: float, marge := 0.05) -> bool:
	var ecart := wrapf(cap - e.cap, -PI, PI)
	tour = clampf(-ecart * 2.5, -1.0, 1.0)
	return absf(ecart) < marge


## Roule sur chenilles vers un point, en marche arrière s'il est derrière ; vrai une fois arrivé.
func _aller(but: Vector2, marge := 0.7) -> bool:
	var d := but - e.pos
	if d.length() < marge:
		return true
	# Un engin sur le passage : le contourner.
	if _route.is_empty() and _fige > 1.0 and _fige < 1.05:
		_route = Chemin.detour(Chemin.relief(c.sol), _autres() + c.eau.obstacles(), e.pos, but, 4.6 if e is Bulldozer else 2.6)
	if not _route.is_empty():
		if _route[0].distance_to(e.pos) < 1.5:
			_route.pop_front()
		if not _route.is_empty():
			d = _route[0] - e.pos
	# Coincé contre quelque chose : se dégager franchement, en arrière puis en avant.
	if e is Bulldozer and _recul <= 0.0 and _fige > 2.0:
		_recul = 2.0
		_sens_recul = -_sens_recul
		_fige = 0.0
	if _recul > 0.0:
		_recul -= 1.0 / 60
		gaz = _sens_recul
		if _recul <= 0.0:
			_route = Chemin.detour(Chemin.relief(c.sol), _autres() + c.eau.obstacles(), e.pos, but, 4.6)
		return false
	var arriere := d.dot(e.avant()) < 0.0
	var ecart := wrapf(cap_vers(-d if arriere else d) - e.cap, -PI, PI)
	tour = clampf(-ecart * 2.5, -1.0, 1.0)
	if absf(ecart) < 0.4:
		gaz = (-1.0 if arriere else 1.0) * clampf(d.length() / 2.0, 0.3, 1.0)
	return false


## Place libre et plate où attendre, hors d'un rectangle, au plus près.
func _coin_libre(hors: Rect2) -> Vector2:
	var gens := _autres()
	for r in range(0, 60, 4):
		for a in 16:
			var s := e.pos + Vector2.from_angle(a * TAU / 16) * r
			var inc := e.assiette(s, 0.0, 1.4, 2.1)
			if absf(s.x) > 42.0 or absf(s.y) > 42.0 or hors.has_point(s) or absf(inc.y) > 0.3 or absf(inc.z) > 0.3 or c.eau.profondeur(s) > 0.5:
				continue
			var pris := c.confie(Chantier.TOMBEREAU) and (c.conducteurs[Chantier.TOMBEREAU] as ConducteurTombereau).sur_piste(s, 5.0)
			for k in gens:
				pris = pris or s.distance_to(Vector2(k.x, k.y)) < k.z + 5.0
			if not pris:
				return s
	return e.pos


## Place prise par l'usine et les autres engins.
func _autres() -> Array[Vector3]:
	var o := c.usine.cercles()
	for i in c.engins.size():
		if c.engins[i] != e and c.eco.dispo(i):
			o.append_array(c.engins[i].cercles())
	return o
