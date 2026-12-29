/**
 * Texturas procedurais (canvas) do cenário: areia (cor + relevo), malha da rede,
 * folha de coqueiro, nuvens, partículas suaves e marcas na areia.
 * Geradas uma vez no carregamento; tudo "tileável" quando faz sentido.
 */
import * as THREE from 'three'

/* ------------------------------ ruído ------------------------------ */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** ruído de valor 2D periódico (período p, em células) */
function makeNoise(seed: number) {
  const r = rng(seed)
  const N = 256
  const v = new Float32Array(N * N)
  for (let i = 0; i < v.length; i++) v[i] = r()
  return (x: number, y: number, p: number) => {
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = x - xi, yf = y - yi
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf)
    const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p
    const x1 = (x0 + 1) % p, y1 = (y0 + 1) % p
    const a = v[(y0 & 255) * N + (x0 & 255)], b = v[(y0 & 255) * N + (x1 & 255)]
    const c = v[(y1 & 255) * N + (x0 & 255)], d = v[(y1 & 255) * N + (x1 & 255)]
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w
  }
}

function fbm(n: ReturnType<typeof makeNoise>, x: number, y: number, p: number, oct = 4) {
  let s = 0, a = 0.5, f = 1, norm = 0
  for (let o = 0; o < oct; o++) {
    s += a * n(x * f, y * f, p * f)
    norm += a
    a *= 0.5
    f *= 2
  }
  return s / norm
}

function canvas(w: number, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function tex(c: HTMLCanvasElement, srgb = true, repeat?: [number, number]) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  t.anisotropy = 8
  return t
}

/** mapa de normais a partir de um campo de altura periódico */
function normalFromHeight(h: Float32Array, S: number, strength: number) {
  const c = canvas(S)
  const x = c.getContext('2d')!
  const img = x.createImageData(S, S)
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const l = h[j * S + ((i - 1 + S) % S)], r = h[j * S + ((i + 1) % S)]
      const u = h[((j - 1 + S) % S) * S + i], d = h[((j + 1) % S) * S + i]
      let nx = (l - r) * strength, ny = (u - d) * strength
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len; ny /= len
      const k = (j * S + i) * 4
      img.data[k] = (nx * 0.5 + 0.5) * 255
      img.data[k + 1] = (ny * 0.5 + 0.5) * 255
      img.data[k + 2] = (nz / len * 0.5 + 0.5) * 255
      img.data[k + 3] = 255
    }
  }
  x.putImageData(img, 0, 0)
  return c
}

/* ------------------------------ areia ------------------------------ */
export interface SandSet { map: THREE.Texture; normalMap: THREE.Texture }

/**
 * Areia de praia. ripples=true: ondulações de vento (fora da quadra);
 * false: areia pisoteada (quadra). Um ladrilho cobre `tile` unidades (≈ metros).
 */
export function makeSand(opts: { size: number; ripples: boolean; base: string; tile: number; seed: number }): SandSet {
  const S = opts.size
  const n = makeNoise(opts.seed)
  const n2 = makeNoise(opts.seed + 7)
  const grain = rng(opts.seed + 3)
  const h = new Float32Array(S * S)
  const shade = new Float32Array(S * S)
  const waves = Math.round(opts.tile / 0.13) // ondulação a cada ~13 cm
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = i / S, v = j / S
      const big = fbm(n, u * 4, v * 4, 4, 4)
      let height = 0
      if (opts.ripples) {
        // ondas quase paralelas, com curvas suaves e emendas (bifurcam aqui e ali); mais torto que isso vira veio de madeira
        const warp = fbm(n2, u * 2, v * 2, 2, 2) * 3.2 + fbm(n2, u * 7, v * 7, 7, 2) * 0.9
        const ph = u * waves + v * 5 + warp // (inteiros: a textura emenda sem linha)
        const f = ph - Math.floor(ph)
        // perfil assimétrico (encosta suave a barlavento, abrupta a sotavento)
        const prof = f < 0.72 ? f / 0.72 : (1 - f) / 0.28
        // ondulação do vento só em manchas; entre elas, areia remexida (quebra as listras paralelas ao longe)
        const patch = THREE.MathUtils.smoothstep(big, 0.42, 0.78) * 0.62
        const loose = fbm(n, u * 10, v * 10, 10, 4) * 0.8 + fbm(n2, u * 26, v * 26, 26, 2) * 0.3
        height = (0.5 - 0.5 * Math.cos(Math.PI * prof)) * (0.35 + 0.65 * big) * patch + loose * (1 - patch) * 0.9
      } else {
        // pisoteada: covinhas de pés e montinhos irregulares
        height = fbm(n, u * 10, v * 10, 10, 4) * 0.9 + fbm(n2, u * 28, v * 28, 28, 2) * 0.35
      }
      const g = grain()
      height += (g - 0.5) * 0.12
      h[j * S + i] = height
      shade[j * S + i] = big
    }
  }
  // cor: base modulada pelo relevo + grãos minerais / conchinhas
  const base = new THREE.Color(opts.base)
  const c = canvas(S)
  const x = c.getContext('2d')!
  const img = x.createImageData(S, S)
  const r = rng(opts.seed + 11)
  for (let k = 0; k < S * S; k++) {
    const t = h[k], s = shade[k]
    let m = 0.88 + 0.16 * t + 0.08 * (s - 0.5)
    const g = r()
    let tr = 1, tg = 1, tb = 1
    if (g < 0.035) { m *= 0.55 + r() * 0.2; tr = 0.95; tb = 0.9 } // grão escuro
    else if (g < 0.06) { m *= 1.18; tb = 1.08 } // quartzo claro
    else if (g < 0.064) { m *= 1.3; tr = 1.05; tg = 1.0; tb = 0.98 } // fragmento de concha
    img.data[k * 4] = Math.min(255, base.r * 255 * m * tr)
    img.data[k * 4 + 1] = Math.min(255, base.g * 255 * m * tg)
    img.data[k * 4 + 2] = Math.min(255, base.b * 255 * m * tb)
    img.data[k * 4 + 3] = 255
  }
  // cor em sRGB: o THREE.Color está linear; converte de volta
  for (let k = 0; k < S * S * 4; k += 4) {
    for (let ch = 0; ch < 3; ch++) {
      const lin = img.data[k + ch] / 255
      img.data[k + ch] = 255 * (lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055)
    }
  }
  x.putImageData(img, 0, 0)
  return {
    map: tex(c, true),
    normalMap: tex(normalFromHeight(h, S, opts.ripples ? 4 : 4), false),
  }
}

/* ------------------------------ rede ------------------------------ */
export function makeNetGrid() {
  const S = 64
  const c = canvas(S)
  const x = c.getContext('2d')!
  x.clearRect(0, 0, S, S)
  x.strokeStyle = 'rgba(18,18,20,1)'
  x.lineWidth = 11
  x.beginPath()
  x.moveTo(0, 0); x.lineTo(S, 0)
  x.moveTo(0, 0); x.lineTo(0, S)
  x.stroke()
  // nós
  x.fillStyle = 'rgba(10,10,12,1)'
  x.beginPath(); x.arc(0, 0, 4.5, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.arc(S, 0, 4.5, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.arc(0, S, 4.5, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.arc(S, S, 4.5, 0, Math.PI * 2); x.fill()
  const t = tex(c, true)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** máscara de borda suave (retângulo arredondado que esmaece) para mesclar a quadra na areia */
export function makeSoftRect(feather = 0.12) {
  const S = 256
  const c = canvas(S)
  const x = c.getContext('2d')!
  const img = x.createImageData(S, S)
  const n = makeNoise(21)
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = Math.min(i, S - 1 - i) / S, v = Math.min(j, S - 1 - j) / S
      const d = Math.min(u, v) + (n(i / 16, j / 16, 16) - 0.5) * 0.05
      const a = Math.max(0, Math.min(1, d / feather))
      const k = (j * S + i) * 4
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * a * a * (3 - 2 * a)
      img.data[k + 3] = 255
    }
  }
  x.putImageData(img, 0, 0)
  return tex(c, false)
}

/** faixa superior da rede: azul com debrum branco e letreiro */
export function makeNetBand(text: string) {
  const c = canvas(1024, 64)
  const x = c.getContext('2d')!
  x.fillStyle = '#1b3f9c'
  x.fillRect(0, 0, 1024, 64)
  x.fillStyle = '#f4f4f0'
  x.fillRect(0, 0, 1024, 7)
  x.fillRect(0, 57, 1024, 7)
  x.font = '900 34px "Arial Black", Impact, sans-serif'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.fillStyle = '#ffffff'
  for (let i = 0; i < 3; i++) x.fillText(text, 170 + i * 342, 33)
  return tex(c, true)
}

/** listras vermelhas e brancas (antenas) */
export function makeStripes(a = '#e63946', b = '#f8f8f8', n = 10) {
  const c = canvas(8, 128)
  const x = c.getContext('2d')!
  for (let i = 0; i < n; i++) {
    x.fillStyle = i % 2 ? a : b
    x.fillRect(0, (i * 128) / n, 8, 128 / n)
  }
  return tex(c, true)
}

/* ---------------------------- coqueiro ---------------------------- */
/** folha (fronde) de coqueiro: nervura central e folíolos inclinados, com alfa */
export function makeFrond() {
  const W = 512, H = 128
  const c = canvas(W, H)
  const x = c.getContext('2d')!
  x.clearRect(0, 0, W, H)
  const r = rng(5)
  for (let i = 8; i < W - 6; i += 7) {
    const t = i / W
    const len = (H * 0.48) * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.05)) * (0.85 + r() * 0.3)
    for (const side of [-1, 1]) {
      const g = 90 + Math.floor(r() * 50)
      x.strokeStyle = `rgb(${30 + r() * 25},${g + 40},${30 + r() * 20})`
      x.lineWidth = 3 + r() * 1.5
      x.beginPath()
      x.moveTo(i, H / 2)
      x.quadraticCurveTo(i + 10, H / 2 + side * len * 0.5, i + 22, H / 2 + side * len)
      x.stroke()
    }
  }
  x.strokeStyle = '#7d8a3a'
  x.lineWidth = 4
  x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke()
  return tex(c, true)
}

/** casca do coqueiro: anéis horizontais */
export function makeBark() {
  const c = canvas(64, 256)
  const x = c.getContext('2d')!
  const r = rng(9)
  x.fillStyle = '#7b5a3a'
  x.fillRect(0, 0, 64, 256)
  for (let y = 0; y < 256; y += 10 + Math.floor(r() * 5)) {
    x.fillStyle = `rgba(${50 + r() * 20},${32 + r() * 15},${18},0.75)`
    x.fillRect(0, y, 64, 3 + r() * 2)
    x.fillStyle = 'rgba(190,160,120,0.25)'
    x.fillRect(0, y + 4, 64, 2)
  }
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '40,28,18' : '170,140,100'},0.25)`
    x.fillRect(r() * 64, r() * 256, 1 + r() * 3, 1)
  }
  return tex(c, true, [1, 3])
}

/* ------------------------------ nuvem ------------------------------ */
export function makeCloud(seed: number) {
  const W = 512, H = 256
  const c = canvas(W, H)
  const x = c.getContext('2d')!
  const r = rng(seed)
  for (let i = 0; i < 46; i++) {
    const cx = W * (0.15 + r() * 0.7)
    const cy = H * (0.45 + (r() - 0.5) * 0.35) + Math.abs(cx - W / 2) / W * 30
    const rad = 30 + r() * 70 * (1 - Math.abs(cx - W / 2) / W)
    const g = x.createRadialGradient(cx, cy - rad * 0.2, rad * 0.1, cx, cy, rad)
    const shade = 225 + Math.floor(r() * 30)
    g.addColorStop(0, `rgba(255,255,255,0.55)`)
    g.addColorStop(0.6, `rgba(${shade},${shade},${shade + 5},0.35)`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g
    x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill()
  }
  return tex(c, true)
}

/* ---------------------------- partículas ---------------------------- */
export function makeSoftDot() {
  const S = 64
  const c = canvas(S)
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.65)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, S, S)
  return tex(c, true)
}

/** tufo de poeira: vários blobs suaves sobrepostos (borda irregular, sem cara de disco/algodão) */
export function makeDustPuff() {
  const S = 128
  const c = canvas(S)
  const x = c.getContext('2d')!
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * S * 0.2
    const cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d
    const r = S * (0.14 + rnd() * 0.16)
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, 'rgba(255,255,255,0.32)')
    g.addColorStop(0.6, 'rgba(255,255,255,0.14)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g
    x.fillRect(0, 0, S, S)
  }
  return tex(c, true)
}

/** anel no chão com bordas suaves e brilho para dentro (indicador do jogador) */
export function makeSoftRing(inner = 0.74, glow = 0.3) {
  const N = 256, c = document.createElement('canvas')
  c.width = c.height = N
  const x = c.getContext('2d')!, img = x.createImageData(N, N)
  const sm = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const r = Math.hypot(i - N / 2 + 0.5, j - N / 2 + 0.5) / (N / 2)
    const line = sm(inner, inner + 0.05, r) * (1 - sm(0.9, 0.97, r))
    const fill = r < inner + 0.05 ? Math.pow(r / inner, 5) * glow : 0
    const o = (j * N + i) * 4
    img.data[o] = img.data[o + 1] = img.data[o + 2] = 255
    img.data[o + 3] = Math.round(255 * Math.min(1, Math.max(line, fill)))
  }
  x.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  return t
}

export function makeRing() {
  const S = 128
  const c = canvas(S)
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.28, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.55, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.5)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, S, S)
  return tex(c, true)
}

/* -------------------------- marcas na areia -------------------------- */
/** atlas 2×1: [0] cratera de bola, [1] pegada. Cor escura/clara com alfa. */
export function makeMarks() {
  const S = 128
  const c = canvas(S * 3, S)
  const x = c.getContext('2d')!
  x.clearRect(0, 0, S * 3, S)
  // cratera: borda levantada clara, fundo sombreado (luz vinda de cima/esquerda)
  const cx = S / 2, cy = S / 2
  let g = x.createRadialGradient(cx, cy, S * 0.3, cx, cy, S * 0.5)
  g.addColorStop(0, 'rgba(255,244,215,0.5)')
  g.addColorStop(1, 'rgba(255,244,215,0)')
  x.fillStyle = g
  x.beginPath(); x.arc(cx, cy, S * 0.5, 0, Math.PI * 2); x.fill()
  g = x.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, S * 0.32)
  g.addColorStop(0, 'rgba(120,88,48,0.55)')
  g.addColorStop(0.7, 'rgba(110,80,44,0.4)')
  g.addColorStop(1, 'rgba(110,80,44,0)')
  x.fillStyle = g
  x.beginPath(); x.arc(cx, cy, S * 0.33, 0, Math.PI * 2); x.fill()
  x.fillStyle = 'rgba(255,248,225,0.35)'
  x.beginPath(); x.arc(cx + 10, cy + 10, S * 0.12, 0, Math.PI * 2); x.fill()
  // pegada (planta + dedos), apontando para +x
  const ox = S
  x.fillStyle = 'rgba(112,82,46,0.5)'
  x.beginPath(); x.ellipse(ox + 52, 64, 30, 15, 0, 0, Math.PI * 2); x.fill()
  x.beginPath(); x.ellipse(ox + 28, 64, 14, 12, 0, 0, Math.PI * 2); x.fill()
  const toes: [number, number, number][] = [[88, 52, 6], [92, 61, 5], [92, 69, 4.5], [89, 76, 4], [85, 82, 3.5]]
  for (const [tx, ty, tr] of toes) { x.beginPath(); x.arc(ox + tx, ty, tr, 0, Math.PI * 2); x.fill() }
  x.strokeStyle = 'rgba(255,245,220,0.35)'
  x.lineWidth = 3
  x.beginPath(); x.ellipse(ox + 48, 64, 40, 21, 0, 0, Math.PI * 2); x.stroke()
  // sulco: areia afundada por quem escorregou, com as bordas empurradas para os lados (em x segue o movimento)
  const sulco = x.createImageData(S, S), nz = makeNoise(19)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i / S * 2 - 1, v = j / S * 2 - 1
    const w = Math.abs(v) + (fbm(nz, i / S * 6, j / S * 3, 6, 3) - 0.5) * 0.35
    const ends = 1 - THREE.MathUtils.smoothstep(Math.abs(u), 0.45, 1)
    const fundo = 1 - THREE.MathUtils.smoothstep(w, 0.32, 0.56), borda = Math.exp(-(((w - 0.66) / 0.12) ** 2))
    const k = (j * S + i) * 4, claro = borda * 0.13 > fundo * 0.34
    sulco.data[k] = claro ? 240 : 112; sulco.data[k + 1] = claro ? 214 : 82; sulco.data[k + 2] = claro ? 164 : 46
    sulco.data[k + 3] = 255 * ends * Math.max(fundo * 0.34, borda * 0.13)
  }
  x.putImageData(sulco, S * 2, 0)
  const t = tex(c, true)
  return t
}

/* ------------------------------ ginásio ------------------------------ */
export interface PBRSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture }

/** piso de madeira em tábuas (veios, frestas, variação de tom, verniz irregular). Ladrilho de `tile` m. */
export function makeParquet(tile = 4, size = 1024): PBRSet {
  const S = size
  const r = rng(77)
  const n = makeNoise(31)
  const h = new Float32Array(S * S)
  const col = canvas(S)
  const x = col.getContext('2d')!
  const img = x.createImageData(S, S)
  const rough = canvas(S)
  const xr = rough.getContext('2d')!
  const rimg = xr.createImageData(S, S)
  const plankW = Math.round((0.11 / tile) * S) // tábuas de 11 cm
  const rows = Math.ceil(S / plankW)
  const offsets = Array.from({ length: rows }, () => r())
  const lens = Array.from({ length: rows }, () => 0.25 + r() * 0.2) // 1–1,8 m (em fração do ladrilho)
  const tones = Array.from({ length: 400 }, () => 0.82 + r() * 0.3)
  for (let j = 0; j < S; j++) {
    const row = Math.floor(j / plankW)
    const inRow = (j % plankW) / plankW
    for (let i = 0; i < S; i++) {
      const u = i / S
      const pos = (u + offsets[row]) / lens[row]
      const plank = Math.floor(pos)
      const fu = pos - plank
      const gap = inRow < 0.04 || fu < 0.006 ? 1 : 0
      const tone = tones[(row * 37 + plank * 11) % tones.length]
      // veios alongados ao longo da tábua
      const grain = fbm(n, u * 40 + row * 3.1, inRow * 3 + row * 7.7, 40, 4)
      const ring = 0.5 + 0.5 * Math.sin((grain * 9 + inRow * 2.5) * Math.PI)
      let m = tone * (0.86 + 0.14 * ring) * (gap ? 0.45 : 1)
      const k = (j * S + i) * 4
      img.data[k] = Math.min(255, 198 * m)
      img.data[k + 1] = Math.min(255, 142 * m)
      img.data[k + 2] = Math.min(255, 86 * m)
      img.data[k + 3] = 255
      h[j * S + i] = gap ? 0 : 0.6 + 0.1 * ring
      const rv = gap ? 255 : 70 + 40 * fbm(n, u * 6, j / S * 6, 6, 3) + 20 * ring
      rimg.data[k] = rimg.data[k + 1] = rimg.data[k + 2] = rv
      rimg.data[k + 3] = 255
    }
  }
  x.putImageData(img, 0, 0)
  xr.putImageData(rimg, 0, 0)
  return { map: tex(col, true), normalMap: tex(normalFromHeight(h, S, 3), false), roughnessMap: tex(rough, false) }
}

/** painéis acústicos ripados (parede) */
export function makeAcoustic(): PBRSet {
  const S = 512
  const h = new Float32Array(S * S)
  const c = canvas(S)
  const x = c.getContext('2d')!
  const img = x.createImageData(S, S)
  const n = makeNoise(5)
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const slat = (i % 32) / 32
      const groove = slat < 0.18 ? 1 : 0
      const panel = j % 256 < 3 ? 1 : 0
      const v = 0.8 + 0.08 * fbm(n, i / 64, j / 64, 8, 3)
      const m = groove || panel ? 0.45 : v
      const k = (j * S + i) * 4
      img.data[k] = 196 * m; img.data[k + 1] = 186 * m; img.data[k + 2] = 172 * m; img.data[k + 3] = 255
      h[j * S + i] = groove || panel ? 0 : 1
    }
  }
  x.putImageData(img, 0, 0)
  return { map: tex(c, true), normalMap: tex(normalFromHeight(h, S, 2), false) }
}

/** concreto (degraus da arquibancada, pilares) */
export function makeConcrete(): PBRSet {
  const S = 512
  const n = makeNoise(13)
  const r = rng(13)
  const h = new Float32Array(S * S)
  const c = canvas(S)
  const x = c.getContext('2d')!
  const img = x.createImageData(S, S)
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const f = fbm(n, i / S * 8, j / S * 8, 8, 5)
      const pit = r() < 0.004 ? 0.6 : 1
      const m = (0.72 + 0.2 * f) * pit
      const k = (j * S + i) * 4
      img.data[k] = 150 * m; img.data[k + 1] = 152 * m; img.data[k + 2] = 156 * m; img.data[k + 3] = 255
      h[j * S + i] = f * 0.6 + (pit < 1 ? -0.5 : 0)
    }
  }
  x.putImageData(img, 0, 0)
  return { map: tex(c, true), normalMap: tex(normalFromHeight(h, S, 2.5), false) }
}

/** faixa de LED de publicidade: textos genéricos em sequência (o deslocamento anima) */
export function makeLedBoard(items: { text: string; bg: string; fg: string }[]) {
  const W = 2048, H = 96
  const c = canvas(W, H)
  const x = c.getContext('2d')!
  const seg = W / items.length
  items.forEach((it, k) => {
    const g = x.createLinearGradient(k * seg, 0, k * seg, H)
    g.addColorStop(0, it.bg); g.addColorStop(1, '#000000')
    x.fillStyle = g
    x.fillRect(k * seg, 0, seg, H)
    x.fillStyle = it.fg
    let fs = 56
    do { x.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; fs -= 2 } while (x.measureText(it.text).width > seg * 0.84 && fs > 18)
    x.textAlign = 'center'; x.textBaseline = 'middle'
    x.fillText(it.text, k * seg + seg / 2, H / 2 + 2)
  })
  // grade de pixels do LED
  x.fillStyle = 'rgba(0,0,0,0.35)'
  for (let i = 0; i < W; i += 4) x.fillRect(i, 0, 1, H)
  for (let j = 0; j < H; j += 4) x.fillRect(0, j, W, 1)
  const t = tex(c, true)
  t.wrapS = THREE.RepeatWrapping
  return t
}

/** lona acolchoada da borda da caixa de areia, com letreiro */
export function makePadding(text: string, color = '#1d4fb8') {
  const c = canvas(1024, 128)
  const x = c.getContext('2d')!
  x.fillStyle = color
  x.fillRect(0, 0, 1024, 128)
  // costuras do acolchoado
  x.fillStyle = 'rgba(0,0,0,0.25)'
  for (let i = 0; i < 1024; i += 128) x.fillRect(i, 0, 3, 128)
  x.fillStyle = 'rgba(255,255,255,0.18)'
  x.fillRect(0, 6, 1024, 4)
  x.fillStyle = '#ffffff'
  x.font = '900 64px "Arial Black", Impact, sans-serif'
  x.textAlign = 'center'; x.textBaseline = 'middle'
  x.fillText(text, 512, 68)
  const t = tex(c, true)
  t.wrapS = THREE.RepeatWrapping
  return t
}
