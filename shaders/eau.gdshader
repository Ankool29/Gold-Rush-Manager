shader_type spatial;
render_mode cull_disabled, shadows_disabled;
// Surface de l'eau lue dans la grille de 1 m : niveau, hauteur d'eau, trouble.

uniform highp sampler2D eau : filter_linear, repeat_disable;
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;

varying vec3 monde;
varying vec2 lu;

void vertex() {
	monde = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec4 e = texelFetch(eau, clamp(ivec2(round(monde.xz + 50.0)), ivec2(0), ivec2(100)), 0);
	VERTEX.y = e.r;
	monde.y = e.r;
	lu = e.gb;
}

void fragment() {
	if (lu.x < 0.004) {
		discard;
	}
	vec2 v = texture(grain, monde.xz * 0.11 + vec2(TIME * 0.012, TIME * 0.008)).rg + texture(grain, monde.zx * 0.17 - vec2(TIME * 0.010, 0.0)).rg - 1.0;
	float sale = smoothstep(0.002, 0.05, lu.y);
	vec3 c = mix(mix(vec3(0.09, 0.16, 0.15), vec3(0.02, 0.065, 0.075), clamp(lu.x, 0.0, 1.0)), vec3(0.22, 0.145, 0.075), sale);
	ALBEDO = c;
	ALPHA = clamp(0.35 + lu.x * 0.9 + sale * 0.4, 0.0, 0.94);
	ROUGHNESS = mix(0.06, 0.3, sale);
	SPECULAR = 0.6;
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(vec3(v.x * 0.25, 1.0, v.y * 0.25)), 0.0)).xyz);
}
