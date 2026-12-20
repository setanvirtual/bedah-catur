'use strict'
// Membaca posisi dari gambar papan (tangkapan layar), seluruhnya di perangkat pengguna. Murni hitungan, tanpa DOM.
// gray: Float64Array berisi kecerahan 0-255, lebar W, tinggi H.

// Tabel jumlah: rata-rata kotak mana pun, juga dengan tepi pecahan, cukup dari empat titiknya
function sumTable(gray, W, H) {
  const t = new Float64Array((W + 1) * (H + 1))
  for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) t[(y + 1) * (W + 1) + x + 1] = t[y * (W + 1) + x + 1] + (row += gray[y * W + x])
  const at = (x, y) => {
    x = Math.max(0, Math.min(W, x)); y = Math.max(0, Math.min(H, y))
    const i = Math.min(W - 1, Math.floor(x)), j = Math.min(H - 1, Math.floor(y)), a = x - i, b = y - j, p = j * (W + 1) + i, q = p + W + 1
    return (t[p] * (1 - a) + t[p + 1] * a) * (1 - b) + (t[q] * (1 - a) + t[q + 1] * a) * b
  }
  return (x0, y0, x1, y1) => (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / ((x1 - x0) * (y1 - y0))
}

// Di titik temu empat petak catur, dua petak yang berseberangan sama terang. Nilainya besar hanya di titik seperti itu,
// bukan di tepi lurus, dan tandanya berselang-seling dari satu titik ke titik berikutnya
const crossing = (mean, x, y, d) => (mean(x - d, y - d, x, y) + mean(x, y, x + d, y + d) - mean(x, y - d, x + d, y) - mean(x - d, y, x, y + d)) / 2

// Kotak ini papan? power: kekuatan pola catur di 49 titik temunya, untuk membandingkan calon. fit: bagian titik yang
// cocok (1 = semua), untuk memutuskan apakah ini memang papan
function boardScore(mean, x0, y0, size) {
  const s = size / 8, d = Math.max(1.5, s * 0.09), v = []
  for (let j = 1; j < 8; j++) for (let i = 1; i < 8; i++) v.push(crossing(mean, x0 + i * s, y0 + j * s, d) * ((i + j) % 2 ? -1 : 1))
  const typical = Math.max(4, [...v].map(Math.abs).sort((a, b) => a - b)[24]), sum = f => Math.abs(v.reduce((t, x) => t + f(x), 0)) / 49
  return { power: sum(x => x), fit: sum(x => Math.max(-1, Math.min(1, x / typical))) }
}

// { x, y, size } papan yang paling meyakinkan di gambar, atau null
function findBoard(gray, W, H) {
  const full = sumTable(gray, W, H), k = Math.max(1, Math.max(W, H) / 560), w = Math.floor(W / k), h = Math.floor(H / k)
  const small = new Float64Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) small[y * w + x] = full(x * k, y * k, (x + 1) * k, (y + 1) * k)
  const mean = sumTable(small, w, h), map = new Float64Array(w * h)
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) map[y * w + x] = crossing(mean, x, y, 3)

  // titik temu: puncak setempat yang cukup kuat
  const points = []
  for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) {
    const v = Math.abs(map[y * w + x])
    if (v < 7) continue
    let peak = true
    for (let j = -2; j <= 2 && peak; j++) for (let i = -2; i <= 2; i++) if (Math.abs(map[(y + j) * w + x + i]) > v) { peak = false; break }
    if (peak) points.push([x, y])
  }
  const near = (x, y) => { // nilai terkuat di sekitar titik, untuk menoleransi pembulatan
    let best = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const X = Math.round(x) + i, Y = Math.round(y) + j
      if (X >= 0 && Y >= 0 && X < w && Y < h && Math.abs(map[Y * w + X]) > Math.abs(best)) best = map[Y * w + X]
    }
    return best
  }

  // dua titik sebaris dengan tanda berlawanan mengusulkan ukuran petak; kisi yang cocok dicari jendela 7x7 terbaiknya
  const seen = new Set(), found = []
  for (const [x, y] of points) for (const [x2, y2] of points) {
    const s = x2 - x
    if (Math.abs(y2 - y) > 1 || s < 9 || s * 8 > Math.min(w, h) + 4) continue
    const a = map[y * w + x], sign = v => v * a
    if (sign(map[y2 * w + x2]) > 0 || (sign(near(x, y + s)) > 0 && sign(near(x, y - s)) > 0)) continue
    const key = `${s} ${x % s >> 1} ${y % s >> 1}`
    if (seen.has(key)) continue
    seen.add(key)
    const x0 = x % s, y0 = y % s, cols = Math.floor((w - x0) / s) + 1, rows = Math.floor((h - y0) / s) + 1, cell = []
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) cell.push(near(x0 + i * s, y0 + j * s) * ((i + j) % 2 ? -1 : 1))
    for (let j = 0; j + 7 <= rows; j++) for (let i = 0; i + 7 <= cols; i++) {
      let t = 0
      for (let b = 0; b < 7; b++) for (let c = 0; c < 7; c++) t += cell[(j + b) * cols + i + c]
      // di tepi papan pola ini juga muncul tetapi separuh kuat, jadi jumlahnya tertinggi bila kotaknya tepat; papan besar didahulukan
      if (Math.abs(t) > 49 * 4) found.push({ t: Math.abs(t) * Math.sqrt(s), x: (x0 + (i - 1) * s) * k, y: (y0 + (j - 1) * s) * k, size: 8 * s * k })
    }
  }

  // haluskan calon terbaik di gambar asli sampai ketelitian di bawah satu piksel
  let best = null
  for (const c of found.sort((a, b) => b.t - a.t).slice(0, 12)) {
    let { x, y, size } = c, { power } = boardScore(full, x, y, size)
    for (let step = size / 64; step > 0.2; step /= 2) for (let better = true; better;) {
      better = false
      for (const [dx, dy, ds] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [-1, 0, 1], [1, 0, -1], [0, -1, 1], [0, 1, -1]]) {
        const t = boardScore(full, x + dx * step, y + dy * step, size + ds * step).power
        if (t > power + 1e-6) { power = t; x += dx * step; y += dy * step; size += ds * step; better = true }
      }
    }
    if (boardScore(full, x, y, size).fit > 0.5 && !(best?.rank >= power * Math.sqrt(size))) best = { x, y, size, rank: power * Math.sqrt(size) }
  }
  return best
}

// ---------- Pengenal bidak ----------
// Jaringan kecil: 3 lapis konvolusi 3x3 lalu 2 lapis penuh. Bobotnya (vision-weights.js) bilangan bulat 8 bit
let net = null
function loadNet() {
  const bytes = Uint8Array.from(atob(PIECE_NET.data), c => c.charCodeAt(0)), view = new DataView(bytes.buffer)
  let at = 0
  return PIECE_NET.layers.map(([inputs, outputs, kernel]) => {
    const n = inputs * kernel * kernel, weights = new Float32Array(n * outputs), bias = new Float32Array(outputs)
    for (let o = 0; o < outputs; o++) {
      const scale = view.getFloat32(at, true)
      bias[o] = view.getFloat32(at + 4, true)
      at += 8
      for (let i = 0; i < n; i++) weights[o * n + i] = view.getInt8(at++) * scale
    }
    return { inputs, outputs, weights, bias }
  })
}

// konvolusi 3x3 bertepi nol, ReLU, lalu ambil nilai terbesar tiap 2x2
function convolve({ inputs, outputs, weights, bias }, x, n) {
  const P = n + 2, padded = new Float32Array(inputs * P * P), half = n / 2, out = new Float32Array(outputs * half * half)
  for (let c = 0; c < inputs; c++) for (let j = 0; j < n; j++) padded.set(x.subarray((c * n + j) * n, (c * n + j + 1) * n), (c * P + j + 1) * P + 1)
  for (let o = 0; o < outputs; o++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let t = bias[o]
    for (let c = 0, w = o * inputs * 9, p = j * P + i; c < inputs; c++, w += 9, p += P * P) {
      t += weights[w] * padded[p] + weights[w + 1] * padded[p + 1] + weights[w + 2] * padded[p + 2]
        + weights[w + 3] * padded[p + P] + weights[w + 4] * padded[p + P + 1] + weights[w + 5] * padded[p + P + 2]
        + weights[w + 6] * padded[p + 2 * P] + weights[w + 7] * padded[p + 2 * P + 1] + weights[w + 8] * padded[p + 2 * P + 2]
    }
    const q = (o * half + (j >> 1)) * half + (i >> 1)
    if (t > out[q]) out[q] = t
  }
  return out
}

const dense = ({ inputs, outputs, weights, bias }, x) => Float32Array.from({ length: outputs }, (_, o) => {
  let t = bias[o]
  for (let i = 0; i < inputs; i++) t += weights[o * inputs + i] * x[i]
  return t
})

// Isi 64 petak papan dari kiri atas gambar: [{ man: huruf FEN atau spasi, sure: keyakinan 0..1 }]
function readSquares(gray, W, H, { x, y, size }) {
  net ??= loadNet()
  const mean = sumTable(gray, W, H), px = size / 256, squares = []
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    let v = new Float32Array(1024)
    for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
      const X = x + (f * 32 + i) * px, Y = y + (r * 32 + j) * px
      v[j * 32 + i] = Math.floor(mean(X, Y, X + px, Y + px)) / 255 - 0.5
    }
    v = convolve(net[2], convolve(net[1], convolve(net[0], v, 32), 16), 8)
    const out = dense(net[4], dense(net[3], v).map(t => Math.max(0, t))), top = Math.max(...out), power = out.map(t => Math.exp(t - top))
    const total = power.reduce((t, p) => t + p, 0)
    squares.push(power.map(p => p / total))
  }
  return decide(squares)
}

// Peluang tiap petak -> isi papan, dengan aturan catur: satu raja tiap pihak, dan tidak ada pion di baris ujung
const MEN = ' PNBRQKpnbrqk'
function decide(squares) {
  const odds = squares.map((p, i) => [...p].map((v, k) => 'Pp'.includes(MEN[k]) && (i < 8 || i > 55) ? 0 : v))
  for (const k of [MEN.indexOf('K'), MEN.indexOf('k')]) {
    const king = odds.reduce((best, p, i) => p[k] > odds[best][k] ? i : best, 0)
    odds.forEach((p, i) => { if (i !== king) p[k] = 0; else if (p[k] > 0.02) p.forEach((_, j) => { if (j !== k) p[j] = 0 }) })
  }
  return odds.map((p, i) => {
    const best = p.indexOf(Math.max(...p))
    return { man: MEN[best], sure: squares[i][best] }
  })
}

// Hitam di bawah? Di hampir semua posisi, bidak tiap pihak lebih banyak di sisinya sendiri
function blackBelow(squares) {
  const rows = { w: [], b: [] }
  squares.forEach(({ man }, i) => { if (man !== ' ') rows[man < 'a' ? 'w' : 'b'].push(i >> 3) })
  const middle = list => list.reduce((t, r) => t + r, 0) / (list.length || 1)
  return middle(rows.b) > middle(rows.w)
}
