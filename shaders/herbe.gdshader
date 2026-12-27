shader_type spatial;
render_mode cull_disabled, world_vertex_coords, shadows_disabled, specular_disabled;
// Touffes d'herbe ou galets : un carré qui se répète et suit la caméra, posé sur le relief.

uniform highp sampler2D hauteurs : filter_nearest;
uniform sampler2D masque : filter_linear, repeat_disable;
uniform sampler2D creuse : filter_nearest, repeat_disable, hint_default_black;
uniform float cote = 40.0;
uniform bool galets = false;
varying vec3 teinte;

float haut(vec2 p) {
	vec2 q = clamp(p + 512.0, vec2(0.0), vec2(1023.9));
	ivec2 i = ivec2(q);
	vec2 f = fract(q);
	return mix(mix(texelFetch(hauteurs, i, 0).r, texelFetch(hauteurs, i + ivec2(1, 0), 0).r, f.x),
			mix(texelFetch(hauteurs, i + ivec2(0, 1), 0).r, texelFetch(hauteurs, i + ivec2(1, 1), 0).r, f.x), f.y);
}

void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz;
	vec3 v = VERTEX - o;
	vec2 cam = CAMERA_POSITION_WORLD.xz;
	vec2 p = o.xz + floor((cam - o.xz) / cote + 0.5) * cote;
	vec2 ecart = p - cam;
	if (dot(ecart, ecart) > cote * cote * 0.25 || dot(vec3(ecart.x, 0.0, ecart.y), INV_VIEW_MATRIX[2].xyz) > 3.0) {
		VERTEX = vec3(cam.x, -1000.0, cam.y);  // trop loin ou derrière : point unique, rien à dessiner
		teinte = vec3(0.0);
	} else {
		vec4 k = textureLod(masque, (p + 512.5) / 1025.0, 0.0);
		vec2 pn = (k.rg * 255.0 - 128.0) / 127.0;
		float a = fract(sin(dot(p, vec2(12.9, 78.2))) * 437.5);
		float t = 1.0 - smoothstep(cote * 0.32, cote * 0.5, distance(p, cam));
		t *= 1.0 - texelFetch(creuse, clamp(ivec2(round(p)) + 512, ivec2(0), ivec2(1024)), 0).r;
		if (galets) {
			t *= step(0.45 + a * 0.3, k.b);
			teinte = mix(vec3(0.20, 0.19, 0.175), vec3(0.46, 0.44, 0.40), a) * COLOR.rgb;
		} else {
			t *= (1.0 - smoothstep(0.1, 0.3, k.b)) * (1.0 - 0.6 * k.a) * step(dot(pn, pn), 0.3);
			teinte = mix(vec3(0.10, 0.145, 0.035), vec3(0.27, 0.25, 0.09), fract(a * 5.7)) * COLOR.rgb;
			v.xz += v.y * v.y * 0.5 * vec2(sin(TIME * 1.6 + p.x * 0.5), sin(TIME * 1.9 + p.y * 0.6));
		}
		if (t <= 0.0) {
			VERTEX = vec3(cam.x, -1000.0, cam.y);
		} else {
			VERTEX = vec3(p.x, haut(p) - (galets ? 0.02 : 0.0), p.y) + v * t;
		}
		if (!galets) {
			NORMAL = vec3(0.0, 1.0, 0.0);
		}
	}
}

void fragment() {
	NORMAL = normalize(FRONT_FACING ? NORMAL : -NORMAL);
	ALBEDO = teinte;
	ROUGHNESS = 1.0;
	SPECULAR = 0.1;
}
