shader_type spatial;
render_mode specular_disabled;
// Case de 8 m creusée à la main, au pas de 25 cm. trous : (creusé, profondeur de la roche) en mètres.
#include "res://shaders/vallee.gdshaderinc"
uniform highp sampler2D trous : filter_nearest;
varying highp vec3 monde;
varying vec3 pente;
varying vec2 fond;

float base(vec2 p) {
	vec2 q = clamp(p + 512.0, vec2(0.0), vec2(1023.9));
	ivec2 i = ivec2(q);
	vec2 f = fract(q);
	return mix(mix(texelFetch(hauteurs, i, 0).r, texelFetch(hauteurs, i + ivec2(1, 0), 0).r, f.x),
			mix(texelFetch(hauteurs, i + ivec2(0, 1), 0).r, texelFetch(hauteurs, i + ivec2(1, 1), 0).r, f.x), f.y);
}

float haut(vec2 p, ivec2 i) {
	return base(p) - texelFetch(trous, i, 0).r;
}

void vertex() {
	vec2 o = MODEL_MATRIX[3].xz;
	ivec2 i = ivec2(round(VERTEX.xz * 4.0)) + 1;
	vec2 p = o + VERTEX.xz;
	fond = texelFetch(trous, i, 0).rg;
	float y = base(p) - fond.r;
	pente = vec3(haut(p - vec2(0.25, 0.0), i - ivec2(1, 0)) - haut(p + vec2(0.25, 0.0), i + ivec2(1, 0)), 0.5,
			haut(p - vec2(0.0, 0.25), i - ivec2(0, 1)) - haut(p + vec2(0.0, 0.25), i + ivec2(0, 1)));
	VERTEX.y += y;
	monde = vec3(p.x, y, p.y);
	NORMAL = vec3(0.0, 1.0, 0.0);
}

void fragment() {
	vec4 k = texture(masque, (monde.xz + 512.5) / 1025.0);
	float creuse = smoothstep(0.01, 0.07, fond.r);
	vec3 n = normale_masque(k);
	vec4 fin = texture(grain, monde.xz * 0.31);
	vec4 gros = texture(grain, monde.xz * 0.017);
	vec3 c = matiere(k, n, fin, gros);
	// Terre fraîche : gravier humide, plus roux en descendant, puis la roche
	vec4 detail = texture(grain, monde.xz * 0.9 + vec2(monde.y * 0.7));
	float t = clamp(fond.r / fond.g, 0.0, 1.0);
	vec3 terre = mix(vec3(0.20, 0.175, 0.14), vec3(0.24, 0.145, 0.07), smoothstep(0.35, 0.85, t + (detail.a - 0.5) * 0.3));
	terre *= 0.55 + 0.9 * detail.b;
	vec3 dure = mix(vec3(0.055, 0.065, 0.075), vec3(0.16, 0.18, 0.19), detail.b);
	terre = mix(terre, dure, smoothstep(0.95, 0.99, t));
	ALBEDO = mix(c, terre, creuse);
	n = normalize(mix(n, normalize(pente), creuse));
	n = normalize(n + vec3(detail.r - 0.5, 0.0, detail.g - 0.5) * 0.8);
	ROUGHNESS = 0.95;
	SPECULAR = 0.15;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
}
