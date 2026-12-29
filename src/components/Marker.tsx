/**
 * Marcador de queda: anel no chão onde a bola vai cair (mecânica clássica dos jogos
 * de vôlei arcade, essencial para ler a profundidade numa quadra 3D).
 * Cor do time do lado em que a bola cai; vermelho quando vai cair fora.
 * Encolhe conforme a bola se aproxima do chão.
 */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { BALL_R, TEAMS } from '../game/constants'
import { ballAt, inCourt, isFuteMode, predict, teamDir } from '../game/geom'
import { blockSpot } from '../game/engine'
import { padOnline } from '../game/net'
import type { Game } from '../game/types'
import { ALT } from '../game/altinha'

const ORANGE = new THREE.Color('#ff8a2a')
/** pontos da faixa da trajetória na areia */
const TRAIL_N = 40
/** largura da faixa (m): fina perto da bola, larga perto da queda */
const TRAIL_W = [0.18, 0.6]

/**
 * Trajetória na areia: faixa no chão seguindo a projeção do caminho da bola (já com vento,
 * então ela curva) desde onde a bola está até onde vai cair. Transparente perto da bola e
 * forte perto da queda, na cor do lado onde a bola cai.
 */
function SandTrail() {
  const mesh = useRef<THREE.Mesh>(null)
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 4), 4))
    const idx: number[] = []
    for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    g.setIndex(idx)
    return g
  }, [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), [])
  const col = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const g = session.g
    const m = mesh.current
    if (!g || !m) return
    const b = g.ball
    const pr = g.phase === 'play' ? predict(b, g.gravity, BALL_R) : null
    m.visible = !!pr && b.y > BALL_R + 0.3 && pr.t > 0.12 && !g.alt
    if (!pr || !m.visible) return
    col.set(!isFuteMode(g) ? '#ffd23f' : !inCourt(pr.x, pr.z) ? '#ff4040' : TEAMS[pr.x * teamDir(0) < 0 ? 0 : 1].color)
    // puxa a cor para o laranja da areia (como uma marca pintada, não um neon)
    col.lerp(ORANGE, 0.5)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const cl = geo.attributes.color as THREE.BufferAttribute
    let px = b.x, pz = b.z
    for (let i = 0; i < TRAIL_N; i++) {
      const u = i / (TRAIL_N - 1)
      const p = u === 1 ? { x: pr.x, z: pr.z } : ballAt(b, g.gravity, pr.t * u)
      // direção local para abrir a largura
      const n = i < TRAIL_N - 1 ? ballAt(b, g.gravity, pr.t * Math.min(1, u + 1 / (TRAIL_N - 1))) : { x: 2 * p.x - px, z: 2 * p.z - pz }
      let dx = n.x - p.x, dz = n.z - p.z
      const dl = Math.hypot(dx, dz) || 1
      dx /= dl; dz /= dl
      const w = (TRAIL_W[0] + (TRAIL_W[1] - TRAIL_W[0]) * u) / 2
      pos.setXYZ(i * 2, p.x - dz * w, 0.03, p.z + dx * w)
      pos.setXYZ(i * 2 + 1, p.x + dz * w, 0.03, p.z - dx * w)
      const a = 0.2 + 0.6 * u * u
      cl.setXYZW(i * 2, col.r, col.g, col.b, a)
      cl.setXYZW(i * 2 + 1, col.r, col.g, col.b, a)
      px = p.x; pz = p.z
    }
    pos.needsUpdate = true
    cl.needsUpdate = true
    geo.computeBoundingSphere()
  })
  return <mesh ref={mesh} geometry={geo} material={mat} visible={false} renderOrder={9} frustumCulled={false} />
}

export function LandingMarker() {
  return (
    <>
      <SandTrail />
      <LandingRing />
      <TimingRing />
      {[0, 1, 2, 3].map((n) => <BlockRing key={n} n={n} />)}
      {[0, 1, 2, 3].map((n) => <AimTarget key={n} n={n} />)}
      <AttackPath />
    </>
  )
}

function LandingRing() {
  const grp = useRef<THREE.Group>(null)
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.9, depthWrite: false }), [])
  const dotMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.35, depthWrite: false }), [])

  useFrame(() => {
    const g = session.g
    const o = grp.current
    if (!g || !o) return
    const b = g.ball
    const pr = g.phase === 'play' ? predict(b, g.gravity, BALL_R) : null
    o.visible = !!pr && b.y > BALL_R + 0.3 && !g.alt
    if (!pr || !o.visible) return
    o.position.set(pr.x, 0.035, pr.z)
    const s = 0.55 + Math.min(1.1, pr.t * 0.7)
    o.scale.set(s, s, s)
    const col = !isFuteMode(g) ? '#ffd23f' : !inCourt(pr.x, pr.z) ? '#ff4040' : TEAMS[pr.x * teamDir(0) < 0 ? 0 : 1].color
    ringMat.color.set(col)
    dotMat.color.set(col)
    ringMat.opacity = 0.55 + 0.4 * Math.abs(Math.sin(g.time * 8))
  })

  return (
    <group ref={grp} visible={false} renderOrder={3}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={ringMat} renderOrder={10}>
        <ringGeometry args={[0.42, 0.56, 36]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={dotMat} renderOrder={10}>
        <circleGeometry args={[0.16, 20]} />
      </mesh>
    </group>
  )
}

/**
 * Tempo do toque na altinha: um anel fecha sobre o círculo fixo embaixo da bola e encosta nele no
 * instante do contato. Verde = solte agora. Para os companheiros fica só o círculo, discreto.
 */
function TimingRing() {
  const grp = useRef<THREE.Group>(null), outer = useRef<THREE.Mesh>(null)
  const base = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false }), [])
  const move = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, depthWrite: false }), [])
  useFrame(() => {
    const g = session.g, o = grp.current
    if (!o) return
    const s = g?.alt
    o.visible = !!s && g.phase === 'play' && s.recv >= 0
    if (!g || !s || !o.visible) return
    const pl = s.plan
    const pr = pl ? { x: 0, z: 0, t: Math.max(0, pl.tc - g.time) } : predict(g.ball, g.gravity, 0.62)
    if (!pr) { o.visible = false; return }
    const at = pl ? ballAt(g.ball, g.gravity, pr.t) : pr
    const mine = g.players[s.recv].pad >= 0
    o.position.set(at.x, 0.04, at.z)
    const now = mine && pr.t <= ALT.perfect
    base.color.set(now ? '#3bff7a' : mine ? '#ffd23f' : '#ffffff')
    base.opacity = mine ? 0.9 : 0.3
    move.color.set(now ? '#3bff7a' : pr.t <= ALT.good ? '#d8ff5a' : '#ffffff')
    move.opacity = mine ? 0.95 : 0
    if (outer.current) { const k = 1 + pr.t * 2.1; outer.current.scale.set(k, k, 1) }
  })
  return (
    <group ref={grp} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={base} renderOrder={10}><ringGeometry args={[0.36, 0.42, 48]} /></mesh>
      <mesh ref={outer} rotation={[-Math.PI / 2, 0, 0]} material={move} renderOrder={11}><ringGeometry args={[0.42, 0.47, 48]} /></mesh>
    </group>
  )
}

/** n-ésimo humano que joga nesta tela (no online o alvo e o círculo do adversário não aparecem para você) */
function localHuman(g: Game, n: number) {
  let k = 0
  for (const p of g.players) {
    if (p.cpu || p.pad < 0) continue
    if (session.remote ? p.pad !== padOnline(0) && p.pad !== padOnline(1) : !session.devices[p.pad]?.length) continue
    if (k++ === n) return p
  }
  return null
}

/**
 * Círculo azul do bloqueio: aparece colado na rede, na frente de onde sai o ataque
 * adversário, para o humano que pode bloquear. Segurando K/J ele fica mais forte.
 */
function BlockRing({ n }: { n: number }) {
  const ring = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#3fa9ff', transparent: true, opacity: 0.8, depthWrite: false }), [])
  useFrame(() => {
    const g = session.g
    const m = ring.current
    if (!m) return
    m.visible = false
    if (!g || g.demo) return
    const p = localHuman(g, n), sp = p && blockSpot(g, p)
    if (!p || !sp) return
    const on = p.blockMode !== 'none'
    m.visible = true
    m.position.set(sp.x, 0.04, sp.z)
    const k = on ? 1.15 : 1 + Math.sin(g.time * 9) * 0.08
    m.scale.set(k, k, 1)
    mat.opacity = on ? 0.95 : 0.65
  })
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4} visible={false} material={mat}>
      <ringGeometry args={[0.45, 0.62, 36]} />
    </mesh>
  )
}

/**
 * Alvo do golpe: onde o humano está mandando a bola (move com o direcional enquanto
 * carrega a força). Cor da força: amarelo → vermelho.
 */
function AimTarget({ n }: { n: number }) {
  const grp = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }), [])
  const yel = useMemo(() => new THREE.Color('#ffd23f'), [])
  const red = useMemo(() => new THREE.Color('#ff2a2a'), [])
  useFrame(() => {
    const g = session.g
    const m = grp.current
    if (!m) return
    m.visible = false
    if (!g || g.demo || g.phase !== 'play') return
    const p = localHuman(g, n)
    if (!p || p.tgtSerial !== g.touchSerial || p.intent === 'none' || p.intentSerial !== g.touchSerial) return
    m.visible = true
    m.position.set(p.tgtX, 0.05, p.tgtZ)
    const k = 1 + Math.sin(g.time * 10) * 0.06
    m.scale.set(k, 1, k)
    mat.color.copy(yel).lerp(red, p.charge)
  })
  return (
    <group ref={grp} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={13} material={mat}>
        <ringGeometry args={[0.55, 0.78, 32]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={13} material={mat}>
        <planeGeometry args={[2, 0.13]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} renderOrder={13} material={mat}>
        <planeGeometry args={[2, 0.13]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={13} material={mat}>
        <circleGeometry args={[0.09, 12]} />
      </mesh>
    </group>
  )
}

/**
 * Caminho do ataque: com um ataque (Shark, cabeçada, saque viagem) vindo para um time com
 * jogador humano, uma trilha de bolinhas mostra no ar por onde a bola vai passar até cair —
 * dá tempo de ler e chegar na defesa.
 */
const PATH_N = 26
function AttackPath() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff5a3c', transparent: true, opacity: 0.85, depthWrite: false }), [])
  const geo = useMemo(() => new THREE.SphereGeometry(0.07, 8, 6), [])
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  useFrame(() => {
    const g = session.g
    const im = mesh.current
    if (!im) return
    im.count = 0
    if (!g || g.demo || g.phase !== 'play' || !isFuteMode(g)) return
    const b = g.ball
    const atk = g.lastTouch >= 0 && b.power > 0.3 && g.players.some((p) => p.team !== g.lastTouch && !p.cpu && p.pad >= 0)
    if (!atk) return
    const pr = predict(b, g.gravity, BALL_R)
    if (!pr || pr.t < 0.05) return
    let n = 0
    for (let i = 1; i <= PATH_N; i++) {
      const t = (pr.t * i) / PATH_N
      const q = ballAt(b, g.gravity, t)
      const s = 0.7 + 0.6 * (i / PATH_N) // maior perto da queda
      m4.makeScale(s, s, s).setPosition(q.x, Math.max(q.y, BALL_R), q.z)
      im.setMatrixAt(n++, m4)
    }
    im.count = n
    im.instanceMatrix.needsUpdate = true
    mat.opacity = 0.55 + 0.35 * Math.abs(Math.sin(g.time * 8))
  })
  return <instancedMesh ref={mesh} args={[geo, mat, PATH_N]} frustumCulled={false} renderOrder={6} />
}
