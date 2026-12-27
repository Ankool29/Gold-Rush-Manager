// Matière du sol de la vallée, commune au relief et aux trous.
uniform highp sampler2D hauteurs : filter_nearest;
uniform sampler2D masque : filter_linear_mipmap, repeat_disable;
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;

vec3 normale_masque(vec4 k) {
	vec2 p = (k.rg * 255.0 - 128.0) / 127.0;
	return normalize(vec3(-p.x, sqrt(max(1.0 - dot(p, p), 0.04)), -p.y));
}

vec3 matiere(vec4 k, vec3 n, vec4 fin, vec4 gros) {
	vec3 herbe = mix(vec3(0.115, 0.150, 0.045), vec3(0.205, 0.200, 0.075), gros.a);
	herbe *= 0.72 + 0.56 * fin.b;
	vec3 mousse = mix(vec3(0.055, 0.080, 0.030), vec3(0.105, 0.088, 0.048), smoothstep(0.35, 0.7, fin.a)) * (0.75 + 0.5 * fin.b);
	vec3 galet = mix(vec3(0.27, 0.255, 0.23), vec3(0.42, 0.40, 0.365), smoothstep(0.3, 0.7, fin.b)) * (0.7 + 0.5 * gros.b);
	vec3 roche = mix(vec3(0.17, 0.165, 0.155), vec3(0.32, 0.31, 0.29), mix(fin.b, gros.b, 0.5));
	vec3 c = mix(herbe, mousse, k.a);
	c = mix(c, roche, smoothstep(0.24, 0.36, 1.0 - n.y + (fin.b - 0.5) * 0.12));
	return mix(c, galet, smoothstep(0.35, 0.65, k.b + (fin.b - 0.5) * 0.5));
}
