class_name Sauvegarde
extends RefCounted
## Une partie = réglages du terrain (qui redonnent les couches d'origine) + ce qui a changé.
## `copier` se fait entre deux pas de simulation ; `ecrire` peut tourner dans un autre fil.

const VERSION := 1
const FICHIER := "user://partie.sav"
const SOL := ["h", "place", "part", "or_m"]


static func lire_champs(o: Object, champs: Array) -> Dictionary:
	var d := {}
	for c: String in champs:
		var v: Variant = o.get(c)
		if v is Charge:
			v = [v.vol, v.part, v.or_m]
		elif v is Array or v is PackedFloat32Array or v is Dictionary:
			v = v.duplicate()
		d[c] = v
	return d


static func remettre(o: Object, d: Dictionary) -> void:
	for c: String in d:
		var v: Variant = o.get(c)
		if v is Charge:
			v.vol = d[c][0]
			v.part = d[c][1]
			v.or_m = d[c][2]
		else:
			o.set(c, d[c])


static func copier(c: Chantier) -> Dictionary:
	return {"version": VERSION, "terrain": c.sol.reglages(), "sol": lire_champs(c.sol, SOL + ["eveil"]),
			"engins": c.engins.map(func(e: Engin) -> Dictionary: return lire_champs(e, e.champs())),
			"usine": lire_champs(c.usine, Usine.CHAMPS), "eco": lire_champs(c.eco, Economie.CHAMPS), "actif": c.actif, "amenage": true,
			"eau": lire_champs(c.eau, Eau.CHAMPS),
			"ordres": c.conducteurs.map(func(k: Conducteur) -> Dictionary: return k.ordre.duplicate())}


## Écrit à côté puis remplace : une coupure en pleine écriture ne perd jamais la partie.
static func ecrire(d: Dictionary, fichier := FICHIER) -> bool:
	var f := FileAccess.open_compressed(fichier + ".tmp", FileAccess.WRITE, FileAccess.COMPRESSION_ZSTD)
	if f == null:
		return false
	f.store_var(d)
	var ok := f.get_error() == OK
	f.close()
	if not ok:
		return false
	if FileAccess.file_exists(fichier):
		DirAccess.rename_absolute(fichier, fichier + ".bak")
	return DirAccess.rename_absolute(fichier + ".tmp", fichier) == OK


## Reprend la dernière partie lisible ; faux s'il n'y en a pas.
static func charger(c: Chantier, fichier := FICHIER) -> bool:
	for nom: String in [fichier, fichier + ".bak"]:
		if not FileAccess.file_exists(nom):
			continue
		var f := FileAccess.open_compressed(nom, FileAccess.READ, FileAccess.COMPRESSION_ZSTD)
		if f == null:
			continue
		var d: Variant = f.get_var()
		if not (d is Dictionary) or d.get("version") != VERSION or d.sol.h.size() != Sol.N * Sol.N:
			continue
		if not d.has("amenage"):  # partie d'avant l'enrichissement du terrain
			d.terrain = d.terrain.duplicate(true)
			d.terrain.or_g_m3 = c.sol.reglages().or_g_m3.duplicate()
		c.sol.regler(d.terrain)
		remettre(c.sol, d.sol)
		c.sol.change = true
		for i in c.engins.size():
			remettre(c.engins[i], d.engins[i])
			c.engins[i].reprendre()
		remettre(c.usine, d.usine)
		remettre(c.eco, d.eco)
		c.actif = d.actif
		c.eau.replacer()
		remettre(c.eau, d.get("eau", {}))  # parties d'avant l'eau : tout est sec, la nappe fera le reste
		c.eau.reprendre()
		var ordres: Array = d.get("ordres", [{}, {}, {}])  # parties d'avant les conducteurs
		for i in ordres.size():
			c.conducteurs[i].donner(ordres[i])
		if not d.has("amenage"):  # partie d'avant le bassin offert et la baisse des frais : on remet à flot
			c.amenager()
			c.eco.argent = maxf(c.eco.argent, 6000.0)
		return true
	return false
