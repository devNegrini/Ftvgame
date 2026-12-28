/**
 * Conexão do modo Online que sobrevive a quedas: abre o WebSocket, guarda a identidade na sala e volta para
 * o mesmo lugar sozinha. No Vercel cada conexão dura no máximo alguns minutos, então a próxima é aberta
 * antes de a atual acabar e a partida nem percebe. Sem DOM/React: também roda em Node (testes).
 */
export interface LinkHandlers {
  text: (m: Record<string, any>) => void // eslint-disable-line @typescript-eslint/no-explicit-any
  binary: (b: ArrayBuffer) => void
  /** caiu e está tentando voltar (true) / voltou (false) */
  retrying: (on: boolean) => void
  /** fim da conexão, com o motivo */
  lost: (msg: string) => void
}
interface Id { code: string; id: number; key: string }

const RETRY_FOR = 25000 // ms tentando voltar antes de desistir
const JOIN_TRIES = 8 // tentativas de achar a sala em outra instância
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Link {
  private ws: WebSocket | null = null
  private me: Id | null = null
  private dead = false
  private back = false
  private renew: ReturnType<typeof setTimeout> | undefined
  /** host: convidados da sala, para recriá-la em outra instância se for preciso */
  private guests = new Map<number, string>()
  private next = 1

  constructor(private url: string, private h: LinkHandlers) {}

  get ready() { return this.ws?.readyState === 1 }
  get backlog() { return this.ws?.bufferedAmount ?? 0 }
  send(d: string | ArrayBuffer) { if (this.ready) this.ws!.send(d) }

  /** cria ou entra na sala */
  async start(hello: Record<string, unknown>) {
    for (let i = 0; !this.dead; i++) {
      const r = await this.open(hello)
      if (this.dead || r === 'ok' || r === 'refused') return
      if (r === 'fail') return this.end('Não consegui conectar ao servidor')
      if (r === 'noroom' || i >= JOIN_TRIES) return this.end('Sala não encontrada')
      await sleep(250 + 150 * i)
    }
  }

  close() {
    if (this.dead) return
    this.dead = true
    clearTimeout(this.renew)
    if (this.ready) this.ws!.send('{"t":"bye"}')
    this.ws?.close()
    this.ws = null
  }

  private end(msg: string) { if (!this.dead) { this.close(); this.h.lost(msg) } }

  /** abre uma conexão e espera a resposta do servidor; só vira a atual se ele aceitar */
  private open(hello: Record<string, unknown>): Promise<'ok' | 'fail' | 'refused' | 'noroom' | 'elsewhere'> {
    return new Promise((done) => {
      let ws: WebSocket
      try { ws = new WebSocket(this.url) } catch { done('fail'); return }
      ws.binaryType = 'arraybuffer'
      const limit = setTimeout(() => { done('fail'); ws.close() }, 8000)
      ws.onopen = () => ws.send(JSON.stringify(hello))
      ws.onmessage = (ev) => {
        if (this.dead) return
        if (typeof ev.data !== 'string') { this.h.binary(ev.data as ArrayBuffer); return }
        const m = JSON.parse(ev.data)
        switch (m.t) {
          case 'noroom': done(m.multi ? 'elsewhere' : 'noroom'); clearTimeout(limit); ws.close(); return
          case 'error': done('refused'); clearTimeout(limit); this.end(m.msg); return
          case 'hosted': case 'joined': case 'resumed': {
            clearTimeout(limit)
            if (m.t !== 'resumed') this.me = { code: m.code, id: m.id, key: m.key }
            const old = this.ws
            this.ws = ws
            if (old && old !== ws) old.close()
            clearTimeout(this.renew)
            if (m.life) this.renew = setTimeout(() => void this.swap(), m.life * 1000 * (0.7 + Math.random() * 0.1))
            done('ok')
            if (m.t !== 'resumed') this.h.text(m)
            return
          }
          case 'moved': void this.swap(); return
          case 'closed': this.h.text(m); this.end('O host fechou a sala'); return
          case 'join': this.guests.set(m.id, m.key); this.next = Math.max(this.next, m.id + 1); break
          case 'leave': this.guests.delete(m.id); break
        }
        this.h.text(m)
      }
      ws.onclose = () => {
        clearTimeout(limit)
        done('fail')
        if (!this.dead && this.ws === ws) { this.ws = null; void this.recover() }
      }
    })
  }

  private resume(make = false) {
    const { code, id, key } = this.me!
    return this.open({ t: 'resume', code, id, key, ...(make ? { make: { next: this.next, guests: [...this.guests].map(([id, key]) => ({ id, key })) } } : {}) })
  }

  /** troca de conexão com a atual ainda aberta; se não achar a sala agora, a queda normal resolve */
  private async swap() {
    for (let i = 0; i < 10 && !this.dead && this.ws && this.me; i++) {
      const cur = this.ws
      if ((await this.resume()) === 'ok' || this.ws !== cur) return
      await sleep(1500)
    }
  }

  /** a conexão caiu: volta para o mesmo lugar */
  private async recover() {
    if (this.back || !this.me) return
    this.back = true
    this.h.retrying(true)
    const until = Date.now() + RETRY_FOR
    let why = 'Conexão encerrada'
    for (let i = 0; !this.dead && !this.ws && Date.now() < until; i++) {
      // o host recria a sala se não a encontrar depois de algumas tentativas
      const r = await this.resume(this.me.id === 0 && i >= 3)
      if (r === 'ok' || r === 'refused') break
      if (r === 'noroom') { why = 'A sala foi encerrada'; if (this.me.id !== 0) break }
      await sleep(Math.min(300 + 200 * i, 1500))
    }
    this.back = false
    if (this.dead) return
    if (this.ws) this.h.retrying(false)
    else this.end(why)
  }
}
