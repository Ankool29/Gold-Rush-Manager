extends SceneTree
## Vérification sans écran : scripts, volume et or conservés, or au bon endroit, chantier de 10 × 10 m, durées.

var fautes := 0


func _init() -> void:
	for d: String in ["scripts", "scripts/sim", "scripts/vue", "shaders"]:
		for f in DirAccess.get_files_at("res://" + d):
			if f.ends_with(".gd") or f.ends_with(".gdshader"):
				var r := load("res://%s/%s" % [d, f])
				controle(r != null and not (r is GDScript and not r.can_instantiate()), "chargement " + f)
	_vallee()
	if OS.get_environment("VALLEE") != "":  # essai court
		print("OK" if fautes == 0 else "ÉCHEC %d" % fautes)
		quit(fautes)
		return
	var t0 := Time.get_ticks_msec()
	var sol := Sol.new(Donnees.charger("terrain"))
	print("génération : %d ms" % (Time.get_ticks_msec() - t0))
	var e := Bulldozer.new(sol, Donnees.charger("engins").bulldozer)
	_or(sol)
	_chantier(sol, e)
	_pics(sol, e)
	_tranchee(sol, e)
	_chargement()
	print("OK" if fautes == 0 else "ÉCHEC %d" % fautes)
	quit(fautes)


func controle(ok: bool, quoi: String) -> void:
	if not ok:
		print("ÉCHEC : ", quoi)
		fautes += 1


func _or(sol: Sol) -> void:
	var lit := 0
	var hors := 0
	var ligne := 200 * Sol.N
	for x in range(20, Sol.N - 20):
		if sol.teneur[ligne + x] > sol.teneur[ligne + lit]:
			lit = x
		if hors == 0 or sol.teneur[ligne + x] < sol.teneur[ligne + hors]:
			hors = x
	var haut_bas := []
	for i: int in [ligne + lit, ligne + hors]:
		var g := sol.z_gravier[i]
		var r := sol.z_roche[i]
		haut_bas.append([(sol._or_sous(i, g) - sol._or_sous(i, g - 0.2)) / 0.2,
				(sol._or_sous(i, r + 0.2) - sol._or_sous(i, r)) / 0.2, (sol._or_sous(i, g) - sol._or_sous(i, r)) / (g - r)])
	print("or g/m³ [haut, contact roche, moyenne] : ancien lit %s, ailleurs %s" % haut_bas)
	controle(haut_bas[0][2] > 5.0 * haut_bas[1][2] and haut_bas[0][1] > 5.0 * haut_bas[0][0], "répartition de l'or")


## Robot : pousse du milieu vers les deux bords, sur trois couloirs, sans entamer les graviers.
func _chantier(sol: Sol, e: Bulldozer) -> void:
	var avant := sol.bilan()
	var images := 0
	var mesures := 0
	var pire := 0
	var total := 0
	var c_max := 0.0
	var passe := 0
	var nu := 0.0
	while images < 60 * 60 * 15:
		nu = _nu(sol)
		if nu > 0.85:
			break
		var s := 1.0 if passe % 6 < 3 else -1.0
		e.pos = Vector2([-3.4, 0.0, 3.4][passe % 3], 4.0 * s)
		e.cap = 0.0 if s > 0.0 else PI
		e.v = 0.0
		passe += 1
		for i in 30:  # se remettre d'aplomb
			e.avancer(1.0 / 60, 0.0, 0.0, 0.6)
		images += 60 * 4  # manœuvre pour changer de couloir
		var bout := 11.0 + passe * 0.35  # le tas s'étale un peu plus loin à chaque passe
		for i in 60 * 30:
			var but := 0.1
			if -e.pos.y * s < 2.6:
				var c := sol.indice(e.pos + e.avant() * Bulldozer.LAME_AV)
				var vise := maxf(sol.z_gravier[c] - 0.02, sol.place[c] - (0.35 if sol.charge < 12.0 else 0.02))
				but = clampf(vise - e._ref_y - e._ref_t * Bulldozer.LAME_AV, e.p.lame_bas_m, 0.6)
			var t := Time.get_ticks_usec()
			e.avancer(1.0 / 60, 1.0, 0.0, but)
			t = Time.get_ticks_usec() - t
			pire = maxi(pire, t)
			total += t
			mesures += 1
			images += 1
			c_max = maxf(c_max, sol.charge)
			if -e.pos.y * s > bout:
				break
		images += int((4.0 + bout) / e.p.vitesse_m_s * 60)  # marche arrière
		if passe % 6 == 0:
			print("  passe %d : %.1f min, nu %d %%, charge max %.1f" % [passe, images / 3600.0, _nu(sol) * 100, c_max])
	for i in 3000:
		if sol.eveil.is_empty():
			break
		sol.ebouler()
	var apres := sol.bilan()
	print("10 × 10 m : %.1f min, %d passes, graviers à nu %d %%, charge max %.1f m³" % [images / 3600.0, passe, nu * 100, c_max])
	print("volume %.2f -> %.2f m³ ; or %.2f -> %.2f g" % [avant.x, apres.x, avant.y, apres.y])
	print("calcul par image : moyenne %.2f ms, pire %.2f ms" % [total / 1000.0 / mesures, pire / 1000.0])
	controle(absf(apres.x - avant.x) < 0.5, "volume conservé")
	controle(absf(apres.y - avant.y) < 0.002 * avant.y, "or conservé")
	controle(sol.eveil.is_empty(), "tas stables")
	controle(nu > 0.85 and images < 3600 * 10, "10 × 10 m en moins de 10 min")


func _nu(sol: Sol) -> float:
	var n := 0
	for z in 20:
		for x in 20:
			var i := sol.indice(Vector2(x * 0.5 - 4.75, z * 0.5 - 4.75))
			if sol.place[i] <= sol.z_gravier[i] + 0.05 and sol.h[i] - sol.place[i] < 0.25:
				n += 1
	return n / 400.0


## Poussée en biais et en virage : le tas doit rester lisse, sans pics, quelle que soit la charge.
func _pics(sol: Sol, e: Bulldozer) -> void:
	var pic := 0.0
	var haut := 0.0
	var pire := 0
	for angle: float in [0.0, 0.5, 1.1]:
		sol.refaire()
		e.replacer()
		e.pos = Vector2(10, 25)
		e.cap = angle
		for i in 60 * 14:
			var t := Time.get_ticks_usec()
			e.avancer(1.0 / 60, 1.0, 0.25 if i > 500 else 0.0, -0.4 if sol.charge < 20.0 else 0.0)
			pire = maxi(pire, Time.get_ticks_usec() - t)
			if i % 6 > 0:
				continue
			var d := e.avant()
			var c := Vector2(-d.y, d.x)
			for a in 12:
				for b in 17:
					var j := sol.indice(e.pos + d * (Bulldozer.LAME_AV + 0.75 + a * 0.25) + c * (b - 8) * 0.25)
					var moy := (sol.h[j - 1] + sol.h[j + 1] + sol.h[j - Sol.N] + sol.h[j + Sol.N]) / 4.0
					pic = maxf(pic, sol.h[j] - moy)
					haut = maxf(haut, sol.h[j] - e.coupe())
	print("tas devant la lame : pic %.2f m, hauteur max %.2f m, pire image %.2f ms" % [pic, haut, pire / 1000.0])
	controle(pic < 0.3 and haut < 3.0, "tas lisse devant la lame")


## Grosses charges répétées dans la même tranchée, lame basse : pas de colonne sur les côtés.
func _tranchee(sol: Sol, e: Bulldozer) -> void:
	sol.refaire()
	var raide := 0.0
	var haut := 0.0
	var total := 0
	var pire := 0
	var n := 0
	for passe in 8:
		e.replacer()
		e.pos = Vector2(-15, 20)
		e.cap = 0.35
		for i in 60 * 12:
			var t := Time.get_ticks_usec()
			e.avancer(1.0 / 60, 1.0, 0.3 if i > 420 else 0.0, -0.4)
			t = Time.get_ticks_usec() - t
			total += t
			pire = maxi(pire, t)
			n += 1
			if i % 10 > 0:
				continue
			for a in range(-12, 24):
				for b in range(-24, 25):
					var j := sol.indice(e.pos + e.avant() * (Bulldozer.LAME_AV + a * 0.25) + Vector2(cos(e.cap), -sin(e.cap)) * b * 0.25)
					haut = maxf(haut, sol.h[j])
					if sol.h[j] - sol.place[j] > 0.3:
						raide = maxf(raide, sol.h[j] - minf(sol.h[j + 2], minf(sol.h[j - 2], minf(sol.h[j + 2 * Sol.N], sol.h[j - 2 * Sol.N]))))
	print("tranchée : hauteur max %.2f m, dénivelé max sur 50 cm %.2f m, calcul %.2f ms, pire %.2f ms" % [haut, raide, total / 1000.0 / n, pire / 1000.0])
	controle(haut < 3.5, "pas de colonne au bord de la tranchée")


## Robot pelleteur : creuse, tourne, vide dans le tombereau garé à gauche, puis le tombereau sort et vide.
func _chargement() -> void:
	var sol := Sol.new(Donnees.charger("terrain"))
	var c := Chantier.new(sol)
	var p := c.pelle
	var t := c.tombereau
	var avant := sol.bilan()
	t.pos = Vector2(-16.5, 5.0)
	t.reposer(1.0)
	c.actif = Chantier.PELLE
	var images := 0
	var godets := 0
	var pire := 0
	var total := 0
	var phase := 0
	var attente := 0
	var vers_benne := t.centre_benne() - p.pos
	var angle_benne := atan2(-vers_benne.x, -vers_benne.y)
	while t.benne.vol < 17.5 and images < 60 * 300:
		attente += 1
		var cote := 0.22 * (godets % 3 - 1)  # il change un peu de place à chaque godet
		if phase == 0 and _piloter(c, cote, 8.8, sol.hauteur(p.pos + p.vers(cote) * 8.8) - p.y + 0.3, 0.0) and p.godet.vol < 0.1:
			phase = 1
			attente = 0
		elif phase == 1:  # ramener le balancier en gardant la flèche basse, puis fermer
			c.tour = 0.0
			c.gaz = -1.0
			c.fleche = 1.0  # la terre porte le godet : la morsure se règle seule
			c.godet = 0.0
			if p.godet.vol > 3.5 or p.portee < 4.5 or attente > 400:
				phase = 2
		elif phase == 2:  # fermer et lever
			c.gaz = 0.0
			c.godet = -1.0 if p.pli() < 1.0 else 0.0
			c.fleche = -1.0
			if p.haut > 2.5:
				phase = 3
		elif phase == 3 and _piloter(c, angle_benne, vers_benne.length(), 4.6, 1.0):
			phase = 4
			godets += 1
		elif phase == 4 and _piloter(c, angle_benne, vers_benne.length(), 4.4, -0.8) and p.godet.vol < 0.05:
			phase = 5
		elif phase == 5 and _piloter(c, cote, 8.8, 3.0, 0.0):
			phase = 0
		var u := Time.get_ticks_usec()
		c.avancer(1.0 / 60)
		u = Time.get_ticks_usec() - u
		pire = maxi(pire, u)
		total += u
		images += 1
		if images % 300 == 0 and OS.has_environment("SUIVI"):
			print("  t %d phase %d tour %.2f portee %.1f haut %.2f pli %.2f godet %.1f benne %.1f" % [images / 60, phase, p.tourelle, p.portee, p.haut, p.pli(), p.godet.vol, t.benne.vol])
	print("chargement : %.0f s, %d godets, benne %.1f m³ (%d %% graviers), calcul %.2f ms, pire %.2f ms" % [images / 60.0, godets, t.benne.vol, t.benne.part * 100, total / 1000.0 / images, pire / 1000.0])
	controle(t.benne.vol > 17.0 and godets <= 6 and images < 60 * 120, "benne pleine en 6 godets et 2 minutes")
	# Le tombereau part, tourne et vide.
	c.actif = Chantier.TOMBEREAU
	for i in 60 * 6:
		c.gaz = 1.0
		c.tour = -0.6 if i > 120 else 0.0
		c.avancer(1.0 / 60)
	var roule := t.pos.distance_to(Vector2(-16.5, 5.0))
	t.leve = true
	for i in 60 * 14:
		c.gaz = 0.3 if i > 300 else 0.0
		c.tour = 0.0
		c.avancer(1.0 / 60)
	t.leve = false
	for i in 1500:
		sol.ebouler()
	print("tombereau : roule %.0f m, reste %.2f m³ après vidage" % [roule, t.benne.vol])
	controle(roule > 8.0 and t.benne.vol < 0.01, "tombereau roule et vide")
	var apres := sol.bilan()
	apres.x += (t.benne.vol + p.godet.vol) / 1.25
	apres.y += t.benne.vol * t.benne.or_m + p.godet.vol * p.godet.or_m
	print("volume %.2f -> %.2f m³ ; or %.2f -> %.2f g" % [avant.x, apres.x, avant.y, apres.y])
	controle(absf(apres.x - avant.x) < 0.5 and absf(apres.y - avant.y) < 0.002 * avant.y, "conservation avec pelle et tombereau")
	_pentes()
	_conduite()
	_chocs()
	_lavage()
	_argent()
	_reprise()
	_equipe()
	_eau()
	_amenage()


func _piloter(c: Chantier, tour: float, r: float, h: float, pli: float) -> bool:
	var k := c.conducteurs[Chantier.PELLE] as ConducteurPelle
	var la := k.viser(c.pelle, tour, r, h, pli)
	c.gaz = k.gaz
	c.tour = k.tour
	c.fleche = k.fleche
	c.godet = k.godet
	return la


## Plein, le tombereau passe une rampe à 25 % et refuse une pente à 60 %.
func _pentes() -> void:
	for essai: Array in [[0.25, true], [0.6, false]]:
		var sol := Sol.new(Donnees.charger("terrain"))
		for z in Sol.N:
			for x in Sol.N:
				var i := z * Sol.N + x
				sol.h[i] = clampf(-(z * Sol.C - Sol.DEMI) * essai[0], 0.0, 4.0)
				sol.place[i] = sol.h[i]
		var t := Tombereau.new(sol, Donnees.charger("engins").tombereau)
		t.pos = Vector2(0, 6)
		t.benne.ajouter(18.0, 0.5, 0.0)
		t.reposer(1.0)
		for i in 60 * 20:
			t.avancer(1.0 / 60, 1.0, 0.0)
		print("rampe à %d %% : arrivé à %.1f m de haut" % [essai[0] * 100, t.y])
		controle((t.y > 3.5) == essai[1], "rampe à %d %%" % (essai[0] * 100))


func _chocs() -> void:
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	c.bulldozer.pos = c.pelle.pos + Vector2(0, 12)
	c.gaz = 1.0
	for i in 60 * 10:
		c.avancer(1.0 / 60)
	var d := c.bulldozer.pos.distance_to(c.pelle.pos)
	c.gaz = -1.0
	for i in 60 * 3:
		c.avancer(1.0 / 60)
	print("choc : arrêt à %.1f m, repart à %.1f m" % [d, c.bulldozer.pos.distance_to(c.pelle.pos)])
	controle(d > 4.0 and c.bulldozer.pos.distance_to(c.pelle.pos) > d + 3.0, "les engins ne se traversent pas")


## Tombereau : il braque à l'arrêt des deux moitiés, tourne court, reste droit en vidant et ne monte pas sur son tas.
func _conduite() -> void:
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	var t := c.tombereau
	c.actif = Chantier.TOMBEREAU
	t.pos = Vector2(22, -20)  # loin des autres engins
	t.reposer(1.0)
	c.tour = 1.0
	for i in 90:
		c.avancer(1.0 / 60)
	print("braquage à l'arrêt : cabine %.2f, benne %.2f rad" % [t.cap, t.cap2])
	controle(t.cap < -0.4 and t.cap2 > 0.1, "les deux moitiés pivotent")
	c.gaz = 0.35
	var x := Vector2(t.pos.x, t.pos.x)
	for i in 60 * 25:
		c.avancer(1.0 / 60)
		x = Vector2(minf(x.x, t.pos.x), maxf(x.y, t.pos.x))
	print("rayon de braquage au pas : %.1f m" % ((x.y - x.x) / 2))
	controle((x.y - x.x) / 2 < 10.0, "rayon de braquage")
	c.gaz = 0.0
	c.tour = 0.0
	for i in 120:
		c.avancer(1.0 / 60)
	t.benne.ajouter(18.0, 0.5, 0.0)
	t.leve = true
	for i in 60 * 20:
		c.gaz = 0.25 if i > 400 else 0.0
		c.avancer(1.0 / 60)
	var penche := 0.0
	c.gaz = -1.0
	for i in 60 * 14:
		c.avancer(1.0 / 60)
		penche = maxf(penche, absf(t.tangage2))
	print("vidage : reste %.1f m³ ; en reculant sur le tas : inclinaison max %.2f, bloqué %s" % [t.benne.vol, penche, t.bloque])
	controle(t.benne.vol < 0.01 and penche < 0.35 and t.bloque, "il ne monte pas sur son tas")


## Une benne vidée dans la trémie, lavée, pesée ; puis débit, tri et sortie bouchée.
func _lavage() -> void:
	var or_benne := {}
	# [nom, or g/m³, part de graviers, débit]
	for essai: Array in [["riche", 1.0, 1.0, 8.0], ["pauvre", 0.06, 1.0, 8.0], ["riche, débit à fond", 1.0, 1.0, 20.0], ["riche, moitié stérile", 1.0, 0.4, 8.0]]:
		var sol := Sol.new(Donnees.charger("terrain"))
		var c := Chantier.new(sol)
		var t := c.tombereau
		var us := c.usine
		c.eau.p.secours_m3_min = 1000.0
		us.debit = essai[3]
		c.actif = Chantier.TOMBEREAU
		t.pos = us.entree() + Vector2(0, -Tombereau.AV - Tombereau.AR - 3.6)
		t.reposer(1.0)
		var avant := sol.bilan()
		t.benne.ajouter(18.0, essai[2], essai[1])
		t.leve = true
		var n := 0
		while (t.benne.vol > 0.0 or us.volume_total() > 0.0) and n < 60 * 400:
			c.avancer(1.0 / 60)
			n += 1
		us.nettoyer()
		for i in 60 * 7:
			c.avancer(1.0 / 60)
		or_benne[essai[0]] = us.coffre
		for i in 800:
			sol.ebouler()
		var apres := sol.bilan()
		print("%s : %.0f s, %.1f g au coffre sur %.1f" % [essai[0], n / 60.0, us.coffre, 18.0 * essai[1]])
		controle(absf(apres.x - avant.x - 18.0 / 1.25) < 0.5 and absf(apres.y + us.or_total() - avant.y - 18.0 * essai[1]) < 0.002 * avant.y, "conservation à l'usine")
	controle(or_benne["riche"] > 17.0 and or_benne["riche"] > 5.0 * or_benne["pauvre"], "graviers riches")
	controle(or_benne["riche, débit à fond"] < 0.7 * or_benne["riche"] and or_benne["riche, moitié stérile"] < 0.88 * or_benne["riche"], "les mauvais choix coûtent")
	# Bouchon : elle s'arrête d'elle-même, puis la lame pousse des graviers dans la trémie.
	var sol := Sol.new(Donnees.charger("terrain"))
	var c := Chantier.new(sol)
	c.usine.debit = 20.0
	c.usine.eau = null
	var lave := 0.0
	for i in 60 * 900:
		if c.usine.tremie.vol < 5.0:
			c.usine.tremie.ajouter(20.0, 1.0, 0.5)
			lave += 20.0
		c.usine.avancer(1.0 / 60)
		sol.ebouler()
		if c.usine.bouchee:
			break
	print("sortie bouchée après %.0f m³" % lave)
	controle(c.usine.bouchee and lave > 40.0, "bouchon")
	var b := c.bulldozer
	b.pos = c.usine.entree() + Vector2(0, -14)
	b.cap = PI
	b.reposer(1.0)
	c.usine.tremie = Charge.new()
	c.gaz = 1.0
	c.lame = -0.2
	for i in 60 * 9:
		c.avancer(1.0 / 60)
	print("poussé à la lame : %.1f m³ dans la trémie, bulldozer en %s" % [c.usine.tremie.vol, b.pos])
	controle(c.usine.tremie.vol > 2.0 and b.pos.y < 11.0, "trémie à la lame, usine infranchissable")


func _argent() -> void:
	var e := Economie.new(Donnees.charger("economie"))
	# Jeu correct : 2 onces par semaine, conduite continue ; on achète dès que possible en gardant de quoi payer la suite.
	var achats := []
	for s in 8:
		for i in 1200:
			e.avancer(1.0, 1)
		e.vendre(2.0 * Usine.ONCE)
		for i: int in [2, 1]:
			if e.argent > e.p.achat[i] + 1000.0 and e.acheter(i):
				achats.append([s + 1, ["", "pelle", "tombereau"][i]])
	print("économie : achats [semaine, engin] %s ; argent %.0f $ ; cours %.0f à %.0f $" % [achats, e.argent, e.historique.min(), e.historique.max()])
	controle(achats.size() == 2 and achats[0][0] <= 3, "premier achat en moins d'une heure")
	# Sans rien vendre : les engins loués repartent, le bulldozer reste, et une once suffit à relouer.
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	c.tombereau.benne.ajouter(5.0, 0.5, 1.0)
	c.actif = Chantier.TOMBEREAU
	c.eco.temps = 1199.99
	c.eco.argent = -500.0
	c.avancer(1.0 / 60)
	controle(c.eco.bilan.repartis and c.actif == Chantier.BULLDOZER and c.suivant() == Chantier.BULLDOZER and c.tombereau.benne.vol == 0.0, "dettes : engins repartis")
	c.usine.coffre = 2.0 * Usine.ONCE
	controle(c.commercer("vendre", 1.0) and c.commercer("louer", 2.0) and c.pelle.benne == c.tombereau and c.eco.argent > 0.0, "se refaire")
	print("dettes : argent %.0f $ après deux onces, tombereau revenu en %s" % [c.eco.argent, c.tombereau.pos])
	controle(Commandes.dollars(-1234567.0) == "-1 234 567 $" and Commandes.dollars(999.6) == "1 000 $", "écriture des montants")


## Quitter puis revenir : tout doit être à sa place, même si le dernier fichier est abîmé.
func _reprise() -> void:
	const F := "user://essai.sav"
	var a := Chantier.new(Sol.new(Donnees.charger("terrain")))
	a.gaz = 1.0
	a.lame = -0.3
	for i in 600:
		a.avancer(1.0 / 60)
	a.pelle.godet.ajouter(2.0, 0.5, 1.0)
	a.pelle.tourelle = 1.0
	a.tombereau.benne.ajouter(7.0, 0.8, 0.9)
	a.usine.tremie.ajouter(9.0, 0.9, 0.7)
	a.usine.coffre = 12.0
	a.eco.acheter(0)
	a.commercer("vendre", 0.5)
	a.commercer("rendre", 1.0)
	a.commercer("embaucher", 0.0)
	a.conducteurs[0].donner({"zone": Rect2(-5, -5, 9, 8), "sens": Vector2(0, -1)})
	a.actif = Chantier.TOMBEREAU
	var t0 := Time.get_ticks_usec()
	var d := Sauvegarde.copier(a)
	var t1 := Time.get_ticks_usec()
	controle(Sauvegarde.ecrire(d, F) and Sauvegarde.ecrire(d, F), "écriture")
	var t2 := Time.get_ticks_usec()
	var taille := FileAccess.get_file_as_bytes(F).size()
	for abime in [false, true]:
		if abime:
			FileAccess.open(F, FileAccess.WRITE).store_string("abîmé")
		var b := Chantier.new(Sol.new(Donnees.charger("terrain")))
		controle(Sauvegarde.charger(b, F), "lecture")
		controle(b.sol.bilan().is_equal_approx(a.sol.bilan()) and b.sol.h == a.sol.h and b.sol.or_m == a.sol.or_m, "terrain repris")
		controle(b.bulldozer.pos == a.bulldozer.pos and b.pelle.tourelle == 1.0 and b.tombereau.benne.vol == 7.0 and b.actif == a.actif, "engins repris")
		controle(b.usine.tremie.vol == a.usine.tremie.vol and b.usine.coffre == 6.0 and b.eco.argent == a.eco.argent and not b.eco.dispo(1), "usine et argent repris")
		controle(b.eco.equipe == a.eco.equipe and b.conducteurs[0].ordre == a.conducteurs[0].ordre and b.confie(0), "équipe et ordres repris")
		b.avancer(1.0 / 60)
	print("sauvegarde : copie %.1f ms, écriture %.0f ms, %.1f Mo" % [(t1 - t0) / 1000.0, (t2 - t1) / 2000.0, taille / 1048576.0])
	for f: String in [F, F + ".bak"]:
		DirAccess.remove_absolute(f)


## Une équipe complète, sans aide : décaper, puis creuser, charger, transporter et laver.
func _equipe() -> void:
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	c.synchrone = true
	c.eco.argent = 50000.0
	var suivi := OS.has_environment("SUIVI")
	var zone := Rect2(-6, -16, 12, 12)
	c.pelle.pos = Vector2(-14, 8)
	c.tombereau.pos = Vector2(12, 10)
	c.tombereau.reposer(1.0)
	c.pelle.reposer(1.0)
	c.actif = Chantier.TOMBEREAU
	var avant := c.sol.bilan()
	controle(c.commercer("embaucher", 0.0) and c.eco.a_payer() == c.eco.p.camp + c.eco.p.location[1] + c.eco.p.location[2] + c.eco.p.salaire, "salaire")
	c.conducteurs[0].donner({"zone": zone, "sens": Vector2(-1, 0)})
	var n := 0
	while not c.conducteurs[0].alerte and n < 60 * 1500:
		c.avancer(1.0 / 60)
		n += 1
		if suivi and n % 14400 == 0:
			print("  bulldozer %d min : %s, %d passes, reste %.2f, pos %s" % [n / 3600, c.conducteurs[0].avis, c.conducteurs[0]._passes, c.conducteurs[0]._meilleur, c.bulldozer.pos])
	print("décapage confié : %.1f min pour 12 × 12 m, « %s », reste %.2f m" % [n / 3600.0, c.conducteurs[0].avis, c.conducteurs[0]._meilleur])
	controle(c.conducteurs[0].avis == "Zone terminée" and n < 60 * 1300, "bulldozer autonome")
	# Pelle et tombereau
	c.commercer("embaucher", 1.0)
	c.commercer("embaucher", 2.0)
	c.conducteurs[1].donner({"zone": zone})
	c.conducteurs[2].donner({"point": Vector2(10, -10)})
	c.usine.debit = 12.0
	c.commercer("pompe", 1.0)
	c.eau.aspire[1] = zone.get_center()
	c.eau.rejette[1] = Vector2(-38, -38)
	var bennes := 0
	var pleine := false
	var or0 := c.usine.or_total()
	var pire := 0
	var total := 0
	n = 0
	while n < 60 * 60 * 15:
		var t0 := Time.get_ticks_usec()
		c.avancer(1.0 / 60)
		t0 = Time.get_ticks_usec() - t0
		pire = maxi(pire, t0)
		total += t0
		n += 1
		if c.tombereau.benne.vol > 12.0:
			pleine = true
		elif pleine and c.tombereau.benne.vol < 0.1:
			pleine = false
			bennes += 1
		if suivi and n % 7200 == 0:
			print("  %.1f min : pelle %d « %s » godet %.1f pos %s ; tombereau %d « %s » benne %.1f en %s ; %d bennes" % [n / 3600.0, c.conducteurs[1].phase, c.conducteurs[1].avis, c.pelle.godet.vol, c.pelle.pos, c.conducteurs[2].phase, c.conducteurs[2].avis, c.tombereau.benne.vol, c.tombereau.centre_benne(), bennes])
	print("équipe complète : %d bennes en 15 min, %.1f g d'or passés à l'usine, pelle « %s », tombereau « %s », calcul %.2f ms, pire %.0f ms" % [bennes, c.usine.or_total() - or0, c.conducteurs[1].avis, c.conducteurs[2].avis, total / 1000.0 / n, pire / 1000.0])
	controle(bennes >= 4, "équipe autonome")
	var apres := c.sol.bilan()
	apres.x += (c.tombereau.benne.vol + c.pelle.godet.vol + c.usine.volume_total()) / 1.25
	apres.y += c.usine.or_total() + c.tombereau.benne.vol * c.tombereau.benne.or_m + c.pelle.godet.vol * c.pelle.godet.or_m
	controle(absf(apres.x - avant.x) < 0.6 and absf(apres.y - avant.y) < 0.002 * avant.y, "conservation avec l'équipe")
	# Le joueur prend le volant, puis le rend.
	c.gaz = 0.5
	c.avancer(1.0 / 60)
	controle(not c.confie(Chantier.TOMBEREAU), "le joueur reprend le volant")
	c.gaz = 0.0
	c.rendre_volant()
	controle(c.confie(Chantier.TOMBEREAU), "volant rendu")


## Creuse une fosse d'un coup (essais).
func _fosse(sol: Sol, r: Rect2, fond: Callable) -> void:
	for z in range(roundi((r.position.y + 50) * 4), roundi((r.end.y + 50) * 4)):
		for x in range(roundi((r.position.x + 50) * 4), roundi((r.end.x + 50) * 4)):
			var i := z * Sol.N + x
			sol._prendre(i, maxf(sol.h[i] - fond.call(i), 0.0))


func _eau() -> void:
	# Une fosse jusqu'à la roche se remplit, la pompe la vide, un fossé la fait couler.
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	var s := c.sol
	var o := c.eau
	_fosse(s, Rect2(-6, -16, 12, 12), func(i: int) -> float: return s.z_roche[i])
	o.reprendre()
	var t := Time.get_ticks_usec()
	var l := ""
	for n in 60 * 60 * 25:
		o.avancer(1.0 / 60)
		if n % 18000 == 17999:
			l += " %d min %.0f m³" % [n / 3600 + 1, o.volume() - o.citerne]
	t = Time.get_ticks_usec() - t
	var plein := o.volume()
	print("fosse 12 × 12 m :%s ; profondeur au centre %.2f m ; calcul %.2f ms par image" % [l, o.profondeur(Vector2(0, -10)), t / 1000.0 / 90000])
	controle(plein > 80.0 and absf(o.entrees - o.sorties - plein) < 0.01 * plein, "eau suivie")
	c.commercer("pompe", 1.0)
	o.aspire[1] = Vector2(3, -8)
	o.rejette[1] = Vector2(-30, -30)
	var min_vide := 0
	for n in 60 * 60 * 20:
		c.avancer(1.0 / 60)
		if o.profondeur(Vector2(0, -10)) < 0.25:
			min_vide = n
			break
	print("pompe : à sec en %.1f min, reste %.2f m, carburant %.0f $, eau rejetée %.0f m³" % [min_vide / 3600.0, o.profondeur(Vector2(0, -10)), c.eco.carburant, o.volume() - o.citerne])
	controle(min_vide > 0, "la pompe vide la fosse")
	controle(absf(o.entrees - o.sorties - o.volume()) < 0.01 * plein, "eau suivie avec la pompe")
	c = Chantier.new(Sol.new(Donnees.charger("terrain")))
	var s2 := c.sol
	o = c.eau
	var y := s2.hauteur(Vector2(-20, 0))
	_fosse(s2, Rect2(-30, -5, 10, 10), func(_i: int) -> float: return y - 1.2)
	_fosse(s2, Rect2(-20, -1, 14, 2), func(_i: int) -> float: return y - 1.4)
	_fosse(s2, Rect2(-6, -4, 8, 8), func(_i: int) -> float: return y - 3.0)
	o.reprendre()
	for z in range(46, 55):
		for x in range(21, 30):
			o.e[z * Eau.N + x] = 1.0
	for z in Eau.N:
		o._sonder(z)
	o.entrees = o.volume()
	for n in 60 * 120:
		o.avancer(1.0 / 60)
	var bas := 0.0
	for z in range(46, 55):
		for x in range(44, 53):
			bas += o.e[z * Eau.N + x]
	print("fossé : %.0f m³ passés en bas sur 81 en 2 min" % bas)
	controle(bas > 40.0, "le fossé coule")
	# Usine : secours seul, puis circuit fermé avec bassin, 20 minutes.
	for ferme: bool in [false, true]:
		c = Chantier.new(Sol.new(Donnees.charger("terrain")))
		var s3 := c.sol
		o = c.eau
		if ferme:
			_fosse(s3, Rect2(12, 14, 10, 10), func(_i: int) -> float: return s3.hauteur(Vector2(17, 13)) - 1.5)
			o.aspire[0] = Vector2(14, 22)
			o.rejette[0] = Vector2(20, 16)
		o.reprendre()
		var avant := s3.bilan()
		var lave := 0.0
		var orr := 0.0
		var sale := 0.0
		for n in 60 * 60 * 20:
			if c.usine.tremie.vol < 5.0:
				c.usine.tremie.ajouter(20.0, 1.0, 1.0)
				lave += 20.0
				orr += 20.0
			if c.usine.tapis > 50.0:
				c.usine.nettoyer()
			if c.usine.bouchee or n % 3600 == 0:  # résidus dégagés
				for x in range(-40, 41):
					for z in range(-40, 41):
						var i := s3.indice(c.usine.sortie() + Vector2(x, z) * 0.25)
						if s3.h[i] > s3.place[i] + 0.3:
							avant.x -= (s3.h[i] - s3.place[i] - 0.3) / 1.25 * 0.0625
							s3.h[i] = s3.place[i] + 0.3
			c.avancer(1.0 / 60)
			sale = maxf(sale, o.perte())
		var fait := lave - c.usine.tremie.vol
		print("%s : %.0f m³ lavés en 20 min, perte max par eau sale %d %%, trouble %.3f, fond au tuyau %.2f m, boue déposée ou en suspension %.1f m³, secours %d %%" % ["circuit fermé" if ferme else "secours seul", fait, sale * 100, o.trouble, o.profondeur(o.aspire[0]) if ferme else 0.0, fait / 6.0 if ferme else 0.0, o.secours * 100])
		controle((fait > 120.0 and sale < 0.12) if ferme else (fait > 70.0 and fait < 90.0), "eau de l'usine")
		var apres := s3.bilan()
		var ecart := apres.x + (c.usine.volume_total() + o.boue_total()) / 1.25 - avant.x - lave / 1.25
		print("   écart de volume de terre %.2f m³, écart d'eau %.3f m³" % [ecart, o.entrees - o.sorties - o.volume()])
		controle(absf(ecart) < 1.5, "terre conservée avec la boue")
	# Bassin trop petit : l'eau revient sale.
	c = Chantier.new(Sol.new(Donnees.charger("terrain")))
	var s5 := c.sol
	o = c.eau
	_fosse(s5, Rect2(15, 16, 5, 4), func(_i: int) -> float: return -1.6)
	o.aspire[0] = Vector2(15.5, 18)
	o.rejette[0] = Vector2(19.5, 18)
	o.reprendre()
	var perte := 0.0
	for n in 60 * 60 * 10:
		if c.usine.tremie.vol < 5.0:
			c.usine.tremie.ajouter(20.0, 1.0, 1.0)
		c.avancer(1.0 / 60)
		perte = maxf(perte, o.perte())
	print("bassin de 5 × 4 m : perte max %d %%, fond %.2f m" % [perte * 100, o.profondeur(o.aspire[0])])
	controle(perte > 0.08, "un petit bassin coûte de l'or")
	# Un engin refuse l'eau profonde et peut en ressortir.
	c = Chantier.new(Sol.new(Donnees.charger("terrain")))
	var s4 := c.sol
	o = c.eau
	_fosse(s4, Rect2(-8, -20, 16, 12), func(i: int) -> float: return maxf(s4.z_roche[i], -0.3 * maxf(0.0, -7.0 - (i / Sol.N * 0.25 - 50.0)) + 0.2))
	o.reprendre()
	for k in Eau.N * Eau.N:
		if o.fond[k] < -0.8:
			o.e[k] = -0.8 - o.fond[k]
	o.reprendre()
	c.bulldozer.pos = Vector2(0, -2)
	c.bulldozer.reposer(1.0)
	c.gaz = 1.0
	c.lame = 1.0
	for n in 60 * 15:
		c.avancer(1.0 / 60)
	var p1 := o.profondeur(c.bulldozer.pos)
	var stop := c.bulldozer.pos.y
	c.gaz = -1.0
	for n in 60 * 5:
		c.avancer(1.0 / 60)
	print("gué : arrêt dans %.2f m d'eau à z %.1f, puis recule jusqu'à %.1f" % [p1, stop, c.bulldozer.pos.y])
	controle(p1 < 0.85 and p1 > 0.3 and c.bulldozer.pos.y > stop + 4.0, "gué")
	var d := Sauvegarde.copier(c)
	Sauvegarde.ecrire(d, "user://eau.sav")
	var b := Chantier.new(Sol.new(Donnees.charger("terrain")))
	controle(Sauvegarde.charger(b, "user://eau.sav") and b.eau.e == c.eau.e and absf(b.eau.entrees - b.eau.sorties - b.eau.volume()) < 0.1, "eau reprise")
	DirAccess.remove_absolute("user://eau.sav")


## Nouvelle partie : bassin prêt à l'emploi, mesure des trous, ancienne partie remise à flot.
func _amenage() -> void:
	var c := Chantier.new(Sol.new(Donnees.charger("terrain")))
	controle(c.sol.trou(Vector2.ZERO).is_empty(), "pas de trou au départ")
	controle(c.amenager() and not c.amenager(), "bassin posé une fois")
	for n in 60 * 60 * 5:
		if c.usine.tremie.vol < 5.0:
			c.usine.tremie.ajouter(20.0, 1.0, 1.0)
		c.avancer(1.0 / 60)
	print("bassin offert : usine à %.1f m³/min après 5 min, fond %.2f m, perte %d %%" % [c.usine.reel, c.eau.profondeur(c.eau.aspire[0]), c.eau.perte() * 100])
	controle(c.usine.reel > 7.0 and c.eau.perte() < 0.05, "plein débit dès le départ")
	var s := c.sol
	_fosse(s, Rect2(-20, -20, 9, 6), func(i: int) -> float: return s.z_sterile[i] + 0.25 - 1.5)
	var m := s.trou(Vector2(-16, -17))
	print("mesure d'un trou de 9 × 6 × 1,5 m : %s" % m)
	controle(absf(m.cotes.x - 9.0) <= 0.5 and absf(m.cotes.y - 6.0) <= 0.5 and absf(m.fond - 1.5) < 0.1 and absf(m.vol - 81.0) < 9.0, "mesure du trou")
	# Partie d'avant : même fichier sans la marque « amenage », en négatif.
	var a := Chantier.new(Sol.new(Donnees.charger("terrain")))
	a.eco.argent = -900.0
	var d := Sauvegarde.copier(a)
	d.erase("amenage")
	Sauvegarde.ecrire(d, "user://vieux.sav")
	var b := Chantier.new(Sol.new(Donnees.charger("terrain")))
	controle(Sauvegarde.charger(b, "user://vieux.sav") and b.eco.argent == 6000.0 and b.eau.circuit(), "ancienne partie remise à flot")
	b.eco.argent = -900.0
	Sauvegarde.ecrire(Sauvegarde.copier(b), "user://vieux.sav")
	controle(Sauvegarde.charger(a, "user://vieux.sav") and a.eco.argent == -900.0, "une seule fois")
	for f: String in ["user://vieux.sav", "user://vieux.sav.bak"]:
		DirAccess.remove_absolute(f)


## La vallée : lecture, marche libre, obstacles respectés, un gué entre les deux rives.
func _vallee() -> void:
	var t0 := Time.get_ticks_msec()
	var v := Vallee.new()
	print("vallée : lue en %d ms" % (Time.get_ticks_msec() - t0))
	controle(absf(v.hauteur(Vector2(10, 20)) - v.h[532 * v.n + 522]) < 0.001, "hauteur exacte sur la grille")
	var m := Marcheur.new(v)
	controle(v.profondeur(m.pos) == 0.0, "départ au sec")
	# Marches au hasard : jamais dans un tronc, en eau profonde, ni hors de la carte
	var alea := RandomNumberGenerator.new()
	alea.seed = 3
	var pire := 0.0
	var ecart := 0.0
	var loin := 0.0
	t0 = Time.get_ticks_usec()
	for essai in 40:
		m.poser(v.cabane + Vector2(6, 0))
		var d := Vector2.from_angle(alea.randf() * TAU)
		for i in 60 * 90:
			if i % 240 == 0:
				d = d.rotated(alea.randf_range(-0.7, 0.7))
			m.avancer(1.0 / 60.0, d)
			pire = maxf(pire, v.profondeur(m.pos))
			ecart = maxf(ecart, absf(m.y - v.hauteur(m.pos)))
		loin = maxf(loin, m.pos.distance_to(v.cabane))
		controle(m.pos.abs()[m.pos.abs().max_axis_index()] <= Vallee.BORD, "marcheur sur la carte")
	print("marche : %.1f µs par pas, le plus loin %.0f m, eau %.2f m, pieds à %.2f m du sol" % [(Time.get_ticks_usec() - t0) / 216000.0, loin, pire, ecart])
	controle(pire < Marcheur.GUE + 0.3, "pas d'eau profonde")
	controle(ecart < 0.5, "pieds au sol")
	controle(loin > 150.0, "on peut s'éloigner")
	# Caméra sans à-coup après une longue marche, sur un terrain qui change l'allure
	m.poser(v.cabane + Vector2(6, 0))
	var saut := 0.0
	var tete := m.balancement()
	for i in 60 * 120:
		m.avancer(1.0 / 60.0, Vector2.from_angle(i * 0.002) * (0.7 + 0.3 * sin(i * 0.05)))
		saut = maxf(saut, m.balancement().distance_to(tete))
		tete = m.balancement()
	print("tête : au plus %.1f mm par image" % (saut * 1000.0))
	controle(saut < 0.013, "caméra sans à-coup")
	_or_vallee(v)
	_main(m)
	# Contre un arbre
	var a := Vector2(v.arbres[0], v.arbres[1])
	m.poser(a + Vector2(-4, 0))
	var pres := INF
	for i in 300:
		m.avancer(1.0 / 60.0, (a - m.pos).normalized())
		pres = minf(pres, m.pos.distance_to(a))
	controle(pres > Marcheur.RAYON, "un tronc arrête")
	# Traversée : chercher à pied, case par case, ce qu'on peut atteindre depuis la cabane
	var vu := PackedByteArray()
	vu.resize(v.n * v.n)
	var file := PackedInt32Array([(int(v.cabane.y) + 512) * v.n + int(v.cabane.x) + 518])
	vu[file[0]] = 1
	var k := 0
	while k < file.size():
		var i := file[k]
		k += 1
		for s: int in [1, -1, v.n, -v.n]:
			var j := i + s
			if j < v.n or j >= v.n * (v.n - 1) or j % v.n in [0, v.n - 1] or vu[j]:
				continue
			if v.h[j] - v.h[i] < 0.9 and v.niveau[j] - v.h[j] < Marcheur.GUE - 0.1:
				vu[j] = 1
				file.append(j)
	var c := v.cours[0]
	var rives := [0, 0]
	var total := 0
	for i in range(5, c.size() - 5, 5):
		var p := Vector2(c[i], c[i + 1])
		if maxf(absf(p.x), absf(p.y)) > 440.0:
			continue
		total += 1
		var t := (Vector2(c[i + 5], c[i + 6]) - Vector2(c[i - 5], c[i - 4])).normalized().orthogonal()
		for q in 2:
			var b := p + t * (c[i + 3] + 12.0) * (1 if q else -1)
			rives[q] += vu[roundi(b.y + 512) * v.n + roundi(b.x + 512)]
	print("rives atteintes à pied : %d %% et %d %%, carte : %d %%" % [100 * rives[0] / total, 100 * rives[1] / total, 100 * file.size() / vu.size()])
	controle(rives[0] > total * 0.8 and rives[1] > total * 0.8, "les deux rives sont accessibles")


## L'or suit la rivière, et le lavage punit la précipitation.
func _or_vallee(v: Vallee) -> void:
	var b := Batee.new(v)
	b.alea.seed = 1
	var c := v.cours[0]
	var cas := {"dehors": [], "droit": [], "virage doux": [], "virage serré": []}
	for i in range(30, c.size() - 5, 5):
		var p := Vector2(c[i], c[i + 1])
		if absf(p.y) > 440.0:
			continue
		var k := c[i - 26]  # courbure 20 m en amont
		var d := (Vector2(c[i + 5], c[i + 6]) - Vector2(c[i - 5], c[i - 4])).normalized()
		var dedans := Vector2(d.y, -d.x) * signf(k)
		for e: float in [0.5, 3.0, 6.0]:
			if absf(k) < 0.008:
				cas["droit"].append(b.filons.teneur(p + dedans * (c[i + 3] + e)))
			else:
				cas["virage serré" if absf(k) > 0.028 else "virage doux"].append(b.filons.teneur(p + dedans * (c[i + 3] + e)))
				cas["dehors"].append(b.filons.teneur(p - dedans * (c[i + 3] + e)))
	var moy := {}
	for k: String in cas:
		moy[k] = cas[k].reduce(func(a: float, x: float) -> float: return a + x, 0.0) / maxi(cas[k].size(), 1)
	print("or par batée (g) : ", moy)
	controle(moy["virage serré"] > 1.6 * moy["virage doux"] and moy["virage doux"] > 2.0 * moy["droit"] and moy["virage serré"] > 6.0 * moy["dehors"], "l'intérieur des virages serrés paie le mieux")
	var riche := Vector2.ZERO
	var m := 0.0
	for i in range(30, c.size() - 5, 5):
		for e: float in [-8.0, 8.0]:
			var p := Vector2(c[i] + e, c[i + 1])
			if absf(p.y) < 400.0 and b.filons.teneur(p) > m:
				m = b.filons.teneur(p)
				riche = p
	# Un tour par seconde, puis trop vite
	var res := []
	for w: float in [6.3, 14.0]:
		var or_ := 0.0
		var avant := 0
		var garde := 0
		var t := 0.0
		for essai in 40:
			b.remplir(riche, b.filons.teneur(riche))
			or_ += b.masse()
			b.laver()
			while b.phase == Batee.LAVAGE:
				b.tourner(1.0 / 60.0, w / 60.0)
				t += 1.0 / 60.0
			avant += b.tirees
			garde += b.paillettes.size()
			b.ranger()
		res.append([t / 40.0, float(garde) / avant])
		controle(absf(or_ / 40.0 / m - 1.0) < 0.35, "tirage fidèle à la teneur")
	print("lavage : %.1f s, %d %% gardé ; trop vite : %.1f s, %d %% ; meilleur coin %.3f g" % [res[0][0], res[0][1] * 100, res[1][0], res[1][1] * 100, m])
	controle(res[0][0] > 14.0 and res[0][0] < 20.0 and res[0][1] == 1.0, "lavage de 15 à 20 s sans perte")
	controle(res[1][1] < 0.6, "tourner trop vite perd de l'or")
	b.remplir(riche, 0.1)
	b.planter()
	b.planter()
	var d := Batee.new(v)
	d.restaurer(str_to_var(var_to_str(b.etat())))
	controle(d.piquets.size() == 1 and b.piquets.size() == 1 and b.piquets[0][0].distance_to(d.piquets[0][0]) < 0.01 and is_equal_approx(d.piquets[0][2], b.piquets[0][2]) and is_equal_approx(d.or_total, b.or_total), "piquets et or gardés")


## Pelle, seau, rampe : terre et or conservés, coin épuisé, production, sauvegarde.
func _main(m: Marcheur) -> void:
	var v := m.vallee
	var b := Batee.new(v)
	b.alea.seed = 2
	var p := Prospecteur.new(v, m, b)
	var c := v.cours[0]
	# Meilleur coin sec d'un virage serré, puis l'endroit de rampe le plus proche
	var coin := Vector2.ZERO
	var mieux := 0.0
	for i in range(30, c.size() - 5, 5):
		for e: float in [-3.0, -1.5, 1.5, 3.0]:
			var d := (Vector2(c[i + 5], c[i + 6]) - Vector2(c[i - 5], c[i - 4])).normalized().orthogonal()
			var q := Vector2(c[i], c[i + 1]) + d * (e + signf(e) * c[i + 3])
			if maxf(absf(q.x), absf(q.y)) < 400.0 and p.creusable(q) and v.profondeur(q) == 0.0 and b.filons.teneur(q) > mieux:
				mieux = b.filons.teneur(q)
				coin = q
	var bon := Vector2(INF, INF)
	var etats := {}
	for z in range(-60, 61):
		for x in range(-60, 61):
			var q := coin + Vector2(x, z) * 0.5
			var j := p.rampe.juger(q)
			etats[j] = etats.get(j, 0) + 1
			if j == Rampe.BON and q.distance_to(coin) < bon.distance_to(coin):
				bon = q
	print("rampe : bon endroit à %.1f m du coin riche ; avis autour (sec, profond, faible, bon, fort) : %s" % [bon.distance_to(coin), etats])
	controle(bon.distance_to(coin) < 25.0, "un bon courant pas trop loin")
	# Partout le long de la rivière, un bon courant assez large et tout près
	var sans := 0
	var points := 0
	var larges := 0.0
	for i in range(30, c.size() - 5, 25):
		var o := Vector2(c[i], c[i + 1])
		if absf(o.y) > 420.0:
			continue
		points += 1
		var trouve := 0
		for a in range(-12, 13, 2):
			for t in range(-7, 8):
				if p.rampe.juger(o + Vector2(t, a)) == Rampe.BON:
					trouve += 1
		sans += 1 if trouve < 4 else 0
		larges += trouve * 2.0 / 25.0
	print("bon courant : absent en %d points sur %d, large de %.1f m en moyenne" % [sans, points, larges / points])
	controle(sans < points * 0.1, "on trouve partout où poser la rampe")
	p.rampe.poser(bon, 0.0)
	# Une séance : creuser, porter, verser, relever
	m.poser(coin)
	p.cible = coin
	var t := 0.0
	var pris := 0.0
	var pelletees := 0
	var trajet := 2.0 * maxf(bon.distance_to(coin) - 3.0, 0.0) / 2.4
	var t0 := Time.get_ticks_usec()
	while pelletees < 200 and not p.roche:
		p.attente = 0.0
		var avant := p.seau_or
		var n := p.seau
		p._creuser()
		if p.seau == n:
			break
		pris += p.seau_or - avant
		pelletees += 1
		t += p.r.pelle.duree
		p.rampe.avancer(p.r.pelle.duree)
		if p.seau == p.r.seau.pelletees:
			t += trajet + 1.5
			p.rampe.avancer(trajet + 20.0)
			m.poser(bon)
			p.agir("rampe")
			controle(p.seau == 0, "seau versé dans la rampe")
			m.poser(coin)
	print("pelle : %.1f ms par pelletée" % ((Time.get_ticks_usec() - t0) / 1000.0 / maxi(pelletees, 1)))
	p.rampe.avancer(60.0)
	var volume := 0.0
	for k: Vector2i in p.fouille.cases:
		for y: float in p.fouille.cases[k]:
			volume += y * Fouille.PAS * Fouille.PAS
	controle(absf(volume - pelletees * p.r.pelle.volume) < 0.03, "terre conservée (%.2f m³ pour %d pelletées)" % [volume, pelletees])
	controle(absf(p.rampe.tapis + p.rampe.perdu + p.seau_or - pris) < 0.0001, "or conservé")
	var parmin := p.rampe.tapis / (t + 25.0) * 60.0
	var batee := mieux / 25.0 * 60.0
	print("séance : %d pelletées, trou de %.2f m, %.2f g gardés sur %.2f en %.0f s ; %.3f g/min contre %.3f à la batée" % [pelletees, p.fouille.profondeur(coin), p.rampe.tapis, pris, t, parmin, batee])
	controle(parmin > 4.0 * batee, "la rampe rapporte bien plus que la batée")
	controle(pelletees > 20 and pelletees < 200, "un trou s'épuise")
	controle(p.fouille.pelleter(coin, 0.02).volume < 0.012, "la roche arrête la pelle")
	# On sort de son trou
	var sorties := []
	for k in 8:
		m.poser(coin)
		for i in 300:
			m.avancer(1.0 / 60.0, Vector2.from_angle(k * TAU / 8.0))
		sorties.append(snappedf(m.pos.distance_to(coin), 0.1))
	print("sortie du trou, dans huit directions (m) : ", sorties)
	controle(sorties.filter(func(x: float) -> bool: return x > 2.5).size() >= 4, "on ressort du trou")
	# Concentré : tout l'or du tapis arrive dans la batée
	var g := p.rampe.tapis
	m.poser(bon)
	p.seau = 0
	p.agir("rampe")
	controle(b.phase == Batee.PLEINE and absf(b.masse() - g) < 0.001, "concentré entier")
	var e := var_to_str(p.etat())
	var w := Prospecteur.new(v, m, Batee.new(v))
	w.restaurer(str_to_var(e))
	controle(absf(w.fouille.profondeur(coin) - p.fouille.profondeur(coin)) < 0.02 and w.rampe.pos.distance_to(bon) < 0.01, "trous et rampe gardés")
	print("sauvegarde : %d ko pour %d cases" % [e.length() / 1024, p.fouille.cases.size()])
	_comptoir(w, bon, parmin, mieux)
	# Anciens lits
	var haut := 0
	var cumul := 0.0
	for z in range(-440, 440, 4):
		for x in range(-300, 300, 4):
			if b.filons.ancien_lit(Vector2(x, z)) and p.creusable(Vector2(x, z)):
				haut += 1
				cumul += b.filons.teneur(Vector2(x, z))
	print("anciens lits : %d m², une pelletée au ras de la roche %.3f g" % [haut * 16, cumul / maxi(haut, 1) * 3.55])
	controle(haut > 60, "des anciens lits à creuser")
	v.fouille = null


## Vente, achats et leurs effets, rythme de la progression, reprise.
func _comptoir(p: Prospecteur, bon: Vector2, parmin: float, mieux: float) -> void:
	var c := p.comptoir
	controle(not c.peut(0), "pas d'achat sans argent")
	p.batee.or_total = 10.0
	var prix := c.prix_g()
	c.vendre()
	controle(p.batee.or_total == 0.0 and absf(c.argent - 10.0 * prix) < 1.0, "vente au cours")
	c.argent = 4700.0
	for i in 4:
		c.acheter(i)
		c.acheter(i)
	controle(c.argent == 0.0 and c.achats.size() == 4, "chaque article une seule fois")
	controle(p.r.seau.pelletees == 8 and p.rampe.r.tapis == 120 and p.r.pelle.duree < 0.7, "matériel utilisé")
	p.rampe.poser(bon, 0.0)
	p.joueur.poser(bon)
	p.batee.phase = Batee.VIDE
	p.rampe.file = 12.0
	p.rampe.file_or = 0.0
	p.seau = 8
	p.seau_or = 0.8
	p.agir("rampe")
	controle(p.seau == 4 and absf(p.seau_or - 0.4) < 0.001, "seau versé en partie si la rampe est chargée")
	var q := Prospecteur.new(p.vallee, p.joueur, Batee.new(p.vallee))
	q.restaurer(str_to_var(var_to_str(p.etat())))
	controle(q.comptoir.achats.size() == 4 and q.r.seau.pelletees == 8, "achats gardés")
	var bas := INF
	var haut := 0.0
	for i in 300:
		c.avancer(600.0)
		bas = minf(bas, c.cours)
		haut = maxf(haut, c.cours)
	# Un coin moyen de virage vaut environ la moitié du meilleur ; un tiers du temps à marcher et chercher
	var gain := parmin * prix * minf(0.05 / mieux, 1.0) * 0.65
	print("comptoir : %.0f $ le gramme, cours de %.0f à %.0f $ l'once ; environ %.0f $/min, premier achat en %.0f min de travail, tout en %.0f min" % [prix, bas, haut, gain, 300.0 / gain, 4700.0 / gain])
