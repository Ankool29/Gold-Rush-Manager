shader_type spatial;
render_mode unshaded, shadows_disabled;
// Eau trouble au fond d'un trou : un plan au niveau de la rivière, caché par le terrain autour.

uniform sampler2D trous : filter_linear, repeat_disable;
uniform sampler2D fond : filter_linear, repeat_disable;
varying vec3 monde;
varying vec2 local;

void vertex() {
	local = VERTEX.xz + 4.0;
	monde = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float riviere = texture(fond, (monde.xz + 512.5) / 1025.0).r * 3.0 - 0.5;  // déjà couvert par la rivière
	vec3 v = normalize(CAMERA_POSITION_WORLD - monde);
	float r = 0.04 + 0.7 * pow(1.0 - clamp(v.y, 0.0, 1.0), 4.0);
	ALBEDO = mix(vec3(0.14, 0.115, 0.075), vec3(0.40, 0.50, 0.60), r);
	ALPHA = step(riviere, 0.0) * smoothstep(0.02, 0.05, texture(trous, (local * 4.0 + 1.5) / 35.0).r) * 0.78;
}
