class_name Iso
extends RefCounted
## Projection isométrique 2:1 : case de 64 × 32 px, un niveau de hauteur = DH px.

const DX := 32.0
const DY := 16.0
const DH := 4.0


static func point(x: float, y: float, niveau: float) -> Vector2:
	return Vector2((x - y) * DX, (x + y) * DY - niveau * DH)


## Case visible sous un point du monde (la plus haute qui correspond), ou (-1, -1).
static func case_sous(carte: Carte, p: Vector2) -> Vector2i:
	for n in range(carte.niveau_max, -1, -1):
		var qy := p.y + n * DH
		var x := floori((p.x / DX + qy / DY) * 0.5)
		var y := floori((qy / DY - p.x / DX) * 0.5)
		if carte.dans(x, y) and carte.niveau(x, y) == n:
			return Vector2i(x, y)
	return Vector2i(-1, -1)
