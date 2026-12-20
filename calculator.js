'use strict'
// Mode kedua: kalkulator langkah berikutnya. Memakai papan, mesin, dan render() yang sama dengan mode ulasan (app.js).
// Bedanya, papan bebas disusun: game.start adalah susunannya, line adalah langkah yang sudah dimainkan dari situ.
let brush = '' // bidak di kuas ('wq'), 'x' untuk menghapus, atau kosong
let past = [], future = [] // keadaan papan untuk Undo dan Redo
let depth = +saved('depth') || 24, seconds = +saved('time') || 0 // batas pencarian pilihan pengguna; 0 detik = tanpa batas
const searchLimit = () => `depth ${depth}${seconds ? ` movetime ${seconds * 1000}` : ''}`
// keadaan mode yang sedang tidak tampil
let parked = { game: blank(), ply: 0, line: [], flipped: false, tab: 'hitung' }

// ---------- Menyusun papan ----------
const snapshot = () => ({ game, line })
const remember = () => { past.push(snapshot()); future = [] } // dipanggil sebelum tiap perubahan

// origin: tempat asal posisi ini di ulasan, supaya langkahnya bisa dibawa pulang; putus begitu papan disusun ulang
function place(fen, origin = null) {
  remember()
  game = { ...blank(fen), origin }; line = []
  render()
}

// Ubah papan lewat change(baris); hak rokade yang sudah hilang tidak kembali sendiri
function edit(change, turn = turnOf(here()), flip = '') {
  const fen = here(), rows = rowsOf(fen), now = fen.split(' ')[2]
  const lost = [...fenOf(rows, 'w').split(' ')[2]].filter(k => k !== flip && !now.includes(k)).join('')
  change(rows)
  place(fenOf(rows, turn, lost + (now.includes(flip) ? flip : '')))
}

const spot = sq => [8 - sq[1], 'abcdefgh'.indexOf(sq[0])]
const letter = man => man === 'x' ? ' ' : man[0] === 'w' ? man[1].toUpperCase() : man[1]

function put(sq, man) {
  edit(rows => {
    const [r, f] = spot(sq), m = letter(man), same = rows[r][f] === m
    if (/k/i.test(m)) for (const row of rows) row.forEach((x, i) => { if (x === m) row[i] = ' ' }) // raja hanya satu: pindahkan
    rows[r][f] = same ? ' ' : m
  })
}
const paint = sq => put(sq, brush)

// Geseran di papan: langkah sah dimainkan (giliran berganti), selain itu bidaknya dipindah atau dibuang begitu saja
function drop(from, to) {
  if (to && !faultOf(here()) && new Chess(here()).moves({ square: from, verbose: true }).some(m => m.to === to)) return play(from, to)
  edit(rows => {
    const [r, f] = spot(from), m = rows[r][f]
    rows[r][f] = ' '
    if (to) { const [r2, f2] = spot(to); rows[r2][f2] = m }
  })
}

// Ambil satu keadaan dari tumpukan from; keadaan sekarang disimpan di tumpukan sebaliknya
function travel(from, to) {
  if (!from.length) return
  to.push(snapshot());
  ({ game, line } = from.pop())
  render()
}
const undo = () => travel(past, future), redo = () => travel(future, past)

function playBest() {
  const best = shown[0]?.pv[0]
  if (best) play(best.slice(0, 2), best.slice(2, 4), best[4])
}

// ---------- Deretan bidak di atas dan bawah papan ----------
function makeTray(color) {
  const tray = el('div', { className: 'tray' })
  for (const man of [...'kqrbnp'].map(p => color + p).concat('x')) {
    const b = el('button', { type: 'button' }, man === 'x' ? '✕' : el('i', { className: man }))
    let dragged = false
    b.dataset.man = man
    b.addEventListener('click', e => { if (dragged && e.detail) return; brush = brush === man ? '' : man; render() })
    // seret langsung ke papan menaruh satu bidak tanpa mengubah kuas
    b.addEventListener('pointerdown', e => {
      dragged = false
      if (man === 'x' || e.button) return
      const face = b.firstChild, stop = new AbortController(), on = (type, f) => b.addEventListener(type, f, { signal: stop.signal })
      const end = () => { stop.abort(); face.classList.remove('drag'); face.style.translate = '' }
      b.setPointerCapture(e.pointerId)
      on('pointercancel', end)
      on('pointermove', ev => {
        const x = ev.clientX - e.clientX, y = ev.clientY - e.clientY
        dragged ||= Math.hypot(x, y) > 6
        if (dragged) { face.classList.add('drag'); face.style.translate = `${x}px ${y}px` }
      })
      on('pointerup', ev => { end(); const sq = dragged && board.at(ev); if (sq) put(sq, man) })
    })
    tray.append(b)
  }
  return tray
}
const trays = { w: makeTray('w'), b: makeTray('b') }

// ---------- Tampilan ----------
function renderSetup() {
  const fen = here(), [, turn, rights] = fen.split(' ')
  for (const [id, color] of [['#top', flipped ? 'w' : 'b'], ['#bottom', flipped ? 'b' : 'w']]) if ($(id).firstChild !== trays[color]) $(id).replaceChildren(trays[color])
  for (const b of document.querySelectorAll('.tray button')) {
    const man = b.dataset.man
    b.ariaLabel = man === 'x' ? say('erase') : L.man(L.piece[man[1]], L.side[man[0]])
    b.ariaPressed = String(brush === man)
  }
  for (const b of document.querySelectorAll('[data-turn]')) b.ariaPressed = String(b.dataset.turn === turn)
  const possible = fenOf(rowsOf(fen), 'w').split(' ')[2]
  for (const b of document.querySelectorAll('[data-right]')) {
    const k = b.dataset.right
    b.textContent = say('castle', L.side[k < 'a' ? 'w' : 'b'], /k/i.test(k))
    b.disabled = !possible.includes(k)
    b.ariaPressed = String(rights.includes(k))
  }
  for (const b of document.querySelectorAll('[data-depth]')) b.ariaPressed = String(+b.dataset.depth === depth)
  for (const b of document.querySelectorAll('[data-time]')) b.ariaPressed = String(+b.dataset.time === seconds)
  $('#undo').disabled = !past.length
  $('#redo').disabled = !future.length
  $('#fen').value = fen
  $('#fen-note').textContent = ''
}

function renderBest(best, ending) {
  const fault = faultOf(here()), box = $('#best'), button = $('#playBest')
  if (fault) {
    shown = []
    board.arrows([])
    $('#hitung .lines').replaceChildren(); $('#hitung .idea').replaceChildren()
    $('#bar div').style.height = '50%'; $('#bar span').textContent = ''
  }
  const san = best && firstSan(here(), best)
  const [title, detail] = fault ? [say('notReady'), say(fault[0], L.side[fault[1]])] : ending ? [ending, '']
    : best ? [san, say('found', evalText(whiteView(best.v, here())), best.depth, searching)] : [say('calculating'), '']
  button.disabled = !best
  button.textContent = best ? say('playMove', san) : say('bestMove')
  box.className = best ? 'found' : ''
  box.replaceChildren(el('p', {}, best ? say('bestMove') : ''), el('h2', {}, title), el('p', {}, detail))
}

// ---------- Pindah mode ----------
// Modenya mengikuti alamat (#next), jadi bisa disimpan sebagai bookmark dan tombol Kembali di browser tetap jalan
function route() {
  const next = location.hash === '#next'
  document.body.dataset.mode = next ? 'next' : 'review'
  for (const a of document.querySelectorAll('.modes a')) a.ariaCurrent = (a.hash === '#next') === next ? 'page' : null
  if (next === calculating()) return
  const leaving = { game, ply, line: drill ? [] : line, flipped, tab }; // latihan diulang dari awal saat kembali
  ({ game, ply, line, flipped, tab } = parked)
  parked = leaving
  open(tab)
  if (next) return
  renderMoves()
  if (game.judged) showReview()
}
addEventListener('hashchange', route)

// Ulasan -> kalkulator: posisi yang sedang tampil
function toNext() {
  const fen = here(), origin = { game, ply, line }, side = flipped
  location.hash = '#next'; route()
  flipped = side
  place(fen, origin)
}

// Kalkulator -> ulasan. Bila posisinya berasal dari partai di ulasan, langkahnya jadi cabang di partai itu;
// bila tidak, langkahnya diulas sebagai partai baru, atau posisinya dibuka untuk dianalisis
function toReview() {
  const { start, origin } = game, made = line, side = flipped
  location.hash = '#review'; route()
  if (origin?.game === game) return explore(origin.ply, [...origin.line, ...made])
  if (made.length) {
    const c = new Chess(start)
    for (const m of made) c.move(m.san)
    startReview(c.pgn())
  } else if (mayReplace()) {
    reviewing = null
    game = blank(start); ply = 0; line = []
    renderMoves(); open('langkah')
  }
  flipped = side
  render()
}

// ---------- Kejadian ----------
for (const b of document.querySelectorAll('[data-turn]')) b.addEventListener('click', () => edit(() => {}, b.dataset.turn))
for (const b of document.querySelectorAll('[data-right]')) b.addEventListener('click', () => edit(() => {}, undefined, b.dataset.right))
for (const b of document.querySelectorAll('[data-depth]')) b.addEventListener('click', () => { save('depth', depth = +b.dataset.depth); render() })
for (const b of document.querySelectorAll('[data-time]')) b.addEventListener('click', () => { save('time', seconds = +b.dataset.time); render() })
$('#playBest').addEventListener('click', playBest)
$('#toNext').addEventListener('click', toNext)
$('#toReview').addEventListener('click', toReview)
$('#undo').addEventListener('click', undo)
$('#redo').addEventListener('click', redo)
$('#startBoard').addEventListener('click', () => place(START))
$('#emptyBoard').addEventListener('click', () => place('8/8/8/8/8/8/8/8 w - - 0 1'))
$('#kingsOnly').addEventListener('click', () => place('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))
$('#position').addEventListener('submit', e => {
  e.preventDefault()
  const fen = readFen($('#fen').value)
  fen ? place(fen) : $('#fen-note').textContent = say('badFen')
})
$('#copy').addEventListener('click', async () => {
  $('#fen').select() // kalau papan klip ditolak, teksnya sudah terpilih dan tinggal disalin manual
  try { await navigator.clipboard.writeText(here()); $('#fen-note').textContent = say('copied') } catch { $('#fen-note').textContent = say('copyByHand') }
})
addEventListener('keydown', e => {
  if (e.key === 'Escape' && brush) { brush = ''; render() }
  // Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z (Cmd di Mac); di kolom FEN pintasan itu tetap milik kolomnya
  const key = e.key.toLowerCase(), act = key === 'y' || (key === 'z' && e.shiftKey) ? redo : key === 'z' ? undo : null
  if (!act || !(e.ctrlKey || e.metaKey) || e.altKey || !calculating() || e.target.matches('input') || $('#promotion').open) return
  e.preventDefault()
  act()
})

$('#user').value = saved('user') || ''
open('partai')
setLanguage(saved('lang') === 'id' ? 'id' : 'en')
route()
