'use strict'
const $ = s => document.querySelector(s)
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
const saved = key => { try { return localStorage.getItem(key) } catch { return null } }
const save = (key, value) => { try { localStorage.setItem(key, value) } catch { /* mode privat: cukup tidak diingat */ } }

// Teks dari lang.js dalam bahasa yang sedang dipakai: say('flip'), say('side.w'), say('progress', 3, 80)
const say = (key, ...args) => { const s = key.split('.').reduce((o, k) => o?.[k], L); return typeof s === 'function' ? s(...args) : s ?? key }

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
const mark = kind => el('span', { className: `mark ${kind}`, ariaHidden: 'true' }, '➜') // sewarna dengan panahnya di papan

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

Engine.failed = () => { $('#progress p').textContent = say('engineFailed') }
const pool = [], live = new Engine(3)
const blank = (start = START) => ({ moves: [], heads: {}, start, evals: [], judged: null, alts: {} }) // alts: langkah alternatif, lihat review.js
let game = blank()
let ply = 0, line = [], flipped = false, tab = 'partai' // line: langkah alternatif dari posisi partai ke-ply
let shown = [], thinking = 0, searching = false, drill = null
let reviewing = null // partai yang sedang diulas; tetap jalan walau pengguna pindah ke mode kalkulator (calculator.js)
const calculating = () => tab === 'hitung'
const hints = () => calculating() || $('#showBest').checked // tampilkan langkah terbaik: panah dan garis mesin
let count = +saved('count') || 3, wantIdea = saved('idea') !== 'off' // pilihan pengguna, berlaku di kedua mode

const board = Board($('#board'), (from, to) => calculating() ? drop(from, to) : play(from, to))
const fenAt = p => p ? game.moves[p - 1].after : game.start
const here = () => line.length ? line.at(-1).after : fenAt(ply)
const turnOf = fen => fen.split(' ')[1]
const uciPosition = (start, moves) => `fen ${start} moves ${moves.map(m => m.lan).join(' ')}` // riwayat ikut, supaya pengulangan posisi terbaca
const whiteView = (v, fen) => turnOf(fen) === 'w' ? v : -v
const evalText = v => {
  if (isMate(v)) return mateIn(v) ? `${v < 0 ? '-' : ''}M${mateIn(v)}` : '#'
  const t = (v / 100).toFixed(2)
  return (v > 0 ? '+' : '') + t
}
const moveNo = m => `${m.before.split(' ')[5]}${m.color === 'w' ? '.' : '...'}`
const percent = x => x === null ? '–' : x.toLocaleString(L.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// ---------- Navigasi dan langkah di papan ----------
function visit(p, path = []) { if (drill) open('langkah'); line = [...path]; ply = Math.max(0, Math.min(game.moves.length, p)); render() }
const go = p => visit(p)

// Pindah ke ujung garis ini, dan simpan sebagai cabang bila belum ada
function explore(p, path) {
  const to = graft(game.alts, game.moves, p, path)
  ply = to.ply; line = to.line
  if (to.fresh) renderMoves()
  tab === 'langkah' ? render() : open('langkah')
}

const step = {
  first: () => { if (!calculating()) go(0) },
  last: () => { if (!calculating()) go(game.moves.length) },
  next: () => {
    if (calculating()) return playBest()
    if (!line.length && ply < game.moves.length) return go(ply + 1)
    const [then] = branchesAt(game.alts, ply, line)
    if (then) visit(ply, [...line, then.m])
  },
  back: () => { if (calculating()) undo(); else if (line.length) visit(ply, line.slice(0, -1)); else go(ply - 1) },
}

function open(name) {
  tab = name
  for (const b of document.querySelectorAll('[data-tab]')) b.ariaCurrent = b.dataset.tab === name ? 'page' : null
  for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== name
  if (name !== 'latihan' && drill) { drill = null; line = [] } // percobaan di latihan bukan cabang
  if (name === 'langkah' || name === 'latihan') scrollTo(0, 0) // di HP tombolnya ada di bawah, papannya di atas
  render()
}

async function play(from, to, want) { // want: bidak promosi yang sudah dipilih mesin
  const options = new Chess(here()).moves({ square: from, verbose: true }).filter(m => m.to === to)
  let m = options[0]
  if (options.length > 1) { // pion sampai di ujung: tanya bidaknya
    want ??= await askPromotion(m.color)
    m = options.find(o => o.promotion === want)
    if (!m) return render()
  }
  if (calculating()) { remember(); line = [...line, m]; return render() }
  if (drill) return answer(m)
  explore(ply, [...line, m])
}

function askPromotion(color) {
  const box = $('#promotion')
  box.replaceChildren(...['q', 'r', 'b', 'n'].map(p => el('button', { type: 'button', ariaLabel: L.piece[p], onclick: () => box.close(p) }, el('i', { className: color + p }))))
  box.returnValue = ''
  box.showModal()
  return new Promise(done => box.addEventListener('close', () => done(box.returnValue), { once: true }))
}

// ---------- Tampilan ----------
function render() {
  const fen = here(), last = line.at(-1) || game.moves[ply - 1], r = !line.length && tab !== 'latihan' && game.judged?.[ply - 1]
  const dests = {}
  if (!calculating() || !faultOf(fen)) for (const m of new Chess(fen).moves({ verbose: true })) (dests[m.from] ??= []).push(m.to)
  const label = r ? r.label : line.length ? drill?.label : ''
  board.show({
    fen, flipped, last, dests, label, badge: label && icon(label), free: calculating(), paint: calculating() && brush && paint,
  })
  if (calculating()) renderSetup()
  else for (const [id, color] of [['#top', flipped ? 'w' : 'b'], ['#bottom', flipped ? 'b' : 'w']]) {
    const name = game.heads[color === 'w' ? 'White' : 'Black'], elo = game.heads[color === 'w' ? 'WhiteElo' : 'BlackElo']
    $(id).textContent = (name && name !== '?' ? name : L.side[color]) + (+elo ? ` (${elo})` : '')
  }
  shown = line.length ? [] : game.evals[ply]?.lines || []
  renderLines()
  $('#graph').hidden = !game.judged
  if (game.judged) {
    const range = $('#graph input')
    range.value = ply
    range.ariaValueText = ply ? `${moveNo(game.moves[ply - 1])} ${game.moves[ply - 1].san}` : say('first')
  }
  $('[data-tab=ringkasan]').disabled = !game.moves.length
  $('[data-tab=latihan]').disabled = !game.judged
  $('#langkah .lines').hidden = !$('#showBest').checked
  document.body.style.setProperty('--count', count)
  for (const b of document.querySelectorAll('[data-count]')) { b.ariaPressed = String(+b.dataset.count === count); b.disabled = !hints() }
  for (const c of document.querySelectorAll('[data-idea]')) c.checked = wantIdea
  if (tab === 'langkah') { renderCoach(r); markMove() }
  if (tab === 'latihan') renderDrill()
  think()
}

function renderCoach(r) {
  const box = $('#coach'), last = line.at(-1) || game.moves[ply - 1]
  if (r) {
    const m = game.moves[ply - 1]
    box.replaceChildren(
      withIcon(r.label, el('h2', {}, `${moveNo(m)} ${figurine(m.san)} `, el('small', {}, L.labels[r.label]))),
      el('p', {}, explain(game.moves, game.evals, game.judged, ply - 1)),
    )
    if (!r.isBest && r.label !== 'book') {
      const best = uci(game.evals[ply - 1].lines[0].pv[0])
      box.append(el('button', { type: 'button', onclick: () => explore(ply - 1, [new Chess(m.before).move(best)]) }, ...(BAD.includes(r.label) && hints() ? [mark('missed')] : []), say('tryMove', firstSan(m.before, game.evals[ply - 1].lines[0]))))
    }
  } else if (line.length) {
    box.replaceChildren(el('h2', {}, say('variation')), el('p', {}, lineText(line[0].before, line.map(m => m.lan))), el('div', { className: 'row' },
      el('button', { type: 'button', onclick: () => go(ply) }, say(game.moves.length ? 'toGame' : 'toStart')),
      el('button', { type: 'button', onclick: () => { cut(game.alts, ply, line); line.pop(); renderMoves(); render() } }, say('deleteLine'))))
  } else if (last) box.replaceChildren(el('h2', {}, `${moveNo(last)} ${figurine(last.san)}`))
  else box.replaceChildren(el('h2', {}, say('first')), el('p', {}, say(game.moves.length ? 'howToStep' : 'howToExplore')))
}

// "14. ♞f3 ♞c6 15. ♝b5"
function lineText(fen, pv) {
  const c = new Chess(fen)
  return pv.map((u, k) => {
    const n = c.moveNumber(), white = c.turn() === 'w', san = figurine(c.move(uci(u)).san)
    return white ? `${n}. ${san}` : k ? san : `${n}... ${san}`
  }).join(' ')
}

// Panah hijau samar: langkah terbaik untuk pihak yang jalan, lebih samar untuk pilihan lain yang hampir sama kuat.
// Panah abu-abu: pilihan yang jelas lebih lemah, tampil hanya karena pengguna meminta 2 atau 3 langkah.
// Panah biru: yang seharusnya dimainkan, bila langkah barusan salah. Di latihan hanya jawabannya yang boleh tampil
// Panah ungu putus-putus: maksud langkah, yaitu langkah berikutnya yang diincar
function drawArrows(lines, idea) {
  if (drill) return board.arrows(drill.arrow ? [{ ...drill.arrow, kind: 'answer' }] : [])
  const r = hints() && !line.length && game.judged?.[ply - 1]
  board.arrows([
    ...(r && BAD.includes(r.label) ? [{ ...uci(game.evals[ply - 1].lines[0].pv[0]), kind: 'missed' }] : []),
    ...(hints() ? lines.map(l => ({ ...uci(l.pv[0]), kind: l.kind })) : []),
    ...(idea?.to ? [{ from: idea.from, to: idea.to, kind: 'plan' }] : []),
  ])
}

// ---------- Maksud langkah ----------
const ideas = new Map() // langkah -> maksudnya; undefined selama masih dicari, null bila tidak ada yang bisa dipastikan
let scout = null // mesin terpisah, supaya analisis utama tidak terganggu

// Mesin diminta mencari langkah berikutnya untuk pihak yang sama, seandainya lawan diam saja
async function seekIdea(m) {
  const c = new Chess(m.after), f = m.after.split(' ')
  if (c.isGameOver()) return null
  scout ??= new Engine(1, true)
  if (!c.isCheck()) {
    const base = [f[0], m.color, f[2], '-', 0, 1].join(' ')
    return ideaFrom(m, base, (await scout.search(`fen ${base}`, 'depth 12'))[0])
  }
  // lawan sedang diskak dan tidak bisa diam: lihat langkah kita sesudah jawaban terbaiknya
  const [line] = await scout.search(`fen ${m.after}`, 'depth 12')
  if (!(line?.pv.length > 1)) return null
  c.move(uci(line.pv[0]))
  return ideaFrom(m, c.fen(), { v: -line.v, pv: line.pv.slice(1) })
}

// Di ulasan: maksud langkah yang baru dimainkan. Di kalkulator: maksud langkah terbaik yang disarankan
function renderIdea(best) {
  const box = $(`#${tab} .idea`)
  if (!box) return null
  if (!wantIdea) { box.replaceChildren(); return null }
  const m = !calculating() ? line.at(-1) || game.moves[ply - 1] : best && new Chess(here()).move(uci(best.pv[0]))
  const key = m && m.before + m.lan
  if (m && !ideas.has(key)) {
    ideas.set(key, undefined)
    seekIdea(m).then(idea => { ideas.set(key, idea); renderLines() })
  }
  const idea = m && ideas.get(key), targets = idea?.targets?.map(t => L.piece[t])
  box.replaceChildren(...(idea ? [...(idea.to ? [mark('plan')] : []),
    L.idea[idea.kind]({ ...idea, piece: L.piece[idea.piece], both: targets && L.coach.both(targets[0], targets[1]) })] : []))
  return idea
}

function renderLines() {
  if (calculating() && faultOf(here())) return renderBest()
  const fen = here(), c = new Chess(fen), over = c.isGameOver()
  const lines = over ? [] : shown.filter(l => l?.pv.length).slice(0, count).map((l, i, all) => ({ ...l, kind: !i ? 'best' : winChance(all[0].v) - winChance(l.v) < 0.05 ? 'also' : 'weak' }))
  let v = lines[0]?.v
  if (c.isCheckmate()) v = -MATE; else if (c.isDraw()) v = 0
  if (v !== undefined) {
    const w = whiteView(v, fen), bar = $('#bar')
    // pada skakmat, sisi yang kalah adalah yang mendapat giliran
    bar.firstElementChild.style.height = `${isMate(w) ? (w > 0 ? 100 : 0) : winChance(w) * 100}%`
    bar.lastElementChild.textContent = isMate(w) ? evalText(w).replace('-', '') : (Math.abs(w) / 100).toFixed(Math.abs(w) < 995 ? 1 : 0)
    bar.className = `${flipped ? 'flipped ' : ''}${w >= 0 ? 'white' : 'black'}`
    bar.ariaLabel = say('evaluation', evalText(w))
  }
  drawArrows(lines, renderIdea(lines[0]))
  const ending = !over ? '' : c.isCheckmate() ? say('checkmate', L.side[other(c.turn())]) : say('draw')
  if (calculating()) renderBest(lines[0], ending)
  $(`#${tab} .lines`)?.replaceChildren(...(over
    ? [el('li', {}, ending)]
    : lines.map(l => el('li', {}, el('button', { type: 'button', title: say('depth', l.depth), onclick: () => play(l.pv[0].slice(0, 2), l.pv[0].slice(2, 4), l.pv[0][4]) },
      mark(l.kind), el('b', { className: whiteView(l.v, fen) >= 0 ? 'white' : 'black' }, evalText(whiteView(l.v, fen))), ' ', lineText(fen, l.pv.slice(0, 10)))))))
}

// Analisis langsung posisi yang sedang tampil, makin dalam selama ditunggu
async function think() {
  const id = ++thinking, fen = here()
  live.stop()
  await live.idle
  if (id !== thinking || !['langkah', 'hitung'].includes(tab) || (calculating() && faultOf(fen)) || new Chess(fen).isGameOver()) return
  let timer = 0
  searching = true
  live.multipv = count
  const found = await live.search(uciPosition(game.start, [...game.moves.slice(0, ply), ...line]), calculating() ? searchLimit() : 'depth 24', lines => {
    if (id !== thinking || lines[0].depth < 10) return // pencarian awal masih berganti-ganti, panahnya akan berkedip
    timer ||= setTimeout(() => { timer = 0; if (id === thinking) { shown = lines; renderLines() } }, 150)
  })
  if (id === thinking) { searching = false; shown = found; renderLines() }
}

const spots = new Map() // tempat di pohon -> tombolnya di daftar, untuk menandai posisi yang tampil
const spotKey = (p, path) => `${p} ${path.map(m => m.lan).join(' ')}`
function moveButton(p, path, m) {
  const b = el('button', { type: 'button', ariaLabel: `${moveNo(m)} ${m.san}`, onclick: () => visit(p, path) }, figurine(m.san))
  spots.set(spotKey(p, path), b)
  return b
}

// Langkah partai dua kolom; cabang yang menggantikan sebuah langkah menjorok tepat di bawahnya, seperti di chess.com
function renderMoves() {
  const { moves, judged, alts } = game, rows = []
  let row = null
  spots.clear()
  for (let i = 0; i <= moves.length; i++) {
    const m = moves[i], r = judged?.[i]
    if (m) {
      if (m.color === 'w' || !row) rows.push(row = el('div', { className: 'pair' }, el('span', {}, `${m.before.split(' ')[5]}.`), ...(m.color === 'b' ? [el('span', {}, '…')] : [])))
      const b = moveButton(i + 1, [], m)
      if (r) { b.ariaLabel += `, ${L.labels[r.label]}`; withIcon(r.label, b) }
      row.append(b)
    }
    if (!alts[i]) continue
    if (m?.color === 'w') row.append(el('span', {}, '…')) // langkah Hitam pindah ke baris baru di bawah cabangnya
    rows.push(...alts[i].map(n => branch(i, [], n)))
    row = null
  }
  $('#moves').replaceChildren(...rows)
}

// Langkah berurutan ditulis sebaris; begitu ada beberapa pilihan, masing-masing jadi cabang sendiri di bawahnya
function branch(p, path, node) {
  const text = el('p', {}), box = el('div', { className: 'branch' }, text)
  for (;;) {
    const m = node.m
    path = [...path, m]
    if (m.color === 'w' || !text.firstChild) text.append(el('span', {}, moveNo(m)))
    text.append(moveButton(p, path, m))
    if (node.next.length !== 1) break
    node = node.next[0]
  }
  box.append(...node.next.map(n => branch(p, path, n)))
  return box
}

function markMove() {
  const box = $('#moves'), now = spots.get(spotKey(ply, line))
  box.querySelector('[aria-current]')?.removeAttribute('aria-current')
  if (!now) return
  now.setAttribute('aria-current', 'step')
  box.scrollTop += now.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2
}

function renderSummary() {
  const { moves, judged, heads } = game, opening = judged.at(-1).opening
  $('#opening').textContent = opening && say('opening', opening.slice(4), opening.slice(0, 3))
  const w = summarize(moves, judged, 'w'), b = summarize(moves, judged, 'b')
  const row = (className, a, name, c) => el('tr', { className }, el('td', {}, a), el('th', { scope: 'row' }, ...name), el('td', {}, c))
  // klik jumlahnya untuk meloncat ke langkah berikutnya dengan klasifikasi itu
  const count = (label, color, n) => !n ? '0' : el('button', {
    type: 'button', ariaLabel: say('showMoves', L.labels[label], L.side[color], n), onclick: () => {
      const hits = judged.flatMap((r, i) => r.label === label && moves[i].color === color ? [i + 1] : [])
      open('langkah')
      go(hits.find(p => p > ply) ?? hits[0])
    },
  }, String(n))
  $('#summary table').replaceChildren(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, L.side.w), el('td', {}, heads.Result && heads.Result !== '*' ? heads.Result.replaceAll('1/2', '½') : ''), el('th', { scope: 'col' }, L.side.b))),
    el('tbody', {},
      row('big', percent(w.accuracy), [say('accuracy')], percent(b.accuracy)),
      ...L.phases.map((name, p) => row('', percent(w.phases[p]), [name], percent(b.phases[p]))),
      ...LABELS.map(k => { const tr = row('count', count(k, 'w', w.counts[k]), [L.labels[k]], count(k, 'b', b.counts[k])); withIcon(k, tr.children[1]); return tr })),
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
}

// ---------- Mengulas satu partai ----------
// Semua worker mengambil posisi dari antrean yang sama. Berhenti bila partai lain sudah mulai diulas.
async function sweep(me, positions, nodes, tick) {
  const queue = positions.values()
  await Promise.all(pool.map(async engine => {
    for (const i of queue) {
      const lines = await engine.search(uciPosition(me.start, me.moves.slice(0, i)), `nodes ${nodes}`)
      if (me !== reviewing) return
      me.evals[i] = { lines }
      tick()
    }
  }))
}

// Partai baru membuang langkah alternatif yang sudah dibuat di partai sekarang, jadi tanya dulu
const mayReplace = () => !Object.keys(game.alts).length || confirm(say('dropLines'))

async function startReview(pgn) {
  const c = new Chess()
  try { c.loadPgn(pgn) } catch { return notice('badPgn') }
  const moves = c.history({ verbose: true }), heads = c.getHeaders(), n = moves.length
  if (!n) return notice('emptyPgn')
  if (faultOf(moves[0].before)) return notice('badPgn')
  if (!mayReplace()) return
  const mine = heads.Black?.toLowerCase() === saved('user') ? 'b' : 'w', over = c.isGameOver()
  const me = game = reviewing = { ...blank(moves[0].before), moves, heads, mine }
  flipped = mine === 'b'; ply = 0; line = []
  $('#summary').hidden = true; $('#progress').hidden = false
  renderMoves(); open('ringkasan')
  while (pool.length < POOL) pool.push(new Engine(2, true))
  if (over) me.evals[n] = { lines: [{ v: c.isCheckmate() ? -MATE : 0, pv: [] }] }
  const todo = Array.from({ length: n + (over ? 0 : 1) }, (_, i) => i), [text, bar] = $('#progress').children
  let done = 0
  const tick = () => { text.textContent = say('progress', Math.min(++done, todo.length), todo.length); bar.max = todo.length; bar.value = done }
  await sweep(me, todo, NODES, tick)
  if (me !== reviewing) return
  // langkah terbaik tidak mungkin menurunkan nilai; kalau turun, pencarian di posisi itu kurang dalam
  const chance = i => winChance(me.evals[i].lines[0].v)
  await sweep(me, todo.filter(i => moves[i]?.lan === me.evals[i].lines[0].pv[0] && chance(i) + chance(i + 1) - 1 >= 0.05), NODES * 5, tick)
  if (me !== reviewing) return
  me.judged = judge(moves, me.evals)
  if (me === game) showReview()
}

function showReview() {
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
    return box.replaceChildren(el('h2', {}, say(list.length ? 'done' : 'clean')),
      el('p', {}, list.length ? say('allDone', list.length, L.side[side]) : say('noMistakes', L.side[side])))
  }
  const m = game.moves[i], r = game.judged[i]
  box.replaceChildren(el('h2', {}, say('position', k + 1, list.length)),
    withIcon(r.label, el('p', {}, ' ', say('task', L.side[side], `${moveNo(m)} ${figurine(m.san)}`))),
    ...(text ? [el('p', { className: 'verdict' }, say(...text))] : []))
}

async function answer(m) {
  const me = drill, i = me.list[me.k]
  if (me.solved || me.busy || i === undefined) return
  const [best] = game.evals[i].lines, san = figurine(m.san), name = firstSan(m.before, best)
  line = [m]
  let loss = 0
  if (m.lan !== best.pv[0]) {
    Object.assign(me, { busy: true, label: '', text: ['checking', san] })
    render()
    const after = new Chess(m.after), v = after.isCheckmate() ? -MATE : after.isDraw() ? 0
      : (await pool[0].search(uciPosition(game.start, [...game.moves.slice(0, i), m]), `nodes ${NODES}`))[0].v
    if (drill !== me) return
    loss = winChance(best.v) - winChance(-v)
    me.busy = false
  }
  if (loss < 0.05) Object.assign(me, { solved: true, label: loss < 0.005 ? 'best' : loss < 0.02 ? 'excellent' : 'good', text: m.lan === best.pv[0] ? ['correct', san] : ['alsoGood', san, name] })
  else {
    Object.assign(me, { label: loss < 0.1 ? 'inaccuracy' : loss < 0.2 ? 'mistake' : 'blunder', text: ['wrong', san] })
    setTimeout(() => { if (drill === me && line[0] === m) { line = []; me.label = ''; render() } }, 1100)
  }
  render()
}

// ---------- Mengambil partai ----------
let months = [], queue = [], listed = [], said = [''] // listed: PGN yang sudah tampil di daftar; said: pemberitahuan terakhir
let finding = 0 // nomor pencarian terakhir, supaya jawaban yang terlambat diabaikan
const notice = (...message) => { said = message; $('#notice').textContent = say(...message) }
const showGames = pgns => { listed = pgns; $('#games').replaceChildren(...pgns.map(gameRow)) }

async function getJson(url) {
  let r
  try { r = await fetch(url) } catch { throw Error('offline') }
  if (r.status === 404) throw Error('unknownUser')
  if (!r.ok) throw Error('refused', { cause: r.status })
  return r.json()
}

async function more() {
  const id = finding
  $('#older').disabled = true
  notice('loading')
  try {
    while (queue.length < 30 && months.length) {
      const { games } = await getJson(months.at(-1))
      if (id !== finding) return
      months.pop()
      queue.push(...games.filter(g => g.rules === 'chess' && g.pgn).reverse().map(g => g.pgn))
    }
    notice('')
  } catch (e) { if (id !== finding) return; notice(e.message, e.cause) }
  $('#older').disabled = false
  showGames([...listed, ...queue.splice(0, 30)])
  $('#older').hidden = !queue.length && !months.length
  if (!listed.length && !said[0]) notice('noGames')
}

function gameRow(pgn) {
  const h = Object.fromEntries([...pgn.matchAll(/^\[(\w+) "(.*)"\]/gm)].map(m => [m[1], m[2]]))
  const me = saved('user'), black = h.Black?.toLowerCase() === me, known = black || h.White?.toLowerCase() === me
  const full = side => `${h[side] || '?'}${+h[side + 'Elo'] ? ` (${h[side + 'Elo']})` : ''}`
  const result = h.Result === '1/2-1/2' ? 'drawn' : !/^[01]-[01]$/.test(h.Result) ? '' : known ? ((h.Result === '1-0') !== black ? 'won' : 'lost') : h.Result
  const [base, plus] = (h.TimeControl || '').split('+'), days = /^1\/(\d+)$/.exec(base)
  const minutes = +(base / 60).toFixed(1), pace = days ? say('days', days[1] / 86400) : !minutes ? '' : plus ? `${minutes}+${plus}` : say('minutes', minutes)
  const when = new Date(`${(h.UTCDate || h.Date || '').replaceAll('.', '-')}T${h.UTCTime || '00:00:00'}Z`)
  return el('li', {}, el('button', { type: 'button', onclick: () => startReview(pgn) },
    el('i', { className: black ? 'bp' : 'wp' }),
    el('span', {}, known ? say('versus', full(black ? 'White' : 'Black')) : say('versus', full('White'), full('Black')),
      el('small', {}, [pace, isNaN(when) ? '' : when.toLocaleDateString(L.locale, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(', '))),
    el('b', { className: result }, say(result))))
}

function openPgn(text) {
  const games = text.replace(/\r/g, '').trim().split(/\n\s*\n(?=\[Event )/)
  notice('')
  if (games.length === 1) return startReview(games[0])
  finding++; months = []; queue = games
  showGames([])
  more()
}

// ---------- Kejadian ----------
$('#find').addEventListener('submit', async e => {
  e.preventDefault()
  const user = $('#user').value.trim().toLowerCase(), id = ++finding
  save('user', user)
  showGames([]); $('#older').hidden = true
  months = []; queue = []
  notice('searching')
  try {
    const { archives } = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`)
    if (id !== finding) return
    months = archives
    more()
  } catch (e) { if (id === finding) notice(e.message, e.cause) }
})
$('#older').addEventListener('click', more)
$('#paste').addEventListener('submit', e => { e.preventDefault(); openPgn($('#pgn').value) })
$('#file').addEventListener('change', async e => { const [f] = e.target.files; if (f) openPgn(await f.text()); e.target.value = '' })
$('#sample').addEventListener('click', () => startReview(SAMPLE))
$('#begin').addEventListener('click', () => { open('langkah'); go(1) })
$('#train').addEventListener('click', () => startDrill())
$('#flip').addEventListener('click', () => { flipped = !flipped; render() })
for (const b of document.querySelectorAll('[data-count]')) b.addEventListener('click', () => { save('count', count = +b.dataset.count); render() })
for (const c of document.querySelectorAll('[data-idea]')) c.addEventListener('change', () => { wantIdea = c.checked; save('idea', wantIdea ? 'on' : 'off'); render() })
$('#showBest').checked = saved('best') !== 'off'
$('#showBest').addEventListener('change', e => { save('best', e.target.checked ? 'on' : 'off'); render() })
$('#following').addEventListener('click', followingDrill)
$('#hint').addEventListener('click', () => { board.pick(game.evals[drill.list[drill.k]].lines[0].pv[0].slice(0, 2)) })
$('#answer').addEventListener('click', () => {
  const i = drill.list[drill.k], [best] = game.evals[i].lines
  line = []
  Object.assign(drill, { solved: true, arrow: uci(best.pv[0]), text: ['solution', firstSan(game.moves[i].before, best), lineText(game.moves[i].before, best.pv.slice(0, 6))] })
  render()
})
for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => step[b.dataset.go]())
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => open(b.dataset.tab))
for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => startDrill(b.dataset.side))
$('#graph input').addEventListener('input', e => go(+e.target.value))
$('#graph').addEventListener('pointermove', e => {
  const box = $('#graph').getBoundingClientRect(), n = game.moves.length, p = Math.max(0, Math.min(n, Math.round((e.clientX - box.left) / box.width * n))), tip = $('#tip')
  const m = game.moves[p - 1]
  tip.textContent = `${m ? `${moveNo(m)} ${figurine(m.san)}, ${L.labels[game.judged[p - 1].label]}, ` : ''}${evalText(whiteView(game.evals[p].lines[0].v, fenAt(p)))}`
  tip.style.left = `clamp(90px, ${p / n * 100}%, 100% - 90px)`
  tip.hidden = false
})
$('#graph').addEventListener('pointerleave', () => { $('#tip').hidden = true })
addEventListener('keydown', e => {
  const act = { ArrowLeft: 'back', ArrowRight: 'next', Home: 'first', End: 'last' }[e.key]
  if (!act || drill || e.target.matches('input:not([type=checkbox]), textarea') || $('#promotion').open) return
  e.preventDefault()
  step[act]()
})

// ---------- Bahasa ----------
// Teks tetap di index.html memakai data-t (isi) dan data-aria (label); sisanya digambar ulang
function setLanguage(code) {
  L = TEXT[code]
  save('lang', code)
  document.documentElement.lang = code
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = say(n.dataset.t)
  for (const n of document.querySelectorAll('[data-aria]')) n.ariaLabel = say(n.dataset.aria)
  for (const b of document.querySelectorAll('[data-lang]')) b.ariaPressed = String(b.dataset.lang === code)
  $('#user').placeholder = say('usernameHint')
  notice(...said); showGames(listed); renderMoves()
  if (game.judged) renderSummary()
  render()
}
for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => setLanguage(b.dataset.lang))
