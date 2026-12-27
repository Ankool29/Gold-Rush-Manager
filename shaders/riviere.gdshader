shader_type spatial;
render_mode cull_disabled, shadows_disabled;
// Eau courante : ruban le long du lit. UV.x = travers (m), UV.y = distance le long du courant (m).

uniform sampler2D fond : filter_linear, repeat_disable;  // (profondeur + 0,5 m) / 3 m
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;
varying highp vec3 monde;

void vertex() {
	monde = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float f = max(abs(monde.x), abs(monde.z)) < 511.0 ? texture(fond, (monde.xz + 512.5) / 1025.0).r * 3.0 - 0.5 : 1.0;
	if (f < 0.0) {
		discard;
	}
	vec4 g = texture(grain, vec2(UV.x * 0.16, UV.y * 0.055 - TIME * 0.075));
	vec2 a = g.rg - 0.5;
	vec4 q = texture(grain, vec2(UV.x * 0.42 + 0.3, UV.y * 0.15 - TIME * 0.16));
	vec2 b = q.rg - 0.5;
	float vif = 1.0 - smoothstep(0.12, 0.55, f);           // gués : l'eau court et mousse
	vec2 o = (a + b) * mix(0.22, 0.6, vif);
	float mousse = q.b;
	mousse = smoothstep(0.66, 0.80, mousse + 0.14 * vif) * vif * smoothstep(0.02, 0.12, f);
	vec3 c = mix(vec3(0.155, 0.165, 0.115), vec3(0.020, 0.058, 0.046), smoothstep(0.05, 1.1, f));
	ALBEDO = mix(c, vec3(0.75, 0.80, 0.82), mousse * 0.8);
	ALPHA = clamp(smoothstep(0.0, 0.05, f) * (0.32 + f * 0.75) + mousse * 0.6, 0.0, 0.95);
	ROUGHNESS = mix(0.07, 0.5, mousse);
	SPECULAR = 0.65;
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(vec3(o.x, 1.0, o.y)), 0.0)).xyz);
}
