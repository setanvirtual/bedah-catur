'use strict'
// Papan dari 64 tombol: klik dua kali petak, seret, sentuh, atau keyboard (Tab ke papan, panah, Enter).
// onMove(from, to); to = null bila bidak dibuang ke luar papan (hanya di mode bebas)
function Board(root, onMove) {
  const FILES = 'abcdefgh'
  let flipped = false, pos = {}, dests = {}, free = false, paint = null, picked = null, dropped = false
  const cells = Array.from({ length: 64 }, (_, i) => Object.assign(document.createElement('button'), { type: 'button', tabIndex: i ? -1 : 0 }))
  const overlay = Object.assign(document.createElement('div'), { className: 'overlay' })
  overlay.innerHTML = '<svg viewBox="0 0 8 8"></svg><span></span>'
  const [svg, badge] = overlay.children
  root.append(...cells, overlay)

  const nameOf = i => { if (flipped) i = 63 - i; return FILES[i % 8] + (8 - (i >> 3)) }
  const indexOf = sq => { const i = (8 - sq[1]) * 8 + FILES.indexOf(sq[0]); return flipped ? 63 - i : i }
  const centre = sq => { const i = indexOf(sq); return [i % 8 + 0.5, (i >> 3) + 0.5] }
  const movable = sq => free ? pos[sq] : dests[sq]
  const at = e => { const under = document.elementsFromPoint(e.clientX, e.clientY), i = cells.findIndex(c => under.includes(c)); return i < 0 ? null : nameOf(i) }

  function read(fen) {
    const out = {}
    fen.split(' ')[0].split('/').forEach((row, r) => {
      let f = 0
      for (const ch of row) if (+ch) f += +ch; else out[FILES[f++] + (8 - r)] = (ch < 'a' ? 'w' : 'b') + ch.toLowerCase()
    })
    return out
  }

  // fen, flipped, last {from, to}, label, badge (html), dests {asal: [tujuan]}
  // free: semua bidak boleh dipindah ke mana saja; paint(petak): dipanggil saat petak diklik, menggantikan langkah
  function show(s) {
    const old = s.flipped === flipped ? pos : null
    flipped = s.flipped; pos = read(s.fen); dests = s.dests || {}; free = !!s.free; paint = s.paint || null
    root.className = `board ${s.label || ''} ${paint ? 'painting' : ''}` // kelas labelnya membawa warna sorotan
    const gained = [], lost = []
    cells.forEach((b, i) => {
      const sq = nameOf(i), p = pos[sq]
      if (old && old[sq] !== p) { if (p) gained.push(sq); if (old[sq]) lost.push(sq) }
      b.innerHTML = p ? `<i class="${p}"></i>` : ''
      b.className = `${(i + (i >> 3)) % 2 ? 'dark' : 'light'}${s.last && (sq === s.last.from || sq === s.last.to) ? ' last' : ''}${movable(sq) ? ' mine' : ''}`
      b.dataset.rank = i % 8 ? '' : sq[1]
      b.dataset.file = i < 56 ? '' : sq[0]
      b.setAttribute('aria-label', L.square(sq, p && L.piece[p[1]], p && L.side[p[0]]))
    })
    // geser bidak dari petak lamanya; lompatan jauh (banyak bidak berubah) langsung tampil
    if (old && !dropped && gained.length <= 2 && !matchMedia('(prefers-reduced-motion: reduce)').matches) for (const to of gained) {
      const from = lost.find(sq => old[sq] === pos[to])
      if (!from) continue
      const a = cells[indexOf(from)], b = cells[indexOf(to)]
      b.firstChild.animate([{ translate: `${a.offsetLeft - b.offsetLeft}px ${a.offsetTop - b.offsetTop}px`, zIndex: 3 }, { translate: '0 0', zIndex: 3 }], 160)
    }
    dropped = false
    badge.innerHTML = s.badge || ''
    if (s.badge) { const [x, y] = centre(s.last.to); badge.style.left = `${(x + 0.36) * 12.5}%`; badge.style.top = `${(y - 0.36) * 12.5}%` }
    arrows([])
    pick(null)
  }

  // [{ from, to, kind }]; kind jadi kelas CSS yang menentukan warna dan samarnya
  function arrows(list) {
    svg.innerHTML = list.map(({ from, to, kind }) => {
      const [x1, y1] = centre(from), [x2, y2] = centre(to), len = Math.hypot(x2 - x1, y2 - y1)
      const ux = (x2 - x1) / len, uy = (y2 - y1) / len, bx = x2 - ux * 0.42, by = y2 - uy * 0.42
      return `<g class="${kind}"><path d="M${x1 + ux * 0.3} ${y1 + uy * 0.3}L${bx} ${by}"/><polygon points="${x2 - ux * 0.05},${y2 - uy * 0.05} ${bx - uy * 0.24},${by + ux * 0.24} ${bx + uy * 0.24},${by - ux * 0.24}"/></g>`
    }).join('')
  }

  function pick(sq) {
    picked = sq
    cells.forEach((b, i) => {
      b.classList.toggle('picked', nameOf(i) === sq)
      b.classList.toggle('dest', !!dests[sq]?.includes(nameOf(i)))
    })
  }

  // klik pertama memilih bidak, klik kedua memilih tujuan; true bila langkah dimainkan
  function tap(sq) {
    if (picked && picked !== sq && (dests[picked]?.includes(sq) || (free && !pos[sq]))) { const from = picked; pick(null); onMove(from, sq); return true }
    pick(movable(sq) && picked !== sq ? sq : null)
  }

  // tanpa ini klik di papan memindahkan fokus, dan tombol panah tidak lagi menggeser langkah
  root.addEventListener('mousedown', e => e.preventDefault())
  // detail 0 = ditekan lewat keyboard; klik mouse dan sentuhan sudah ditangani pointerdown, kecuali saat memakai kuas
  root.addEventListener('click', e => {
    const i = cells.indexOf(e.target)
    if (i >= 0 && paint) paint(nameOf(i)); else if (i >= 0 && !e.detail) tap(nameOf(i))
  })
  root.addEventListener('keydown', e => {
    const i = cells.indexOf(e.target), next = cells[i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key]]
    if (i < 0 || !next) return
    e.preventDefault(); e.stopPropagation()
    cells[i].tabIndex = -1; next.tabIndex = 0; next.focus()
  })
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest('button')
    if (!b || e.button || paint) return
    const sq = nameOf(cells.indexOf(b)), man = b.firstChild
    if (tap(sq) || !movable(sq)) return
    const stop = new AbortController(), on = (type, f) => b.addEventListener(type, f, { signal: stop.signal })
    const end = () => { stop.abort(); man.classList.remove('drag'); man.style.translate = '' }
    b.setPointerCapture(e.pointerId)
    on('pointercancel', end)
    on('pointermove', ev => { man.classList.add('drag'); man.style.translate = `${ev.clientX - e.clientX}px ${ev.clientY - e.clientY}px` })
    on('pointerup', ev => {
      end()
      const to = at(ev)
      if (to === sq || (!to && !free)) return
      pick(null)
      if (free || dests[sq].includes(to)) { dropped = true; onMove(sq, to) }
    })
  })
  return { show, pick, arrows, at }
}
