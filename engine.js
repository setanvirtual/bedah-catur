'use strict'
// Satu worker Stockfish. Pencarian diantrekan karena mesin hanya bisa mengerjakan satu posisi pada satu waktu.
class Engine {
  static url = null

  // fresh: kosongkan memori mesin sebelum tiap pencarian, supaya partai yang sama selalu mendapat nilai yang sama
  constructor(multipv, fresh) {
    Object.assign(this, { multipv, fresh })
    Engine.url ??= URL.createObjectURL(new Blob(STOCKFISH, { type: 'text/javascript' }))
    this.worker = new Worker(Engine.url)
    this.worker.onmessage = e => this.read(e.data)
    this.worker.onerror = () => Engine.failed()
    this.idle = Promise.resolve()
  }

  // position: "fen ... moves ..."; hasil: [{ v, depth, pv }], terbaik lebih dulu
  search(position, limit, onInfo) {
    return this.idle = this.idle.then(() => new Promise(done => {
      Object.assign(this, { lines: [], onInfo, done })
      if (this.fresh) this.worker.postMessage('ucinewgame')
      this.worker.postMessage(`setoption name MultiPV value ${this.multipv}`)
      this.worker.postMessage(`position ${position}`)
      this.worker.postMessage(`go ${limit}`)
    }))
  }

  stop() { this.worker.postMessage('stop') }

  read(text) {
    const m = /^info depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+) (?!lower|upper).*? pv (.+)$/.exec(text)
    if (m) {
      const n = +m[4]
      this.lines[m[2] - 1] = { depth: +m[1], v: m[3] === 'cp' ? n : n > 0 ? MATE - n : -MATE - n, pv: m[5].trim().split(' ') }
      this.onInfo?.(this.lines)
    } else if (text.startsWith('bestmove')) this.done(this.lines)
  }
}
