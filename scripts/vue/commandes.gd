class_name Commandes
extends Control
## Commandes au doigt, à la même place pour tous les engins : manche à gauche ;
## à droite, levier de lame (bulldozer), second manche (pelle) ou bouton de benne (tombereau).

signal refaire
signal accueil
signal batee
signal changer        ## engin suivant
signal action         ## tombereau : benne
signal tourner        ## portrait / paysage
signal toucher(ou: Vector2)  ## appui bref dans la scène
signal nettoyer
signal commercer(ordre: String, valeur: float)
signal pomper(oui: bool)     ## pompe de fosse : marche ou arrêt
signal continuer      ## bilan de semaine lu
signal rendre         ## rendre le volant au conducteur
signal ordonner(i: int)      ## commencer à tracer un ordre
signal tracer(debut: Vector2, fin: Vector2, fini: bool)
signal regarder(glisse: Vector2)  ## vue de dessus : déplacer
signal camera(glisse: Vector2)
signal zoom(rapport: float)

const R := 88.0
const POMPE := 3                           ## `pose` : 3 pompe d'usine, 4 pompe de fosse
const NOMS := ["Bulldozer", "Pelle", "Tombereau"]

var engin := 0
var gaz := 0.0
var tour := 0.0
var fleche := 0.0                          ## pelle, manche droit
var godet := 0.0
var lame := 0.5
var borne := Vector2(-0.4, 1.2)            ## course de la lame (m)
var rouler := false                        ## pelle : le manche conduit les chenilles
var charge := 0.0
var charge_max := 18.0
var part := 0.0                            ## part de graviers dans la charge
var trou := {}                             ## côtés, fond, volume du trou où travaille l'engin
var metre := false                         ## carreaux de 1 m sur le sol
var titre := ""                            ## couche raclée ou état de l'engin
var benne_levee := false
var message := ""
var detail := ""
var eclat := 0.0                           ## couleur du détail : 0 gris, 1 or
var panneau := false                       ## panneau de l'usine ouvert
var debit := 8.0
var onglet := 0                            ## 0 usine, 1 or, 2 engins
var eau := {}                              ## bassin et pompes, recopiés à chaque pas
var eco := {}                              ## argent et engins, recopiés à chaque pas
var bilan := {}                            ## bilan de semaine à montrer
var vitesse := 1                           ## 1, 2 ou 4
var reelle := 1.0                          ## vitesse que le téléphone tient
var confie := false                        ## l'engin regardé a un conducteur et un ordre
var au_volant := false                     ## … mais le joueur le conduit
var bulles := []                           ## [place, texte, alerte] au-dessus des engins confiés
var pose := -1                             ## engin dont on trace l'ordre
var consigne := ""
var _sur := ""                             ## ordre à confirmer par un second appui
var _sur_reste := 0.0
var u := {}                                ## état de l'usine, recopié à chaque pas
var _debuts := {}                          ## index -> [place, instant] pour reconnaître un appui bref
var _reste := 0.0
var _doigts := {}                          ## index -> "manche" | "droit" | "levier" | "camera"
var _places := {}
var _manche := Vector2.ZERO
var _droit := Vector2.ZERO
var _confirme := 0.0
var _police := ThemeDB.fallback_font


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE


func _process(dt: float) -> void:
	_confirme = maxf(0.0, _confirme - dt)
	_reste = maxf(0.0, _reste - dt)
	_sur_reste = maxf(0.0, _sur_reste - dt)
	queue_redraw()


func afficher(texte: String, valeur: String, or_vif: float) -> void:
	message = texte
	detail = valeur
	eclat = clampf(or_vif, 0.0, 1.0)
	_reste = 5.0


static func dollars(a: float) -> String:
	var n := str(absi(roundi(a)))
	var o := ""
	while n.length() > 3:
		o = " " + n.right(3) + o
		n = n.left(-3)
	return ("-" if a <= -0.5 else "") + n + o + " $"


static func onces(g: float) -> String:
	return ("%.2f oz" % (g / Usine.ONCE)).replace(".", ",")


## Remet manche et doigts à zéro en changeant d'engin.
func choisir(i: int) -> void:
	engin = i
	rouler = false
	titre = ""
	_doigts.clear()
	_places.clear()
	_bouger_manche(_centre())
	_bouger_droit(_centre_droit())


func _paysage() -> bool:
	return size.x > size.y


## Repères verticaux : bas de l'écran et rangée d'icônes, resserrés en paysage.
func _bas() -> float:
	return size.y + (60.0 if _paysage() else 0.0)


func _haut() -> float:
	return 56.0 if _paysage() else 100.0


func _centre_droit() -> Vector2:
	return Vector2(size.x - 140, _bas() - 230)


func _centre() -> Vector2:
	return Vector2(140, _bas() - 230)


func _rail() -> Rect2:
	return Rect2(size.x - 92, _bas() - 390, 24, 260)


func _place_accueil() -> Vector2:
	return Vector2(50, _haut() + 104)


func _place_metre() -> Vector2:
	return Vector2(size.x - 50, _haut() + 104)


func _place_batee() -> Vector2:
	return Vector2(size.x - 80, _bas() - 470)


func _place_refaire() -> Vector2:
	return Vector2(size.x - 50, _haut())


func _place_engin() -> Vector2:
	return Vector2(size.x - 138, _haut())


func _place_action() -> Vector2:
	return Vector2(size.x - 80, _bas() - 260)


func _place_rouler() -> Vector2:
	return Vector2(size.x - 160, _bas() - 470)


func _place_coffre() -> Vector2:
	return Vector2(160, _haut())


func _cadre() -> Rect2:
	var h := 352.0 if onglet == 2 else 296.0 if onglet == 3 else 250.0
	return Rect2(24, 124, 430, h) if _paysage() else Rect2(size.x / 2 - 215, 178, 430, h)


func _rail_debit() -> Rect2:
	var k := _cadre()
	return Rect2(k.position + Vector2(24, 84), Vector2(k.size.x - 48, 14))


func _place_fermer() -> Vector2:
	return _cadre().position + Vector2(404, 26)


func _cadre_bilan() -> Rect2:
	return Rect2(size / 2 - Vector2(215, 205), Vector2(430, 410))


## Boutons du panneau ouvert : [cadre, texte, actif, action].
func _touches() -> Array:
	if not bilan.is_empty():
		var k := _cadre_bilan()
		return [[Rect2(k.position + Vector2(125, 346), Vector2(180, 46)), "Continuer", true, continuer.emit]]
	var o := _cadre().position
	if onglet == 0:
		return [[Rect2(o + Vector2(276, 172), Vector2(134, 42)), "Nettoyer", u.tapis > 0.05 and u.nettoyage <= 0.0, nettoyer.emit]]
	if onglet == 1:
		var plein: bool = u.coffre > 0.01
		return [[Rect2(o + Vector2(24, 192), Vector2(180, 42)), "Vendre la moitié", plein, commercer.emit.bind("vendre", 0.5)],
				[Rect2(o + Vector2(226, 192), Vector2(180, 42)), "Tout vendre", plein, commercer.emit.bind("vendre", 1.0)]]
	if onglet == 3:
		var e := [[Rect2(o + Vector2(276, 56), Vector2(130, 36)), "Déplacer" if eau.circuit else "Poser", true, ordonner.emit.bind(POMPE)]]
		var loue: bool = eau.louee
		e.append([Rect2(o + Vector2(24, 242), Vector2(110, 36)), "Rendre" if loue else "Louer", loue or eco.argent >= 0.0, commercer.emit.bind("pompe", 0.0 if loue else 1.0)])
		if loue:
			e.append([Rect2(o + Vector2(150, 242), Vector2(120, 36)), "Déplacer" if eau.posee else "Poser", true, ordonner.emit.bind(POMPE + 1)])
			if eau.posee:
				e.append([Rect2(o + Vector2(286, 242), Vector2(120, 36)), "Arrêter" if eau.marche else "Démarrer", true, pomper.emit.bind(not eau.marche)])
		return e
	var t := []
	for i in 3:
		var y := 98.0 + i * 82.0
		var x := 406.0
		if eco.statut[i] != Economie.ABSENT:
			if eco.equipe[i]:
				t.append([Rect2(o + Vector2(x - 76, y), Vector2(76, 34)), "Ordre", true, ordonner.emit.bind(i)])
				x -= 82.0
			t.append([Rect2(o + Vector2(x - 96, y), Vector2(96, 34)), "Renvoyer" if eco.equipe[i] else "Embaucher", eco.equipe[i] or eco.argent >= 0.0, _demander.bind("renvoyer" if eco.equipe[i] else "embaucher", i)])
		if eco.statut[i] == Economie.ACHETE:
			continue
		var loue: bool = eco.statut[i] == Economie.LOUE
		t.append([Rect2(o + Vector2(24, y), Vector2(70, 34)), "Rendre" if loue else "Louer", loue or eco.argent >= 0.0, _demander.bind("rendre" if loue else "louer", i)])
		t.append([Rect2(o + Vector2(100, y), Vector2(122, 34)), "Acheter " + dollars(eco.achat[i]), eco.argent >= eco.achat[i], _demander.bind("acheter", i)])
	return t


## Un engin ne se rend ni ne s'achète d'un seul appui.
func _demander(ordre: String, i: int) -> void:
	var cle := "%s%d" % [ordre, i]
	if ordre in ["louer", "embaucher"] or (_sur == cle and _sur_reste > 0.0):
		_sur_reste = 0.0
		commercer.emit(ordre, float(i))
	else:
		_sur = cle
		_sur_reste = 3.0


func _place_tourner() -> Vector2:
	return Vector2(size.x - 232, _haut())


func _place_vitesse() -> Vector2:
	return Vector2(size.x - 320, _haut())


func _place_volant() -> Vector2:
	return Vector2(size.x - 250, _bas() - 470)


func _place_annuler() -> Vector2:
	return Vector2(size.x / 2, _bas() - 130)


func _toucher_vitesse() -> void:
	vitesse = {1: 2, 2: 4, 4: 1}[vitesse]


## Boutons visibles pour l'engin conduit : [place, action].
func _boutons() -> Array:
	var b := [[_place_refaire(), _toucher_refaire], [_place_accueil(), accueil.emit], [_place_engin(), changer.emit], [_place_batee(), batee.emit], [_place_tourner(), tourner.emit],
			[_place_coffre(), _toucher_coffre], [_place_vitesse(), _toucher_vitesse],
			[_place_metre(), func() -> void: metre = not metre]]
	if confie and au_volant:
		b.append([_place_volant(), rendre.emit])
	if engin == Chantier.TOMBEREAU:
		b.append([_place_action(), action.emit])
	if engin == Chantier.PELLE:
		b.append([_place_rouler(), _toucher_rouler])
	return b


func _toucher_refaire() -> void:
	if _confirme > 0.0:
		_confirme = 0.0
		refaire.emit()
	else:
		_confirme = 3.0


func _toucher_coffre() -> void:
	panneau = not panneau


func _toucher_rouler() -> void:
	rouler = not rouler


## Ordre en cours de tracé : un doigt dessine, deux doigts déplacent et zooment.
func _tracer_ordre(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch and ev.pressed:
		if ev.position.distance_to(_place_annuler()) < 44.0:
			pose = -1
			_doigts.clear()
			return
		_places[ev.index] = ev.position
		if _doigts.is_empty():
			_doigts[ev.index] = "trace"
			_debuts[ev.index] = ev.position
		else:
			for i: int in _doigts:
				_doigts[i] = "vue"
			_doigts[ev.index] = "vue"
	elif ev is InputEventScreenTouch:
		if _doigts.get(ev.index) == "trace":
			tracer.emit(_debuts[ev.index], ev.position, true)
		for d: Dictionary in [_doigts, _places, _debuts]:
			d.erase(ev.index)
	elif ev is InputEventScreenDrag and _doigts.has(ev.index):
		if _doigts[ev.index] == "trace":
			tracer.emit(_debuts[ev.index], ev.position, false)
		else:
			regarder.emit((ev.position - _places[ev.index]) / maxf(_doigts.size(), 1.0))
			for i: int in _doigts:
				if i != ev.index:
					var o: Vector2 = _places[i]
					zoom.emit(maxf(o.distance_to(_places[ev.index]), 1.0) / maxf(o.distance_to(ev.position), 1.0))
					break
		_places[ev.index] = ev.position


func _input(ev: InputEvent) -> void:
	if pose >= 0 and bilan.is_empty():
		_tracer_ordre(ev)
		return
	if ev is InputEventScreenTouch:
		if not ev.pressed:
			if _doigts.get(ev.index) == "manche":
				_bouger_manche(_centre())
			elif _doigts.get(ev.index) == "droit":
				_bouger_droit(_centre_droit())
			elif _doigts.get(ev.index) == "camera" and _debuts.has(ev.index):
				var d: Array = _debuts[ev.index]
				if ev.position.distance_to(d[0]) < 14.0 and Time.get_ticks_msec() - d[1] < 300:
					toucher.emit(ev.position)
			_debuts.erase(ev.index)
			_doigts.erase(ev.index)
			_places.erase(ev.index)
			return
		var p: Vector2 = ev.position
		if not bilan.is_empty():
			for t: Array in _touches():
				if t[0].grow(10).has_point(p):
					t[3].call()
			return
		for b: Array in _boutons():
			if p.distance_to(b[0]) < 38.0:
				b[1].call()
				return
		_places[ev.index] = p
		if panneau and _cadre().has_point(p):
			if p.distance_to(_place_fermer()) < 36.0:
				panneau = false
			elif p.y < _cadre().position.y + 48.0:
				onglet = clampi(int((p.x - _cadre().position.x - 14.0) / 92.0), 0, 3)
			elif onglet == 0 and _rail_debit().grow_individual(20, 30, 20, 26).has_point(p):
				_doigts[ev.index] = "debit"
				_bouger_debit(p)
			else:
				for t: Array in _touches():
					if t[2] and t[0].grow(6).has_point(p):
						t[3].call()
						break
			return
		if p.distance_to(_centre()) < R * 1.6:
			_doigts[ev.index] = "manche"
			_bouger_manche(p)
		elif engin == Chantier.PELLE and p.distance_to(_centre_droit()) < R * 1.5:
			_doigts[ev.index] = "droit"
			_bouger_droit(p)
		elif engin == Chantier.BULLDOZER and _rail().grow_individual(40, 40, 70, 40).has_point(p):
			_doigts[ev.index] = "levier"
			_bouger_levier(p)
		else:
			_doigts[ev.index] = "camera"
			_debuts[ev.index] = [p, Time.get_ticks_msec()]
	elif ev is InputEventScreenDrag and _doigts.has(ev.index):
		match _doigts[ev.index]:
			"manche":
				_bouger_manche(ev.position)
			"droit":
				_bouger_droit(ev.position)
			"debit":
				_bouger_debit(ev.position)
			"levier":
				_bouger_levier(ev.position)
			"camera":
				var autres := _doigts.keys().filter(
						func(i: int) -> bool: return i != ev.index and _doigts[i] == "camera")
				if autres.is_empty():
					camera.emit(ev.position - _places[ev.index])
				else:
					var o: Vector2 = _places[autres[0]]
					zoom.emit(maxf(o.distance_to(_places[ev.index]), 1.0) / maxf(o.distance_to(ev.position), 1.0))
		_places[ev.index] = ev.position


func _bouger_manche(p: Vector2) -> void:
	_manche = ((p - _centre()) / R).limit_length(1.0)
	gaz = _zone_morte(-_manche.y)
	tour = _zone_morte(_manche.x)


func _bouger_droit(p: Vector2) -> void:
	_droit = ((p - _centre_droit()) / R).limit_length(1.0)
	fleche = _zone_morte(-_droit.y)
	godet = _zone_morte(_droit.x)


func _zone_morte(a: float) -> float:
	return signf(a) * clampf((absf(a) - 0.18) / 0.75, 0.0, 1.0)


func _bouger_debit(p: Vector2) -> void:
	var r := _rail_debit()
	var d: float = u.debit_max * clampf((p.x - r.position.x) / r.size.x, 0.0, 1.0)
	debit = 0.0 if d < 2.0 else maxf(roundf(d), 4.0)


func _bouger_levier(p: Vector2) -> void:
	var r := _rail()
	var l := lerpf(borne.y, borne.x, clampf((p.y - r.position.y) / r.size.y, 0.0, 1.0))
	lame = 0.0 if absf(l) < 0.05 else l  # cran au niveau du sol


func _draw() -> void:
	if pose >= 0:
		_dessiner_ordre()
		if not bilan.is_empty():
			_dessiner_bilan()
		return
	_dessiner_bulles()
	var bras := engin == Chantier.PELLE and not rouler
	_dessiner_manche(_centre(), _manche, "Bras" if bras else "Conduire", ["Tendre", "Tourner", "Ramener", ""] if bras else [])
	if engin == Chantier.PELLE:
		_dessiner_manche(_centre_droit(), _droit, "Flèche et godet", ["Baisser", "Ouvrir", "Lever", "Fermer"], 0.35 if rouler else 1.0)
	elif engin == Chantier.BULLDOZER:
		_dessiner_levier()
	_dessiner_charge()
	_dessiner_boutons()
	if not u.is_empty():
		_dessiner_coffre()
		if panneau:
			_dessiner_panneau()
	if _reste > 0.0:
		var c := Vector2(size.x / 2, _haut() + (0.0 if _paysage() else 90.0))
		if panneau and not _paysage():
			c.y = _cadre().end.y + 50.0
		draw_rect(Rect2(c.x - 200, c.y - 34, 400, 84), Color(0, 0, 0, 0.45))
		_texte(message, c)
		_texte(detail, c + Vector2(0, 34), 24, Color(0.8, 0.8, 0.8).lerp(Color(1.0, 0.82, 0.2), eclat))
	if not bilan.is_empty():
		_dessiner_bilan()
	_texte("%d ips" % Engine.get_frames_per_second(), Vector2(56, _haut() + 7), 20)


func _dessiner_ordre() -> void:
	var c := Vector2(size.x / 2, _haut() + 20.0)
	draw_rect(Rect2(c.x - 300, c.y - 36, 600, 84), Color(0, 0, 0, 0.6))
	_texte(consigne, c, 23)
	_texte("Deux doigts : déplacer et zoomer", c + Vector2(0, 32), 17, Color(0.8, 0.8, 0.8))
	var b := _place_annuler()
	draw_circle(b, 34, Color(0.75, 0.2, 0.15, 0.85))
	for s: float in [-1.0, 1.0]:
		draw_line(b + Vector2(-11, -11 * s), b + Vector2(11, 11 * s), BLANC, 4.0)
	_texte("Annuler", b + Vector2(0, 60), 20)


## Casque au-dessus des engins confiés ; une bulle quand le conducteur a besoin du joueur.
func _dessiner_bulles() -> void:
	for l: Array in bulles:
		var p: Vector2 = l[0]
		_casque(p, 1.0)
		if l[2]:
			var w := _police.get_string_size(l[1], HORIZONTAL_ALIGNMENT_LEFT, -1, 18).x + 24.0
			var k := Rect2(clampf(p.x - w / 2, 6.0, maxf(size.x - w - 6.0, 6.0)), p.y - 58, w, 32)
			draw_rect(k, Color(0.72, 0.2, 0.12, 0.9))
			draw_colored_polygon([p + Vector2(-7, -26), p + Vector2(7, -26), p + Vector2(0, -16)], Color(0.72, 0.2, 0.12, 0.9))
			_gauche(l[1], k.position + Vector2(12, 22), 18)


func _casque(p: Vector2, e: float) -> void:
	draw_circle(p, 15 * e, Color(0, 0, 0, 0.45))
	draw_arc(p + Vector2(0, 3) * e, 5 * e, PI, TAU, 12, JAUNE, 9 * e)
	draw_line(p + Vector2(-12, 4) * e, p + Vector2(12, 4) * e, JAUNE, 3 * e)


const FOND := Color(0, 0, 0, 0.32)
const BLANC := Color(1, 1, 1, 0.85)
const JAUNE := Color(0.93, 0.62, 0.07)
const OR := Color(1.0, 0.85, 0.35)
const ROUGE := Color(1.0, 0.45, 0.35)
const VERT := Color(0.5, 0.9, 0.45)


## `sens` : ce que fait chaque direction (haut, droite, bas, gauche) ; vide = flèches.
func _dessiner_manche(c: Vector2, m: Vector2, nom: String, sens: Array, vif := 1.0) -> void:
	draw_circle(c, R, FOND)
	draw_arc(c, R, 0, TAU, 48, Color(1, 1, 1, 0.35 * vif), 2.0, true)
	draw_circle(c + m * R * 0.6, 34.0 if sens.is_empty() else 24.0, Color(1, 1, 1, 0.75 * vif))
	for a in 4:
		var d := Vector2.UP.rotated(a * PI / 2)
		var n := Vector2(-d.y, d.x)
		if sens.is_empty() or sens[a] == "" or sens[a] == "Tourner":
			draw_colored_polygon([c + d * 78, c + d * 64 + n * 9, c + d * 64 - n * 9], Color(1, 1, 1, 0.55 * vif))
		else:
			_texte(sens[a], c + d * (66 if a % 2 == 0 else 55) + Vector2(0, 5), 15, Color(1, 1, 1, vif))
	_texte(nom, c + Vector2(0, R + 30), 22 if sens.is_empty() else 20, Color(1, 1, 1, vif))


func _dessiner_levier() -> void:
	var r := _rail()
	var b := borne
	draw_rect(r, FOND)
	var sol_y := remap(0.0, b.y, b.x, r.position.y, r.end.y)
	draw_rect(Rect2(r.position.x, sol_y, r.size.x, r.end.y - sol_y), Color(0.55, 0.33, 0.16, 0.8))
	draw_line(Vector2(r.position.x - 12, sol_y), Vector2(r.end.x + 12, sol_y), BLANC, 2.0)
	_texte("sol", Vector2(r.end.x + 32, sol_y + 6), 18)
	var o := Vector2(r.get_center().x, remap(lame, b.y, b.x, r.position.y, r.end.y))
	draw_circle(o, 30, JAUNE)
	draw_arc(o + Vector2(12, -2), 17, PI * 0.72, PI * 1.28, 10, Color.BLACK, 5.0, true)
	draw_line(o + Vector2(0, -2), o + Vector2(15, -2), Color.BLACK, 4.0)
	_texte("Lame", Vector2(o.x, r.end.y + 56))


## Couche ou état, volume et mélange (brun : stérile, doré : graviers).
func _dessiner_charge() -> void:
	var m := Vector2(size.x / 2 + (0 if engin == Chantier.PELLE else 12), _bas() - 190)
	if titre != "":
		_texte(titre, m)
	_texte(("%.0f m³" if engin != Chantier.PELLE else "%.1f m³") % charge, m + Vector2(0, 30), 20)
	var l := 150.0 * clampf(charge / charge_max, 0.0, 1.0)
	draw_rect(Rect2(m.x - 75, m.y + 42, 150, 10), FOND)
	draw_rect(Rect2(m.x - 75, m.y + 42, l, 10), Color(0.42, 0.26, 0.15))
	draw_rect(Rect2(m.x - 75, m.y + 42, l * part, 10), Color(0.93, 0.74, 0.35))


func _dessiner_boutons() -> void:
	# Batée
	# Accueil
	var ac := _place_accueil()
	draw_circle(ac, 27, FOND)
	draw_colored_polygon([ac + Vector2(-14, 0), ac + Vector2(0, -13), ac + Vector2(14, 0)], BLANC)
	draw_rect(Rect2(ac + Vector2(-9, 0), Vector2(18, 11)), BLANC)
	_texte("Accueil", ac + Vector2(0, 46), 16)
	# Mètre : carreaux au sol, et mesure du trou
	var b := _place_metre()
	draw_circle(b, 27, JAUNE if metre else FOND)
	var km := Color.BLACK if metre else BLANC
	draw_rect(Rect2(b + Vector2(-17, -7), Vector2(34, 14)), km, false, 2.0)
	for k in 5:
		draw_line(b + Vector2(-10 + k * 5, -7), b + Vector2(-10 + k * 5, 1 if k % 2 else -2), km, 2.0)
	_texte("Mètre", b + Vector2(0, 46), 16)
	if not trou.is_empty() and not panneau:
		var c := Vector2(100, _haut() + 78)
		draw_rect(Rect2(c, Vector2(262, 58 if not metre else 80)), Color(0, 0, 0, 0.42))
		_gauche(("Trou %.0f × %.0f m, fond %.1f m" % [trou.cotes.x, trou.cotes.y, trou.fond]).replace(".", ","), c + Vector2(12, 24), 18)
		_gauche(("Ici %.1f m de profondeur" % trou.ici).replace(".", ","), c + Vector2(12, 47), 15, Color(1, 1, 1, 0.8))
		if metre:
			_gauche("1 carreau = 1 m, trait fort = 5 m", c + Vector2(12, 69), 14, Color(1, 1, 1, 0.8))
	b = _place_batee()
	draw_circle(b, 27, FOND)
	draw_set_transform(b, 0.0, Vector2(1.0, 0.5))
	draw_circle(Vector2.ZERO, 19, Color(0.62, 0.64, 0.66))
	draw_circle(Vector2(0, 2), 14, Color(0.25, 0.22, 0.2))
	draw_set_transform(Vector2.ZERO)
	for q: Vector2 in [Vector2(-5, 1), Vector2(2, 4), Vector2(6, -1)]:
		draw_circle(b + q, 2.4, Color(1.0, 0.82, 0.2))
	_texte("Batée", b + Vector2(0, 46), 18)
	# Remettre le terrain
	b = _place_refaire()
	draw_circle(b, 27, Color(0.75, 0.2, 0.15, 0.8) if _confirme > 0.0 else FOND)
	draw_arc(b, 13, -PI * 0.35, PI * 1.35, 24, BLANC, 3.0, true)
	var t := b + Vector2.from_angle(-PI * 0.35) * 13
	draw_colored_polygon([t + Vector2(-9, -4), t + Vector2(4, -8), t + Vector2(3, 6)], BLANC)
	if _confirme <= 0.0:
		_texte("Nouveau", b + Vector2(0, 48), 16)
	else:
		_texte("Encore : nouvelle partie", Vector2(size.x - 150, _haut() + 78))
	# Changer d'engin : silhouette de l'engin conduit et deux flèches
	b = _place_engin()
	draw_circle(b, 27, FOND)
	_silhouette(b + Vector2(0, -3))
	for s: float in [-1.0, 1.0]:
		var f := b + Vector2(s * 9, 16)
		draw_colored_polygon([f + Vector2(s * 7, 0), f + Vector2(-s * 2, -5), f + Vector2(-s * 2, 5)], BLANC)
	if _confirme <= 0.0:
		_texte(NOMS[engin], b + Vector2(0, 48), 18)
	# Portrait / paysage : le téléphone tel qu'il sera
	b = _place_tourner()
	draw_circle(b, 27, FOND)
	var tel := Vector2(11, 19) if _paysage() else Vector2(19, 11)
	draw_rect(Rect2(b - tel / 2, tel), BLANC, false, 2.5)
	for q: float in [0.0, PI]:
		draw_arc(b, 18, q + 0.25, q + 1.3, 10, BLANC, 2.5, true)
		var w := b + Vector2.from_angle(q + 1.3) * 18
		var u := Vector2.from_angle(q + 1.3 + PI / 2)
		draw_colored_polygon([w + u * 7, w + u.orthogonal() * 5, w - u.orthogonal() * 5], BLANC)
	if _confirme <= 0.0:
		_texte("Portrait" if _paysage() else "Paysage", b + Vector2(-6, 48), 18)
	# Vitesse du temps
	b = _place_vitesse()
	draw_circle(b, 27, JAUNE if vitesse > 1 else FOND)
	var kv := Color.BLACK if vitesse > 1 else BLANC
	for x: float in [-11.0, 1.0]:
		draw_colored_polygon([b + Vector2(x, -9), b + Vector2(x + 12, 0), b + Vector2(x, 9)], kv)
	if _confirme <= 0.0:
		_texte("Temps ×%d" % vitesse if reelle > vitesse * 0.85 else ("réel ×%.1f" % reelle).replace(".", ","), b + Vector2(0, 48), 16)
	# Rendre le volant au conducteur
	if confie and au_volant:
		b = _place_volant()
		draw_circle(b, 27, FOND)
		_casque(b, 1.15)
		_texte("Lui rendre", b + Vector2(0, 46), 18)
	# Action de l'engin
	if engin == Chantier.BULLDOZER:
		return
	b = _place_action()
	if engin == Chantier.PELLE:
		b = _place_rouler()
		draw_circle(b, 27, JAUNE if rouler else FOND)
		var k := Color.BLACK if rouler else BLANC
		draw_arc(b + Vector2(-9, 0), 8, PI * 0.5, PI * 1.5, 12, k, 3.0, true)
		draw_arc(b + Vector2(9, 0), 8, -PI * 0.5, PI * 0.5, 12, k, 3.0, true)
		draw_line(b + Vector2(-9, -8), b + Vector2(9, -8), k, 3.0)
		draw_line(b + Vector2(-9, 8), b + Vector2(9, 8), k, 3.0)
		for x: float in [-9.0, 0.0, 9.0]:
			draw_circle(b + Vector2(x, 0), 3, k)
		_texte("Rouler", b + Vector2(0, 46), 18)
	else:
		draw_circle(b, 34, JAUNE if benne_levee else FOND)
		var c := Color.BLACK if benne_levee else BLANC
		draw_line(b + Vector2(-18, 14), b + Vector2(18, 14), c, 3.0)
		draw_colored_polygon([b + Vector2(16, 10), b + Vector2(-12, -14), b + Vector2(-18, -4), b + Vector2(4, 12)], c)
		_texte("Baisser" if benne_levee else "Benne", b + Vector2(0, 58))


func _dessiner_coffre() -> void:
	var b := _place_coffre()
	draw_circle(b, 27, JAUNE if panneau else FOND)
	var k := Color.BLACK if panneau else JAUNE
	draw_rect(Rect2(b + Vector2(-16, -1), Vector2(32, 13)), k)
	draw_colored_polygon([b + Vector2(-16, -3), b + Vector2(-13, -12), b + Vector2(13, -12), b + Vector2(16, -3)], k)
	draw_rect(Rect2(b + Vector2(-3, -5), Vector2(6, 8)), BLANC if panneau else Color(0.2, 0.15, 0.05))
	_texte(onces(u.coffre), b + Vector2(0, 48), 18, OR)
	var reste := int(ceilf(eco.duree - eco.temps))
	_ombre(dollars(eco.argent), b + Vector2(40, 0), 22, Color.WHITE if eco.argent >= 0.0 else ROUGE)
	_ombre("Semaine %d · %d:%02d" % [eco.semaine, reste / 60, reste % 60], b + Vector2(40, 24), 15, Color(1, 1, 1, 0.85))


func _dessiner_panneau() -> void:
	var k := _cadre()
	var o := k.position
	draw_rect(k, Color(0.05, 0.06, 0.07, 0.72))
	for i in 4:
		var ici := onglet == i
		_gauche(["Usine", "Or", "Engins", "Eau"][i], o + Vector2(24 + i * 92, 34), 21, Color.WHITE if ici else Color(1, 1, 1, 0.55))
		if ici:
			draw_rect(Rect2(o + Vector2(24 + i * 92, 42), Vector2([54, 24, 66, 36][i], 3)), JAUNE)
	var f := _place_fermer()
	for s: float in [-1.0, 1.0]:
		draw_line(f + Vector2(-8, -8 * s), f + Vector2(8, 8 * s), BLANC, 3.0)
	if onglet == 1:
		_dessiner_or(o)
	elif onglet == 2:
		_dessiner_engins(o)
	elif onglet == 3:
		_dessiner_eau(o)
	else:
		_dessiner_usine(o)
	for t: Array in _touches():
		_touche(t)


func _touche(t: Array) -> void:
	var k: Rect2 = t[0]
	draw_rect(k, JAUNE if t[2] else Color(0.35, 0.35, 0.35))
	if t[1] == "Nettoyer" and u.nettoyage > 0.0:
		draw_rect(Rect2(k.position, Vector2(k.size.x * (1.0 - u.nettoyage / u.nettoyage_max), k.size.y)), Color(0.5, 0.75, 0.85))
	var taille := 18
	while _police.get_string_size(t[1], HORIZONTAL_ALIGNMENT_LEFT, -1, taille).x > k.size.x - 8.0:
		taille -= 1
	_texte(t[1], k.get_center() + Vector2(0, 7), taille)


func _dessiner_or(o: Vector2) -> void:
	_gauche("Coffre : %s" % onces(u.coffre), o + Vector2(24, 78), 20, OR)
	_gauche("Valeur : %s" % dollars(u.coffre / Usine.ONCE * eco.cours), o + Vector2(24, 104), 17)
	var h: Array = eco.historique
	_gauche("Cours : %s l'once" % dollars(eco.cours), o + Vector2(24, 144), 17)
	if h.size() > 1:
		var e: float = (h[-1] / h[-2] - 1.0) * 100.0
		_gauche(("%+.1f %% cette semaine" % e).replace(".", ","), o + Vector2(24, 168), 15, VERT if e >= 0.0 else ROUGE)
	# Courbe des dernières semaines
	var k := Rect2(o + Vector2(236, 66), Vector2(170, 104))
	draw_rect(k, Color(1, 1, 1, 0.08))
	var bas: float = h.min() - 60.0
	var haut: float = h.max() + 60.0
	var pts := PackedVector2Array()
	for i in h.size():
		pts.append(Vector2(k.end.x - 8.0 - (h.size() - 1 - i) * 14.0, remap(h[i], bas, haut, k.end.y, k.position.y)))
	if pts.size() > 1:
		draw_polyline(pts, OR, 2.5, true)
	draw_circle(pts[-1], 4, OR)


func _dessiner_engins(o: Vector2) -> void:
	for i in 3:
		var y := 72.0 + i * 82.0
		var e := "e" if i == 1 else ""
		var etat: String = ["absent%s, location %s" % [e, dollars(eco.location[i])], "loué%s %s" % [e, dollars(eco.location[i])], "à toi"][eco.statut[i]]
		var sur := _sur_reste > 0.0 and _sur.ends_with(str(i))
		_gauche("Appuie encore pour confirmer" if sur else "%s : %s" % [NOMS[i], etat], o + Vector2(24, y), 17, JAUNE if sur else Color.WHITE)
		if not sur and eco.statut[i] != Economie.ABSENT:
			_gauche(eco.avis[i] if eco.equipe[i] else "Conducteur : %s par semaine" % dollars(eco.salaire), o + Vector2(24, y + 19), 14, ROUGE if eco.alerte[i] else Color(1, 1, 1, 0.75))
	_gauche("À payer en fin de semaine : %s" % dollars(eco.a_payer), o + Vector2(24, 336), 16, Color(1, 1, 1, 0.8))


func _goutte(c: Vector2, k: Color) -> void:
	draw_circle(c + Vector2(0, 3), 7, k)
	draw_colored_polygon([c + Vector2(-6, 0), c + Vector2(0, -11), c + Vector2(6, 0)], k)


func _dessiner_eau(o: Vector2) -> void:
	const BLEU := Color(0.45, 0.75, 0.95)
	_goutte(o + Vector2(32, 72), BLEU)
	_gauche("Eau de l'usine", o + Vector2(48, 78), 19)
	if not eau.circuit:
		_gauche("Secours seul : 4 m³ de graviers par minute au plus.", o + Vector2(24, 112), 15, Color(1, 1, 1, 0.85))
		_gauche("Creuse un bassin (10 × 10 m, 1,5 m de fond),", o + Vector2(24, 136), 15, Color(1, 1, 1, 0.85))
		_gauche("puis pose la pompe dedans pour doubler le débit.", o + Vector2(24, 156), 15, Color(1, 1, 1, 0.85))
	else:
		_jauge(o + Vector2(24, 112), "Fond au tuyau", ("%.1f m" % eau.fond).replace(".", ","), eau.fond / 1.5, 1.0, BLEU, BLEU if eau.fond >= eau.mini else ROUGE)
		_jauge(o + Vector2(222, 112), "Eau", "sale" if eau.trouble > 0.75 else "trouble" if eau.trouble > 0.3 else "propre", eau.trouble, 1.0, Color(0.6, 0.42, 0.25), Color(0.6, 0.42, 0.25))
		var avis := "Le bassin fournit %d %% de l'eau" % roundi((1.0 - eau.secours) * 100.0)
		if eau.perte > 0.03:
			avis = "Eau sale : %d %% d'or perdu. Agrandis ou cure le bassin" % roundi(eau.perte * 100.0)
		elif eau.fond < eau.mini:
			avis = "Peu de fond : attends qu'il se remplisse, ou cure-le"
		_gauche(avis, o + Vector2(24, 158), 15, ROUGE if eau.perte > 0.03 else Color(1, 1, 1, 0.85))
	draw_line(o + Vector2(24, 176), o + Vector2(406, 176), Color(1, 1, 1, 0.2), 1.0)
	_goutte(o + Vector2(32, 200), JAUNE)
	_gauche("Pompe de fosse", o + Vector2(48, 206), 19)
	var etat := "%s par semaine, %s par minute" % [dollars(eco.pompe_location), dollars(eco.pompe_carburant)]
	if eau.louee:
		etat = "à poser" if not eau.posee else "arrêtée" if not eau.marche else "tire %d m³ par minute" % roundi(eau.pompe) if eau.pompe > 1.0 else "à sec, ne consomme rien"
	_gauche(etat, o + Vector2(24, 230), 15, Color(1, 1, 1, 0.85))


func _dessiner_bilan() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color(0, 0, 0, 0.45))
	var k := _cadre_bilan()
	var o := k.position
	draw_rect(k, Color(0.05, 0.06, 0.07, 0.92))
	_texte("Bilan de la semaine %d" % bilan.semaine, o + Vector2(215, 40), 24)
	var y := 82.0
	for l: Array in [["Or récolté", onces(bilan.recolte), OR], ["Ventes d'or", dollars(bilan.ventes), VERT], ["Carburant", dollars(-bilan.carburant), ROUGE],
			["Locations", dollars(-bilan.locations), ROUGE], ["Conducteurs", dollars(-bilan.salaires), ROUGE], ["Camp et usine", dollars(-bilan.camp), ROUGE], ["Achat d'engins", dollars(-bilan.achats), ROUGE]]:
		if l[0] == "Achat d'engins" and bilan.achats <= 0.0 or l[0] == "Conducteurs" and bilan.salaires <= 0.0:
			continue
		_gauche(l[0], o + Vector2(40, y), 18)
		_droite(l[1], o + Vector2(390, y), 18, l[2])
		y += 27.0
	draw_line(o + Vector2(40, y - 12), o + Vector2(390, y - 12), Color(1, 1, 1, 0.3), 1.0)
	_gauche("Résultat", o + Vector2(40, y + 14), 21)
	_droite(dollars(bilan.resultat), o + Vector2(390, y + 14), 21, VERT if bilan.resultat >= 0.0 else ROUGE)
	_gauche("Argent", o + Vector2(40, y + 42), 18)
	_droite(dollars(bilan.argent), o + Vector2(390, y + 42), 18)
	_texte("Trop de dettes : les engins loués sont repartis" if bilan.repartis else "L'or passe de %s à %s" % [dollars(bilan.ancien), dollars(bilan.cours)],
			o + Vector2(215, 334), 16, ROUGE if bilan.repartis else Color(1, 1, 1, 0.8))
	_touche(_touches()[0])


func _droite(s: String, p: Vector2, t: int, c := Color.WHITE) -> void:
	_gauche(s, p - Vector2(_police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x, 0), t, c)


func _ombre(s: String, p: Vector2, t: int, c := Color.WHITE) -> void:
	draw_string_outline(_police, p, s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 6, Color(0, 0, 0, 0.6))
	_gauche(s, p, t, c)


func _dessiner_usine(o: Vector2) -> void:
	# Débit : la partie verte est sans perte
	_gauche("Débit : %s" % ("arrêt" if debit <= 0.0 else "%d m³/min" % debit), o + Vector2(24, 68), 18)
	var r := _rail_debit()
	var ok: float = u.debit_conseille / u.debit_max
	draw_rect(r, Color(0.6, 0.24, 0.16))
	draw_rect(Rect2(r.position, Vector2(r.size.x * ok, r.size.y)), Color(0.3, 0.55, 0.28))
	draw_circle(Vector2(r.position.x + r.size.x * debit / u.debit_max, r.get_center().y), 17, JAUNE)
	# Trémie et tapis
	_jauge(o + Vector2(24, 138), "Trémie", "%.0f m³" % u.tremie, u.tremie / u.tremie_max, u.part, Color(0.42, 0.26, 0.15), Color(0.93, 0.74, 0.35))
	_jauge(o + Vector2(222, 138), "Tapis", ("%.1f g d'or" % u.tapis).replace(".", ","), u.tapis / u.tapis_max, 1.0, JAUNE, JAUNE if u.tapis < u.tapis_max else Color(0.9, 0.3, 0.2))
	# Récupération et ce qui cloche
	_gauche("Or récupéré : %d %%" % roundi(u.taux * 100.0), o + Vector2(24, 200), 20,
			Color(0.95, 0.4, 0.3).lerp(Color(0.5, 0.9, 0.45), clampf((u.taux - 0.5) / 0.45, 0.0, 1.0)))
	_gauche(u.avis, o + Vector2(24, 235), 16, Color(1, 1, 1, 0.8))


func _jauge(o: Vector2, nom: String, valeur: String, plein: float, dore: float, fond: Color, vif: Color) -> void:
	_gauche("%s : %s" % [nom, valeur], o, 17)
	var l := 184.0 * clampf(plein, 0.0, 1.0)
	draw_rect(Rect2(o + Vector2(0, 10), Vector2(184, 11)), Color(1, 1, 1, 0.16))
	draw_rect(Rect2(o + Vector2(0, 10), Vector2(l, 11)), fond)
	draw_rect(Rect2(o + Vector2(0, 10), Vector2(l * dore, 11)), vif)


func _gauche(s: String, p: Vector2, t: int, c := Color.WHITE) -> void:
	draw_string(_police, p, s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)


func _silhouette(o: Vector2) -> void:
	match engin:
		Chantier.BULLDOZER:
			draw_rect(Rect2(o.x - 13, o.y + 1, 20, 7), JAUNE)
			draw_rect(Rect2(o.x - 11, o.y - 9, 9, 10), JAUNE)
			draw_line(o + Vector2(13, -5), o + Vector2(13, 9), JAUNE, 4.0)
		Chantier.PELLE:
			draw_rect(Rect2(o.x - 14, o.y + 3, 17, 6), JAUNE)
			draw_rect(Rect2(o.x - 12, o.y - 7, 11, 10), JAUNE)
			draw_polyline([o + Vector2(-2, -2), o + Vector2(6, -13), o + Vector2(14, -4), o + Vector2(10, 6)], JAUNE, 3.0)
		Chantier.TOMBEREAU:
			draw_colored_polygon([o + Vector2(-16, -8), o + Vector2(4, -8), o + Vector2(2, 2), o + Vector2(-14, 2)], JAUNE)
			draw_rect(Rect2(o.x + 6, o.y - 6, 9, 9), JAUNE)
			for x: float in [-11.0, -2.0, 10.0]:
				draw_circle(o + Vector2(x, 6), 4, JAUNE)


func _texte(s: String, p: Vector2, t := 22, c := Color.WHITE) -> void:
	var l := _police.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, t).x
	draw_string_outline(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, 6, Color(0, 0, 0, 0.6))
	draw_string(_police, p - Vector2(l / 2, 0), s, HORIZONTAL_ALIGNMENT_LEFT, -1, t, c)
