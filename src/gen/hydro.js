export function analyzeHydro(elev, N) {
  const filled = fillDepressions(elev, N);
  const down = computeD8(filled, N);
  const accum = accumulate(filled, down, N);
  return { filled, down, accum };
}

function fillDepressions(elev, N) {
  const filled = new Float32Array(N * N);
  const visited = new Uint8Array(N * N);
  const heap = new MinHeap(N * N);
  for (let y = 0; y < N; y++) {
    const i = y * N + (N - 1);
    filled[i] = elev[i];
    visited[i] = 1;
    heap.push(i, elev[i]);
  }
  const NB = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
  const COL = [-1, 1, 0, 0, -1, 1, -1, 1];
  const eps = 1e-4;
  while (heap.size > 0) {
    const { idx, key } = heap.pop();
    const x = idx % N, y = (idx - (idx % N)) / N;
    for (let n = 0; n < 8; n++) {
      const nx = x + COL[n];
      if (nx < 0 || nx >= N) continue;
      const ni = idx + NB[n];
      if (ni < 0 || ni >= N * N || visited[ni]) continue;
      if (n >= 4 && (y === 0 || y === N - 1)) continue;
      filled[ni] = Math.max(elev[ni], key + eps);
      visited[ni] = 1;
      heap.push(ni, filled[ni]);
    }
  }
  return filled;
}

function computeD8(filled, N) {
  const down = new Int32Array(N * N).fill(-1);
  const NB = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
  const COL = [-1, 1, 0, 0, -1, 1, -1, 1];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (x === N - 1) continue;
      let best = -1, bestZ = filled[i];
      for (let n = 0; n < 8; n++) {
        const nx = x + COL[n];
        if (nx < 0 || nx >= N) continue;
        const ni = i + NB[n];
        if (ni < 0 || ni >= N * N) continue;
        if (filled[ni] < bestZ - 1e-9) {
          bestZ = filled[ni];
          best = ni;
        }
      }
      down[i] = best;
    }
  }
  return down;
}

function accumulate(filled, down, N) {
  const acc = new Float64Array(N * N).fill(1);
  const order = new Uint32Array(N * N);
  for (let i = 0; i < N * N; i++) order[i] = i;
  const arr = Array.from(order);
  arr.sort((a, b) => filled[b] - filled[a]);
  for (let k = 0; k < arr.length; k++) {
    const i = arr[k];
    if (down[i] >= 0) acc[down[i]] += acc[i];
  }
  return acc;
}

class MinHeap {
  constructor(cap) {
    this.idx = new Int32Array(cap + 1);
    this.key = new Float64Array(cap + 1);
    this.size = 0;
  }
  push(idx, key) {
    let i = ++this.size;
    this.idx[i] = idx;
    this.key[i] = key;
    while (i > 1 && this.key[i >> 1] > this.key[i]) {
      this.swap(i, i >> 1);
      i >>= 1;
    }
  }
  pop() {
    const top = { idx: this.idx[1], key: this.key[1] };
    this.idx[1] = this.idx[this.size];
    this.key[1] = this.key[this.size];
    this.size--;
    let i = 1;
    for (;;) {
      const l = i << 1, r = l + 1;
      let m = i;
      if (l <= this.size && this.key[l] < this.key[m]) m = l;
      if (r <= this.size && this.key[r] < this.key[m]) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
  swap(a, b) {
    let t = this.idx[a]; this.idx[a] = this.idx[b]; this.idx[b] = t;
    let k = this.key[a]; this.key[a] = this.key[b]; this.key[b] = k;
  }
}
