import { Suspense, useCallback, useMemo, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { humanArmed, isFute } from '../game/engine'
import { predict, teamDir } from '../game/geom'
import { isTouch } from '../game/touch'
import { replay } from '../game/replay'
import { BONE, HIPS_Y, RIG_SCALE, S, SIZE, boneList } from '../game/rig'
import { useHud } from '../game/store'
import { CHARGE, TEAMS } from '../game/constants'
import { matchChars } from '../game/characters'
import { ModelBoundary, PlayerModel } from './PlayerModel'
import { makeSoftDot, makeSoftRing } from '../game/proctex'
import { TRICKS } from '../game/manobras'

let dotTex: THREE.Texture | null = null, ringTex: THREE.Texture | null = null
/** selos de texto da altinha (nome da manobra e pontos), criados uma vez cada */
const badges = new Map<string, THREE.Texture>()
function badgeOf(text: string, color: string) {
  const k = text + color
  let t = badges.get(k)
  if (!t) { t = badge(text, color, Math.min(62, Math.floor(300 / text.length))); badges.set(k, t) }
  return t
}

const LOOK = [
  { skin: '#e3a87a', shirt: '#2f7bff', shorts: '#12306e', band: '#ffd23f', hair: '#3a2416', stripe: '#ffffff' },
  { skin: '#9a6240', shirt: '#ff8a1f', shorts: '#8c3b06', band: '#ffffff', hair: '#16110e', stripe: '#ffe7c2' },
]

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** textura "n/3" para o indicador de toques */
function badge(text: string, color: string, size = 70) {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 128
  const x = c.getContext('2d')!
  x.fillStyle = 'rgba(10,20,40,.78)'
  x.beginPath(); x.roundRect(8, 8, 240, 112, 40); x.fill()
  x.lineWidth = 8; x.strokeStyle = color; x.stroke()
  x.fillStyle = '#fff'
  x.font = `900 ${size}px "Arial Black", Impact, sans-serif`
  x.textAlign = 'center'; x.textBaseline = 'middle'
  x.fillText(text, 128, 68)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

type GRef = MutableRefObject<THREE.Group | null>
const useRefs = (n: number) => Array.from({ length: n }, () => useRef<THREE.Group>(null)) // eslint-disable-line react-hooks/rules-of-hooks

/** Esferas de debug da hitbox (tecla F9): cor por tipo de contato */
const DEBUG_PTS = [
  { key: 'toe', color: '#ff3b3b', r: 0.3 },
  { key: 'instep', color: '#ffd23f', r: 0.3 },
  { key: 'chest', color: '#3bff7a', r: 0.44 },
  { key: 'head', color: '#3bc8ff', r: 0.4 },
] as const

/**
 * Personagem procedural articulado. A hierarquia de grupos espelha o rig do
 * motor (src/game/rig.ts): a cada frame copiamos a transformação local de cada
 * osso, então o que se vê é exatamente o esqueleto usado na hitbox.
 *
 *   root ─ hips ─ spine ─ chest ─ neck ─ head
 *               │                 ├ arm ─ elbow   (x2)
 *               └ leg ─ knee ─ foot              (x2)
 */
export function Character({ index }: { index: number }) {
  // jogadores pares são do time da esquerda (azul), ímpares do da direita (laranja)
  const team = (index % 2) as 0 | 1
  const look = LOOK[team]
  // ordem idêntica a boneList(): root, hips, spine, chest, neck, head, leg0, knee0, foot0, leg1, knee1, foot1, arm0, elbow0, arm1, elbow1
  const bones = useRefs(16)
  const [root, hips, spine, chest, neck, head] = bones
  const leg: GRef[] = [bones[6], bones[9]]
  const knee: GRef[] = [bones[7], bones[10]]
  const foot: GRef[] = [bones[8], bones[11]]
  const arm: GRef[] = [bones[12], bones[14]]
  const elbow: GRef[] = [bones[13], bones[15]]
  // âncoras de contato no visual (para o debug via getWorldPosition)
  const aToe = useRefs(2), aInstep = useRefs(2), aChest = useRef<THREE.Group>(null), aHead = useRef<THREE.Group>(null)
  const dbg = DEBUG_PTS.map(() => useRef<THREE.Mesh>(null)) // eslint-disable-line react-hooks/rules-of-hooks

  const shadow = useRef<THREE.Mesh>(null)
  /** sombra de contato de cada pé: escurece quando a sola encosta na areia */
  const feet = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)]
  const soft = useMemo(() => (dotTex ??= makeSoftDot()), [])
  const ringMap = useMemo(() => (ringTex ??= makeSoftRing()), [])
  const ring = useRef<THREE.Mesh>(null)
  const tag = useRef<THREE.Sprite>(null)
  const who = useRef<THREE.Sprite>(null)
  const charId = useHud((h) => (index >= 4 ? h.extras[index - 4]?.id : undefined) ?? matchChars(h.chars, h.mode.startsWith('fute') || h.mode === 'altinha' ? 4 : 2)[index % 4])
  // enquanto o .glb carrega (ou se falhar) o boneco procedural continua visível
  const onReady = useCallback((ok: boolean) => { if (root.current) root.current.visible = !ok }, [root])

  const mats = useMemo(() => ({
    skin: new THREE.MeshStandardMaterial({ color: look.skin, flatShading: true, roughness: 0.8 }),
    shirt: new THREE.MeshStandardMaterial({ color: look.shirt, flatShading: true, roughness: 0.7 }),
    shorts: new THREE.MeshStandardMaterial({ color: look.shorts, flatShading: true, roughness: 0.7 }),
    stripe: new THREE.MeshStandardMaterial({ color: look.stripe, flatShading: true }),
    band: new THREE.MeshStandardMaterial({ color: look.band, flatShading: true, side: THREE.DoubleSide }),
    hair: new THREE.MeshStandardMaterial({ color: look.hair, flatShading: true, roughness: 1 }),
    eye: new THREE.MeshBasicMaterial({ color: '#111' }),
  }), [look])

  const tex = useMemo(() => ({
    saque: badge('SAQUE', '#ffd23f'),
    t: [badge('1/3', '#7fe3ff'), badge('2/3', '#ffd23f'), badge('3/3', '#ff9a3c'), badge('4/3', '#ff4d4d')],
    pad: [badge('J1', '#ffd23f'), badge('J2', '#3bff9a'), badge('J3', '#ff5bd6'), badge('J4', '#5bc8ff')],
    // o que o atleta vai fazer com a bola escolhida (plano da assistência)
    plan: {
      passe: badge('PASSE', '#3bff7a', 46), levanta: badge('LEVANTA', '#3bff7a', 40), shark: badge('SHARK', '#ff4d4d', 46),
      cabeca: badge('CABEÇA', '#ff9a3c', 42), manda: badge('MANDA', '#ff9a3c', 50), curta: badge('LARGADA', '#ffd23f', 40),
      sharkCurto: badge('SHARK CURTO', '#ffd23f', 28), cabecaCurta: badge('CABEÇA CURTA', '#ffd23f', 26),
    },
    // a bola é sua e você ainda não escolheu: sem botão ela passa
    curto: badge('CURTO', '#ffd23f', 46),
    prompt: { pass: badge(isTouch ? 'RECEBER!' : 'TOCAR!', '#ffd23f', isTouch ? 36 : 44), atk: badge('▼ ATACAR', '#3bff7a', 40) },
  }), [])

  // seta de mira/força no chão (amarela → vermelha conforme a força)
  const arrow = useRef<THREE.Group>(null)
  const arrowGeo = useMemo(() => {
    const sh = new THREE.Shape()
    sh.moveTo(0, -0.12); sh.lineTo(0.6, -0.12); sh.lineTo(0.6, -0.3); sh.lineTo(1, 0)
    sh.lineTo(0.6, 0.3); sh.lineTo(0.6, 0.12); sh.lineTo(0, 0.12); sh.closePath()
    return new THREE.ShapeGeometry(sh)
  }, [])
  const arrowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }), [])
  const cYellow = useMemo(() => new THREE.Color('#ffd23f'), [])
  const cRed = useMemo(() => new THREE.Color('#ff2a2a'), [])

  // barra de força acima do jogador (enche segurando, congela ao soltar)
  const barBg = useRef<THREE.Sprite>(null)
  const barFill = useRef<THREE.Sprite>(null)
  const camRight = useMemo(() => new THREE.Vector3(), [])

  const st = useRef({ tagTex: null as THREE.Texture | null, pop: 0 })
  const wp = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, dtRaw) => {
    const g = session.g
    if (!g || !root.current) return
    const dt = Math.min(dtRaw, 0.05)
    const p = g.players[index]
    if (!p) return
    const s = st.current
    const fute = isFute(g)
    const rig = p.anim.rig

    // copia a pose resolvida no motor (passo fixo) para o esqueleto visual
    const src = boneList(rig)
    for (let i = 0; i < src.length; i++) {
      const v = bones[i].current
      if (!v) continue
      v.position.copy(src[i].position)
      v.quaternion.copy(src[i].quaternion)
      v.scale.copy(src[i].scale)
    }
    const z = p.anim.z

    // debug da hitbox: posições mundiais das âncoras do VISUAL (devem coincidir com o motor)
    const show = session.debug
    const k = p.anim.kick
    const anchors = [aToe[k].current, aInstep[k].current, aChest.current, aHead.current]
    // mesmos raios dinâmicos do motor (engine.ts › playerCollide)
    const chapa = p.anim.action === 'chapa' ? p.anim.actW : 0
    const peito = p.anim.action === 'peito' ? p.anim.actW : 0
    const scale = [1, (0.3 + 0.16 * chapa) / 0.3, (0.44 + 0.08 * peito - 0.26 * chapa) / 0.44, 1]
    const on = [true, true, true, chapa + peito < 0.5]
    for (let i = 0; i < DEBUG_PTS.length; i++) {
      const m = dbg[i].current
      if (!m) continue
      m.visible = show && on[i]
      if (!m.visible || !anchors[i]) continue
      anchors[i]!.getWorldPosition(wp)
      m.position.copy(wp)
      m.scale.setScalar(scale[i])
    }

    // sombra no chão + anel com a cor do time
    const kk = 1 - clamp(p.y / 4.5, 0, 0.7)
    if (shadow.current) {
      shadow.current.position.set(p.x, 0.025, z)
      // deitado (bicicleta, escorpião) a sombra acompanha o corpo, não os pés
      const pel = p.anim.c.pelvis, low = clamp(1 - (pel.y - p.y) / 0.75, 0, 1)
      shadow.current.position.x += (pel.x - p.x) * low; shadow.current.position.z += (pel.z - z) * low
      shadow.current.scale.set(1.5 * SIZE * kk, 1.5 * SIZE * kk, 1)
      ;(shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.5 * kk
    }
    for (let i = 0; i < 2; i++) {
      const m = feet[i].current, c = p.anim.c.toe[i]
      if (!m) continue
      const near = 1 - clamp((c.y - 0.02) / 0.35, 0, 1)
      m.visible = near > 0.02
      m.position.set(c.x - Math.sin(p.anim.ang) * 0.06, 0.027, c.z - Math.cos(p.anim.ang) * 0.06)
      m.scale.setScalar(0.42 + 0.3 * (1 - near))
      ;(m.material as THREE.MeshBasicMaterial).opacity = 0.75 * near * near
    }
    // anel: forte no jogador que o humano controla, fraco no parceiro da CPU,
    // vermelho em quem acabou de tocar (não pode tocar duas vezes seguidas)
    const human = !p.cpu && p.pad >= 0 && !g.demo
    const blocked = fute && g.phase === 'play' && g.lastTouch === p.team && g.lastPlayer === p.id
    if (ring.current) {
      // bola é sua (não do parceiro): o anel pulsa mais forte
      const mineBall = human && g.phase === 'play' && g.recv[p.team] === p.id
      const rs = kk * (human ? (mineBall ? 1.35 + Math.sin(g.time * 14) * 0.1 : 1.2) : 1)
      ring.current.position.set(p.x, 0.03, z)
      ring.current.scale.set(rs, rs, 1)
      const m = ring.current.material as THREE.MeshBasicMaterial
      // defesa assistida: amarelo correndo para a bola, verde piscando = aperte agora
      const assist = human ? p.assist : 0
      m.color.set(blocked ? '#ff3b3b' : assist === 2 ? (Math.sin(g.time * 30) > 0 ? '#3bff7a' : '#ffffff') : assist === 1 ? '#ffd23f' : TEAMS[p.team].color)
      m.opacity = (human || blocked ? 0.95 : g.players.some((q) => q.team === p.team && q.pad >= 0) ? 0.45 : 0.7) * kk
      if (assist === 2) ring.current.scale.multiplyScalar(1.25)
      if (g.alt) {
        // altinha: você em amarelo; o companheiro na mira do direcional pulsa em verde; os outros discretos
        const aimed = g.alt.aim === p.id
        m.color.set(human ? '#ffd23f' : aimed ? '#3bff7a' : '#ffffff')
        m.opacity = (human ? 0.95 : aimed ? 0.95 : 0.28) * kk
        const k = human ? 1.15 : aimed ? 1.2 + Math.sin(g.time * 12) * 0.08 : 0.95
        ring.current.scale.set(k * kk, k * kk, 1)
      }
    }

    // indicador de toques 1/3, 2/3, 3/3
    if (tag.current) {
      const b = g.ball
      const mine = g.touches[p.team]
      let showTex: THREE.Texture | null = null
      let alpha = 1
      // sacador humano: a barra de força do HUD já identifica o saque (o selo taparia a quadra)
      if (fute && g.phase === 'ready' && g.serverId === p.id && !g.demo) { showTex = human ? null : tex.saque }
      else if (fute && g.lastTouch === p.team && g.lastPlayer === p.id && mine > 0 && g.phase !== 'ready') {
        const onOwnSide = b.x * teamDir(p.team) < 0.3
        const age = g.time - g.lastTouchT
        if (onOwnSide || age < 1.0) {
          showTex = tex.t[clamp(mine - 1, 0, 3)]
          if (!onOwnSide) alpha = clamp(1 - (age - 0.6) / 0.4, 0, 1)
        }
      }
      const mat = tag.current.material as THREE.SpriteMaterial
      if (showTex !== s.tagTex) {
        s.tagTex = showTex
        if (showTex) { mat.map = showTex; mat.needsUpdate = true; s.pop = 1 }
      }
      tag.current.visible = !!showTex
      mat.opacity = alpha
      s.pop = Math.max(0, s.pop - dt * 5)
      const sc = (1 + s.pop * 0.35) * (isTouch ? 0.56 : 0.5) // pequeno: não pode tapar a bola
      tag.current.scale.set(1.5 * sc, 0.75 * sc, 1)
      tag.current.position.set(p.x, p.y + 2.4 * SIZE + Math.sin(g.time * 4) * 0.04, z)
    }
    // J1 / J2 sobre o jogador controlado
    if (who.current) {
      who.current.visible = human && !(fute && g.phase === 'ready' && g.serverId === p.id)
      if (human) {
        const mat = who.current.material as THREE.SpriteMaterial
        // mostra o que o atleta vai fazer com a próxima bola no lugar do J1/J2
        const choice = p.intentSerial === g.touchSerial ? p.intent : 'none'
        // aviso: bola sua chegando (menos de 1,2 s) sem ação escolhida
        let prompt: THREE.Texture | null = null
        if (fute && choice === 'none' && g.phase === 'play' && p.downT <= 0 && g.recv[p.team] === p.id && !humanArmed(g, p)) {
          const pr = predict(g.ball, g.gravity, 1.3)
          // bola levantada para você atacar (3º toque, ou 2º perto da rede): seta verde piscando
          const hi = predict(g.ball, g.gravity, 2.5)
          const setForYou = g.lastTouch === p.team && (g.touches[p.team] >= 2 || (g.touches[p.team] === 1 && !!hi && Math.abs(hi.x) < 2.8))
          if (pr && pr.t < 1.2) prompt = setForYou ? tex.prompt.atk : tex.prompt.pass
        }
        let planTex: THREE.Texture | null = null
        if (choice !== 'none') {
          const a = p.ai
          const ready = a.planSerial === g.touchSerial && a.choice === choice
          const plan = ready ? a.plan : choice === 'send' ? 'send' : 'set'
          const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
          planTex = plan === 'smash' ? (p.short ? tex.plan.sharkCurto : tex.plan.shark) : plan === 'header' ? (p.short ? tex.plan.cabecaCurta : tex.plan.cabeca)
            : plan === 'send' ? (choice === 'place' || a.shot === 'soft' ? tex.plan.curta : tex.plan.manda)
            : choice === 'place' ? tex.plan.levanta : tex.plan.passe
        }
        const t = planTex ?? (p.short && !(prompt && Math.sin(g.time * 10) > 0) ? tex.curto : null) ?? prompt ?? tex.pad[Math.max(0, Math.min(3, p.pad))]
        if (mat.map !== t) { mat.map = t; mat.needsUpdate = true }
        const up = (tag.current?.visible ? 2.95 : 2.5) * SIZE
        who.current.position.set(p.x, p.y + up + Math.sin(g.time * 5) * 0.05, z)
        const big = choice !== 'none' || !!prompt || p.short
        const pulse = prompt ? 1 + 0.12 * Math.abs(Math.sin(g.time * 10)) : 1
        who.current.scale.set((big ? 1.5 : 0.9) * pulse, (big ? 0.75 : 0.45) * pulse, 1)
        mat.opacity = prompt === tex.prompt.atk && Math.sin(g.time * 18) < 0 ? 0.25 : 1
      }
    }
    // altinha: aviso da vez, manobra escolhida e, depois do toque, o nome dela com os pontos
    if (g.alt && who.current) {
      const a = g.alt, l = a.last, mat = who.current.material as THREE.SpriteMaterial
      const age = l && l.player === p.id ? g.time - l.at : 9
      const mine = human && a.recv === p.id && g.phase === 'play'
      let t: THREE.Texture | null = null, size = 1.35, op = 1, dy = 0
      if (age < 1.1 && l && (human || TRICKS[l.trick].pts >= 5)) {
        t = l.pts ? badgeOf(l.pts >= 10 && human ? `+${l.pts}` : `${TRICKS[l.trick].nome} +${l.pts}`, l.pts >= 10 ? '#ffd23f' : l.grade === 'perfect' ? '#3bff7a' : '#7fe3ff') : badgeOf('ESPIRROU', '#ff6b6b')
        op = clamp((1.1 - age) / 0.35, 0, 1); dy = age * 0.35; size = l.pts >= 10 ? 1.3 : 1.45
      } else if (mine && a.plan) {
        const n = a.plan.lift ? 'LEVANTA' : TRICKS[a.plan.trick].nome
        t = badgeOf(n, '#3bff7a')
        if (n.length > 9) size = 1.75
      } else if (mine) { t = badgeOf(a.high ? 'BOLA ALTA!' : 'SUA!', '#ffd23f'); size = 1.3 + 0.12 * Math.abs(Math.sin(g.time * 9)) }
      else if (human) { t = tex.pad[Math.max(0, Math.min(3, p.pad))]; size = 0.8 }
      who.current.visible = !!t
      if (t) {
        if (mat.map !== t) { mat.map = t; mat.needsUpdate = true }
        mat.opacity = op
        const s2 = size * (isTouch ? 0.85 : 0.8)
        who.current.scale.set(s2, s2 / 2, 1)
        who.current.position.set(p.x, p.anim.c.head.y + 0.62 + dy, z)
      }
    }
    if (replay.active) { // repetição: sem selos em cima dos jogadores
      if (tag.current) tag.current.visible = false
      if (who.current) who.current.visible = false
    }
    // seta de mira e barra de força: aparecem enquanto o humano segura/escolheu um golpe
    const active = human && fute && g.phase === 'play' && p.downT <= 0 &&
      (p.charging || p.blockMode !== 'none' || (p.intentSerial === g.touchSerial && p.intent !== 'none'))
    if (barBg.current && barFill.current) {
      barBg.current.visible = barFill.current.visible = active
      if (active) {
        const W = 1.1, H = 0.14, y = p.y + 2.25 * SIZE
        const c = p.charge
        camRight.set(1, 0, 0).applyQuaternion(state.camera.quaternion)
        barBg.current.position.set(p.x, y, z)
        barBg.current.scale.set(W + 0.08, H + 0.08, 1)
        // preenchimento ancorado à esquerda da barra (o sprite sempre encara a câmera)
        const fw = Math.max(0.001, W * c)
        barFill.current.position.set(p.x, y, z).addScaledVector(camRight, -(W - fw) / 2)
        barFill.current.scale.set(fw, H, 1)
        const fm = barFill.current.material as THREE.SpriteMaterial
        // força máxima (bicicleta perto da rede): pisca branco
        if (c >= CHARGE.bike && Math.sin(g.time * 30) > 0) fm.color.set('#ffffff')
        else fm.color.copy(cYellow).lerp(cRed, c)
        fm.opacity = p.charging ? 1 : 0.8
      }
    }
    // seta de mira: a força encolhe o alcance da mira
    if (arrow.current) {
      arrow.current.visible = active
      if (active) {
        const d = teamDir(p.team)
        const k = 1 - CHARGE.aimLoss * p.charge
        // com alvo na quadra adversária a seta aponta para ele; senão, para a mira
        const hasTgt = p.tgtSerial === g.touchSerial
        const ax = hasTgt ? p.tgtX - p.x : d + p.aimX * k * 0.9
        const az = hasTgt ? p.tgtZ - z : p.aimZ * k * 1.1
        const ang = Math.atan2(-az, ax)
        arrow.current.position.set(p.x + Math.cos(ang) * 0.65, 0.06, z - Math.sin(ang) * 0.65)
        arrow.current.rotation.y = ang
        const len = 1.1 + p.charge * 1.1
        arrow.current.scale.set(len, 1, 1)
        arrowMat.color.copy(cYellow).lerp(cRed, p.charge)
      }
    }
  })

  return (
    <>
      <group ref={root} scale={RIG_SCALE}>
        <group ref={hips} position={[0, HIPS_Y, 0]}>
          {/* quadril / bermuda */}
          <mesh material={mats.shorts} castShadow position={[0, 0.02, 0]} scale={[1.15, 1, 0.78]}>
            <cylinderGeometry args={[0.27, 0.29, 0.3, 8]} />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} material={mats.stripe} position={[sx * 0.285, 0.02, 0]} scale={[0.15, 1, 0.5]}>
              <boxGeometry args={[0.1, 0.3, 0.3]} />
            </mesh>
          ))}

          {/* coluna lombar (pivô da extensão do peito) */}
          <group ref={spine} position={[0, BONE.spineY, 0]}>
            <mesh material={mats.shirt} castShadow position={[0, 0.13, 0]} scale={[1.2, 1, 0.72]}>
              <cylinderGeometry args={[0.29, 0.25, 0.3, 8]} />
            </mesh>
            <mesh material={mats.stripe} position={[0, 0.1, 0.185]} scale={[1.1, 0.07, 0.1]}>
              <boxGeometry args={[0.5, 1, 1]} />
            </mesh>

            {/* tórax */}
            <group ref={chest} position={[0, BONE.chestY, 0]}>
              <mesh material={mats.shirt} castShadow position={[0, 0.17, 0]} scale={[1.2, 1, 0.74]}>
                <cylinderGeometry args={[0.33, 0.29, 0.42, 8]} />
              </mesh>
              {[-1, 1].map((sx) => (
                <mesh key={sx} material={mats.skin} castShadow position={[sx * (BONE.shoulderX - 0.02), BONE.shoulderY, 0]}>
                  <icosahedronGeometry args={[0.12, 0]} />
                </mesh>
              ))}
              <group ref={aChest} position={[0, 0.2, 0.2]} />

              {/* pescoço + cabeça */}
              <group ref={neck} position={[0, BONE.neckY, 0]}>
                <mesh material={mats.skin} position={[0, 0.02, 0]}>
                  <cylinderGeometry args={[0.08, 0.1, 0.14, 6]} />
                </mesh>
                <group ref={head} position={[0, BONE.headY, 0]}>
                  <mesh material={mats.skin} castShadow>
                    <icosahedronGeometry args={[0.26, 1]} />
                  </mesh>
                  <mesh material={mats.hair} position={[0, 0.06, -0.02]} rotation={[-0.25, 0, 0]}>
                    <sphereGeometry args={[0.275, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
                  </mesh>
                  <mesh material={mats.band} position={[0, 0.1, 0]} rotation={[-0.12, 0, 0]}>
                    <cylinderGeometry args={[0.272, 0.272, 0.09, 12, 1, true]} />
                  </mesh>
                  {[-1, 1].map((sx) => (
                    <mesh key={sx} material={mats.eye} position={[sx * 0.1, 0.02, 0.235]}>
                      <sphereGeometry args={[0.025, 6, 6]} />
                    </mesh>
                  ))}
                  <mesh material={mats.skin} position={[0, -0.03, 0.26]}>
                    <icosahedronGeometry args={[0.04, 0]} />
                  </mesh>
                  <group ref={aHead} position={[0, 0.06, 0.1]} />
                </group>
              </group>

              {/* braços: ombro → cotovelo */}
              {[0, 1].map((i) => (
                <group key={i} ref={arm[i]} position={[S[i] * BONE.shoulderX, BONE.shoulderY, 0]}>
                  <mesh material={mats.skin} castShadow position={[0, -0.18, 0]}>
                    <capsuleGeometry args={[0.065, 0.26, 3, 6]} />
                  </mesh>
                  <group ref={elbow[i]} position={[0, -BONE.upperArm, 0]}>
                    <mesh material={mats.skin} castShadow position={[0, -0.14, 0]}>
                      <capsuleGeometry args={[0.055, 0.2, 3, 6]} />
                    </mesh>
                    <mesh material={mats.skin} position={[0, -0.3, 0.01]}>
                      <icosahedronGeometry args={[0.06, 0]} />
                    </mesh>
                  </group>
                </group>
              ))}
            </group>
          </group>

          {/* pernas: quadril → joelho → tornozelo */}
          {[0, 1].map((i) => (
            <group key={i} ref={leg[i]} position={[S[i] * BONE.hipW, BONE.hipDrop, 0]}>
              <mesh material={mats.shorts} position={[0, -0.12, 0]}>
                <cylinderGeometry args={[0.135, 0.15, 0.26, 7]} />
              </mesh>
              <mesh material={mats.skin} castShadow position={[0, -0.28, 0]}>
                <capsuleGeometry args={[0.105, 0.2, 3, 7]} />
              </mesh>
              <group ref={knee[i]} position={[0, -BONE.thigh, 0]}>
                <mesh material={mats.skin} castShadow position={[0, -0.2, 0]}>
                  <capsuleGeometry args={[0.085, 0.22, 3, 7]} />
                </mesh>
                <group ref={foot[i]} position={[0, -BONE.shin, 0]}>
                  <mesh material={mats.skin} castShadow position={[0, -0.03, 0.07]}>
                    <boxGeometry args={[0.15, 0.08, 0.28]} />
                  </mesh>
                  <group ref={aToe[i]} position={[0, -0.05, 0.13]} />
                  <group ref={aInstep[i]} position={[-S[i] * 0.08, -0.04, 0.06]} />
                </group>
              </group>
            </group>
          ))}
        </group>
      </group>

      {/* personagem escolhido (modelo do Blender) dirigido pelo mesmo rig */}
      <ModelBoundary key={charId}>
        <Suspense fallback={null}>
          <PlayerModel index={index} id={charId} onReady={onReady} shadow={!isTouch || index < 4} />
        </Suspense>
      </ModelBoundary>

      {/* debug da hitbox dinâmica (tecla F9) */}
      {DEBUG_PTS.map((d, i) => (
        <mesh key={d.key} ref={dbg[i]} visible={false} renderOrder={30}>
          <sphereGeometry args={[d.r, 12, 8]} />
          <meshBasicMaterial color={d.color} wireframe transparent opacity={0.7} depthTest={false} />
        </mesh>
      ))}

      <sprite ref={barBg} visible={false} renderOrder={22}>
        <spriteMaterial color="#0b1530" transparent opacity={0.75} depthTest={false} />
      </sprite>
      <sprite ref={barFill} visible={false} renderOrder={23}>
        <spriteMaterial color="#ffd23f" transparent depthTest={false} />
      </sprite>
      <group ref={arrow} visible={false}>
        <mesh geometry={arrowGeo} material={arrowMat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={12} />
      </group>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.1, 1.1]} />
        <meshBasicMaterial map={soft} color="#1c0f04" transparent opacity={0.3} depthWrite={false} />
      </mesh>
      {feet.map((r, i) => (
        <mesh key={i} ref={r} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={soft} color="#1c0f04" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[1.3, 1.3]} />
        <meshBasicMaterial map={ringMap} color={TEAMS[team].color} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <sprite ref={tag} renderOrder={20}>
        <spriteMaterial transparent depthTest={false} />
      </sprite>
      <sprite ref={who} renderOrder={21} visible={false}>
        <spriteMaterial transparent depthTest={false} />
      </sprite>
    </>
  )
}
