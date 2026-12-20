'use strict'
const $ = s => document.querySelector(s)
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }

// ---------- Ikon klasifikasi ----------
const STAR = '<polygon points="0,-7.6 2,-2.6 7.3,-2.3 3.2,1.1 4.6,6.3 0,3.4 -4.6,6.3 -3.2,1.1 -7.3,-2.3 -2,-2.6"'
const bang = x => `<path d="M${x - 2.1}-7.4h4.2l-.9 8.8h-2.4zM${x - 1.9} 5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0"/>`
const GLYPH = {
  brilliant: bang(-3.3) + bang(3.3), great: bang(0), inaccuracy: '?!', mistake: '?', blunder: '??',
  best: `${STAR}/>`, excellent: `${STAR} class="line"/>`,
  good: '<path class="line" d="M-5 .5l3.4 3.6L5.4-4"/>', miss: '<path class="line" d="M-4-4l8 8M4-4l-8 8"/>',
  book: '<path d="M-.7-3.6Q-4-5.6-7.2-4.6V4.4Q-4 3.6-.7 5.4zM.7-3.6Q4-5.6 7.2-4.6V4.4Q4 3.6.7 5.4z"/>',
}
const icon = label => `<svg class="ic ${label}" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="12"/>${GLYPH[label][0] === '<' ? GLYPH[label] : `<text y="5">${GLYPH[label]}</text>`}</svg>`
const withIcon = (label, node) => { node.insertAdjacentHTML('afterbegin', icon(label)); return node }

// ---------- Keadaan ----------
const START = new Chess().fen()
const NODES = 400000 // per posisi saat mengulas
const POOL = Math.max(1, Math.min(10, (navigator.hardwareConcurrency || 4) - 2))
const SAMPLE = `[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[Date "1858.11.02"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`

Engine.failed = () => { $('#progress p').textContent = 'Mesin Stockfish gagal dimuat. Coba muat ulang halaman, atau pakai versi terbaru Chrome, Edge, Firefox, atau Safari.' }
const pool = [], live = new Engine(3)
let game = { moves: [], heads: {}, start: START, evals: [], judged: null }
let ply = 0, line = [], flipped = false, tab = 'partai' // line: langkah percobaan dari posisi ply
let shown = [], thinking = 0, drill = null

const board = Board($('#board'), play)
const fenAt = p => p ? game.moves[p - 1].after : game.start
const here = () => line.length ? line.at(-1).after : fenAt(ply)
const turnOf = fen => fen.split(' ')[1]
const uciPosition = moves => `fen ${game.start} moves ${moves.map(m => m.lan).join(' ')}` // riwayat ikut, supaya pengulangan posisi terbaca
const whiteView = (v, fen) => turnOf(fen) === 'w' ? v : -v
const evalText = v => {
  if (isMate(v)) return mateIn(v) ? `${v < 0 ? '-' : ''}M${mateIn(v)}` : '#'
  const t = (v / 100).toFixed(2)
  return (v > 0 ? '+' : '') + t
}
const moveNo = m => `${m.before.split(' ')[5]}${m.color === 'w' ? '.' : '...'}`
const percent = x => x === null ? '–' : x.toLocaleString('id', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// ---------- Navigasi dan langkah di papan ----------
function go(p) { if (drill) open('langkah'); line = []; ply = Math.max(0, Math.min(game.moves.length, p)); render() }
const step = {
  first: () => go(0), last: () => go(game.moves.length),
  next: () => { if (!line.length) go(ply + 1) },
  back: () => { if (line.length) { line.pop(); render() } else go(ply - 1) },
}

function open(name) {
  tab = name
  for (const b of document.querySelectorAll('[data-tab]')) b.ariaCurrent = b.dataset.tab === name ? 'page' : null
  for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== name
  if (name !== 'latihan') drill = null
  if (name === 'langkah' || name === 'latihan') scrollTo(0, 0) // di HP tombolnya ada di bawah, papannya di atas
  render()
}

async function play(from, to) {
  const options = new Chess(here()).moves({ square: from, verbose: true }).filter(m => m.to === to)
  let m = options[0]
  if (options.length > 1) { // pion sampai di ujung: tanya bidaknya
    const want = await askPromotion(m.color)
    m = options.find(o => o.promotion === want)
    if (!m) return render()
  }
  if (drill) return answer(m)
  if (!line.length && game.moves[ply]?.lan === m.lan) return go(ply + 1)
  line.push(m)
  tab === 'langkah' ? render() : open('langkah')
}

function askPromotion(color) {
  const box = $('#promotion')
  box.replaceChildren(...['q', 'r', 'b', 'n'].map(p => el('button', { type: 'button', ariaLabel: PIECE[p], onclick: () => box.close(p) }, el('i', { className: color + p }))))
  box.returnValue = ''
  box.showModal()
  return new Promise(done => box.addEventListener('close', () => done(box.returnValue), { once: true }))
}

// ---------- Tampilan ----------
function render() {
  const fen = here(), last = line.at(-1) || game.moves[ply - 1], r = !line.length && tab !== 'latihan' && game.judged?.[ply - 1]
  const dests = {}
  for (const m of new Chess(fen).moves({ verbose: true })) (dests[m.from] ??= []).push(m.to)
  const label = r ? r.label : line.length ? drill?.label : ''
  board.show({
    fen, flipped, last, dests, label, badge: label && icon(label),
    arrow: drill?.arrow || (r && BAD.includes(r.label) ? uci(game.evals[ply - 1].lines[0].pv[0]) : null),
  })
  for (const [id, color] of [['#top', flipped ? 'w' : 'b'], ['#bottom', flipped ? 'b' : 'w']]) {
    const name = game.heads[color === 'w' ? 'White' : 'Black'], elo = game.heads[color === 'w' ? 'WhiteElo' : 'BlackElo']
    $(id).textContent = (name && name !== '?' ? name : SIDE[color]) + (+elo ? ` (${elo})` : '')
  }
  shown = line.length ? [] : game.evals[ply]?.lines || []
  renderLines()
  if (game.judged) {
    const range = $('#graph input')
    range.value = ply
    range.ariaValueText = ply ? `${moveNo(game.moves[ply - 1])} ${game.moves[ply - 1].san}` : 'Posisi awal'
  }
  $('[data-tab=ringkasan]').disabled = !game.moves.length
  $('[data-tab=latihan]').disabled = !game.judged
  if (tab === 'langkah') { renderCoach(r); markMove() }
  if (tab === 'latihan') renderDrill()
  think()
}

function renderCoach(r) {
  const box = $('#coach'), last = line.at(-1) || game.moves[ply - 1]
  if (r) {
    const m = game.moves[ply - 1]
    box.replaceChildren(
      withIcon(r.label, el('h2', {}, `${moveNo(m)} ${figurine(m.san)} `, el('small', {}, LABELS[r.label]))),
      el('p', {}, explain(game.moves, game.evals, game.judged, ply - 1)),
    )
    if (!r.isBest && r.label !== 'book') {
      const best = uci(game.evals[ply - 1].lines[0].pv[0])
      box.append(el('button', { type: 'button', onclick: () => { line = []; ply--; line.push(new Chess(here()).move(best)); render() } }, `Coba ${firstSan(m.before, game.evals[ply - 1].lines[0])}`))
    }
  } else if (line.length) {
    box.replaceChildren(el('h2', {}, 'Variasi percobaan'), el('p', {}, lineText(line[0].before, line.map(m => m.lan))),
      el('button', { type: 'button', onclick: () => go(ply) }, game.moves.length ? 'Kembali ke partai' : 'Kembali ke posisi awal'))
  } else if (last) box.replaceChildren(el('h2', {}, `${moveNo(last)} ${figurine(last.san)}`))
  else box.replaceChildren(el('h2', {}, 'Posisi awal'), el('p', {}, game.moves.length ? 'Tekan › atau tombol panah kanan untuk menelusuri partai.' : 'Gerakkan bidak untuk menganalisis posisi apa pun.'))
}

// "14. ♞f3 ♞c6 15. ♝b5"
function lineText(fen, pv) {
  const c = new Chess(fen)
  return pv.map((u, k) => {
    const n = c.moveNumber(), white = c.turn() === 'w', san = figurine(c.move(uci(u)).san)
    return white ? `${n}. ${san}` : k ? san : `${n}... ${san}`
  }).join(' ')
}

function renderLines() {
  const fen = here(), c = new Chess(fen), lines = shown.filter(Boolean)
  let v = lines[0]?.v
  if (c.isCheckmate()) v = -MATE; else if (c.isDraw()) v = 0
  if (v !== undefined) {
    const w = whiteView(v, fen), bar = $('#bar')
    // pada skakmat, sisi yang kalah adalah yang mendapat giliran
    bar.firstElementChild.style.height = `${isMate(w) ? (w > 0 ? 100 : 0) : winChance(w) * 100}%`
    bar.lastElementChild.textContent = isMate(w) ? evalText(w).replace('-', '') : (Math.abs(w) / 100).toFixed(Math.abs(w) < 995 ? 1 : 0)
    bar.className = `${flipped ? 'flipped ' : ''}${w >= 0 ? 'white' : 'black'}`
    bar.ariaLabel = `Evaluasi ${evalText(w)}`
  }
  if (tab !== 'langkah') return
  $('#lines').replaceChildren(...(c.isGameOver()
    ? [el('li', {}, c.isCheckmate() ? `Skakmat. ${SIDE[other(c.turn())]} menang.` : 'Partai berakhir remis.')]
    : lines.filter(l => l.pv.length).map(l => el('li', {}, el('button', { type: 'button', title: `Kedalaman ${l.depth}`, onclick: () => play(l.pv[0].slice(0, 2), l.pv[0].slice(2, 4)) },
      el('b', { className: whiteView(l.v, fen) >= 0 ? 'white' : 'black' }, evalText(whiteView(l.v, fen))), ' ', lineText(fen, l.pv.slice(0, 10)))))))
}

// Analisis langsung posisi yang sedang tampil, makin dalam selama ditunggu
async function think() {
  const id = ++thinking, fen = here()
  live.stop()
  await live.idle
  if (id !== thinking || tab !== 'langkah' || new Chess(fen).isGameOver()) return
  let timer = 0
  live.search(uciPosition([...game.moves.slice(0, ply), ...line]), 'depth 24', lines => {
    if (id !== thinking) return
    timer ||= setTimeout(() => { timer = 0; if (id === thinking) { shown = lines; renderLines() } }, 150)
  })
}

function renderMoves() {
  const rows = []
  game.moves.forEach((m, i) => {
    if (m.color === 'w' || !i) rows.push(el('div', {}, el('span', {}, `${m.before.split(' ')[5]}.`), ...(m.color === 'b' ? [el('span', {}, '…')] : [])))
    const b = el('button', { type: 'button', onclick: () => go(i + 1) }, figurine(m.san)), r = game.judged?.[i]
    if (r) { b.ariaLabel = `${moveNo(m)} ${m.san}, ${LABELS[r.label]}`; withIcon(r.label, b) }
    rows.at(-1).append(b)
  })
  $('#moves').replaceChildren(...rows)
}

function markMove() {
  const box = $('#moves'), now = box.querySelectorAll('button')[ply - 1]
  box.querySelector('[aria-current]')?.removeAttribute('aria-current')
  if (!now) return
  now.setAttribute('aria-current', 'step')
  box.scrollTop = now.offsetTop - box.clientHeight / 2
}

function renderSummary() {
  const { moves, judged, heads } = game, opening = judged.at(-1).opening
  $('#opening').textContent = opening && `Pembukaan: ${opening.slice(4)} (${opening.slice(0, 3)})`
  const w = summarize(moves, judged, 'w'), b = summarize(moves, judged, 'b')
  const row = (className, a, name, c) => el('tr', { className }, el('td', {}, a), el('th', { scope: 'row' }, ...name), el('td', {}, c))
  // klik jumlahnya untuk meloncat ke langkah berikutnya dengan klasifikasi itu
  const count = (label, color, n) => !n ? '0' : el('button', {
    type: 'button', ariaLabel: `${LABELS[label]} ${SIDE[color]}: ${n}, tampilkan`, onclick: () => {
      const hits = judged.flatMap((r, i) => r.label === label && moves[i].color === color ? [i + 1] : [])
      open('langkah')
      go(hits.find(p => p > ply) ?? hits[0])
    },
  }, String(n))
  $('#summary table').replaceChildren(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Putih'), el('td', {}, heads.Result && heads.Result !== '*' ? heads.Result.replaceAll('1/2', '½') : ''), el('th', { scope: 'col' }, 'Hitam'))),
    el('tbody', {},
      row('big', percent(w.accuracy), ['Akurasi'], percent(b.accuracy)),
      ...PHASES.map((name, p) => row('', percent(w.phases[p]), [name], percent(b.phases[p]))),
      ...Object.keys(LABELS).map(k => { const tr = row('count', count(k, 'w', w.counts[k]), [LABELS[k]], count(k, 'b', b.counts[k])); withIcon(k, tr.children[1]); return tr })),
  )
}

// Luas putih = peluang menang Putih. Penggesernya <input type=range>, jadi klik, seret, dan keyboard sudah jalan.
function renderGraph() {
  const { moves, evals, judged } = game, n = moves.length
  const y = evals.map((e, i) => 100 * (1 - winChance(whiteView(e.lines[0].v, fenAt(i)))))
  $('#graph path').setAttribute('d', `M0 100${y.map((v, i) => `L${i / n * 100} ${v}`).join('')}L100 100z`)
  $('#dots').innerHTML = judged.map((r, i) => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(r.label)
    ? `<i class="${r.label}" style="left:${(i + 1) / n * 100}%;top:${y[i + 1]}%"></i>` : '').join('')
  $('#graph input').max = n
  $('#graph').hidden = false
}

// ---------- Mengulas satu partai ----------
// Semua worker mengambil posisi dari antrean yang sama. Berhenti bila partai lain sudah dibuka.
async function sweep(me, positions, nodes, tick) {
  const queue = positions.values()
  await Promise.all(pool.map(async engine => {
    for (const i of queue) {
      const lines = await engine.search(uciPosition(me.moves.slice(0, i)), `nodes ${nodes}`)
      if (me !== game) return
      me.evals[i] = { lines }
      tick()
    }
  }))
}

async function startReview(pgn) {
  const c = new Chess()
  try { c.loadPgn(pgn) } catch { return notice('PGN itu tidak terbaca. Pastikan isinya satu partai catur standar.') }
  const moves = c.history({ verbose: true }), heads = c.getHeaders(), n = moves.length
  if (!n) return notice('Belum ada langkah di PGN itu.')
  const mine = heads.Black?.toLowerCase() === savedUser() ? 'b' : 'w', over = c.isGameOver()
  const me = game = { moves, heads, start: moves[0].before, evals: [], judged: null, mine }
  flipped = mine === 'b'; ply = 0; line = []
  $('#summary').hidden = true; $('#progress').hidden = false; $('#graph').hidden = true
  renderMoves(); open('ringkasan')
  while (pool.length < POOL) pool.push(new Engine(2, true))
  if (over) me.evals[n] = { lines: [{ v: c.isCheckmate() ? -MATE : 0, pv: [] }] }
  const todo = Array.from({ length: n + (over ? 0 : 1) }, (_, i) => i), [text, bar] = $('#progress').children
  let done = 0
  const tick = () => { text.textContent = `Menganalisis posisi ${Math.min(++done, todo.length)} dari ${todo.length}`; bar.max = todo.length; bar.value = done }
  await sweep(me, todo, NODES, tick)
  if (me !== game) return
  // langkah terbaik tidak mungkin menurunkan nilai; kalau turun, pencarian di posisi itu kurang dalam
  const chance = i => winChance(me.evals[i].lines[0].v)
  await sweep(me, todo.filter(i => moves[i]?.lan === me.evals[i].lines[0].pv[0] && chance(i) + chance(i + 1) - 1 >= 0.05), NODES * 5, tick)
  if (me !== game) return
  me.judged = judge(moves, me.evals)
  $('#progress').hidden = true; $('#summary').hidden = false
  renderSummary(); renderMoves(); renderGraph(); render()
}

// ---------- Latihan: ulangi posisi yang salah ----------
function startDrill(side = game.mine) {
  if (!game.judged) return
  const list = game.judged.flatMap((r, i) => BAD.includes(r.label) && game.moves[i].color === side ? [i] : [])
  drill = { side, list, k: -1 }
  flipped = side === 'b'
  tab = 'latihan'
  followingDrill()
}

function followingDrill() {
  const { side, list, k } = drill
  drill = { side, list, k: k + 1 }
  const i = list[k + 1]
  if (i !== undefined) { ply = i; line = [] }
  open('latihan')
}

function renderDrill() {
  if (!drill) return startDrill()
  const { side, list, k, text, solved } = drill, i = list[k], box = $('#drill')
  for (const b of document.querySelectorAll('[data-side]')) b.ariaPressed = String(b.dataset.side === side)
  $('#hint').hidden = $('#answer').hidden = i === undefined || !!solved
  $('#following').hidden = i === undefined
  if (i === undefined) {
    return box.replaceChildren(el('h2', {}, list.length ? 'Selesai' : 'Tidak ada yang perlu diulang'),
      el('p', {}, list.length ? `Semua ${list.length} posisi ${SIDE[side]} sudah dilewati.` : `${SIDE[side]} tidak membuat langkah yang tergolong salah di partai ini.`))
  }
  const m = game.moves[i], r = game.judged[i]
  box.replaceChildren(el('h2', {}, `Posisi ${k + 1} dari ${list.length}`),
    withIcon(r.label, el('p', {}, ` Di partai, ${SIDE[side]} memainkan ${moveNo(m)} ${figurine(m.san)}. Cari langkah yang lebih baik.`)),
    ...(text ? [el('p', { className: 'verdict' }, text)] : []))
}

async function answer(m) {
  const me = drill, i = me.list[me.k]
  if (me.solved || me.busy || i === undefined) return
  const [best] = game.evals[i].lines, san = figurine(m.san), name = firstSan(m.before, best)
  line = [m]
  let loss = 0
  if (m.lan !== best.pv[0]) {
    Object.assign(me, { busy: true, label: '', text: `Memeriksa ${san}…` })
    render()
    const after = new Chess(m.after), v = after.isCheckmate() ? -MATE : after.isDraw() ? 0
      : (await pool[0].search(uciPosition([...game.moves.slice(0, i), m]), `nodes ${NODES}`))[0].v
    if (drill !== me) return
    loss = winChance(best.v) - winChance(-v)
    me.busy = false
  }
  if (loss < 0.05) Object.assign(me, { solved: true, label: loss < 0.005 ? 'best' : loss < 0.02 ? 'excellent' : 'good', text: m.lan === best.pv[0] ? `Tepat! ${san} pilihan terbaik.` : `Benar, ${san} juga bagus. Pilihan mesin: ${name}.` })
  else {
    Object.assign(me, { label: loss < 0.1 ? 'inaccuracy' : loss < 0.2 ? 'mistake' : 'blunder', text: `${san} belum tepat. Coba lagi.` })
    setTimeout(() => { if (drill === me && line[0] === m) { line = []; me.label = ''; render() } }, 1100)
  }
  render()
}

// ---------- Mengambil partai ----------
let months = [], queue = [], finding = 0 // finding: nomor pencarian terakhir, supaya jawaban yang terlambat diabaikan
const notice = text => { $('#notice').textContent = text }
const savedUser = () => { try { return localStorage.getItem('user') } catch { return null } }

async function getJson(url) {
  let r
  try { r = await fetch(url) } catch { throw Error('chess.com tidak bisa dihubungi. Cek koneksi, atau tempel PGN di bawah.') }
  if (r.status === 404) throw Error('Username itu tidak ditemukan di chess.com.')
  if (!r.ok) throw Error(`chess.com sedang menolak permintaan (kode ${r.status}). Coba lagi sebentar.`)
  return r.json()
}

async function more() {
  const id = finding
  $('#older').disabled = true
  notice('Mengambil partai…')
  try {
    while (queue.length < 30 && months.length) {
      const { games } = await getJson(months.at(-1))
      if (id !== finding) return
      months.pop()
      queue.push(...games.filter(g => g.rules === 'chess' && g.pgn).reverse().map(g => g.pgn))
    }
    notice('')
  } catch (e) { if (id !== finding) return; notice(e.message) }
  $('#older').disabled = false
  $('#games').append(...queue.splice(0, 30).map(gameRow))
  $('#older').hidden = !queue.length && !months.length
  if (!$('#games').children.length && !$('#notice').textContent) notice('Belum ada partai di akun itu.')
}

function gameRow(pgn) {
  const h = Object.fromEntries([...pgn.matchAll(/^\[(\w+) "(.*)"\]/gm)].map(m => [m[1], m[2]]))
  const me = savedUser(), black = h.Black?.toLowerCase() === me, known = black || h.White?.toLowerCase() === me
  const full = side => `${h[side] || '?'}${+h[side + 'Elo'] ? ` (${h[side + 'Elo']})` : ''}`
  const result = h.Result === '1/2-1/2' ? 'Remis' : !/^[01]-[01]$/.test(h.Result) ? '' : known ? ((h.Result === '1-0') !== black ? 'Menang' : 'Kalah') : h.Result
  const [base, plus] = (h.TimeControl || '').split('+'), days = /^1\/(\d+)$/.exec(base)
  const pace = days ? `${days[1] / 86400} hari` : +base ? `${+(base / 60).toFixed(1)}${plus ? '+' + plus : ' menit'}` : ''
  const when = new Date(`${(h.UTCDate || h.Date || '').replaceAll('.', '-')}T${h.UTCTime || '00:00:00'}Z`)
  return el('li', {}, el('button', { type: 'button', onclick: () => startReview(pgn) },
    el('i', { className: black ? 'bp' : 'wp' }),
    el('span', {}, known ? `lawan ${full(black ? 'White' : 'Black')}` : `${full('White')} lawan ${full('Black')}`,
      el('small', {}, [pace, isNaN(when) ? '' : when.toLocaleDateString('id', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(', '))),
    el('b', { className: { Menang: 'won', Kalah: 'lost' }[result] || '' }, result)))
}

function openPgn(text) {
  const games = text.replace(/\r/g, '').trim().split(/\n\s*\n(?=\[Event )/)
  notice('')
  if (games.length === 1) return startReview(games[0])
  finding++; months = []; queue = games
  $('#games').replaceChildren()
  more()
}

// ---------- Kejadian ----------
$('#find').addEventListener('submit', async e => {
  e.preventDefault()
  const user = $('#user').value.trim().toLowerCase(), id = ++finding
  try { localStorage.setItem('user', user) } catch { /* mode privat: cukup tidak diingat */ }
  $('#games').replaceChildren(); $('#older').hidden = true
  months = []; queue = []
  notice('Mencari…')
  try {
    const { archives } = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`)
    if (id !== finding) return
    months = archives
    more()
  } catch (err) { if (id === finding) notice(err.message) }
})
$('#older').addEventListener('click', more)
$('#paste').addEventListener('submit', e => { e.preventDefault(); openPgn($('#pgn').value) })
$('#file').addEventListener('change', async e => { const [f] = e.target.files; if (f) openPgn(await f.text()); e.target.value = '' })
$('#sample').addEventListener('click', () => startReview(SAMPLE))
$('#begin').addEventListener('click', () => { open('langkah'); go(1) })
$('#train').addEventListener('click', () => startDrill())
$('#flip').addEventListener('click', () => { flipped = !flipped; render() })
$('#following').addEventListener('click', followingDrill)
$('#hint').addEventListener('click', () => { board.pick(game.evals[drill.list[drill.k]].lines[0].pv[0].slice(0, 2)) })
$('#answer').addEventListener('click', () => {
  const i = drill.list[drill.k], [best] = game.evals[i].lines
  line = []
  Object.assign(drill, { solved: true, arrow: uci(best.pv[0]), text: `Jawabannya ${firstSan(game.moves[i].before, best)}: ${lineText(game.moves[i].before, best.pv.slice(0, 6))}` })
  render()
})
for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => step[b.dataset.go]())
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => open(b.dataset.tab))
for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => startDrill(b.dataset.side))
$('#graph input').addEventListener('input', e => go(+e.target.value))
$('#graph').addEventListener('pointermove', e => {
  const box = $('#graph').getBoundingClientRect(), n = game.moves.length, p = Math.max(0, Math.min(n, Math.round((e.clientX - box.left) / box.width * n))), tip = $('#tip')
  const m = game.moves[p - 1]
  tip.textContent = `${m ? `${moveNo(m)} ${figurine(m.san)}, ${LABELS[game.judged[p - 1].label]}, ` : ''}${evalText(whiteView(game.evals[p].lines[0].v, fenAt(p)))}`
  tip.style.left = `clamp(90px, ${p / n * 100}%, 100% - 90px)`
  tip.hidden = false
})
$('#graph').addEventListener('pointerleave', () => { $('#tip').hidden = true })
addEventListener('keydown', e => {
  const act = { ArrowLeft: 'back', ArrowRight: 'next', Home: 'first', End: 'last' }[e.key]
  if (!act || drill || e.target.matches('input, textarea') || $('#promotion').open) return
  e.preventDefault()
  step[act]()
})

$('#user').value = savedUser() || ''
open('partai')
