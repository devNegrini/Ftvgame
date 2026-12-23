/**
 * Prévia 3D da seleção de duplas: os 4 personagens escolhidos em pé na beira da quadra,
 * time azul à esquerda e laranja à direita, respirando e virados para a câmera.
 * O slot que está sendo escolhido dá um passo à frente e ganha o anel aceso.
 * Usa o mesmo Canvas do jogo (sem segundo contexto WebGL) e o próprio PlayerModel,
 * dirigido por esqueletos locais (createRig) em vez dos jogadores da partida.
 */
import { Suspense, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { TEAMS } from '../game/constants'
import { applyPose, createRig, newPose, setArm, setLeg, type Rig } from '../game/rig'
import { useHud } from '../game/store'
import { ModelBoundary, PlayerModel } from './PlayerModel'

/** onde a escalação fica (beira da quadra, do lado da câmera de TV) */
export const LINEUP_Z = 5.6
/** posição de cada slot no palco: [azul J1, laranja J2/CPU, parceiro azul, parceiro laranja] */
const SLOT_X = [-2.25, 0.85, -0.85, 2.25]
const noop = () => {}

function useSlotRig() {
  return useMemo<Rig>(() => createRig(), [])
}

export function Lineup() {
  const chars = useHud((h) => h.chars)
  const slot = useHud((h) => h.selSlot)
  const rigs = [useSlotRig(), useSlotRig(), useSlotRig(), useSlotRig()]
  const rings = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)]
  const step = useRef([0, 0, 0, 0])
  const pose = useMemo(() => newPose(), [])
  const { camera } = useThree()

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const t = state.clock.elapsedTime
    // câmera fixa olhando a escalação
    // enquadra os 4 entre os painéis dos times, acima do elenco
    // ferramenta de captura (closes de rosto/roupa): window.__lineupCam = [px,py,pz, lx,ly,lz]
    const o = (window as unknown as { __lineupCam?: number[] }).__lineupCam
    if (o) { camera.position.set(o[0], o[1], o[2]); camera.lookAt(o[3], o[4], o[5]) }
    else { camera.position.set(0, 1.45, LINEUP_Z + 8.2); camera.lookAt(0, 0.55, LINEUP_Z) }

    for (let i = 0; i < 4; i++) {
      const r = rigs[i]
      const active = i === slot
      step.current[i] += ((active ? 1 : 0) - step.current[i]) * Math.min(1, 8 * dt)
      const s = step.current[i]
      const team = i % 2
      // postura de espera: respiração, braços soltos; o ativo fica em base de jogo
      const br = Math.sin(t * 2.2 + i * 1.3)
      pose.hipsY = -0.02 - 0.05 * s + 0.01 * br
      pose.hipsX = 0.04 * s
      pose.spineX = 0.06 + 0.1 * s + 0.015 * br
      pose.neckX = -0.05 - 0.06 * s
      for (let k = 0; k < 2; k++) {
        setLeg(pose, k, -0.1 * s, 0.06 + 0.04 * s, 0, 0.14 + 0.3 * s, 0)
        setArm(pose, k, 0.05 - 0.25 * s, 0.14 + 0.1 * s + 0.02 * br, 0, -0.25 - 0.5 * s)
      }
      applyPose(r, pose)
      // virado para o centro/câmera; o ativo gira devagar para se mostrar
      const face = (team === 0 ? 1 : -1) * 0.28
      r.root.position.set(SLOT_X[i], 0, LINEUP_Z + 0.55 * s)
      r.root.rotation.set(0, face * (1 - s) + Math.sin(t * 0.9) * 0.35 * s, 0)
      r.root.updateMatrixWorld(true)

      const ring = rings[i].current
      if (ring) {
        ring.position.set(SLOT_X[i], 0.03, LINEUP_Z + 0.55 * s)
        const k = 1 + 0.25 * s + (active ? 0.05 * Math.sin(t * 6) : 0)
        ring.scale.set(k, k, 1)
        ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * s
      }
    }
  })

  return (
    <>
      {rigs.map((rig, i) => (
        <group key={i}>
          <ModelBoundary key={chars[i]}>
            <Suspense fallback={null}>
              <PlayerModel index={i} id={chars[i]} onReady={noop} rig={rig} />
            </Suspense>
          </ModelBoundary>
          <mesh ref={rings[i]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
            <ringGeometry args={[0.5, 0.66, 40]} />
            <meshBasicMaterial color={TEAMS[i % 2].color} transparent opacity={0.4} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </>
  )
}
