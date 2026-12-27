// Relief de la vallée : hauteur exacte lue à chaque sommet, normale et matière dans le masque.
#include "res://shaders/vallee.gdshaderinc"
varying highp vec3 monde;

void vertex() {
	vec3 m = (MODEL_MATRIX * vec4(VERTEX.x, 0.0, VERTEX.z, 1.0)).xyz;
	float y = texelFetch(hauteurs, clamp(ivec2(round(m.xz)) + 512, ivec2(0), ivec2(1024)), 0).r;
	VERTEX.y = y + VERTEX.y;  // VERTEX.y < 0 : jupe qui cache les fentes entre tuiles
	monde = vec3(m.x, y, m.z);
	NORMAL = vec3(0.0, 1.0, 0.0);
}

void fragment() {
#ifdef TROUS
	if (texelFetch(ouvertes, ivec2(floor((monde.xz + 512.0) / 8.0)), 0).r > 0.5) {
		discard;
	}
#endif
	vec4 k = texture(masque, (monde.xz + 512.5) / 1025.0);
	vec3 n = normale_masque(k);
	vec4 fin = texture(grain, monde.xz * 0.31);
	ALBEDO = matiere(k, n, fin, texture(grain, monde.xz * 0.017));
	n = normalize(n + vec3(fin.r - 0.5, 0.0, fin.g - 0.5) * mix(0.9, 0.15, smoothstep(4.0, 60.0, -VERTEX.z)));
	ROUGHNESS = 0.95;
	SPECULAR = 0.15;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
}
