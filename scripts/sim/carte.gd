class_name Carte
extends RefCounted
## Carte en colonnes de sol : roche de fond, puis couches jusqu'à la surface.
## Générée depuis une graine : même graine = même vallée.

signal case_modifiee(x: int, y: int)

enum Surface { FORET, MOUSSE, GRAVIER, EAU, CREUSE }
## Du haut vers le bas. « deblai » = stérile déposé en tas, « stock » = graviers mis en tas pour l'usine.
const COUCHES: Array[String] = ["deblai", "stock", "mousse", "sterile", "permafrost", "gravier"]

var taille: int
var graine: int
var metres_par_niveau: float
var roche := PackedFloat32Array()      # altitude de la roche de fond (m)
var epaisseurs := {}                   # nom de couche -> PackedFloat32Array (m)
var teneur := PackedFloat32Array()     # or dans les graviers (g/m³)
var surface := PackedByteArray()       # Surface
var niveaux := PackedInt32Array()      # hauteur de la surface en niveaux entiers
var niveau_max := 0
var alt_min := 0.0
var case_m := 4.0                      # côté d'une case (m)
var talus_m := 2.5                     # dénivelé maximal d'un tas entre deux cases (m)
var or_stock := PackedFloat32Array()   # or contenu dans le stock de graviers (g)


func _init(p_graine: int, p: Dictionary) -> void:
	graine = p_graine
	taille = int(p.taille)
	metres_par_niveau = float(p.metres_par_niveau)
	case_m = float(p.case_m)
	talus_m = float(p.talus_m)
	_generer(p)


func indice(x: int, y: int) -> int:
	return y * taille + x


func dans(x: int, y: int) -> bool:
	return x >= 0 and y >= 0 and x < taille and y < taille


func niveau(x: int, y: int) -> int:
	return niveaux[indice(x, y)]


func epaisseur(couche: String, x: int, y: int) -> float:
	return epaisseurs[couche][indice(x, y)]


func _generer(p: Dictionary) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = graine
	var v: Dictionary = p.vallee
	var cou: Dictionary = p.couches
	var o: Dictionary = p["or"]
	var n := taille * taille
	var mousse := PackedFloat32Array()
	var sterile := PackedFloat32Array()
	var perma := PackedFloat32Array()
	var grav := PackedFloat32Array()
	var alts := PackedFloat32Array()
	mousse.resize(n)
	sterile.resize(n)
	perma.resize(n)
	grav.resize(n)
	alts.resize(n)
	roche.resize(n)
	teneur.resize(n)
	surface.resize(n)
	niveaux.resize(n)

	# Tirage de la forme de la vallée.
	var amp := taille * rng.randf_range(v.amplitude_min, v.amplitude_max)
	var fond := rng.randf_range(v.largeur_fond_min, v.largeur_fond_max) * 0.5
	var decal := rng.randf_range(v.decalage_paleo_min, v.decalage_paleo_max) * (1.0 if rng.randf() < 0.5 else -1.0)
	var b_meandre := _bruit(graine, 0.012)
	var b_paleo := _bruit(graine + 1, 0.02)
	var b_relief := _bruit(graine + 2, 0.04)
	var b_sol := _bruit(graine + 3, 0.06)
	var b_foret := _bruit(graine + 4, 0.08)
	var lp: float = o.largeur_paleo
	alt_min = INF

	for x in taille:
		var c := taille * 0.5 + b_meandre.get_noise_1d(x) * amp           # ruisseau actuel
		var cp := c + decal + b_paleo.get_noise_1d(x) * amp * 0.5         # ancien lit enterré
		for y in taille:
			var i := indice(x, y)
			var d := absf(y - c)
			var paleo := exp(-pow(absf(y - cp) / lp, 2.0))
			var s := b_sol.get_noise_2d(x, y) * 0.5 + 0.5
			var au_fond := d < fond
			roche[i] = pow(maxf(d - fond, 0.0), 1.25) * v.pente + b_relief.get_noise_2d(x, y) * v.relief \
				+ x * v.pente_aval - paleo * 2.0
			if au_fond:
				grav[i] = lerpf(cou.gravier_fond[0], cou.gravier_fond[1], s)
				sterile[i] = lerpf(cou.sterile_fond[0], cou.sterile_fond[1], 1.0 - s)
			else:
				grav[i] = cou.gravier_pente
				sterile[i] = lerpf(cou.sterile_pente[0], cou.sterile_pente[1], s)
			grav[i] = maxf(grav[i], cou.gravier_fond[1] * paleo)
			sterile[i] += paleo * o.remblai_paleo
			perma[i] = lerpf(cou.permafrost[0], cou.permafrost[1], s)
			mousse[i] = lerpf(cou.mousse[0], cou.mousse[1], s)
			var t: float = o.teneur_fond * (0.5 + s) + o.teneur_paleo * paleo * (0.7 + 0.3 * s) \
				+ o.teneur_ruisseau * exp(-pow(d / 4.0, 2.0))
			if not au_fond and paleo < 0.1:
				t *= 0.2
			teneur[i] = t
			surface[i] = Surface.FORET if b_foret.get_noise_2d(x, y) > v.seuil_foret else Surface.MOUSSE
			if d < 3.0:  # bancs de gravier dégelés le long du ruisseau
				surface[i] = Surface.EAU if d < 1.2 else Surface.GRAVIER
				var creuse := 1.5 if d < 1.2 else 0.5  # le ruisseau n'entaille le fond que d'un peu
				grav[i] += maxf(sterile[i] + perma[i] + mousse[i] - creuse, 0.0)
				sterile[i] = 0.0
				mousse[i] = 0.0
				perma[i] = 0.0
			alts[i] = roche[i] + grav[i] + sterile[i] + perma[i] + mousse[i]
			alt_min = minf(alt_min, alts[i])

	var deblai := PackedFloat32Array()
	deblai.resize(n)
	var stock := PackedFloat32Array()
	stock.resize(n)
	or_stock.resize(n)
	epaisseurs = {"deblai": deblai, "stock": stock, "mousse": mousse, "sterile": sterile, "permafrost": perma, "gravier": grav}
	for i in n:
		niveaux[i] = int((alts[i] - alt_min) / metres_par_niveau)
		niveau_max = maxi(niveau_max, niveaux[i])


func altitude(i: int) -> float:
	var a := roche[i]
	for c in COUCHES:
		a += epaisseurs[c][i]
	return a


func couche_dessus(i: int) -> String:
	for c in COUCHES:
		if epaisseurs[c][i] > 0.001:
			return c
	return ""  # roche de fond à nu


static func categorie(couche: String) -> String:
	return "gravier" if couche == "gravier" or couche == "stock" else "sterile"


## Retire jusqu'à `volume` m³ du dessus de la case, tant que la couche est de la catégorie voulue.
## Renvoie (volume retiré, or retiré en g).
func creuser(x: int, y: int, volume: float, cat: String) -> Vector2:
	var i := indice(x, y)
	var aire := case_m * case_m
	var reste := volume
	var or_g := 0.0
	while reste > 0.0001:
		var c := couche_dessus(i)
		if c == "" or categorie(c) != cat:
			break
		var e: float = epaisseurs[c][i]
		var t := minf(e, reste / aire)
		if c == "gravier":
			or_g += t * aire * teneur[i]
		elif c == "stock":
			or_g += or_stock[i] * t / e
			or_stock[i] -= or_stock[i] * t / e
		epaisseurs[c][i] = e - t
		reste -= t * aire
	if reste < volume:
		_modifiee(x, y)
	return Vector2(volume - reste, or_g)


## Dépose du stérile (en déblai) ou des graviers (en stock) ; le tas s'étale s'il devient trop raide.
func deposer(x: int, y: int, volume: float, cat: String, or_g: float) -> void:
	var c := "stock" if cat == "gravier" else "deblai"
	var aire := case_m * case_m
	for _k in 16:
		var i := indice(x, y)
		epaisseurs[c][i] += volume / aire
		if c == "stock":
			or_stock[i] += or_g
		_modifiee(x, y)
		# Case voisine la plus basse : si l'écart dépasse le talus, l'excédent y glisse.
		var bas := Vector2i(-1, -1)
		var alt := altitude(i)
		for d: Vector2i in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var v := Vector2i(x, y) + d
			if dans(v.x, v.y) and altitude(indice(v.x, v.y)) < alt:
				alt = altitude(indice(v.x, v.y))
				bas = v
		var exces := (altitude(i) - alt - talus_m) * 0.5
		if bas.x < 0 or exces <= 0.0:
			return
		var t := minf(exces, epaisseurs[c][i])
		epaisseurs[c][i] -= t
		volume = t * aire
		if c == "stock":
			var part: float = or_stock[i] * t / (epaisseurs[c][i] + t)
			or_stock[i] -= part
			or_g = part
		x = bas.x
		y = bas.y


func _modifiee(x: int, y: int) -> void:
	var i := indice(x, y)
	surface[i] = Surface.CREUSE
	niveaux[i] = maxi(int((altitude(i) - alt_min) / metres_par_niveau), 0)
	niveau_max = maxi(niveau_max, niveaux[i])
	case_modifiee.emit(x, y)


func _bruit(g: int, frequence: float) -> FastNoiseLite:
	var b := FastNoiseLite.new()
	b.seed = g
	b.frequency = frequence
	b.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	return b
