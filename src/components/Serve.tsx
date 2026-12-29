/**
 * Saque no montinho — visual provisório (estrutura; a arte final fica com a parte gráfica):
 *  - montinho de areia onde a bola fica, que se desmancha com o chute;
 *  - alvo no campo adversário enquanto quem saca (jogador ou CPU) mira/carrega a força
 *    (mostra onde a força atual leva a bola: vermelho = rede ou fora).
 */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { BALL_R, COURT, SERVE, TEAMS } from '../game/constants'
import { isFuteMode, teamDir } from '../game/geom'
import { serveDepth } from '../game/engine'

export function ServeMound() {
  const mound = useRef<THREE.Mesh>(null)
  const aim = useRef<THREE.Group>(null)
  const st = useRef({ flat: 0 })
  // renderOrder alto e sem teste de profundidade: a areia da praia é transparente e era desenhada por cima do alvo
  const aimMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }), [])
  const fillMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.28, depthWrite: false, depthTest: false }), [])
  const edgeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#0b1530', transparent: true, opacity: 0.75, depthWrite: false, depthTest: false }), [])

  useFrame((_, dtRaw) => {
    const g = session.g
    const m = mound.current, a = aim.current
    if (!g || !m || !a) return
    const dt = Math.min(dtRaw, 0.05)
    const s = g.serve
    const fute = isFuteMode(g)

    // montinho: inteiro antes do chute; depois do chute se espalha e some
    const waiting = fute && g.phase === 'ready'
    if (waiting) st.current.flat = 0
    else st.current.flat = Math.min(1, st.current.flat + dt * 1.6)
    m.visible = fute && st.current.flat < 1
    if (m.visible) {
      const f = st.current.flat
      m.position.set(s.moundX, 0, s.moundZ)
      const wide = 0.5 + BALL_R * 0.9 // largura proporcional à bola
      m.scale.set((1 + f * 0.8) * wide, (SERVE.mound / 0.42) * Math.max(0.05, 1 - f), (1 + f * 0.8) * wide)
    }

    // alvo da mira: do jogador e da CPU (na demonstração do menu não aparece)
    const srv = g.players[g.serverId]
    const show = waiting && !!srv && !g.demo && (s.stage === 'aim' || s.stage === 'charge' || s.stage === 'runup')
    a.visible = show
    if (!show) return
    const dir = teamDir(srv.team)
    const pw = s.stage === 'aim' ? 0.66 : s.power
    const depth = serveDepth(pw) * (s.stage !== 'aim' && s.kind === 'fraco' ? 0.8 : 1) // (o fraco cai mais curto: engine.kickServe)
    const bad = pw < SERVE.good[0] || pw > SERVE.good[1]
    a.position.set(dir * Math.max(0.6, Math.min(depth, COURT.halfW + 1.5)), 0.04, s.aimZ)
    aimMat.color.set(s.stage === 'aim' ? '#ffe14d' : bad ? '#ff4040' : TEAMS[srv.team].color)
    fillMat.color.copy(aimMat.color)
    const k = 1 + 0.08 * Math.sin(g.time * 9)
    a.scale.set(k, k, k)
  })

  return (
    <>
      {/* montinho: meia-esfera achatada de areia (a bola fica no topo) */}
      <mesh ref={mound} visible={false} castShadow receiveShadow>
        <sphereGeometry args={[0.42, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#d8b97f" roughness={1} />
      </mesh>
      <group ref={aim} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={fillMat} renderOrder={12}>
          <circleGeometry args={[0.75, 40]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={edgeMat} renderOrder={13}>
          <ringGeometry args={[0.69, 1.01, 48]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={aimMat} renderOrder={14}>
          <ringGeometry args={[0.75, 0.95, 48]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={aimMat} renderOrder={14}>
          <circleGeometry args={[0.2, 24]} />
        </mesh>
        {/* seta apontando para o alvo: de trás do sacador o círculo fica achatado e longe */}
        <mesh position={[0, 0.75, 0]} rotation={[Math.PI, 0, 0]} material={edgeMat} renderOrder={15}>
          <coneGeometry args={[0.3, 0.68, 4]} />
        </mesh>
        <mesh position={[0, 0.77, 0]} rotation={[Math.PI, 0, 0]} material={aimMat} renderOrder={16}>
          <coneGeometry args={[0.22, 0.52, 4]} />
        </mesh>
      </group>
    </>
  )
}
