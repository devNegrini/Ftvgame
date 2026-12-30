/**
 * Palco 3D da seleção de duplas: time azul à esquerda e laranja à direita, respirando e virados
 * para a câmera. O slot que está sendo escolhido dá um passo à frente e ganha o anel aceso.
 *
 * O elenco inteiro fica montado (um modelo por personagem) e só muda de lugar: trocar de
 * personagem não carrega nem recria nada, então a troca é imediata.
 * O enquadramento vem de selectLayout, a mesma conta que posiciona as placas da interface.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { BALL_R, TEAMS } from '../game/constants'
import { CHARACTERS, modelUrl } from '../game/characters'
import { applyPose, createRig, newPose, setArm, setLeg } from '../game/rig'
import { selectLayout } from '../game/selectLayout'
import { useHud } from '../game/store'
import { spin } from '../game/spin'
import { ModelBoundary, PlayerModel } from './PlayerModel'
import { BallModel } from './Ball'
import type { Pose } from '../game/rig'

/** onde a escalação fica (beira da quadra, do lado da câmera de TV) */
export const LINEUP_Z = 5.6
const CAM_Y = 1.15
const STEP = 0.3
/** recuo para os anéis não entrarem na borda acolchoada da quadra */
const BACK = 0.45
/** posições fixas da ferramenta de captura (__lineupCam) */
const CAPTURE_X = [-2.25, 0.85, -0.85, 2.25]

/** baixa os modelos do elenco antes de a tela de seleção abrir */
export const preloadCast = () => CHARACTERS.forEach((c) => useGLTF.preload(modelUrl(c.id)))

/**
 * escurece o cenário atrás da escalação (degradê que some no chão, sem linha na areia). No modo alto a mistura é em luz
 * linear, antes do tone mapping: precisa de mais opacidade para o mesmo resultado na tela
 */
function backdropTex(alto: boolean) {
  const c = document.createElement('canvas')
  c.width = 4; c.height = 128
  const x = c.getContext('2d')!
  const g = x.createLinearGradient(0, 128, 0, 0)
  g.addColorStop(0, 'rgba(5,11,24,0)'); g.addColorStop(0.1, `rgba(5,11,24,${alto ? 0.88 : 0.62})`); g.addColorStop(1, `rgba(5,11,24,${alto ? 0.95 : 0.8})`)
  x.fillStyle = g; x.fillRect(0, 0, 4, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function CastMember({ index, id, rig }: { index: number; id: string; rig: ReturnType<typeof createRig> }) {
  const { gl } = useThree()
  const group = useRef<THREE.Group>(null)
  // sobe as texturas já na chegada: a primeira aparição não engasga
  const ready = useCallback((ok: boolean) => {
    if (!ok) return
    group.current?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (m) for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) gl.initTexture(t)
    })
  }, [gl])
  return (
    <group ref={group}>
      <ModelBoundary>
        <Suspense fallback={null}>
          <PlayerModel index={index} id={id} onReady={ready} rig={rig} />
        </Suspense>
      </ModelBoundary>
    </group>
  )
}

/**
 * Pose de cada um na arte: Bruninho com o pé na bola, Zeca de mãos na cintura, Cauã com a bola embaixo do
 * braço, Tainá com uma mão na cintura e Pedrão fazendo joia (os dedos dobram no shader, ver PlayerModel). (lado 0 = esquerda do personagem)
 */
const ART_POSE: Record<string, (q: Pose, br: number) => void> = {
  bruninho: (q, br) => {
    setLeg(q, 0, -1.12, 0.36, 0.15, 1.68, -0.16); setLeg(q, 1, 0.02, 0.05, 0.1, 0.05, -0.05)
    setArm(q, 0, 0.05, 0.3, 0, -0.35 + 0.03 * br); setArm(q, 1, 0.05, 0.22, 0, -0.25)
    q.hipsZ = -0.04
  },
  zeca: (q, br) => {
    for (let j = 0; j < 2; j++) { setArm(q, j, 0.18, 0.6 + 0.015 * br, -1.08, -1.27); setLeg(q, j, -0.02, 0.13, 0.25, 0.06, -0.02) }
  },
  caua: (q, br) => {
    setArm(q, 0, 0.02, 0.57 + 0.01 * br, -0.61, -0.61); setArm(q, 1, 0.05, 0.2, 0, -0.25)
    for (let j = 0; j < 2; j++) setLeg(q, j, -0.02, 0.12, 0.25, 0.06, -0.02)
  },
  taina: (q, br) => {
    setArm(q, 0, 0.18, 0.6 + 0.015 * br, -1.08, -1.27); setArm(q, 1, 0.05, 0.2, 0, -0.25)
    setLeg(q, 0, -0.04, 0.16, 0.25, 0.1, -0.04); setLeg(q, 1, 0.02, 0.06, 0.2, 0.03, -0.02)
    q.hipsZ = -0.05; q.spineZ = 0.06
  },
  pedrao: (q, br) => {
    setArm(q, 0, -0.22, 0.16 + 0.01 * br, 0.55, -1.95 + 0.03 * br); setArm(q, 1, 0.05, 0.22, 0, -0.28)
    for (let j = 0; j < 2; j++) setLeg(q, j, -0.02, 0.13, 0.25, 0.06, -0.02)
  },
}
/** bola na pose (no espaço do personagem): embaixo do pé do Bruninho, debaixo do braço do Cauã */
const ART_BALL: Record<string, [number, number, number]> = {
  bruninho: [0.27, BALL_R, 0.27], caua: [0.335, 1.25, 0.08],
}

export function Lineup() {
  const cast = useMemo(() => CHARACTERS.map(() => ({ rig: createRig(), slot: -1, x: 0, step: 0, enter: 0, yaw: 0, hold: 0 })), [])
  const groups = useRef<(THREE.Group | null)[]>([])
  const balls = useRef<(THREE.Group | null)[]>([])
  const rings = useRef<(THREE.Mesh | null)[]>([])
  const pose = useMemo(() => newPose(), [])
  const alto = useHud((h) => h.graphics === 'alto')
  const back = useMemo(() => backdropTex(alto), [alto])
  const { camera } = useThree()

  useEffect(() => () => {
    (camera as THREE.PerspectiveCamera).clearViewOffset() // a partida usa a câmera inteira
  }, [camera])
  useEffect(() => () => back.dispose(), [back])

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const t = state.clock.elapsedTime
    const { chars, selSlot } = useHud.getState()
    const cam = camera as THREE.PerspectiveCamera
    const { width: w, height: h } = state.size
    const L = selectLayout(w, h, selSlot)
    // ferramenta de captura (closes de rosto/roupa): window.__lineupCam = [px,py,pz, lx,ly,lz]
    const o = (window as unknown as { __lineupCam?: number[] }).__lineupCam
    if (o) {
      if (cam.view?.enabled) cam.clearViewOffset()
      cam.position.set(o[0], o[1], o[2]); cam.lookAt(o[3], o[4], o[5])
    } else {
      // câmera nivelada na distância em que 1 m = ppm pixels; o deslocamento da lente põe os pés na linha certa
      const d = h / 2 / Math.tan((cam.fov * Math.PI) / 360) / L.ppm
      cam.position.set(0, CAM_Y, LINEUP_Z - BACK + d)
      cam.rotation.set(0, 0, 0)
      const dy = Math.round(h / 2 + CAM_Y * L.ppm - L.feet)
      const v = cam.view
      if (!v?.enabled || v.offsetY !== dy || v.fullWidth !== w || v.fullHeight !== h) cam.setViewOffset(w, h, 0, dy, w, h)
    }

    for (let i = 0; i < 4; i++) { const r = rings.current[i]; if (r) r.visible = false }
    cast.forEach((c, k) => {
      const g = groups.current[k]
      if (!g) return
      const slot = chars.indexOf(CHARACTERS[k].id)
      const px = slot < 0 ? null : o ? w / 2 + CAPTURE_X[slot] * L.ppm : L.x[slot]
      g.visible = px !== null
      if (px === null) { c.slot = -1; return }
      const wantX = (px - w / 2) / L.ppm
      if (c.slot < 0) { c.x = wantX; c.enter = 0; c.step = 0; c.yaw = 0 } // entrou agora: aparece já no lugar
      c.slot = slot
      const active = slot === selSlot
      c.x += (wantX - c.x) * (1 - Math.exp(-12 * dt))
      c.step += ((active ? 1 : 0) - c.step) * (1 - Math.exp(-8 * dt))
      c.enter = Math.min(1, c.enter + dt * 4.5)
      const s = c.step
      const pop = 1 - Math.pow(1 - c.enter, 3)
      // postura de espera: respiração, braços soltos; o ativo fica em base de jogo
      const br = Math.sin(t * 2.2 + k * 1.3)
      // troca o peso de perna devagar e, de vez em quando, inclina a cabeça: cada um no seu tempo
      const sway = Math.sin(t * 0.7 + k * 2.1), nod = Math.max(0, Math.sin(t * 0.43 + k * 1.7) - 0.75) * 4
      pose.hipsY = -0.02 - 0.04 * s + 0.01 * br
      pose.hipsX = 0.04 * s
      pose.spineX = 0.06 + 0.06 * s + 0.015 * br
      pose.neckX = -0.05 - 0.04 * s
      for (let j = 0; j < 2; j++) {
        setLeg(pose, j, -0.1 * s, 0.06 + 0.04 * s, 0, 0.14 + 0.24 * s, 0)
        setArm(pose, j, 0.05 - 0.25 * s, 0.14 + 0.1 * s + 0.02 * br, 0, -0.25 - 0.5 * s)
      }
      pose.hipsZ = pose.spineZ = 0
      const art = ART_POSE[CHARACTERS[k].id]
      if (art) { pose.hipsY = 0.004 * br; pose.hipsX = 0; pose.spineX = 0.02 + 0.012 * br; pose.neckX = -0.02; art(pose, br) }
      pose.hipsZ += 0.022 * sway; pose.spineZ -= 0.03 * sway; pose.spineY = 0.05 * Math.sin(t * 0.5 + k)
      pose.neckX += 0.07 * nod
      if (CHARACTERS[k].id === 'pedrao') pose.elbowX0 -= 0.16 * nod * Math.max(0, Math.sin(t * 5.2)) // reforça o joia
      applyPose(c.rig, pose)
      const face = (L.portrait ? (slot < 2 ? 1 : -1) : slot % 2 === 0 ? 1 : -1) * 0.22
      const z = o ? LINEUP_Z + 0.55 * s : LINEUP_Z - BACK + STEP * s
      c.rig.root.position.set(c.x, 0, z)
      // o ponteiro em cima gira o personagem (volta inteira = largura da coluna); fora dele, volta para a frente
      const held = spin.over === slot
      c.hold += ((held ? 1 : 0) - c.hold) * (1 - Math.exp(-6 * dt))
      if (!held) {
        const back = spin.yaw[slot] * (1 - Math.exp(-3.2 * dt))
        spin.yaw[slot] -= back
        c.yaw = Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw))
      }
      c.yaw += (held ? spin.yaw[slot] - c.yaw : Math.atan2(Math.sin(spin.yaw[slot] - c.yaw), Math.cos(spin.yaw[slot] - c.yaw))) * (1 - Math.exp(-16 * dt))
      // entra girando meio passo; o ativo balança devagar para se mostrar
      c.rig.root.rotation.set(0, face * (1 - s) + Math.sin(t * 0.9) * 0.3 * s * (1 - c.hold) + (1 - pop) * -1.4 + c.yaw, 0)
      c.rig.root.scale.setScalar(0.86 + 0.14 * pop)
      c.rig.root.updateMatrixWorld(true)

      const ball = balls.current[k]
      if (ball) { ball.position.copy(c.rig.root.position); ball.quaternion.copy(c.rig.root.quaternion); ball.scale.copy(c.rig.root.scale) }

      const ring = rings.current[slot]
      if (ring) {
        ring.visible = true
        ring.position.set(c.x, 0.03, z)
        ring.scale.setScalar(1 + 0.12 * s + (active ? 0.03 * Math.sin(t * 5) : 0))
        ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.65 * s
      }
    })
  }, -1) // antes do PlayerModel copiar o esqueleto

  return (
    <>
      <mesh position={[0, 9.8, LINEUP_Z - BACK - 1.1]} renderOrder={1}>
        <planeGeometry args={[80, 20]} />
        <meshBasicMaterial map={back} transparent depthWrite={false} fog={false} toneMapped={false} />
      </mesh>
      {CHARACTERS.map((c, k) => (
        <group key={c.id} ref={(g) => { groups.current[k] = g }} visible={false}>
          <CastMember index={k} id={c.id} rig={cast[k].rig} />
          {ART_BALL[c.id] && (
            <group ref={(g) => { balls.current[k] = g }}>
              <group position={ART_BALL[c.id]} scale={BALL_R / 0.34} rotation={[0.4, 0.6, 0.2]}>
                <ModelBoundary><Suspense fallback={null}><BallModel /></Suspense></ModelBoundary>
              </group>
            </group>
          )}
        </group>
      ))}
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} ref={(m) => { rings.current[i] = m }} visible={false} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
          <ringGeometry args={[0.44, 0.54, 48]} />
          <meshBasicMaterial color={TEAMS[i % 2].color} transparent opacity={0.4} depthWrite={false} />
        </mesh>
      ))}
    </>
  )
}
