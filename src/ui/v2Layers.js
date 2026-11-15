const RAMP = [
  [32, 58, 66],
  [58, 92, 84],
  [112, 132, 96],
  [174, 156, 110],
  [210, 190, 150],
  [236, 232, 220],
];

function lerp(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function ramp(t) {
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (RAMP.length - 1);
  const index = Math.min(RAMP.length - 2, Math.floor(scaled));
  return lerp(RAMP[index], RAMP[index + 1], scaled - index);
}

function shade(surface, size, x, y) {
  const xl = surface[y * size + Math.max(0, x - 1)];
  const xr = surface[y * size + Math.min(size - 1, x + 1)];
  const yu = surface[Math.max(0, y - 1) * size + x];
  const yd = surface[Math.min(size - 1, y + 1) * size + x];
  return Math.min(1.2, Math.max(0.55, 0.9 + ((xr - xl) + (yd - yu)) * 0.02));
}

export function buildTerrainCanvas(geology, { extractedCells = new Set() } = {}) {
  const size = geology.size;
  const surface = geology.surface;
  let min = Infinity, max = -Infinity;
  for (const value of surface) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min || 1;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = y * size + x;
      const color = ramp((surface[cell] - min) / span);
      const light = shade(surface, size, x, y);
      const offset = cell * 4;
      data[offset] = color[0] * light;
      data[offset + 1] = color[1] * light;
      data[offset + 2] = color[2] * light;
      data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  if (extractedCells.size) {
    for (const cell of extractedCells) {
      const x = cell % size, y = Math.floor(cell / size);
      ctx.fillStyle = "rgba(232, 181, 58, 0.95)";
      ctx.fillRect(Math.max(0, x - 1), Math.max(0, y - 1), 3, 3);
      ctx.fillStyle = "rgba(20, 24, 28, 0.9)";
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

export function publicCellView(session, cell) {
  const geology = session.context.state.geology;
  const column = geology.getColumn(cell);
  const alluvialThickness = Math.max(0, column.surface - column.bedrockTop);
  return {
    cell,
    x: cell % geology.size,
    y: Math.floor(cell / geology.size),
    surface: column.surface,
    bedrockTop: column.bedrockTop,
    alluvialThickness,
    availableVolume: alluvialThickness * geology.cellArea,
    hasMaterial: alluvialThickness > 0,
  };
}
