'use strict'
// Logika ulasan: murni hitungan, tanpa DOM dan tanpa mesin, supaya bisa diuji di Node (test.mjs).
// Nilai v selalu centipawn dari sisi yang mendapat giliran; skakmat dalam n langkah = ±(MATE - n).

const MATE = 100000
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder']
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
    && (VALUE[p.type] > VALUE[me.type] || !c.attackers(p.square, p.color).length)).map(p => p.type).sort((a, b) => VALUE[b] - VALUE[a])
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
    phases: [0, 1, 2].map(p => accuracy(mine.filter(r => r.phase === p))),
    counts: Object.fromEntries(LABELS.map(k => [k, mine.filter(r => r.label === k).length])),
  }
}

// Penjelasan pelatih dalam bahasa yang sedang dipakai. Setiap klaim dihitung dari posisi atau garis mesin, bukan tebakan.
function explain(moves, evals, judged, i) {
  const m = moves[i], r = judged[i], text = L.coach, san = figurine(m.san), me = L.side[m.color], foe = L.side[other(m.color)]
  if (m.san.endsWith('#')) return text.mated({ san })
  const before = evals[i].lines, after = evals[i + 1].lines
  const best = firstSan(m.before, before[0]), reply = after[0].pv.length ? firstSan(m.after, after[0]) : ''
  const actual = materialGain(m.before, [m.lan, ...after[0].pv]), ideal = materialGain(m.before, before[0].pv)
  const fork = (fen, square) => { const t = forkTargets(fen, square).map(p => L.piece[p]); return t.length < 2 ? '' : text.both(t[0], t[1]) }
  const out = [text[r.label === 'best' && !r.isBest ? 'equal' : r.label]({
    san, best, me, foe, winning: r.got >= 0.7, opening: r.opening.slice(4), alt: before[1] && firstSan(m.before, before[1]),
  })]

  if (BAD.includes(r.label)) {
    if (isMate(after[0].v) && after[0].v > 0) out.push(text.foeMates(foe, mateIn(after[0].v), reply))
    else if (reply) {
      const c = new Chess(m.after), square = after[0].pv[0].slice(2, 4), free = exchange(c, square), answer = c.move(uci(after[0].pv[0]))
      if (r.loss >= 0.1 && actual <= -2 && actual < ideal) out.push(text.loses(reply, fork(answer.after, square), me, -actual))
      else if (answer.captured && free) out.push(text.takes(reply, L.piece[answer.captured]))
    }
    if (isMate(before[0].v) && before[0].v > 0) out.push(text.forcesMate(best, mateIn(before[0].v)))
    else if (ideal >= 2 && ideal > actual) out.push(text.wins(best, ideal))
    else out.push(text.better(best))
  } else if (r.label !== 'book') {
    const forked = fork(m.after, m.to), recapture = moves[i - 1]?.captured && moves[i - 1].to === m.to
    if (isMate(after[0].v) && after[0].v < 0) out.push(text.mateComing(mateIn(after[0].v)))
    else if (forked) out.push(text.forks(forked))
    else if (r.label === 'brilliant') { if (actual >= 2) out.push(text.ahead(me, actual)) }
    else if (m.captured && !recapture && exchange(new Chess(m.before), m.to)) out.push(text.captured(L.piece[m.captured], m.to))
    else if (m.san.startsWith('O-O')) out.push(text.castled)
  }
  return out.join(' ')
}

// ---------- Maksud langkah ----------
// Ciri taktis sebuah langkah di posisi fen, yang terpenting dulu: menang perwira, promosi, fork, menang pion, rokade
function motif(fen, lan) {
  const c = new Chess(fen), m = c.moves({ verbose: true }).find(x => x.lan === lan)
  if (!m) return null
  const targets = forkTargets(m.after, m.to), take = m.captured && exchange(c, m.to) ? { kind: 'take', piece: m.captured } : null
  if (take && take.piece !== 'p') return take
  return m.promotion ? { kind: 'promote' } : targets.length > 1 ? { kind: 'fork', targets } : take || (m.san.startsWith('O-O') ? { kind: 'castle' } : null)
}

// Apa yang diincar langkah m. base: posisi saat pihak yang sama mendapat giliran lagi; line: garis mesin dari situ.
// Hasilnya { kind: kunci di L.idea, ... } atau null bila tidak ada yang bisa dipastikan
function ideaFrom(m, base, line) {
  const next = line?.pv.length ? new Chess(base).move(uci(line.pv[0])) : null
  const told = next && { san: figurine(next.san), from: next.from, to: next.to }
  if (next) {
    const found = line.v > 0 && isMate(line.v) && mateIn(line.v) <= 4 ? { kind: 'mate', n: mateIn(line.v) } : motif(base, next.lan)
    // ancaman yang sama sudah ada sebelum langkah m: itu bukan maksud langkah m
    if (found && motif(m.before, next.lan)?.kind !== found.kind) return { ...told, ...found }
  }
  if (m.captured) return null // maksudnya ya makan itu sendiri
  if (phaseOf(m.before) === 0) {
    if ('nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8')) return { kind: 'develop', piece: m.piece }
    if (m.piece === 'p' && /^[de][45]$/.test(m.to)) return { kind: 'center' }
  }
  return next && !new Chess(m.before).moves({ verbose: true }).some(x => x.lan === next.lan) ? { ...told, kind: 'next' } : null
}

// ---------- Pohon langkah alternatif ----------
// alts[p] berisi cabang yang menggantikan langkah partai ke-p; tiap simpul { m, next: [simpul lanjutannya] }
const branchesAt = (alts, ply, line) => line.reduce((list, m) => list.find(n => n.m.lan === m.lan)?.next ?? [], alts[ply] ?? [])

// Simpan garis ini ke pohon. Bagian awal yang sama dengan partainya bukan cabang, jadi ply dimajukan
function graft(alts, moves, ply, line) {
  line = [...line]
  while (line.length && moves[ply]?.lan === line[0].lan) { line.shift(); ply++ }
  let fresh = false, list = line.length ? alts[ply] ??= [] : []
  for (const m of line) {
    let node = list.find(n => n.m.lan === m.lan)
    if (!node) { list.push(node = { m, next: [] }); fresh = true }
    list = node.next
  }
  return { ply, line, fresh }
}

// Buang langkah terakhir garis ini beserta semua lanjutannya
function cut(alts, ply, line) {
  const list = branchesAt(alts, ply, line.slice(0, -1))
  list.splice(list.findIndex(n => n.m.lan === line.at(-1).lan), 1)
  if (!alts[ply].length) delete alts[ply]
}

// ---------- Posisi susunan sendiri (mode kalkulator) ----------
const rowsOf = fen => fen.split(' ')[0].split('/').map(r => [...r.replace(/\d/g, n => ' '.repeat(n))])

// Hak rokade dibaca dari letak raja dan benteng, kecuali yang ada di denied
function fenOf(rows, turn, denied = '') {
  const rights = [['K', 7, 7], ['Q', 7, 0], ['k', 0, 7], ['q', 0, 0]].filter(([right, r, f]) => !denied.includes(right)
    && rows[r][4] === (r ? 'K' : 'k') && rows[r][f] === (r ? 'R' : 'r')).map(([right]) => right).join('')
  return [rows.map(r => r.join('').replace(/ +/g, s => s.length)).join('/'), turn, rights || '-', '-', 0, 1].join(' ')
}

// FEN yang diketik pengguna; bagian yang tidak ditulis diisi bawaannya. null bila tidak terbaca
function readFen(text) {
  const [place, turn = 'w', rights = 'KQkq', ep = '-'] = text.trim().split(/\s+/), rows = rowsOf(place)
  if (!/^[wb]$/.test(turn) || rows.length !== 8 || rows.some(r => r.length !== 8 || r.some(m => !' PNBRQKpnbrqk'.includes(m)))) return null
  const fen = fenOf(rows, turn, [...'KQkq'].filter(k => !rights.includes(k)).join(''))
  // en passant hanya bila pion yang baru maju dua petak itu memang ada
  const pawn = /^[a-h][36]$/.test(ep) && (turn === 'w' ? ep[1] === '6' && rows[3] : ep[1] === '3' && rows[4])
  return pawn && pawn['abcdefgh'.indexOf(ep[0])] === (turn === 'w' ? 'p' : 'P') ? fen.replace('- 0 1', `${ep} 0 1`) : fen
}

// Kenapa posisi ini tidak bisa dihitung: [kunci lang.js, warna], atau null bila sah.
// Posisi mustahil harus dicegat di sini, karena bisa membuat mesinnya macet
function faultOf(fen) {
  const rows = rowsOf(fen), turn = fen.split(' ')[1]
  for (const color of ['w', 'b']) {
    const n = type => rows.flat().filter(m => m === (color === 'w' ? type.toUpperCase() : type)).length
    if (n('k') !== 1) return ['needKing', color]
    if (n('p') + Math.max(0, n('q') - 1) + Math.max(0, n('r') - 2) + Math.max(0, n('b') - 2) + Math.max(0, n('n') - 2) > 8) return ['tooMany', color]
  }
  if ([...rows[0], ...rows[7]].some(m => /p/i.test(m))) return ['pawnRow']
  const waiting = other(turn)
  return new Chess([fen.split(' ')[0], waiting, '-', '-', 0, 1].join(' ')).isCheck() ? ['wrongTurn', waiting] : null
}
