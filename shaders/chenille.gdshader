shader_type spatial;
// Patins de chenille qui défilent avec la distance parcourue.

uniform float defile = 0.0;
varying vec3 ici;

void vertex() {
	ici = VERTEX;
}

void fragment() {
	float s = fract((ici.z + defile) / 0.22);
	float patin = smoothstep(0.0, 0.08, s) * smoothstep(0.38, 0.30, s);
	ALBEDO = mix(vec3(0.05, 0.048, 0.045), vec3(0.20, 0.18, 0.16), patin);
	ROUGHNESS = 0.75;
}
