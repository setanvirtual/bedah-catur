// Jalankan: node test.mjs
// Memeriksa aturan ulasan tanpa menjalankan mesin: evaluasinya ditulis tangan di sini.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
for (const f of ['vendor/chess.js', 'vendor/openings.js', 'lang.js', 'review.js', 'engine.js', 'vision-weights.js', 'vision.js']) vm.runInThisContext(read(f), f)

const history = pgn => { const c = new Chess(); c.loadPgn(pgn); return c.history({ verbose: true }) }
// satu baris per posisi: [nilai terbaik, langkah terbaik, nilai pilihan kedua], dari sisi yang mendapat giliran
const evals = rows => rows.map(([v, best, alt], i) => ({ lines: [{ v, pv: best ? best.split(' ') : [] }, ...(alt === undefined ? [] : [{ v: alt, pv: [i % 2 ? 'a7a6' : 'a2a3'] }])] }))

// kedua bahasa punya kunci yang sama, dan setiap kunci yang dipakai halaman memang ada
{
  const shape = (o, path = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? shape(v, `${path}${k}.`) : `${path}${k}: ${typeof v}`).sort()
  assert.deepEqual(shape(TEXT.id), shape(TEXT.en))
  const used = [...read('index.html').matchAll(/data-(?:t|aria)="([\w.]+)"/g), ...(read('app.js') + read('calculator.js')).matchAll(/\b(?:say|notice|Error|tellPicture)\('(\w+)'/g), ...read('app.js').matchAll(/\['(\w+)', san/g)].map(m => m[1])
  assert.ok(used.length > 70)
  for (const key of used) assert.notEqual(key.split('.').reduce((o, k) => o?.[k], TEXT.en), undefined, `lang.js belum punya "${key}"`)
}

// kurva peluang menang dan akurasi
assert.equal(accuracy([]), null)
assert.equal(accuracy([{ cost: 0 }, { cost: 0 }]), 100)
assert.ok(accuracy([{ cost: 0 }, { cost: 0.05 }]) > accuracy([{ cost: 0 }, { cost: 0.4 }]) && accuracy([{ cost: 0.4 }]) === 0)
assert.equal(winChance(0), 0.5)
assert.ok(Math.abs(winChance(150) + winChance(-150) - 1) < 1e-9)
assert.equal(winChance(MATE - 3), winChance(1000))

// teori, blunder yang membuka skakmat, lalu skakmatnya sendiri (tidak dinilai "hebat")
{
  const moves = history('1. e4 e5 2. Qh5 Ke7 3. Qxe5#')
  const e = evals([[30, 'e2e4', 25], [-30, 'e7e5', -35], [30, 'g1f3', 25], [20, 'b8c6', 10], [MATE - 1, 'h5e5', 50], [-MATE]])
  const r = judge(moves, e)
  assert.deepEqual(r.map(x => x.label), ['book', 'book', 'book', 'blunder', 'best'])
  assert.equal(explain(moves, e, r, 3), '♚e7 is a blunder. Now White has checkmate in 1, starting with ♛xe5#. The best move was ♞c6.')
  L = TEXT.id
  assert.equal(explain(moves, e, r, 3), '♚e7 blunder. Sekarang Putih punya skakmat dalam 1, dimulai dengan ♛xe5#. Yang terbaik ♞c6.')
  assert.equal(explain(moves, e, r, 4), '♛xe5#, skakmat!')
  L = TEXT.en
  assert.ok(summarize(moves, r, 'w').accuracy > 85 && summarize(moves, r, 'b').accuracy < 60)
  assert.equal(summarize(moves, r, 'b').counts.blunder, 1)
}

// korban menteri Morphy dikenali sebagai korban; tukar perwira biasa tidak
{
  const moves = history('1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#')
  assert.equal(sacrificed(moves[30]), 9)
  assert.ok(sacrificed(moves[7]) < 1 && sacrificed(moves[8]) < 1)
  // kuda boleh "dimakan", tetapi pemakannya terpaku: menteri lawan langsung hilang, jadi bukan korban
  const c = new Chess('2kr1bnr/pppq1ppp/2n1b3/1B2p3/4P3/3P1N2/PPP3PP/RNBQK2R w KQ - 0 8')
  assert.ok(sacrificed(c.move('Nxe5')) < 1)
  // Levitsky-Marshall 1912: 17.Qe2 hanya rugi satu pion lewat tukar biasa; 23...Qg3 menyerahkan menteri
  const marshall = history('1. d4 e6 2. e4 d5 3. Nc3 c5 4. Nf3 Nc6 5. exd5 exd5 6. Be2 Nf6 7. O-O Be7 8. Bg5 O-O 9. dxc5 Be6 10. Nd4 Bxc5 11. Nxe6 fxe6 12. Bg4 Qd6 13. Bh3 Rae8 14. Qd2 Bb4 15. Bxf6 Rxf6 16. Rad1 Qc5 17. Qe2 Bxc3 18. bxc3 Qxc3 19. Rxd5 Nd4 20. Qh5 Ref8 21. Re5 Rh6 22. Qg5 Rxh3 23. Rc5 Qg3')
  assert.ok(sacrificed(marshall[32]) < 1)
  assert.equal(sacrificed(marshall[45]), 9)
}

// peluang terlewat: lawan blunder, kita gagal menghukum tetapi posisi tidak rusak; kalau rusak, tetap blunder
{
  const quiet = history('1. h4 h5 2. a3')[2], prev = { loss: 0.3, best: 0.5 }, rival = { pv: ['a2a4'] }
  assert.equal(labelOf(quiet, { best: 0.9, got: 0.55, loss: 0.35, isBest: false, alt: 0.9, rival }, prev), 'miss')
  assert.equal(labelOf(quiet, { best: 0.9, got: 0.2, loss: 0.7, isBest: false, alt: 0.9, rival }, prev), 'blunder')
  assert.deepEqual([0.01, 0.03, 0.07, 0.15, 0.25].map(loss => labelOf(quiet, { best: 0.6, got: 0.6 - loss, loss, isBest: false, alt: 0.6, rival })), ['excellent', 'good', 'inaccuracy', 'mistake', 'blunder'])
}

// materi sepanjang garis, garpu, fase
assert.equal(materialGain(history('1. e4 e5 2. Nf3 Nc6')[3].after, ['f3e5', 'c6e5', 'd2d4', 'e5c6']), -2)
assert.equal(materialGain(history('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6')[7].after, ['d4c6']), 0) // garis terpotong sebelum bxc6
{
  // kuda g4 dimakan, tetapi ...d5 membuka gajah c8 dan merebutnya kembali: bukan kehilangan 3 poin
  const fen = 'r1bqk2r/1p1pppbp/p1n2np1/8/2BNP3/2N1B3/PPP2PPP/R2QK2R w KQkq - 2 8', pv = 'd4c6 b7c6 e4e5 f6g4 d1g4 d7d5 g4f3 d5c4 f3c6 c8d7'.split(' ')
  assert.equal(materialGain(fen, pv), 0)
}
assert.deepEqual(forkTargets('r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1', 'c7'), ['k', 'r'])
assert.deepEqual(forkTargets('r2qk3/2N5/8/8/8/8/8/4K3 b - - 0 1', 'c7'), []) // kudanya sendiri bisa dimakan
assert.deepEqual([new Chess().fen(), '4k3/8/8/8/8/8/8/R3K3 w - - 0 1'].map(phaseOf), [0, 2])

// maksud langkah: Nb5 mengincar Nxc7+, fork raja dan benteng; ancaman yang sudah ada sebelumnya tidak diakui
{
  const moves = history('1. d4 d5 2. Bf4 Nf6 3. Nc3 e6 4. Nb5 Bd6 5. a3'), nb5 = moves[6]
  const again = m => { const f = m.after.split(' '); return [f[0], m.color, f[2], '-', 0, 1].join(' ') }
  const idea = ideaFrom(nb5, again(nb5), { v: 300, pv: ['b5c7'] })
  assert.deepEqual([idea.kind, idea.san, idea.from, idea.to, idea.targets], ['fork', '♞xc7+', 'b5', 'c7', ['k', 'r']])
  const said = i => L.idea[i.kind]({ ...i, both: L.coach.both(...(i.targets ?? []).map(t => L.piece[t])) })
  assert.equal(said(idea), 'Idea: ♞xc7+ next, a fork that attacks the king and the rook at once.')
  L = TEXT.id; assert.equal(said(idea), 'Tujuannya ♞xc7+, fork yang menyerang raja dan benteng sekaligus.'); L = TEXT.en
  assert.equal(ideaFrom(moves[8], again(moves[8]), { v: 300, pv: ['b5d6'] }), null) // a3 tidak menyebabkan Nxd6+
  assert.equal(ideaFrom(moves[0], again(moves[0]), { v: 60, pv: ['c2c4'] }).kind, 'center')
  assert.equal(ideaFrom(moves[4], again(moves[4]), { v: 60, pv: ['e2e4'] }).kind, 'develop')
  const qh5 = history('1. e4 e5 2. Bc4 Nc6 3. Qh5')[4]
  assert.deepEqual([ideaFrom(qh5, again(qh5), { v: MATE - 1, pv: ['h5f7'] })].map(i => [i.kind, i.n, i.san])[0], ['mate', 1, '♛xf7#'])
  assert.equal(ideaFrom(qh5, again(qh5), undefined), null)
  // menterinya di c7: yang disebut makan menteri, bukan fork-nya
  assert.deepEqual(motif('r3k2r/1pq2ppp/p1np1n2/2bNp3/2P1P3/P7/1P2BPPP/R1BQ1RK1 w kq - 0 14', 'd5c7'), { kind: 'take', piece: 'q' })
}

// pohon langkah alternatif: cabang, percabangan bertingkat, garis yang mengikuti partai dulu, dan penghapusan
{
  const moves = history('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'), alts = {}
  const path = (p, ...sans) => { const c = new Chess(p ? moves[p - 1].after : moves[0].before); return sans.map(s => c.move(s)) }
  const names = list => list.map(n => n.m.san + (n.next.length ? `(${names(n.next)})` : '')).join()
  assert.deepEqual(graft(alts, moves, 2, path(2, 'Nc3', 'Nf6')).fresh, true)
  assert.equal(graft(alts, moves, 2, path(2, 'Nc3')).fresh, false) // sudah ada
  graft(alts, moves, 2, path(2, 'Nc3', 'Nc6', 'f4')); graft(alts, moves, 2, path(2, 'd4'))
  assert.equal(names(alts[2]), 'Nc3(Nf6,Nc6(f4)),d4')
  assert.deepEqual(branchesAt(alts, 2, path(2, 'Nc3')).map(n => n.m.san), ['Nf6', 'Nc6'])
  // Nf3 Nc6 sama dengan partainya, jadi cabangnya baru mulai di langkah ke-4
  const to = graft(alts, moves, 2, path(2, 'Nf3', 'Nc6', 'Bc4'))
  assert.deepEqual([to.ply, to.line.map(m => m.san), names(alts[4])], [4, ['Bc4'], 'Bc4'])
  assert.deepEqual(graft(alts, moves, 0, path(0, 'e4', 'e5')), { ply: 2, line: [], fresh: false })
  cut(alts, 2, path(2, 'Nc3', 'Nc6')); assert.equal(names(alts[2]), 'Nc3(Nf6),d4')
  cut(alts, 4, path(4, 'Bc4')); assert.equal(4 in alts, false)
}

// posisi susunan sendiri: hak rokade dari letak bidak, FEN yang diketik, dan posisi mustahil yang dicegat sebelum sampai ke mesin
{
  const start = new Chess().fen(), rows = rowsOf(start)
  assert.equal(fenOf(rows, 'w'), start)
  assert.equal(fenOf(rows, 'b', 'Qk'), start.replace('w KQkq', 'b Kq'))
  rows[7][7] = ' '
  assert.equal(fenOf(rows, 'w').split(' ')[2], 'Qkq')
  assert.equal(readFen(start), start)
  assert.equal(readFen(' 4k3/8/8/8/8/8/8/4K2R '), '4k3/8/8/8/8/8/8/4K2R w K - 0 1')
  assert.equal(readFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 9'), '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')
  assert.equal(readFen('4k3/8/8/4P3/8/8/8/4K3 w - d6 0 9'), '4k3/8/8/4P3/8/8/8/4K3 w - - 0 1') // tidak ada pion d5
  for (const bad of ['', 'halo', '8/8/8', '9/8/8/8/8/8/8/8 w', '4k3/8/8/8/8/8/8/4K3 x', '4k3/8/8/8/8/8/8/4K2<']) assert.equal(readFen(bad), null)
  assert.equal(faultOf(start), null)
  assert.deepEqual(faultOf('8/8/8/8/8/8/8/4K3 w - - 0 1'), ['needKing', 'b'])
  assert.deepEqual(faultOf('4k3/8/8/8/8/8/8/K3K3 w - - 0 1'), ['needKing', 'w'])
  assert.deepEqual(faultOf('4k3/8/QQQQQQQQ/QQ6/8/8/8/4K3 b - - 0 1'), ['tooMany', 'w'])
  assert.deepEqual(faultOf('4k2P/8/8/8/8/8/8/4K3 w - - 0 1'), ['pawnRow'])
  assert.deepEqual(faultOf('4k3/8/8/8/4R3/8/8/4K3 w - - 0 1'), ['wrongTurn', 'b'])
  assert.equal(faultOf('4k3/8/8/8/4R3/8/8/4K3 b - - 0 1'), null)
}

// membaca gambar: papan 360 piksel ditemukan di antara garis dan bidang lain, juga saat sebagian titik temunya tertutup
{
  const W = 700, H = 500, draw = (board, seed = 7) => {
    const gray = new Float64Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const f = Math.floor((x - 130) / 45), r = Math.floor((y - 70) / 45)
      seed = (seed * 1103515245 + 12345) % 2147483648
      gray[y * W + x] = (board && f >= 0 && f < 8 && r >= 0 && r < 8 ? ((f + r) % 2 ? 130 : 225) : x > 560 ? 240 : 40) + (y % 60 === 0 && x > 560 ? -120 : 0) + seed / 2147483648 * 12
    }
    return gray
  }
  const gray = draw(true)
  for (let y = 200; y < 240; y++) for (let x = 140; x < 480; x++) gray[y * W + x] = 60 // pita gelap menutupi satu baris titik temu
  const box = findBoard(gray, W, H)
  assert.ok(Math.abs(box.x - 130) < 1.5 && Math.abs(box.y - 70) < 1.5 && Math.abs(box.size - 360) < 2, JSON.stringify(box))
  assert.equal(findBoard(draw(false), W, H), null)
  assert.ok(readSquares(draw(true), W, H, box).every(s => s.man === ' ' && s.sure > 0.9))
  // aturan catur membetulkan bacaan: dari dua "raja" yang lebih yakin dipakai, dan pion tidak ada di baris ujung
  const odds = (...pairs) => { const p = new Float32Array(13); for (const [man, v] of pairs) p[MEN.indexOf(man)] = v; return p }
  const squares = Array.from({ length: 64 }, () => odds([' ', 1]))
  squares[60] = odds(['K', 0.9], ['Q', 0.1]); squares[59] = odds(['K', 0.6], ['Q', 0.4]); squares[3] = odds(['p', 0.6], ['b', 0.3])
  const read = decide(squares)
  assert.deepEqual([60, 59, 3].map(i => read[i].man), ['K', 'Q', 'b'])
  assert.equal(blackBelow(Array.from({ length: 64 }, (_, i) => ({ man: i < 16 ? 'P' : i > 47 ? 'p' : ' ' }))), true)
}

// keluaran UCI: nilai, skakmat dua arah, dan batas sementara yang harus diabaikan
{
  const e = { lines: [] }, feed = s => Engine.prototype.read.call(e, s)
  feed('info depth 12 seldepth 18 multipv 1 score cp -34 nodes 900 nps 1 hashfull 0 tbhits 0 time 2 pv e2e4 e7e5')
  feed('info depth 12 seldepth 18 multipv 2 score mate -3 nodes 900 nps 1 hashfull 0 tbhits 0 time 2 pv d2d4')
  feed('info depth 13 seldepth 18 multipv 1 score cp 99 lowerbound nodes 900 nps 1 hashfull 0 tbhits 0 time 2 pv a2a3')
  assert.deepEqual(e.lines, [{ depth: 12, v: -34, pv: ['e2e4', 'e7e5'] }, { depth: 12, v: -(MATE - 3), pv: ['d2d4'] }])
}

console.log('semua pemeriksaan lulus')
