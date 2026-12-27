shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled;
// Éclairage écrit ici (ciel, soleil, fond) : couvrir tout l'écran d'eau doit rester léger.
// Eau courante : ruban le long du lit. UV.x = travers (m), UV.y = distance le long du courant (m).

uniform sampler2D fond : filter_linear, repeat_disable;  // (profondeur + 0,5 m) / 3 m
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;
const vec3 SOLEIL = vec3(0.524, 0.581, 0.622);  // même direction que dans scripts/vallee.gd
varying highp vec3 monde;

void vertex() {
	monde = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float f = max(abs(monde.x), abs(monde.z)) < 511.0 ? texture(fond, (monde.xz + 512.5) / 1025.0).r * 3.0 - 0.5 : 1.0;
	vec4 g = texture(grain, vec2(UV.x * 0.16, UV.y * 0.055 - TIME * 0.075));
	vec2 a = g.rg - 0.5;
	vec4 q = texture(grain, vec2(UV.x * 0.95 + 0.3, UV.y * 0.36 - TIME * 0.38));
	vec2 b = q.rg - 0.5;
	float vif = 1.0 - smoothstep(0.12, 0.55, f);           // gués : l'eau court et mousse
	vec2 o = (a + b) * mix(0.22, 0.6, vif);
	float mousse = q.b;
	mousse = smoothstep(0.66, 0.80, mousse + 0.14 * vif) * vif * smoothstep(0.02, 0.12, f);
	vec3 c = mix(vec3(0.155, 0.165, 0.115), vec3(0.020, 0.058, 0.046), smoothstep(0.05, 1.1, f));
	vec3 n = normalize(vec3(o.x, 1.0, o.y));
	vec3 v = normalize(CAMERA_POSITION_WORLD - monde);
	float r = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0);
	vec3 m = reflect(-v, n);
	vec3 ciel = mix(vec3(0.46, 0.58, 0.68), vec3(0.05, 0.16, 0.44), smoothstep(0.0, 0.7, m.y));
	ciel += vec3(1.6, 1.3, 0.9) * pow(max(dot(m, SOLEIL), 0.0), 220.0);
	c = mix(c * vec3(1.3, 1.2, 1.15), ciel, r);
	ALBEDO = mix(c, vec3(0.86, 0.88, 0.88), mousse * 0.8);
	ALPHA = step(0.0, f) * clamp(max(smoothstep(0.0, 0.05, f) * (0.32 + f * 0.75) + mousse * 0.4, r), 0.0, 0.95);
}
