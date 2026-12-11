class_name Monde
extends RefCounted
## État du jeu : carte, temps, engins et chantier en cours. Avance minute par minute.

var carte: Carte
var minutes := 0
var tombereau: Tombereau
var pelle := Vector2i.ZERO        # case où creuse la pelle
var debit_pelle: float            # m³ par minute
var volume_creuse := 0.0          # m³ déplacés par la pelle
var zone := Rect2i()              # zone à creuser (taille nulle = aucune)
var tas := Vector2i(-1, -1)       # où va le stérile
var stock := Vector2i(-1, -1)     # où vont les graviers (choisi près de la zone)
var termine := false
var _chemins := AStarGrid2D.new()
var _pente_max: float


func _init(graine: int, terrain: Dictionary, engins: Dictionary) -> void:
	carte = Carte.new(graine, terrain)
	_pente_max = engins.pente_max_m
	debit_pelle = float(engins.pelle.debit_m3_h) / 60.0
	_chemins.region = Rect2i(0, 0, carte.taille, carte.taille)
	_chemins.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES
	_chemins.update()
	_init_chemins()
	carte.case_modifiee.connect(_case_modifiee)
	pelle = _depart()
	tombereau = Tombereau.new(engins.tombereau, carte.case_m, pelle + Vector2i(3, 0))


func a_un_chantier() -> bool:
	return zone.has_area() and tas.x >= 0 and not termine


func definir_zone(a: Vector2i, b: Vector2i) -> void:
	zone = Rect2i(a.min(b), (a - b).abs() + Vector2i.ONE)
	stock = Vector2i(mini(zone.end.x + 2, carte.taille - 1), zone.position.y + zone.size.y / 2)
	if stock == tas:
		stock.y = mini(stock.y + 3, carte.taille - 1)
	termine = false


func definir_tas(c: Vector2i) -> void:
	tas = c
	termine = false


func avancer() -> void:
	minutes += 1
	if not a_un_chantier():
		return
	var t := tombereau
	match t.etat:
		Tombereau.Etat.ARRET:
			t.partir(_chemin(t.case_actuelle(), pelle), Tombereau.Etat.VERS_PELLE)
		Tombereau.Etat.VERS_PELLE:
			if t.rouler():
				t.etat = Tombereau.Etat.CHARGEMENT
		Tombereau.Etat.CHARGEMENT:
			_charger(t)
		Tombereau.Etat.VERS_TAS:
			if t.rouler():
				t.etat = Tombereau.Etat.VIDAGE
		Tombereau.Etat.VIDAGE:
			if t.vider():
				var dest := stock if t.categorie == "gravier" else tas
				carte.deposer(dest.x, dest.y, t.charge, t.categorie, t.or_g)
				t.charge = 0.0
				t.or_g = 0.0
				t.categorie = ""
				t.voyages += 1
				t.partir(_chemin(t.case_actuelle(), pelle), Tombereau.Etat.VERS_PELLE)


## Une minute de pelle : creuse la case la plus haute de la zone, dans la catégorie déjà chargée.
func _charger(t: Tombereau) -> void:
	var c := _case_a_creuser(t.categorie)
	if c.x < 0:
		if t.charge > 0.0:
			_envoyer(t)
		else:
			termine = true
			t.etat = Tombereau.Etat.ARRET
		return
	pelle = c
	var cat := t.categorie if t.categorie != "" else Carte.categorie(carte.couche_dessus(carte.indice(c.x, c.y)))
	var r := carte.creuser(c.x, c.y, minf(debit_pelle, t.capacite - t.charge), cat)
	t.categorie = cat
	t.charge += r.x
	t.or_g += r.y
	volume_creuse += r.x
	if t.charge >= t.capacite - 0.01:
		_envoyer(t)


func _envoyer(t: Tombereau) -> void:
	var dest := stock if t.categorie == "gravier" else tas
	t.partir(_chemin(t.case_actuelle(), dest), Tombereau.Etat.VERS_TAS)


func _case_a_creuser(cat: String) -> Vector2i:
	var meilleure := Vector2i(-1, -1)
	var haut := -INF
	for x in range(zone.position.x, zone.end.x):
		for y in range(zone.position.y, zone.end.y):
			var i := carte.indice(x, y)
			var c := carte.couche_dessus(i)
			if c == "" or (cat != "" and Carte.categorie(c) != cat):
				continue
			var a := carte.altitude(i)
			if a > haut:
				haut = a
				meilleure = Vector2i(x, y)
	return meilleure


func _chemin(de: Vector2i, a: Vector2i) -> Array[Vector2i]:
	var bloque := _chemins.is_point_solid(de)
	_chemins.set_point_solid(de, false)
	var c := _chemins.get_id_path(de, a, true)
	_chemins.set_point_solid(de, bloque)
	return c


func _case_modifiee(x: int, y: int) -> void:
	for d: Vector2i in [Vector2i.ZERO, Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
		if carte.dans(x + d.x, y + d.y):
			_maj_chemin(x + d.x, y + d.y)


## Case infranchissable si une marche vers une voisine dépasse la pente maximale ; sinon coût selon la pente.
func _maj_chemin(x: int, y: int) -> void:
	var a := carte.altitude(carte.indice(x, y))
	var marche := 0.0
	for d: Vector2i in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
		if carte.dans(x + d.x, y + d.y):
			marche = maxf(marche, absf(a - carte.altitude(carte.indice(x + d.x, y + d.y))))
	var p := Vector2i(x, y)
	_chemins.set_point_solid(p, marche > _pente_max)
	_chemins.set_point_weight_scale(p, 1.0 + marche)


## Même règle que _maj_chemin, pour toute la carte d'un coup (altitudes calculées une seule fois).
func _init_chemins() -> void:
	var t := carte.taille
	var alts := PackedFloat32Array()
	alts.resize(t * t)
	for i in t * t:
		alts[i] = carte.altitude(i)
	for y in t:
		for x in t:
			var i := y * t + x
			var marche := 0.0
			if x > 0: marche = maxf(marche, absf(alts[i] - alts[i - 1]))
			if x < t - 1: marche = maxf(marche, absf(alts[i] - alts[i + 1]))
			if y > 0: marche = maxf(marche, absf(alts[i] - alts[i - t]))
			if y < t - 1: marche = maxf(marche, absf(alts[i] - alts[i + t]))
			_chemins.set_point_solid(Vector2i(x, y), marche > _pente_max)
			_chemins.set_point_weight_scale(Vector2i(x, y), 1.0 + marche)


## Départ des engins : un banc de gravier au milieu de la vallée.
func _depart() -> Vector2i:
	var x := carte.taille / 2
	for y in carte.taille:
		if carte.surface[carte.indice(x, y)] == Carte.Surface.GRAVIER:
			return Vector2i(x, y)
	return Vector2i(x, carte.taille / 2)
