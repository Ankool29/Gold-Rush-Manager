export function fitWidthScale(canvasWidth, cellCount, maxScale = 256) {
  const widthScale = canvasWidth / cellCount;
  return Math.min(maxScale, Math.max(1, Number.isFinite(widthScale) ? widthScale : 1));
}

export class MapView {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = opts;
    this.N = 256;
    this.layerCanvas = null;
    this.scale = 3;
    this.cx = 128;
    this.cy = 128;
    this.sel = null;
    this.pointers = new Map();
    this.pinch = null;
    this.downInfo = null;
    this.pending = false;
    this.maxScale = opts.maxScale ?? 16;
    this._bind();
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.dpr = dpr;
    this.requestDraw();
  }

  setLayer(layerCanvas) {
    this.layerCanvas = layerCanvas;
    this.requestDraw();
  }

  fitWidth() {
    this.resize();
    this.scale = fitWidthScale(this.canvas.width, this.N, this.maxScale);
    this.cx = this.N / 2;
    this.cy = this.N / 2;
    this.clampView();
    this.requestDraw();
  }

  setSelection(x, y) {
    this.sel = x == null ? null : { x, y };
    this.requestDraw();
  }

  screenToWorld(px, py, scale = this.scale, cx = this.cx, cy = this.cy) {
    const w = this.canvas.width, h = this.canvas.height;
    const dx = w / 2 - cx * scale;
    const dy = h / 2 - cy * scale;
    return { x: (px * this.dpr - dx) / scale, y: (py * this.dpr - dy) / scale };
  }

  centerOn(wx, wy, scale = this.scale) {
    this.scale = scale;
    this.cx = wx;
    this.cy = wy;
    this.clampView();
    this.requestDraw();
  }

  clampView() {
    const fit = Math.min(this.canvas.width, this.canvas.height) / this.N;
    this.scale = Math.min(this.maxScale, Math.max(fit, this.scale));
    const halfW = this.canvas.width / 2 / this.scale;
    const halfH = this.canvas.height / 2 / this.scale;
    this.cx = halfW >= this.N / 2 ? this.N / 2
      : Math.min(this.N - halfW, Math.max(halfW, this.cx));
    this.cy = halfH >= this.N / 2 ? this.N / 2
      : Math.min(this.N - halfH, Math.max(halfH, this.cy));
  }

  requestDraw() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      this.draw();
    });
  }

  draw() {
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    ctx.fillStyle = "#0d0f12";
    ctx.fillRect(0, 0, w, h);
    if (!this.layerCanvas) return;
    this.clampView();
    const dx = w / 2 - this.cx * this.scale;
    const dy = h / 2 - this.cy * this.scale;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.layerCanvas, dx, dy,
      this.N * this.scale, this.N * this.scale
    );
    if (this.sel) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2, this.scale * 0.15);
      ctx.strokeRect(
        dx + this.sel.x * this.scale, dy + this.sel.y * this.scale,
        this.scale, this.scale
      );
    }
  }

  _bind() {
    const cv = this.canvas;
    cv.addEventListener("pointerdown", (e) => {
      cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = {
          dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          scale: this.scale,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          world: this.screenToWorld((a.x + b.x) / 2, (a.y + b.y) / 2),
        };
      }
      this.downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
    });
    cv.addEventListener("pointermove", (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      this.pointers.set(e.pointerId, cur);
      if (this.pointers.size === 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.scale = Math.min(this.maxScale, Math.max(0.5, this.pinch.scale * (d / this.pinch.dist)));
        const w = this.canvas.width, h = this.canvas.height;
        this.cx = this.pinch.world.x + w / 2 / this.scale - (mid.x * this.dpr) / this.scale;
        this.cy = this.pinch.world.y + h / 2 / this.scale - (mid.y * this.dpr) / this.scale;
        this.clampView();
        this.requestDraw();
        if (this.downInfo) this.downInfo.moved = true;
        return;
      }
      this.cx -= (cur.x - prev.x) * this.dpr / this.scale;
      this.cy -= (cur.y - prev.y) * this.dpr / this.scale;
      this.clampView();
      this.requestDraw();
      if (this.downInfo && Math.hypot(cur.x - this.downInfo.x, cur.y - this.downInfo.y) > 6) {
        this.downInfo.moved = true;
      }
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.downInfo && !this.downInfo.moved && performance.now() - this.downInfo.t < 600) {
        const rect = cv.getBoundingClientRect();
        const cell = this.screenToCell(e.clientX - rect.left, e.clientY - rect.top);
        if (cell.x >= 0 && cell.y >= 0 && cell.x < this.N && cell.y < this.N) {
          if (this.opts.onSelect) this.opts.onSelect(cell.x, cell.y);
        }
      }
      if (this.pointers.size === 0) this.downInfo = null;
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = cv.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      const world = this.screenToWorld(px, py);
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      this.scale = Math.min(this.maxScale, Math.max(0.5, this.scale * factor));
      const w = this.canvas.width, h = this.canvas.height;
      this.cx = world.x + w / 2 / this.scale - (px * this.dpr) / this.scale;
      this.cy = world.y + h / 2 / this.scale - (py * this.dpr) / this.scale;
      this.clampView();
      this.requestDraw();
    }, { passive: false });
    window.addEventListener("resize", () => this.resize());
  }

  screenToCell(px, py) {
    const w = this.canvas.width, h = this.canvas.height;
    const dx = w / 2 - this.cx * this.scale;
    const dy = h / 2 - this.cy * this.scale;
    return {
      x: Math.floor((px * this.dpr - dx) / this.scale),
      y: Math.floor((py * this.dpr - dy) / this.scale),
    };
  }
}
