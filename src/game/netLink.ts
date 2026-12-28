/**
 * Conexão do modo Online que sobrevive a quedas: abre o WebSocket, guarda a identidade na sala e volta para
 * o mesmo lugar sozinha. Sem DOM/React: também roda em Node (testes).
 *
 * No Vercel há duas dificuldades: cada conexão dura no máximo alguns minutos (a próxima abre antes de a atual
 * acabar) e cada uma cai numa instância qualquer do servidor, sem memória em comum. O convidado tem uma
 * conexão; o host mantém uma em cada instância que encontrar (`homes`), com a mesma sala em todas.
 */
type Msg = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
export interface LinkHandlers {
  text: (m: Msg) => void
  binary: (b: ArrayBuffer) => void
  /** caiu e está tentando voltar (true) / voltou (false) */
  retrying: (on: boolean) => void
  /** fim da conexão, com o motivo */
  lost: (msg: string) => void
}
interface Id { code: string; id: number; key: string }
interface Home { ws: WebSocket; inst: string; renew?: ReturnType<typeof setTimeout> }
type Result = 'ok' | 'fail' | 'refused' | 'noroom' | 'elsewhere'

const RETRY_FOR = 25000 // ms tentando voltar antes de desistir
const JOIN_FOR = 20000 // ms procurando a sala entre as instâncias
const MAX_HOMES = 8
const MAX_GUESTS = 3
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Link {
  private homes = new Map<string, Home>()
  private me: Id | null = null
  private dead = false
  private back = false
  private swapping = false
  private multi = false
  private probe: ReturnType<typeof setTimeout> | undefined
  /** host: convidados da sala e em que instância cada um está */
  private guests = new Map<number, { key: string; inst: string }>()
  /** mensagens do host numeradas: durante a troca de conexão a mesma pode chegar pelas duas */
  private seq = 0
  private seen = new Set<number>()
  /** host: últimas mensagens, reenviadas a quem acabou de trocar de conexão (as repetidas ele descarta) */
  private recent: { at: number; d: string }[] = []

  constructor(private url: string, private h: LinkHandlers) {}

  private get host() { return this.me?.id === 0 }
  private open_() { return [...this.homes.values()].filter((x) => x.ws.readyState === 1) }
  get ready() { return this.open_().length > 0 }
  get backlog() { return Math.max(0, ...this.open_().map((x) => x.ws.bufferedAmount)) }
  send(d: string | ArrayBuffer) {
    if (typeof d === 'string') {
      // host → convidados: vai por todas as instâncias, com número para não repetir
      if (this.host && d.startsWith('{"t":"to"')) {
        d = `{"q":${++this.seq},${d.slice(1)}`
        this.recent.push({ at: Date.now(), d })
        if (this.recent.length > 400) this.recent.splice(0, 200)
      }
      for (const x of this.open_()) x.ws.send(d)
    } else {
      const used = new Set([...this.guests.values()].map((g) => g.inst))
      for (const x of this.open_()) if (used.has(x.inst)) x.ws.send(d)
    }
  }

  /** cria ou entra na sala */
  async start(hello: Msg) {
    const until = Date.now() + JOIN_FOR
    for (let i = 0; !this.dead; i++) {
      const r = await this.open(hello)
      if (this.dead || r === 'ok' || r === 'refused') return
      if (r === 'fail' && i >= 2) return this.end('Não consegui conectar ao servidor')
      if (r === 'noroom' || Date.now() > until) return this.end('Sala não encontrada')
      await sleep(Math.min(150 + 100 * i, 700))
    }
  }

  close() {
    if (this.dead) return
    this.dead = true
    clearTimeout(this.probe)
    for (const x of this.homes.values()) {
      clearTimeout(x.renew)
      if (x.ws.readyState === 1) x.ws.send('{"t":"bye"}')
      x.ws.close()
    }
    this.homes.clear()
  }

  private end(msg: string) { if (!this.dead) { this.close(); this.h.lost(msg) } }

  /** a conexão foi aceita: vira a atual (convidado) ou a daquela instância (host) */
  private settle(ws: WebSocket, m: Msg) {
    const inst: string = m.inst
    const old = this.host ? this.homes.get(inst) : [...this.homes.values()][0]
    if (!this.host) this.homes.clear()
    const home: Home = { ws, inst }
    this.homes.set(inst, home)
    if (old) { clearTimeout(old.renew); if (old.ws !== ws) old.ws.close() }
    if (m.life) {
      this.multi = true
      home.renew = setTimeout(() => void (this.host ? this.moveOut(home) : this.swap()), m.life * 1000 * (0.65 + Math.random() * 0.15))
    }
    if (this.host) this.sync()
  }

  /** abre uma conexão e espera a resposta do servidor */
  private open(hello: Msg): Promise<Result> {
    return new Promise((done) => {
      let ws: WebSocket
      try { ws = new WebSocket(this.url) } catch { done('fail'); return }
      ws.binaryType = 'arraybuffer'
      const limit = setTimeout(() => { done('fail'); ws.close() }, 8000)
      let inst = ''
      ws.onopen = () => ws.send(JSON.stringify(hello))
      ws.onmessage = (ev) => {
        if (this.dead) { if (ws.readyState === 1) ws.send('{"t":"bye"}'); ws.close(); return } // saiu no meio da troca
        if (typeof ev.data !== 'string') { this.h.binary(ev.data as ArrayBuffer); return }
        const m = JSON.parse(ev.data) as Msg
        switch (m.t) {
          case 'noroom': clearTimeout(limit); done(m.multi ? 'elsewhere' : 'noroom'); ws.close(); return
          case 'error': clearTimeout(limit); done('refused'); this.end(m.msg); return
          case 'hosted': case 'joined': case 'resumed':
            clearTimeout(limit)
            inst = m.inst
            if (m.t !== 'resumed') this.me = { code: m.code, id: m.id, key: m.key }
            this.settle(ws, m)
            done('ok')
            if (m.t === 'resumed') return
            this.h.text(m)
            if (m.t === 'hosted' && this.multi) this.spread(0)
            return
          case 'moved': void this.swap(); return
          case 'closed': this.h.text(m); this.end('O host fechou a sala'); return
          // ---- host: onde está cada convidado
          case 'here': {
            const g = this.guests.get(m.id)
            if (g) g.inst = inst
            for (const x of this.recent) if (Date.now() - x.at < 6000) ws.send(x.d)
            return
          }
          case 'join':
            if (this.guests.size >= MAX_GUESTS) { ws.send(JSON.stringify({ t: 'kick', id: m.id })); return }
            this.guests.set(m.id, { key: m.key, inst })
            this.sync()
            break
          case 'leave':
            if (this.guests.get(m.id)?.inst !== inst) return // só trocou de instância
            this.guests.delete(m.id)
            this.sync()
            break
        }
        if (m.q !== undefined) {
          if (this.seen.has(m.q)) return
          this.seen.add(m.q)
          if (this.seen.size > 1500) this.seen = new Set([...this.seen].slice(-800))
        }
        this.h.text(m)
      }
      ws.onclose = () => {
        clearTimeout(limit)
        done('fail')
        const x = this.homes.get(inst)
        if (this.dead || x?.ws !== ws) return
        clearTimeout(x.renew)
        this.homes.delete(inst)
        if (this.homes.size === 0) void this.recover()
      }
    })
  }

  private resume() {
    const { code, id, key } = this.me!
    return this.open({ t: 'resume', code, id, key, ...(id === 0 ? { guests: this.list() } : {}) })
  }
  private list() { return [...this.guests].map(([id, g]) => ({ id, key: g.key })) }
  private sync() { const d = JSON.stringify({ t: 'sync', guests: this.list() }); for (const x of this.open_()) x.ws.send(d) }

  /**
   * host: procura outras instâncias e abre a sala nelas. Rápido no começo; depois devagar enquanto houver
   * lugar vazio, e mais devagar ainda com a sala cheia (alguém pode precisar voltar).
   */
  private spread(n: number) {
    clearTimeout(this.probe)
    const wait = n < 6 ? 250 : this.guests.size < MAX_GUESTS ? 4000 : 15000
    this.probe = setTimeout(async () => {
      if (this.dead) return
      if (this.homes.size > 0 && this.homes.size < MAX_HOMES) await this.resume()
      if (!this.dead) this.spread(n + 1)
    }, wait)
  }

  /** host: esta conexão vai expirar. Garante outra e chama os convidados dela para lá com esta ainda viva */
  private async moveOut(x: Home) {
    for (let i = 0; i < 20 && !this.dead; i++) {
      await this.resume()
      if (this.homes.get(x.inst) !== x) return // a nova caiu na mesma instância: ninguém precisa mudar
      if (i >= 3 && this.homes.size > 1) break
      await sleep(500)
    }
    if (!this.dead && x.ws.readyState === 1) x.ws.send('{"t":"move"}')
  }

  /** convidado: troca de conexão com a atual ainda aberta; se não conseguir, a queda normal resolve */
  private async swap() {
    if (this.swapping || this.host) return
    this.swapping = true
    const cur = [...this.homes.values()][0]
    for (let i = 0; i < 60 && !this.dead && cur?.ws.readyState === 1 && this.me; i++) {
      if ((await this.resume()) === 'ok') break
      await sleep(Math.min(300 + 100 * i, 1200))
    }
    this.swapping = false
  }

  /** a conexão caiu: volta para o mesmo lugar */
  private async recover() {
    if (this.back || !this.me) return
    this.back = true
    this.h.retrying(true)
    const until = Date.now() + RETRY_FOR
    let why = 'Conexão encerrada'
    for (let i = 0; !this.dead && !this.ready && Date.now() < until; i++) {
      const r = await this.resume()
      if (r === 'ok' || r === 'refused') break
      if (r === 'noroom') { why = 'A sala foi encerrada'; break }
      await sleep(Math.min(200 + 150 * i, 1200))
    }
    this.back = false
    if (this.dead) return
    if (this.ready) this.h.retrying(false)
    else this.end(why)
  }
}
