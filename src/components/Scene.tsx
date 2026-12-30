import { Component, useEffect, useRef, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { Sky, Sea, Sand, Net, Props, useArena } from './World'
import { arenaById } from '../game/arenas'
import { Character } from './Character'
import { Ball } from './Ball'
import { HitRings, Puffs, SandMarks, WindParticles } from './Effects'
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { session } from '../game/session'
import { teamDir } from '../game/geom'
import { isFute, stepGame } from '../game/engine'
import { COURT, FIXED_DT, GAME_SPEED } from '../game/constants'
import { ALT } from '../game/altinha'
import { clearEdges, consumeAnyGpEdge, consumeEdge, consumeTouchEdge, GP, readHuman } from '../game/input'
import { clientTick, hostTick } from '../game/net'
import { maybeStartReplay, recordFrame, replay, skipReplay, stepReplay } from '../game/replay'
import { smoothBeforeLast, smoothBegin, smoothDraw, smoothReset } from '../game/smooth'
import { useHud } from '../game/store'
import { Gym } from './Gym'
import { GymDressing } from './GymDressing'
import { LandingMarker } from './Marker'
import { ServeMound } from './Serve'
import { Lineup } from './Lineup'
import { isTouch } from '../game/touch'
import { MiniTarget } from './MiniTarget'
import type { GameEvent } from '../game/types'
import { Ambience } from './Ambience'
import { Confetti } from './Party'
import { setSandBump } from '../game/sandDetail'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const smoothstep = (t: number) => t * t * (3 - 2 * t)
const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt))

/** Passo fixo de física (120 Hz) dirigido pelo useFrame. */
function GameLoop() {
  useFrame((_, delta) => {
    const g = session.g
    if (!g) return
    const hud = useHud.getState()
    // online (convidado): o motor roda no host; aqui só desenha o estado recebido
    if (session.remote) { clientTick(); clearEdges(); return }
    if (hud.paused && !g.demo) { clearEdges(); return }
    // menu e seleção de duplas: nada acontece no fundo (sem partida de demonstração)
    if (hud.screen !== 'game') { clearEdges(); return }
    // até 0,1 s por quadro: com fps baixo o jogo continua na velocidade certa (não fica em câmera lenta)
    let dt = Math.min(delta, 0.1)
    // o quadro anterior foi desenhado entre dois passos: volta ao estado verdadeiro
    smoothBegin(g)
    // replay em câmera lenta: motor pausado, quadros gravados tocando (Espaço/Enter/F/A pulam)
    if (replay.active) {
      if (consumeEdge('Space') || consumeEdge('Enter') || consumeEdge('KeyK') || consumeEdge('KeyF') || consumeAnyGpEdge(GP.A) || consumeTouchEdge()) skipReplay()
      else stepReplay(g, dt)
      clearEdges()
      if (!replay.active) hud.set({ replay: false })
      hostTick(dt)
      return
    }
    // câmera lenta (cortadas no modo TV)
    if (session.slowT > 0) { session.slowT -= dt; dt *= session.slowScale }
    dt *= GAME_SPEED
    if (!g.demo) {
      // cada pad humano lê os seus dispositivos (pads de convidados online chegam pela rede)
      session.devices.forEach((devs, i) => {
        if (devs.length && g.pads[i]) readHuman(g.pads[i], devs, i === session.servePad && session.serveCtrl ? session.serveCtrl : session.ctrl)
      })
    }
    clearEdges()
    if (g.hitStop > 0) { g.hitStop -= dt; hostTick(dt); smoothDraw(g, g.acc / FIXED_DT); return }
    g.acc += dt
    while (g.acc >= FIXED_DT) {
      if (g.acc < 2 * FIXED_DT) smoothBeforeLast(g)
      stepGame(g, FIXED_DT); g.acc -= FIXED_DT
    }
    recordFrame(g)
    if (maybeStartReplay(g)) { hud.set({ replay: true }); smoothReset() }
    hostTick(dt)
    if (!replay.active) smoothDraw(g, g.acc / FIXED_DT)
  }, -2)
  return null
}

/** limites da câmera dentro do ginásio (ver Gym.tsx) */
const GYM_CAM = { x: 29, zMin: -21, zMax: 31, yMax: 13.5 }

type Shot = 'roda' | 'saque' | 'rally' | 'ponto' | 'fundo' | 'replay' | 'diagonal'

/** câmera diagonal: alta, de 3/4, mostrando a quadra inteira (giro em volta do eixo Y e inclinação) */
const DIAG = { orbit: 0.32, el: 0.7 }

/**
 * Diretor de câmeras.
 *  - TV: corta para trás do sacador no saque, abre para a transmissão lateral no rali
 *    (enquadra os 4 jogadores + bola), dá "soco" de zoom e câmera lenta nas cortadas
 *    e orbita o ponto onde a bola caiu depois de cada ponto.
 *  - Lateral: só a transmissão lateral (sem cortes nem câmera lenta).
 *  - Fundo: atrás do seu time (só no modo contra a CPU).
 * O direcional é sempre relativo à câmera de controle (lateral ou fundo), nunca aos
 * cortes do modo TV, para o jogador não se perder quando a câmera troca.
 */
function CameraRig() {
  const { camera, size } = useThree()
  const st = useRef({
    pos: new THREE.Vector3(1, 5, 18), look: new THREE.Vector3(0, 1.5, 0),
    wantPos: new THREE.Vector3(), wantLook: new THREE.Vector3(),
    cx: 0, cy: 1.5, cz: 0, dist: 18, punch: 0, shot: 'rally' as Shot, cut: true, orbit0: 0,
  })
  useEffect(() => { camera.position.set(1, 5, 18) }, [camera])
  useEffect(() => {
    const on = (e: GameEvent) => {
      const s = st.current
      const g = session.g
      const tv = useHud.getState().camMode === 'tv'
      if (e.type === 'hit' && e.power) {
        s.punch = 1
        if (tv && g && !g.demo) { session.slowT = 0.25; session.slowScale = 0.45 }
        // nas outras câmeras, só no Shark e bem curta: o corpo virado no ar passa rápido demais para ver
        // (online não: o tempo é de todos)
        else if (e.power >= 1 && g && !g.demo && useHud.getState().net === 'off') { session.slowT = 0.14; session.slowScale = 0.55 }
      }
      if (e.type === 'point') s.punch = Math.max(s.punch, 0.35)
      if (e.type === 'ready') s.cut = true
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  useFrame((state, dtRaw) => {
    const g = session.g
    if (!g) return
    const hud = useHud.getState()
    if (hud.screen === 'select') return // a câmera é da escalação (Lineup)
    const dt = Math.min(dtRaw, 0.05)
    const cam = camera as THREE.PerspectiveCamera
    if (cam.view?.enabled) cam.clearViewOffset()
    if (hud.screen === 'menu') {
      // menu: quadra vazia, câmera baixa passeando devagar sobre a areia
      const t = state.clock.elapsedTime
      const a = 0.55 + Math.sin(t * 0.035) * 0.45
      const want = new THREE.Vector3(Math.sin(a) * 13, 1.5 + Math.sin(t * 0.06) * 0.25, Math.cos(a) * 13)
      cam.position.lerp(want, 1 - Math.exp(-dt * 1.5))
      cam.lookAt(Math.sin(t * 0.03) * 2, 1.6, 0)
      return
    }
    const s = st.current
    const b = g.ball
    const fute = isFute(g)
    // "fundo" (atrás do seu time) só faz sentido com humanos de um time só
    const solo = !g.demo && !g.players.some((p) => p.team === 1 && p.pad >= 0)
    const mode = hud.camMode === 'fundo' && !solo ? 'lateral' : g.demo ? 'tv' : hud.camMode

    // câmera de controle: base fixa para o direcional
    if (mode === 'fundo') { const d0 = teamDir(0); session.ctrl = { rx: 0, rz: d0, fx: d0, fz: 0 } }
    else if (mode === 'diagonal') {
      // direita e "para cima" da tela no plano da quadra, girados com a câmera
      const o = DIAG.orbit
      session.ctrl = { rx: Math.cos(o), rz: -Math.sin(o), fx: -Math.sin(o), fz: -Math.cos(o) }
    } else session.ctrl = { rx: 1, rz: 0, fx: 0, fz: -1 }
    // celular: para cima no analógico é sempre para cima na tela, também no saque visto por trás do sacador
    if (isTouch) session.ctrl = { ...session.view }
    // mirando o saque no plano de TV (câmera atrás do sacador): esquerda/direita da tela
    // movem a mira; o sacador está parado, então trocar a base não desorienta
    // (só para o pad de quem saca: os outros jogadores continuam no plano de controle)
    const sv = g.players[g.serverId]
    session.serveCtrl = null
    session.servePad = -1
    // (vale para todas as câmeras menos a de fundo: no saque elas vão para trás do sacador)
    if (mode !== 'fundo' && fute && !g.demo && g.phase === 'ready' && sv && !sv.cpu && sv.pad >= 0) {
      const d = teamDir(sv.team)
      session.serveCtrl = { rx: 0, rz: d, fx: d, fz: 0 }
      session.servePad = sv.pad
    }

    // ---------------------------------------------- escolhe o plano
    let shot: Shot = 'rally'
    if (mode === 'fundo') shot = 'fundo'
    else if (mode === 'diagonal') shot = 'diagonal'
    // saque: em qualquer câmera (menos a de fundo) a cena vem de trás do sacador
    if (mode !== 'fundo' && mode !== 'tv' && fute && !g.demo && g.phase === 'ready') shot = 'saque'
    else if (mode === 'tv' && fute) {
      if (g.phase === 'ready' || (g.phase === 'play' && g.rallyHits === 0)) shot = 'saque'
      else if (g.phase === 'point' && g.phaseT > 0.35) shot = 'ponto'
    }
    if (g.alt) { shot = 'roda'; const o = ALT.orbit; session.ctrl = { rx: Math.cos(o), rz: -Math.sin(o), fx: -Math.sin(o), fz: -Math.cos(o) } }
    // replay: câmera baixa atrás da linha de fundo do lado onde a bola caiu
    if (replay.active) shot = 'replay'
    if (shot === 'replay' && s.shot !== 'replay') s.cut = true
    if (shot === 'ponto' && s.shot !== 'ponto') {
      s.orbit0 = Math.atan2(s.pos.x - g.lastLand.x, s.pos.z - g.lastLand.z)
    }
    s.shot = shot

    // ---------------------------------------------- enquadramento lateral (transmissão)
    const aspect = size.width / size.height
    const vfov = (cam.fov * Math.PI) / 180
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect)
    const bx = clamp(b.x, -12, 12)
    let minX = bx - 0.4, maxX = bx + 0.4, sz = clamp(b.z, -6, 6)
    for (const p of g.players) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); sz += p.z }
    sz /= g.players.length + 1
    const halfW = clamp((maxX - minX) / 2 + 2.4, 5.6, 14)
    const top = Math.max(2.5, Math.min(b.y, 10) + 0.9)
    const halfH = top / 2 + 0.7
    // enquadramento mais fechado (câmera mais perto dos jogadores)
    let dist = clamp(Math.max(halfW / Math.tan(hfov / 2), halfH / Math.tan(vfov / 2)) * 0.82, 8, 34)
    s.punch = Math.max(0, s.punch - dt * 2.2)
    dist *= 1 - 0.1 * s.punch * s.punch
    s.cx = damp(s.cx, (minX + maxX) / 2, 2.2, dt)
    s.cy = damp(s.cy, top / 2, 1.8, dt)
    s.cz = damp(s.cz, clamp(sz, -2.5, 2.5) * 0.6, 1.5, dt)
    s.dist = damp(s.dist, dist, 1.6, dt)

    const t = state.clock.elapsedTime
    let lambda = 4
    // saque: começa com a câmera aberta (quadra inteira) e vai aproximando em ~1,6 s
    const zin = fute && g.phase === 'ready' && !g.demo ? smoothstep(clamp(g.phaseT / 1.6, 0, 1)) : 1
    const far = 1 - zin
    if (shot === 'roda') {
      // altinha: baixa e perto da roda, com o mar ao fundo; abre um pouco quando a bola sobe
      const o = ALT.orbit + Math.sin(t * 0.12) * 0.07, el = 0.27
      // a subida é prevista pela altura máxima: a câmera abre junto com a levantada, sem correr atrás
      const up = clamp(((b.vy > 0 ? b.y + (b.vy * b.vy) / (2 * g.gravity) : b.y) - 3.4) / 1.4, 0, 1)
      const d = Math.max(9.6 + 2 * up, 3.7 / Math.tan(hfov / 2)) * (1 - 0.09 * s.punch * s.punch)
      const ly = 1.45 + 0.9 * up
      s.wantLook.set(clamp(b.x, -3, 3) * 0.12, ly, clamp(b.z, -3, 3) * 0.12)
      s.wantPos.set(Math.sin(o) * Math.cos(el) * d, ly + Math.sin(el) * d, Math.cos(o) * Math.cos(el) * d)
      lambda = 2.6
    } else if (shot === 'replay') {
      const side = g.lastLand.x >= 0 ? 1 : -1
      s.wantPos.set(side * (COURT.halfW + 5.5), 1.25, clamp(g.lastLand.z * 0.35, -2.5, 2.5))
      s.wantLook.set(clamp(b.x, -9, 9), Math.max(0.9, Math.min(b.y, 6) * 0.75), clamp(b.z, -5, 5) * 0.8)
      lambda = 7
    } else if (shot === 'saque') {
      // por trás do sacador (quase alinhada com ele), olhando a quadra adversária: começa
      // longe e alta lá atrás e vem chegando até as costas dele
      const sv = g.players[g.serverId] ?? g.players[0]
      const dir = teamDir(sv.team)
      const side = sv.z >= 0 ? 1 : -1
      // (nunca passa de 15,5 m do centro: além disso entram as arquibancadas e a torcida)
      const bx = clamp(sv.x - dir * (6 + 10 * far), -COURT.halfW - 7.5, COURT.halfW + 7.5)
      s.wantPos.set(bx, 3.9 + 6 * far, sv.z + side * (1.4 + 1.2 * far))
      s.wantLook.set(dir * 1.5, 0.5, sv.z * 0.15)
      lambda = 3
    } else if (shot === 'ponto') {
      // órbita lenta em volta de onde a bola caiu
      const a = s.orbit0 + (g.phaseT - 0.35) * 0.45
      const L = g.lastLand
      s.wantPos.set(L.x + Math.sin(a) * 8, 3.4, L.z + Math.cos(a) * 8)
      s.wantLook.set(L.x, 0.9, L.z)
      lambda = 1.6
    } else if (shot === 'diagonal') {
      // alta e de 3/4: acompanha a bola de leve, sem cortes, quadra inteira sempre à vista
      const o = DIAG.orbit, el = DIAG.el + 0.15 * far
      // mais perto da quadra e seguindo mais a bola (o lado da jogada enche a tela);
      // no começo do saque fica aberta e aproxima
      const d = clamp(s.dist * 0.75, 13, 18.5) * (1 + 0.8 * far)
      // centro puxado para o lado da bola: quem vai jogar a bola fica sempre no quadro
      const tx = clamp(s.cx * 0.2 + clamp(b.x, -9, 9) * 0.45, -5.5, 5.5) * zin
      const tz = clamp(b.z, -4, 4) * 0.25
      const ty = 0.6 + Math.min(b.y, 8) * 0.06
      s.wantPos.set(tx + Math.sin(o) * Math.cos(el) * d, ty + Math.sin(el) * d, tz + Math.cos(o) * Math.cos(el) * d)
      s.wantLook.set(tx, ty, tz)
      s.wantPos.x += s.punch * 0.4
      lambda = 2.4
    } else if (shot === 'fundo') {
      // atrás do time do J1 (time 0), acompanhando a bola; espelhada quando as duplas viram a quadra
      const d0 = teamDir(0)
      const bxx = clamp(b.x * d0, -9, 9), bz = clamp(b.z * d0, -5, 5)
      s.wantPos.set((-COURT.halfW - 9.5 + Math.max(0, bxx) * 0.25 + s.punch * 1.2) * d0, 6.6 + Math.min(b.y, 8) * 0.15, bz * 0.3 * d0)
      s.wantLook.set((bxx * 0.45 + 2.2) * d0, 1.6 + Math.min(b.y, 8) * 0.12, bz * 0.4 * d0)
      lambda = 3.2
    } else {
      const orbit = g.demo ? Math.sin(t * 0.18) * 0.35 : 0.12 // leve 3/4 para dar profundidade
      const el = 0.36 // ~21° de inclinação
      const lookY = Math.max(1.05, s.cy * 0.8)
      const dd = s.dist * (1 + 0.6 * far) // aberta no começo do saque
      s.wantPos.set(
        s.cx + Math.sin(orbit) * dd,
        lookY + Math.sin(el) * dd,
        s.cz + Math.cos(orbit) * Math.cos(el) * dd,
      )
      s.wantLook.set(s.cx, lookY, s.cz)
      lambda = s.shot === 'rally' ? 6 : 4
    }

    if (arenaById(hud.arena).base === 'ginasio') {
      s.wantPos.x = clamp(s.wantPos.x, -GYM_CAM.x, GYM_CAM.x)
      s.wantPos.z = clamp(s.wantPos.z, GYM_CAM.zMin, GYM_CAM.zMax)
      s.wantPos.y = Math.min(s.wantPos.y, GYM_CAM.yMax)
    }

    // corte seco no início de cada ponto (modo TV); nos demais, transição suave
    if (s.cut) {
      s.cut = false
      if (shot === 'roda' || shot === 'saque' || shot === 'replay' || ((shot === 'diagonal' || shot === 'rally') && g.phase === 'ready')) { s.pos.copy(s.wantPos); s.look.copy(s.wantLook) }
    }
    const k = 1 - Math.exp(-lambda * dt)
    s.pos.lerp(s.wantPos, k)
    s.look.lerp(s.wantLook, k)

    const sh = g.shake * 0.2
    cam.position.set(
      s.pos.x + (Math.random() - 0.5) * sh,
      s.pos.y + (Math.random() - 0.5) * sh,
      s.pos.z,
    )
    cam.lookAt(s.look)
    // celular deitado: a jogada sobe e vai um pouco para a esquerda, fora de baixo dos polegares
    if (isTouch && size.height < 480 && hud.screen === 'game' && !g.demo && !replay.active) cam.setViewOffset(size.width, size.height, size.width * 0.045, size.height * 0.07, size.width, size.height)
    {
      const fx = s.look.x - s.pos.x, fz = s.look.z - s.pos.z, fl = Math.hypot(fx, fz) || 1
      session.view = { fx: fx / fl, fz: fz / fl, rx: -fz / fl, rz: fx / fl }
    }
  })
  return null
}

function Players() {
  const mode = useHud((h) => h.mode)
  // os times de 4 da carreira têm mais gente em quadra
  const extras = useHud((h) => (h.screen === 'game' && h.side > 2 ? h.side * 2 - 4 : 0))
  const n = mode.startsWith('fute') || mode === 'altinha' ? 4 + extras : 2
  return (
    <>
      {Array.from({ length: n }, (_, i) => <Character key={`${mode}-${i}`} index={i} />)}
    </>
  )
}

/**
 * Modo alto com a imagem toda preta (o pós-processamento falha em algumas GPUs, sem erro nenhum): cai para o
 * leve sozinho. Só montado no alto: um useFrame com prioridade desliga o desenho automático da cena.
 */
function BlackGuard() {
  const st = useRef({ next: 0, black: 0, px: new Uint8Array(4) })
  useFrame(({ gl, clock }) => {
    const s = st.current
    if (clock.elapsedTime < s.next || document.hidden) return
    s.next = clock.elapsedTime + 1
    const c = gl.getContext(), w = c.drawingBufferWidth, h = c.drawingBufferHeight
    if (gl.getRenderTarget()) return
    let max = 0
    for (let i = 0; i < 12; i++) {
      c.readPixels(Math.floor(w * (0.12 + 0.25 * (i % 4))), Math.floor(h * (0.2 + 0.3 * Math.floor(i / 4))), 1, 1, c.RGBA, c.UNSIGNED_BYTE, s.px)
      max = Math.max(max, s.px[0], s.px[1], s.px[2])
    }
    s.black = max < 3 ? s.black + 1 : 0
    if (s.black >= 3) {
      console.warn('[gráficos] imagem preta no modo alto: mudando para o leve')
      useHud.getState().set({ graphics: 'leve' })
      try { localStorage.setItem('futevolei-3d-graficos', 'leve') } catch { /* ignore */ }
    }
    if (max >= 3) s.next = clock.elapsedTime + 5 // está desenhando: confere só de vez em quando
  }, 2)
  return null
}

/** Qualidade gráfica: no modo alto o tone mapping ACES fica no pós-processamento. */
function Graphics() {
  const graphics = useHud((h) => h.graphics)
  const { gl } = useThree()
  useEffect(() => {
    gl.toneMapping = graphics === 'alto' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping
    gl.toneMappingExposure = 1.05
    setSandBump(graphics === 'alto')
  }, [gl, graphics])
  if (graphics !== 'alto') return null
  return (
    <>
    <BlackGuard />
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO halfRes quality="performance" aoRadius={1.1} distanceFalloff={0.5} intensity={2.2} color={new THREE.Color('#3a2a18')} />
      <Bloom mipmapBlur intensity={0.3} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
      <Vignette offset={0.3} darkness={0.45} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      {/* o ACES já satura o vermelho e a pele: aqui volta um pouco, para as cores ficarem como nas artes */}
      <HueSaturation saturation={-0.09} />
      <BrightnessContrast brightness={0.012} contrast={0.02} />
      <SMAA />
    </EffectComposer>
    </>
  )
}

/**
 * Sobe para o modo alto só com uma GPU dedicada reconhecida e fora do celular (sem preferência salva). O Brave
 * e outros navegadores embaralham o nome da GPU: um nome desconhecido fica no leve, que roda em qualquer aparelho.
 */
function detectTier(gl: THREE.WebGLRenderer) {
  try {
    if (localStorage.getItem('futevolei-3d-graficos')) return
    const ctx = gl.getContext()
    const ext = ctx.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    const strong = /nvidia|geforce|quadro|radeon|\bamd\b|intel.*\barc\b|apple m\d/i.test(name) && !/llvmpipe|swiftshader|basic render/i.test(name)
    // o alto desenha em ponto flutuante: sem a extensão a imagem sai preta
    const hdr = !!(ctx.getExtension('EXT_color_buffer_float') || ctx.getExtension('EXT_color_buffer_half_float'))
    useHud.getState().set({ graphics: strong && hdr && !isTouch ? 'alto' : 'leve' })
  } catch { /* ignore */ }
}

/** Se a GPU reiniciar (context lost), cai para o modo leve e recria a cena. */
function onCreated({ gl }: { gl: THREE.WebGLRenderer }) {
  detectTier(gl)
  const el = gl.domElement
  el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    const h = useHud.getState()
    h.set({ gl: 'perdido', graphics: 'leve', paused: h.screen === 'game' ? true : h.paused })
    try { localStorage.setItem('futevolei-3d-graficos', 'leve') } catch { /* ignore */ }
  })
  el.addEventListener('webglcontextrestored', () => {
    const h = useHud.getState()
    h.set({ gl: 'ok', glEpoch: h.glEpoch + 1 })
  })
}

/** Falha ao criar o WebGL: mostra instruções em vez de tela vazia. */
class GLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) {
    console.error('[WebGL] não foi possível iniciar a cena 3D:', e)
    useHud.getState().set({ gl: 'falhou' })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/95 p-6 text-white">
        <div className="max-w-lg rounded-2xl bg-slate-800 p-6 text-center shadow-2xl ring-1 ring-white/10">
          <div className="arcade-text mb-2 text-2xl text-yellow-300">A placa de vídeo não respondeu</div>
          <p className="mb-3 text-sm text-white/85">O navegador não conseguiu iniciar o WebGL (gráficos 3D). Isso costuma acontecer depois que a GPU travou algumas vezes — o navegador desliga o 3D até ser reiniciado.</p>
          <ol className="mb-4 list-decimal space-y-1 pl-6 text-left text-sm text-white/85">
            <li><b>Feche o navegador por completo</b> (todas as janelas) e abra de novo.</li>
            <li>Confira se “Usar aceleração de gráficos quando disponível” está ativado nas configurações do sistema do navegador.</li>
            <li>O jogo vai abrir no modo de gráficos <b>Leve</b>.</li>
          </ol>
          <button
            className="rounded-full bg-yellow-300 px-6 py-2 font-black text-slate-900"
            onClick={() => {
              try { localStorage.setItem('futevolei-3d-graficos', 'leve') } catch { /* ignore */ }
              const h = useHud.getState()
              h.set({ gl: 'ok', graphics: 'leve', glEpoch: h.glEpoch + 1 })
              this.setState({ failed: false })
            }}
          >
            Tentar de novo
          </button>
        </div>
      </div>
    )
  }
}

/** Aviso enquanto a GPU reinicia. */
function GLLostNotice() {
  const gl = useHud((h) => h.gl)
  if (gl !== 'perdido') return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-24 z-40 flex justify-center">
      <div className="rounded-xl bg-black/70 px-4 py-2 text-sm font-bold text-white">A placa de vídeo reiniciou — voltando no modo de gráficos Leve…</div>
    </div>
  )
}

export default function Scene() {
  const epoch = useHud((h) => h.glEpoch)
  const graphics = useHud((h) => h.graphics)
  return (
    <GLBoundary key={epoch}>
      <GLLostNotice />
      <SceneCanvas dpr={graphics === 'alto' ? 1.25 : isTouch ? 1.5 : 1} />
    </GLBoundary>
  )
}

function SceneCanvas({ dpr }: { dpr: number }) {
  const arena = arenaById(useHud((h) => h.arena))
  return (
    <Canvas
      shadows="soft"
      dpr={[1, dpr]}
      camera={{ fov: 38, near: 0.1, far: 1200, position: [3, 5.6, 18] }}
      gl={{ antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }}
      onCreated={onCreated}
    >
      {arena.base === 'ginasio' ? <><Gym key={arena.id} /><GymDressing /></> : <Beach key={arena.id} />}
      <CourtNet />
      <Match />
      <SandMarks />
      <Puffs />
      <HitRings />
      <Confetti />
      <Graphics />
      <GameLoop />
      <CameraRig />
    </Canvas>
  )
}

/** a rede sai de cena na seleção de duplas (o poste cortava a tela no meio) */
function CourtNet() {
  return useHud((h) => h.screen === 'select') ? null : <Net />
}

/** partida (jogadores, bola, marcadores) ou, na seleção de duplas, a escalação em 3D */
function Match() {
  const screen = useHud((h) => h.screen)
  if (screen === 'select') return <Lineup />
  if (screen === 'menu') return null
  return (
    <>
      <Players />
      <Ball />
      <LandingMarker />
      <ServeMound />
      <MiniTarget />
    </>
  )
}

/** Cenário de praia (clima da arena: dia, pôr do sol ou noite com refletores) */
function Beach() {
  const th = useArena()
  const L = th.light
  return (
    <>
      <fog attach="fog" args={th.fog} />
      <ambientLight intensity={L.amb} color={L.ambColor} />
      <hemisphereLight args={[L.hemiSky, L.hemiGround, L.hemi]} />
      {/* luz principal, com sombras */}
      <directionalLight
        position={L.sunPos}
        intensity={L.sun}
        color={L.sunColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-near={1}
        shadow-camera-far={80}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      {/* recorte dourado do sol atrás (o mesmo que brilha no mar): destaca as silhuetas */}
      <directionalLight position={[-18, 11, -40]} intensity={L.rim} color={L.rimColor} />
      {th.flood && <Floodlights />}
      {th.vento > 0 && <WindParticles />}
      <Sky />
      <Sea />
      <Sand />
      <Props />
      <Ambience />
    </>
  )
}

/** refletores da praia à noite: 4 torres nos cantos com luz forte sobre a quadra */
function Floodlights() {
  const towers: [number, number][] = [[-13, 9], [13, 9], [-13, -9], [13, -9]]
  return (
    <group>
      {towers.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 6, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.18, 12, 8]} />
            <meshStandardMaterial color="#9aa3ad" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[0, 12.2, 0]} rotation={[0, Math.atan2(-x, -z), 0]}>
            <boxGeometry args={[1.8, 1.0, 0.25]} />
            <meshStandardMaterial color="#222" emissive="#fff6d8" emissiveIntensity={3} />
          </mesh>
          {/* poça de luz na quadra que cai nas bordas (antes os 4 refletores somados deixavam tudo como dia) */}
          <spotLight position={[0, 12, 0]} angle={0.62} penumbra={0.85}
            intensity={300} distance={60} decay={1.6} color="#fff4dc" />
        </group>
      ))}
    </group>
  )
}
