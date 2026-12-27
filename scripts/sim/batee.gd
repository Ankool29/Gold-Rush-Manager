class_name Batee
extends RefCounted
## La batée : remplir, laver en tournant, compter les paillettes, planter un piquet. Aucun affichage ici.

enum { VIDE, PLEINE, LAVAGE, RESULTAT }

var r: Dictionary = Donnees.charger("batee")
var vallee: Vallee
var filons: Filons
var phase := VIDE
var lieu := Vector2.ZERO                ## où le gravier a été pris
var paillettes := PackedFloat32Array()  ## masses (g), les plus grosses d'abord
var avance := 0.0                       ## 0 pleine, 1 lavée
var perdu := 0.0                        ## part de l'or passée par-dessus bord
var allure := 0.0                       ## vitesse de rotation (rad/s), lissée
var tirees := 0                         ## paillettes qu'il y avait avant lavage
var du_tapis := false                   ## concentré de la rampe : pas de piquet
var essais := 0
var or_total := 0.0                     ## g, dans le sac
var piquets: Array = []                 ## [Vector2, paillettes, g]
var alea := RandomNumberGenerator.new()


func _init(v: Vallee) -> void:
	vallee = v
	filons = Filons.new(v, r["or"])
	alea.randomize()


func peut_laver(p: Vector2) -> bool:
	if phase != PLEINE:
		return false
	for k in 9:
		var q: Vector2 = p + (Vector2.from_angle(k * TAU / 8.0) * r.eau if k else Vector2.ZERO)
		if vallee.profondeur(q) > 0.04:
			return true
	return false


## `moyenne` : or (g) de la terre mise dans la batée.
func remplir(p: Vector2, moyenne: float) -> void:
	lieu = p
	du_tapis = false
	avance = 0.0
	perdu = 0.0
	allure = 0.0
	paillettes.clear()
	# Tirage de Poisson autour de la teneur du lieu
	var reste: float = moyenne / r.paillette
	reste += log(maxf(alea.randf(), 1e-9))
	while reste > 0.0 and paillettes.size() < 200:
		paillettes.append(r.paillette * clampf(exp(alea.randfn(-0.25, 0.7)), 0.15, 8.0))
		reste += log(maxf(alea.randf(), 1e-9))
	paillettes.sort()
	paillettes.reverse()
	tirees = paillettes.size()
	phase = PLEINE


## Finir le concentré du tapis : tout son or est là, en paillettes.
func concentre(g: float) -> void:
	remplir(lieu, 0.0)
	du_tapis = true
	paillettes.clear()
	var n := clampi(roundi(g / r.paillette), 1 if g > 0.0 else 0, 150)
	var s := 0.0
	for i in n:
		paillettes.append(exp(alea.randfn(-0.25, 0.7)))
		s += paillettes[i]
	for i in n:
		paillettes[i] *= g / s
	paillettes.sort()
	paillettes.reverse()
	tirees = n


func laver() -> void:
	phase = LAVAGE


## `tour` : angle parcouru par le pouce depuis la dernière fois (rad).
func tourner(dt: float, tour: float) -> void:
	if phase != LAVAGE or dt <= 0.0:
		return
	allure = lerpf(allure, absf(tour) / dt, 1.0 - exp(-dt * 5.0))
	avance += dt / r.duree * clampf(allure / r.allure, 0.0, 1.3)
	if trop_vite():
		perdu = minf(perdu + dt * r.perte * (allure - r.allure_max + 1.0), 0.9)
	if avance >= 1.0:
		avance = 1.0
		_peser()


func trop_vite() -> bool:
	return allure > r.allure_max


## Les plus fines partent les premières.
func _peser() -> void:
	paillettes.resize(tirees - floori(tirees * perdu))
	essais += 1
	or_total += masse()
	phase = RESULTAT


func masse() -> float:
	var g := 0.0
	for m in paillettes:
		g += m
	return g


func ranger() -> void:
	phase = VIDE


## Garde l'essai à l'endroit où le gravier a été pris ; remplace un piquet voisin.
func planter() -> void:
	piquets = piquets.filter(func(q: Array) -> bool: return lieu.distance_to(q[0]) > r.piquet)
	piquets.append([lieu, paillettes.size(), masse()])
	phase = VIDE


static func avis(g: float) -> String:
	return "Rien" if g <= 0.0 else "Traces" if g < 0.012 else "Faible" if g < 0.03 else "Bon" if g < 0.06 else "Riche"


func etat() -> Dictionary:
	return {"phase": PLEINE if phase == LAVAGE else VIDE if phase == RESULTAT else phase, "lieu": lieu, "du_tapis": du_tapis, "paillettes": paillettes, "essais": essais, "or": or_total, "piquets": piquets}


func restaurer(d: Dictionary) -> void:
	phase = d.phase
	lieu = d.lieu
	du_tapis = d.get("du_tapis", false)
	paillettes = d.paillettes
	tirees = paillettes.size()
	essais = d.essais
	or_total = d["or"]
	piquets = d.piquets
