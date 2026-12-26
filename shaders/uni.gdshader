shader_type spatial;
// Couleur unie. Remplace StandardMaterial3D, qui sortait sans soleil en rendu Mobile.

uniform vec3 couleur : source_color = vec3(1.0);
uniform float rugosite = 0.7;
uniform float metal = 0.0;

void fragment() {
	ALBEDO = couleur;
	ROUGHNESS = rugosite;
	METALLIC = metal;
}
