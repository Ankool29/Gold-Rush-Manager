shader_type spatial;
// Relief et couches lus dans la grille du sol. Les parois montrent les strates à leur vraie hauteur.

uniform highp sampler2D hauteurs : filter_nearest;
uniform highp sampler2D en_place : filter_nearest;
uniform highp sampler2D part_gravier : filter_nearest;
uniform highp sampler2D lim_roche : filter_nearest;
uniform highp sampler2D lim_gravier : filter_nearest;
uniform highp sampler2D lim_sterile : filter_nearest;
uniform sampler2D grain : repeat_enable, filter_linear_mipmap;
uniform bool plat = false;
uniform vec2 vise = vec2(1000.0);  // point sous le godet, pour viser

uniform vec4 zone_b = vec4(1000.0);  // bulldozer : coin, coin opposé
uniform vec2 sens_b = vec2(0.0);     // côté où pousser
uniform vec4 zone_p = vec4(1000.0);  // pelle
uniform bool grille = false;         // carreaux de 1 m, trait fort tous les 5 m
uniform vec2 point_t = vec2(1000.0); // chargement du tombereau

varying vec3 monde;
varying vec3 nor;
varying vec2 meuble;     // épaisseur, part de graviers
varying highp vec3 lim;  // roche, graviers, stérile

void vertex() {
	monde = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	nor = vec3(0.0, 1.0, 0.0);
	meuble = vec2(0.0);
	lim = vec3(-9.0, -8.0, -7.0);
	if (!plat) {
		ivec2 c = clamp(ivec2(round((monde.xz + 50.0) / 0.25)), ivec2(0), ivec2(400));
		float h = texelFetch(hauteurs, c, 0).r;
		VERTEX.y = h;
		monde.y = h;
		meuble = vec2(h - texelFetch(en_place, c, 0).r, texelFetch(part_gravier, c, 0).r);
		lim = vec3(texelFetch(lim_roche, c, 0).r, texelFetch(lim_gravier, c, 0).r, texelFetch(lim_sterile, c, 0).r);
		float g = texelFetch(hauteurs, max(c - ivec2(1, 0), ivec2(0)), 0).r;
		float d = texelFetch(hauteurs, min(c + ivec2(1, 0), ivec2(400)), 0).r;
		float a = texelFetch(hauteurs, max(c - ivec2(0, 1), ivec2(0)), 0).r;
		float b = texelFetch(hauteurs, min(c + ivec2(0, 1), ivec2(400)), 0).r;
		nor = normalize(vec3(g - d, 0.5, a - b));
		NORMAL = nor;
	}
}

// Trait du contour d'une zone, et léger voile dedans.
float zone(vec2 p, vec4 z) {
	vec2 e = max(z.xy - p, p - z.zw);
	float d = max(e.x, e.y);
	return max(1.0 - smoothstep(0.1, 0.18, abs(d)), d < 0.0 ? 0.12 : 0.0);
}

// Couleurs écrites telles qu'on les voit, converties pour l'éclairage.
vec3 vu(vec3 c) {
	return c * c;
}

void fragment() {
	vec3 n = normalize(nor);
	// Trois projections : pas d'étirement sur les pentes.
	vec3 w = pow(abs(n), vec3(4.0));
	w /= w.x + w.y + w.z;
	vec4 tx = texture(grain, monde.zy * 0.42);
	vec4 ty = texture(grain, monde.xz * 0.42);
	vec4 tz = texture(grain, monde.xy * 0.42);
	float mie = tx.b * w.x + ty.b * w.y + tz.b * w.z;
	float gros = texture(grain, monde.xz * 0.035).a;
	float tache = texture(grain, monde.xz * 0.16).a;

	vec3 mousse = mix(vu(vec3(0.27, 0.34, 0.15)), vu(vec3(0.50, 0.50, 0.24)), gros * 0.6 + mie * 0.4);
	vec3 sterile = mix(vu(vec3(0.15, 0.12, 0.10)), vu(vec3(0.33, 0.265, 0.21)), mie);
	// Graviers : galets clairs sur sable roux.
	float galet = smoothstep(0.55, 0.72, mie);
	vec3 gravier = mix(vu(vec3(0.60, 0.43, 0.25)), vu(vec3(0.74, 0.67, 0.56)), galet);
	gravier *= 0.8 + 0.4 * tache;
	vec3 roche = mix(vu(vec3(0.33, 0.39, 0.45)), vu(vec3(0.56, 0.62, 0.67)), mie * 0.7 + tache * 0.3);

	float y = monde.y + (mie - 0.5) * 0.14;
	vec3 c = mix(roche, gravier, smoothstep(-0.03, 0.05, y - lim.x));
	c = mix(c, sterile, smoothstep(-0.03, 0.05, y - lim.y));
	c = mix(c, mousse, smoothstep(0.0, 0.1, y - lim.z));
	// Terre meuble : un peu plus sombre, couleur de son mélange.
	float p = clamp(meuble.y + (mie - 0.5) * 0.5 * smoothstep(0.02, 0.2, meuble.y), 0.0, 1.0);
	vec3 remue = mix(sterile * 1.15, gravier * 0.82, p);
	float r = smoothstep(0.01, 0.045, meuble.x + (mie - 0.5) * 0.02);
	c = mix(c, remue, r);
	float cercle = abs(distance(monde.xz, vise) - 0.8);
	c = mix(c, vec3(1.0, 0.85, 0.4), 0.75 * (1.0 - smoothstep(0.06, 0.12, cercle)));
	float zb = zone(monde.xz, zone_b);
	if (zb > 0.0 && sens_b != vec2(0.0)) {
		vec2 m = monde.xz - (zone_b.xy + zone_b.zw) * 0.5;
		float chevron = fract((dot(m, sens_b) + abs(dot(m, vec2(-sens_b.y, sens_b.x)))) / 3.0);
		zb = max(zb, 0.45 * step(chevron, 0.12));
	}
	c = mix(c, vec3(1.0, 0.62, 0.05), zb);
	c = mix(c, vec3(0.15, 0.6, 1.0), zone(monde.xz, zone_p));
	float dt = distance(monde.xz, point_t);
	c = mix(c, vec3(1.0), max(1.0 - smoothstep(0.1, 0.18, abs(dt - 1.8)), dt < 0.4 ? 1.0 : 0.0));
	if (grille) {
		vec2 l = fwidth(monde.xz);
		vec2 u = abs(fract(monde.xz + 0.5) - 0.5) / l;
		vec2 g = abs(fract(monde.xz / 5.0 + 0.5) - 0.5) * 5.0 / l;
		float loin = 1.0 - smoothstep(0.12, 0.35, max(l.x, l.y));
		c = mix(c, vec3(1.0), max(0.14 * loin * (1.0 - smoothstep(0.6, 1.5, min(u.x, u.y))), 0.38 * (1.0 - smoothstep(0.8, 1.8, min(g.x, g.y)))));
	}
	ALBEDO = c;
	ROUGHNESS = 0.95;
	SPECULAR = 0.15;

	float force = mix(0.45, 0.9, r);
	vec2 bx = (tx.rg - 0.5) * force * w.x;
	vec2 by = (ty.rg - 0.5) * force * w.y;
	vec2 bz = (tz.rg - 0.5) * force * w.z;
	n = normalize(n - vec3(by.x + bz.x, bx.y + bz.y, by.y + bx.x) * 1.4);
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
}
