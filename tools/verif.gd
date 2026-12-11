# Vérification sans écran : charge chaque script et signale ceux qui ne compilent pas.
extends SceneTree

func _init() -> void:
	var erreurs := 0
	for chemin in _scripts("res://scripts"):
		var s := load(chemin) as Script
		if s == null or not s.can_instantiate():
			push_error("Script en erreur : " + chemin)
			erreurs += 1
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
