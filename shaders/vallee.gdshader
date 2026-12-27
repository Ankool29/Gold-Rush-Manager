shader_type spatial;
// Relief de la vallée : hauteur exacte lue à chaque sommet, normale et matière dans le masque.

uniform highp sampler2D hauteurs : filter_nearest;
uniform sampler2D masque : filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;

varying highp vec3 monde;

void vertex() {
	vec3 m = (MODEL_MATRIX * vec4(VERTEX.x, 0.0, VERTEX.z, 1.0)).xyz;
	float y = texelFetch(hauteurs, clamp(ivec2(round(m.xz)) + 512, ivec2(0), ivec2(1024)), 0).r;
	VERTEX.y = y + VERTEX.y;  // VERTEX.y < 0 : jupe qui cache les fentes entre tuiles
	monde = vec3(m.x, y, m.z);
	NORMAL = vec3(0.0, 1.0, 0.0);
}

void fragment() {
	vec4 k = texture(masque, (monde.xz + 512.5) / 1025.0);
	vec2 p = (k.rg * 255.0 - 128.0) / 127.0;
	vec3 n = normalize(vec3(-p.x, sqrt(max(1.0 - dot(p, p), 0.04)), -p.y));
	vec4 fin = texture(grain, monde.xz * 0.31);
	vec4 gros = texture(grain, monde.xz * 0.017);
	float loin = smoothstep(4.0, 60.0, -VERTEX.z);
	float pente = 1.0 - n.y;
	vec3 herbe = mix(vec3(0.115, 0.150, 0.045), vec3(0.205, 0.200, 0.075), gros.a);
	herbe *= 0.72 + 0.56 * fin.b;
	vec3 mousse = mix(vec3(0.055, 0.080, 0.030), vec3(0.105, 0.088, 0.048), smoothstep(0.35, 0.7, fin.a)) * (0.75 + 0.5 * fin.b);
	vec3 galet = mix(vec3(0.27, 0.255, 0.23), vec3(0.42, 0.40, 0.365), smoothstep(0.3, 0.7, texture(grain, monde.xz * 0.9).b)) * (0.7 + 0.5 * gros.b);
	vec3 roche = mix(vec3(0.17, 0.165, 0.155), vec3(0.32, 0.31, 0.29), texture(grain, vec2(monde.x + monde.z, monde.y * 2.0) * 0.12).b);
	vec3 c = mix(herbe, mousse, k.a);
	c = mix(c, roche, smoothstep(0.24, 0.36, pente + (fin.b - 0.5) * 0.12));
	c = mix(c, galet, smoothstep(0.35, 0.65, k.b + (fin.b - 0.5) * 0.5));
	n = normalize(n + vec3(fin.r - 0.5, 0.0, fin.g - 0.5) * mix(0.9, 0.15, loin));
	ALBEDO = c;
	ROUGHNESS = 0.95;
	SPECULAR = 0.15;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
}
