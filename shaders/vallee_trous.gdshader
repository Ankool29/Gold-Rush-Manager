shader_type spatial;
render_mode specular_disabled;
// Tuile qui contient des trous : les cases ouvertes sont dessinées par fouille.gdshader.
#define TROUS
uniform sampler2D ouvertes : filter_nearest;
#include "res://shaders/vallee_corps.gdshaderinc"
