# Vérification sans écran : charge chaque script et signale ceux qui ne compilent pas.
extends SceneTree

func _init() -> void:
	var erreurs := 0
	for chemin in _scripts("res://scripts"):
		var s := load(chemin) as Script
		if s == null or not s.can_instantiate():
			push_error("Script en erreur : " + chemin)
			erreurs += 1
	if erreurs == 0:
		erreurs += _tester_carte()
		erreurs += _tester_chantier()
	print("=== VERIF === ", erreurs, " erreur(s)")
	quit(1 if erreurs > 0 else 0)

func _scripts(dossier: String) -> Array[String]:
	var liste: Array[String] = []
	for f in DirAccess.get_files_at(dossier):
		if f.ends_with(".gd"):
			liste.append(dossier.path_join(f))
	for d in DirAccess.get_directories_at(dossier):
		liste.append_array(_scripts(dossier.path_join(d)))
	return liste


# Même graine = même carte ; temps de génération ; teneur moyenne visible.
func _tester_carte() -> int:
	var p: Dictionary = load("res://scripts/sim/donnees.gd").charger("terrain")
	var Ct: Script = load("res://scripts/sim/carte.gd")
	var t := Time.get_ticks_msec()
	var a = Ct.new(42, p)
	print("Génération : ", Time.get_ticks_msec() - t, " ms, niveau max ", a.niveau_max)
	var b = Ct.new(42, p)
	if a.niveaux != b.niveaux or a.teneur != b.teneur:
		push_error("Même graine, cartes différentes")
		return 1
	var c = Ct.new(7, p)
	if a.niveaux == c.niveaux:
		push_error("Graines différentes, cartes identiques")
		return 1
	var riches := 0
	for v in a.teneur:
		if v > 0.8:
			riches += 1
	print("Cases riches (> 0,8 g/m³) : ", riches, " sur ", a.teneur.size())
	return 0


# Chantier sans intervention ; un tas plus loin = moins de volume creusé dans le même temps.
func _tester_chantier() -> int:
	var t: Dictionary = load("res://scripts/sim/donnees.gd").charger("terrain")
	var e: Dictionary = load("res://scripts/sim/donnees.gd").charger("engins")
	var Mo: Script = load("res://scripts/sim/monde.gd")
	var volumes := []
	for distance in [6, 80]:
		var debut := Time.get_ticks_msec()
		var m = Mo.new(42, t, e)
		var p: Vector2i = m.pelle
		m.definir_zone(p + Vector2i(-6, 8), p + Vector2i(-2, 12))
		m.definir_tas(p + Vector2i(-6 - distance, 10))
		for i in 600:
			m.avancer()
		print("Tas à %d cases : %d m³ en 10 h, %d voyages, init+sim %d ms, état %d" % [
			distance, m.volume_creuse, m.tombereau.voyages, Time.get_ticks_msec() - debut, m.tombereau.etat])
		volumes.append(m.volume_creuse)
	if volumes[0] <= 0.0 or volumes[1] >= volumes[0]:
		push_error("Chantier : volumes incohérents")
		return 1
	return 0
