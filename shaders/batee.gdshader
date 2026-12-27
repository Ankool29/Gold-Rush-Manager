shader_type spatial;
render_mode cull_disabled, shadows_disabled;
// La batée tenue devant soi. genre 0 : métal et cailloux (couleur par sommet), 1 : boue et sable, 2 : or.

uniform int genre = 0;
uniform vec3 teinte = vec3(1.0);
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;
uniform float avance = 0.0;
uniform float angle = 0.0;    // où la boue est poussée par le mouvement
uniform float remous = 0.0;
varying vec2 place;

void vertex() {
	place = VERTEX.xz;
}

void fragment() {
	ALBEDO = COLOR.rgb * teinte;
	ROUGHNESS = 0.55;
	if (genre == 1) {
		vec2 p = place * mat2(vec2(cos(angle * 0.25), sin(angle * 0.25)), vec2(-sin(angle * 0.25), cos(angle * 0.25)));
		vec4 a = texture(grain, p * 7.0);
		vec4 b = texture(grain, p * 2.2 + TIME * 0.05 * remous);
		// En fin de lavage, le sable noir se ramasse en croissant et découvre le fond
		float t = smoothstep(0.55, 1.0, avance);
		float c = length(place - vec2(0.0, 0.05 * t)) / 0.10 + (a.b - 0.5) * 0.5;
		if (t > 0.0 && (c > mix(1.9, 1.0, t) || length(place + vec2(0.0, 0.05)) < 0.10 * t)) {
			discard;
		}
		vec3 boue = mix(vec3(0.20, 0.15, 0.09), vec3(0.36, 0.29, 0.19), a.b);
		vec3 noir = mix(vec3(0.018, 0.018, 0.022), vec3(0.09, 0.085, 0.085), a.b * a.b);
		vec3 k = mix(boue, noir, smoothstep(0.25, 0.8, avance));
		float eau = smoothstep(0.50, 0.72, b.b) * (0.25 + 0.5 * remous) * (1.0 - 0.7 * t);
		ALBEDO = mix(k, vec3(0.42, 0.44, 0.42), eau * 0.5);
		ROUGHNESS = mix(0.45, 0.1, eau);
		SPECULAR = 0.6;
	} else if (genre == 2) {
		ALBEDO = vec3(1.0, 0.68, 0.14);
		EMISSION = vec3(0.55, 0.30, 0.03);
		ROUGHNESS = 0.3;
	}
	NORMAL = normalize(FRONT_FACING ? NORMAL : -NORMAL);
}
