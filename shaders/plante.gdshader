shader_type spatial;
render_mode cull_disabled, specular_disabled;
// Arbres, buissons, rochers : couleur par sommet, teinte propre à chaque pied, vent léger.

uniform float vent = 0.0;
varying vec3 teinte;

void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz;
	float a = fract(sin(dot(o.xz, vec2(12.9, 78.2))) * 437.5);
	teinte = COLOR.rgb * (0.78 + 0.44 * a);
	teinte.r *= 0.92 + 0.22 * fract(a * 7.3);
	if (vent > 0.0) {
		float s = VERTEX.y * VERTEX.y * 0.0016 * vent;
		VERTEX.x += s * sin(TIME * 1.3 + o.x * 0.15 + o.z * 0.11);
		VERTEX.z += s * 0.6 * sin(TIME * 1.7 + o.z * 0.2);
	}
}

void fragment() {
	ALBEDO = teinte;
	ROUGHNESS = 1.0;
	SPECULAR = 0.1;
	NORMAL = normalize(FRONT_FACING ? NORMAL : -NORMAL);  // envers éclairé comme l'endroit
}
