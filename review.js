'use strict'
// Logika ulasan: murni hitungan, tanpa DOM dan tanpa mesin, supaya bisa diuji di Node (test.mjs).
// Nilai v selalu centipawn dari sisi yang mendapat giliran; skakmat dalam n langkah = ±(MATE - n).

const MATE = 100000
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const PIECE = { p: 'pion', n: 'kuda', b: 'gajah', r: 'benteng', q: 'menteri', k: 'raja' }
const SIDE = { w: 'Putih', b: 'Hitam' }
const PHASES = ['Pembukaan', 'Babak tengah', 'Babak akhir']
const LABELS = {
  brilliant: 'Brilian', great: 'Hebat', best: 'Terbaik', excellent: 'Sangat bagus', good: 'Bagus',
  book: 'Teori', inaccuracy: 'Kurang akurat', mistake: 'Kesalahan', miss: 'Peluang terlewat', blunder: 'Blunder',
}
const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder']

const isMate = v => Math.abs(v) > MATE / 2
const mateIn = v => MATE - Math.abs(v)
const other = color => color === 'w' ? 'b' : 'w'
const uci = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })
const figurine = san => san.replace(/[KQRBN]/g, c => '♚♛♜♝♞'['KQRBN'.indexOf(c)])
const firstSan = (fen, line) => figurine(new Chess(fen).move(uci(line.pv[0])).san)

// Peluang menang 0..1 dari evaluasi: kurva terbuka lichess.org/page/accuracy
const winChance = v => 1 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, v))))
const standing = w => w < 0.4 ? 0 : w > 0.7 ? 2 : 1 // kalah, seimbang, menang

const officers = (c, color, types = 'nbrq') => c.board().flat().filter(p => p && p.color === color && types.includes(p.type))
const captures = (c, square) => c.attackers(square, c.turn()).flatMap(from => c.moves({ square: from, verbose: true }).find(m => m.to === square) || [])

// Materi (poin) yang direbut pihak yang jalan lewat tukar-menukar di satu petak; 0 bila tidak untung
function exchange(c, square) {
  const takes = captures(c, square)
  if (!takes.length) return 0
  const m = takes.reduce((a, b) => VALUE[b.piece] < VALUE[a.piece] ? b : a)
  c.move(m)
  const net = VALUE[m.captured] - exchange(c, square)
  c.undo()
  return Math.max(0, net)
}

// Poin yang diserahkan lewat langkah m: perwira termahal yang bisa dimakan lawan, sesudah balasan makan
// terbaik kita di petak mana pun, dikurangi yang baru saja kita dapat
function sacrificed(m) {
  const c = new Chess(m.after), foe = other(m.color)
  const given = officers(c, m.color).flatMap(p => captures(c, p.square).map(take => {
    c.move(take)
    const back = Math.max(0, ...officers(c, foe, 'pnbrq').map(q => exchange(c, q.square)))
    c.undo()
    return VALUE[p.type] - back >= 2 ? VALUE[p.type] - back : 0 // selisih 1 cuma tukar perwira yang rugi satu pion
  }))
  return Math.max(0, ...given) - (VALUE[m.captured] || 0) - (m.promotion ? VALUE[m.promotion] - 1 : 0)
}

// Masih ada perwira yang bisa dimakan dengan untung, oleh pihak yang jalan maupun oleh lawannya di giliran berikut?
function unsettled(fen) {
  const f = fen.split(' ')
  return ['w', 'b'].some(turn => {
    const c = new Chess([f[0], turn, '-', '-', 0, 1].join(' '))
    return officers(c, other(turn)).some(p => exchange(c, p.square))
  })
}

// Materi bersih (poin) untuk pihak yang jalan bila garis ini dimainkan, dibaca di posisi tenang terakhirnya,
// supaya tukar-menukar yang terpotong di ujung garis tidak terhitung sebagai untung
function materialGain(fen, pv) {
  const c = new Chess(fen)
  let net = 0, settled = 0
  pv.slice(0, 12).forEach((u, k) => {
    const m = c.move(uci(u)), won = (VALUE[m.captured] || 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0)
    net += k % 2 ? -won : won
    if (!unsettled(c.fen())) settled = net
  })
  return settled
}

// Perwira lawan yang diserang sekaligus oleh bidak di satu petak, bila bidak itu sendiri aman
function forkTargets(fen, square) {
  const c = new Chess(fen), me = c.get(square)
  if (exchange(c, square)) return []
  return officers(c, other(me.color), 'nbrqk').filter(p => c.attackers(p.square, me.color).includes(square)
    && (VALUE[p.type] > VALUE[me.type] || !c.attackers(p.square, p.color).length)).map(p => PIECE[p.type])
}

// 0 pembukaan, 1 babak tengah, 2 babak akhir: pembagi fase lichess berdasarkan jumlah perwira
function phaseOf(fen) {
  const rows = fen.split(' ')[0].split('/'), count = (s, re) => (s.match(re) || []).length
  const big = count(rows.join(''), /[nbrq]/gi)
  if (big <= 6) return 2
  return big <= 10 || count(rows[0], /[a-z]/g) < 4 || count(rows[7], /[A-Z]/g) < 4 ? 1 : 0
}

// Batas "expected points" resmi: support.chess.com/en/articles/8572705. Syarat Brilian, Hebat, dan Peluang
// terlewat di sana hanya berupa kalimat, jadi angkanya di sini tafsiran sendiri.
function labelOf(m, r, prev, prevMove) {
  // brilian: korban perwira yang (nyaris) terbaik, posisinya tidak buruk sesudahnya, dan belum menang telak tanpa itu
  // materi yang tetap hilang lewat pilihan lain bukan korban
  if (r.alt !== null && r.loss < 0.02 && r.got >= 0.45 && r.alt < 0.9 && sacrificed(m) + Math.min(0, materialGain(m.before, r.rival.pv)) >= 1) return 'brilliant'
  // hebat: mengubah hasil, karena pilihan lain menjatuhkan posisi ke golongan yang lebih rendah
  if (r.isBest && r.alt !== null && r.got - r.alt >= 0.1 && standing(r.got) > standing(r.alt) && !m.san.endsWith('#')) {
    const recapture = m.captured && prevMove?.captured && prevMove.to === m.to
    if (!recapture && !(m.captured && exchange(new Chess(m.before), m.to) >= 2)) return 'great'
  }
  if (r.isBest || r.loss < 0.005) return 'best'
  if (r.loss < 0.02) return 'excellent'
  if (r.loss < 0.05) return 'good'
  if (r.loss < 0.1) return 'inaccuracy'
  // lawan baru saja salah, kemenangan lepas, tetapi posisi tidak lebih buruk daripada sebelum kesalahan lawan
  if (prev?.loss >= 0.1 && r.best >= 0.7 && r.got >= 1 - prev.best - 0.05) return 'miss'
  return r.loss < 0.2 ? 'mistake' : 'blunder'
}

// moves: history({ verbose: true }) dari chess.js; evals[i].lines: hasil mesin sebelum langkah ke-i
function judge(moves, evals) {
  let book = true, opening = '', phase = 0, prev = null
  return moves.map((m, i) => {
    const [first, second] = evals[i].lines, isBest = m.lan === first.pv[0]
    const best = winChance(first.v), got = isBest ? best : Math.min(best, winChance(-evals[i + 1].lines[0].v))
    const rival = isBest ? second : first // pilihan terbaik selain langkah yang dimainkan
    const r = { best, got, loss: best - got, isBest, rival, alt: rival ? winChance(rival.v) : null }
    r.cost = isBest ? 0 : Math.max(0, winChance(0.65 * first.v) - winChance(-0.65 * evals[i + 1].lines[0].v))
    const name = OPENINGS[m.after.split(' ', 2).join(' ')]
    book &&= name !== undefined && r.loss < 0.1
    if (name) opening = name
    r.opening = opening
    r.phase = phase = Math.max(phase, phaseOf(m.before))
    r.label = book ? 'book' : labelOf(m, r, prev, moves[i - 1])
    return prev = r
  })
}

// Dicocokkan dengan akurasi asli chess.com (field "accuracies" di API publiknya) pada 84 sisi partai, rating 170-2400.
// Pada 32 sisi baru di luar data itu: selisih rata-rata 3,1 poin, terbesar 7.
// Satu langkah paling banyak dihitung rugi 0,18; kurvanya lebih landai (0,65) daripada kurva klasifikasi.
const accuracy = list => list.length ? Math.max(0, 100 - 923 * list.reduce((t, r) => t + Math.min(0.18, r.cost), 0) / list.length) : null

function summarize(moves, judged, color) {
  const mine = judged.filter((_, i) => moves[i].color === color)
  return {
    accuracy: accuracy(mine),
    phases: PHASES.map((_, p) => accuracy(mine.filter(r => r.phase === p))),
    counts: Object.fromEntries(Object.keys(LABELS).map(k => [k, mine.filter(r => r.label === k).length])),
  }
}

// Penjelasan pelatih. Setiap klaim dihitung dari posisi atau dari garis mesin, bukan tebakan.
function explain(moves, evals, judged, i) {
  const m = moves[i], r = judged[i], san = figurine(m.san), me = SIDE[m.color], foe = SIDE[other(m.color)]
  if (m.san.endsWith('#')) return `${san}, skakmat!`
  const before = evals[i].lines, after = evals[i + 1].lines, bad = BAD.includes(r.label)
  const best = firstSan(m.before, before[0]), reply = after[0].pv.length ? firstSan(m.after, after[0]) : ''
  const actual = materialGain(m.before, [m.lan, ...after[0].pv]), ideal = materialGain(m.before, before[0].pv)
  const fork = (fen, square) => {
    const t = forkTargets(fen, square)
    return t.length < 2 ? '' : t[0] === t[1] ? `dua ${t[0]} sekaligus` : `${t[0]} dan ${t[1]} sekaligus`
  }
  const out = [{
    brilliant: `${san} brilian: ${me} mengorbankan materi dan posisinya tetap ${r.got >= 0.7 ? 'menang' : 'aman'}.`,
    great: `${san} langkah hebat, satu-satunya yang menjaga posisi.${before[1] ? ` Pilihan berikutnya, ${firstSan(m.before, before[1])}, jauh lebih lemah.` : ''}`,
    best: r.isBest ? `${san} adalah langkah terbaik.` : `${san} sama kuatnya dengan pilihan mesin, ${best}.`,
    excellent: `${san} sangat bagus, nyaris setara ${best}.`,
    good: `${san} langkah yang bagus, tetapi ${best} sedikit lebih kuat.`,
    book: `${san} langkah teori${r.opening ? `: ${r.opening.slice(4)}` : ''}.`,
    inaccuracy: `${san} kurang akurat.`,
    mistake: `${san} sebuah kesalahan.`,
    miss: `${san} melewatkan peluang: ${foe} baru saja salah langkah dan itu tidak dihukum.`,
    blunder: `${san} blunder.`,
  }[r.label]]

  if (bad) {
    if (isMate(after[0].v) && after[0].v > 0) out.push(`Sekarang ${foe} punya skakmat dalam ${mateIn(after[0].v)}, dimulai dengan ${reply}.`)
    else if (reply) {
      const c = new Chess(m.after), square = after[0].pv[0].slice(2, 4), free = exchange(c, square), answer = c.move(uci(after[0].pv[0])), forked = fork(answer.after, square)
      if (r.loss >= 0.1 && actual <= -2 && actual < ideal) out.push(`${reply}${forked ? ` menyerang ${forked} dan` : ''} membuat ${me} kehilangan ${-actual} poin materi.`)
      else if (answer.captured && free) out.push(`${reply} memakan ${PIECE[answer.captured]} dengan untung.`)
    }
    if (isMate(before[0].v) && before[0].v > 0) out.push(`${best} memaksa skakmat dalam ${mateIn(before[0].v)}.`)
    else if (ideal >= 2 && ideal > actual) out.push(`${best} memenangkan ${ideal} poin materi.`)
    else out.push(`Yang terbaik ${best}.`)
  } else if (r.label !== 'book') {
    const forked = fork(m.after, m.to), recapture = moves[i - 1]?.captured && moves[i - 1].to === m.to
    if (isMate(after[0].v) && after[0].v < 0) out.push(`Skakmat dalam ${mateIn(after[0].v)} sudah tidak terhindarkan.`)
    else if (forked) out.push(`Langkah ini menyerang ${forked}.`)
    else if (r.label === 'brilliant') { if (actual >= 2) out.push(`Ujungnya ${me} justru unggul ${actual} poin materi.`) }
    else if (m.captured && !recapture && exchange(new Chess(m.before), m.to)) out.push(`${PIECE[m.captured][0].toUpperCase()}${PIECE[m.captured].slice(1)} di ${m.to} dimakan dengan untung.`)
    else if (m.san.startsWith('O-O')) out.push('Raja aman dan benteng ikut bermain.')
  }
  return out.join(' ')
}
