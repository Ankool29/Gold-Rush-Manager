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
