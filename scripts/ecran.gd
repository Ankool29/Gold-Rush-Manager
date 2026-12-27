class_name Ecran
extends RefCounted
## Orientation de l'écran, partagée par toutes les scènes et gardée entre deux parties.

const REGLAGES := "user://reglages.cfg"


static func paysage() -> bool:
	var r := ConfigFile.new()
	r.load(REGLAGES)
	return r.get_value("ecran", "paysage", false)


static func orienter(oui: bool) -> void:
	DisplayServer.screen_set_orientation(DisplayServer.SCREEN_SENSOR_LANDSCAPE if oui else DisplayServer.SCREEN_PORTRAIT)
	var r := ConfigFile.new()
	r.load(REGLAGES)
	r.set_value("ecran", "paysage", oui)
	r.save(REGLAGES)


## Même taille de boutons dans les deux sens ; vrai si l'écran est couché.
static func cadrer(w: Window) -> bool:
	var large := w.size.x > w.size.y
	w.content_scale_size = Vector2i(1280, 720) if large else Vector2i(720, 1280)
	return large
