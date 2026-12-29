import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { session } from '../game/session'
import { modelUrl } from '../game/characters'
import { HIPS_Y, type Rig } from '../game/rig'

/** osso do .glb -> pai (mesma hierarquia do rig do motor) */
const PARENT: Record<string, string> = {
  hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  leg0: 'hips', knee0: 'leg0', foot0: 'knee0', leg1: 'hips', knee1: 'leg1', foot1: 'knee1',
  arm0: 'chest', elbow0: 'arm0', arm1: 'chest', elbow1: 'arm1',
}
const NAMES = Object.keys(PARENT)

function rigNode(r: Rig, name: string): THREE.Object3D {
  switch (name) {
    case 'hips': return r.hips
    case 'spine': return r.spine
    case 'chest': return r.chest
    case 'neck': return r.neck
    case 'head': return r.head
    default: {
      const i = +name.slice(-1) as 0 | 1
      const k = name.slice(0, -1)
      return k === 'leg' ? r.leg[i] : k === 'knee' ? r.knee[i] : k === 'foot' ? r.foot[i] : k === 'arm' ? r.arm[i] : r.elbow[i]
    }
  }
}

/**
 * Pele: material físico com espalhamento subsuperficial aproximado (a luz "vaza" avermelhada na
 * transição luz/sombra, como na pele de verdade), brilho aveludado (sheen) e especular suave.
 */
function makeSkin(src: THREE.MeshStandardMaterial) {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    color: new THREE.Color(0.86, 0.86, 0.86), // a luz direta das arenas é forte: guarda margem para o rosto não estourar
    normalMap: src.normalMap,
    normalScale: src.normalScale,
    roughnessMap: src.roughnessMap,
    roughness: 0.9,
    metalness: 0,
    // aveludado discreto e quase neutro (o tom quente vem do espalhamento, não do brilho)
    sheen: 0.08,
    sheenColor: new THREE.Color('#ffd2c2'),
    sheenRoughness: 0.45,
    specularIntensity: 0.3,
    specularColor: new THREE.Color('#fff1ea'),
    envMapIntensity: 0.8,
  })
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
        float ndlRaw = dot( geometryNormal, directLight.direction );
        float sssAmt = max( saturate( ( ndlRaw + 0.55 ) / 1.55 ) - saturate( ndlRaw ), 0.0 );
        reflectedLight.directDiffuse += directLight.color * sssAmt * vec3( 1.0, 0.66, 0.52 ) * BRDF_Lambert( material.diffuseColor ) * 0.3;`,
      ),
    ).replace(
      // mais luz de preenchimento (segue a luz da arena): sombra suave de animação, sem escurecer o rosto
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
      reflectedLight.indirectDiffuse *= 1.25;`,
    )
  }
  m.customProgramCacheKey = () => 'pele-sss-v5'
  return m
}

/**
 * Cabelo (cartões com recorte alfa): brilho anisotrópico ao longo dos fios, sheen claro nas
 * pontas e alpha-to-coverage (bordas suaves quando há MSAA, sem o serrilhado do recorte).
 */
function makeHair(src: THREE.MeshStandardMaterial) {
  const base = new THREE.Color(1, 1, 1)
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    normalMap: src.normalMap,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.48,
    metalness: 0,
    anisotropy: 0.75,
    anisotropyRotation: Math.PI / 2,
    specularIntensity: 0.7,
    sheen: 0.5,
    sheenRoughness: 0.35,
    sheenColor: base.multiplyScalar(0.55),
    envMapIntensity: 0.5,
  })
  return m
}

/** Roupa (atlas do corpo): fibra do tecido como sheen aveludado nas bordas, sem brilho plástico. */
function makeCloth(src: THREE.MeshStandardMaterial) {
  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale,
    roughnessMap: src.roughnessMap,
    roughness: 1,
    metalness: 0,
    sheen: 0.55,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color('#ffffff').multiplyScalar(0.45),
    specularIntensity: 0.35,
    envMapIntensity: 0.7,
    side: src.side,
  })
}

/** Olhos (globo ocular de verdade): córnea úmida com reflexo nítido por cima da íris pintada. */
function makeEyes(src: THREE.MeshStandardMaterial) {
  return new THREE.MeshPhysicalMaterial({
    name: src.name, map: src.map, roughness: 0.45, metalness: 0, specularIntensity: 0.4,
    clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.7,
    // o branco do olho não apaga na sombra da testa (luz de cima do ginásio)
    emissive: new THREE.Color('#ffffff'), emissiveMap: src.map, emissiveIntensity: 0.16,
  })
}

/** giro (rad) da pálpebra móvel que fecha o olho, impresso pelo gerador ("piscar") */
const BLINK: Record<string, number> = { bruninho: 1.14, zeca: 1, caua: 1.08, taina: 1.02, pedrao: 1.28 }
const AX = new THREE.Vector3(0, 1, 0)

interface Bound {
  bone: THREE.Bone
  /** orientação de repouso (mundo do modelo) do osso e inversa da do pai */
  rest: THREE.Quaternion
  invParentRest: THREE.Quaternion
}

/**
 * Personagem do Blender (.glb com esqueleto) dirigido pelo rig do motor.
 *
 * Os ossos do Blender têm orientação de repouso própria (eixo Y ao longo do osso);
 * o rig do motor usa grupos alinhados ao personagem. Para cada osso:
 *   local_glb = inv(Repouso_pai) · Q_rig_local · Repouso_osso
 * o que reproduz exatamente a rotação mundial do rig (e portanto a hitbox).
 */
/** rig: esqueleto próprio (prévia da seleção de duplas); sem ele usa o do jogador `index` da partida */
export function PlayerModel({ index, id, onReady, rig, shadow = true }: { index: number; id: string; onReady: (ok: boolean) => void; rig?: Rig; shadow?: boolean }) {
  const { scene } = useGLTF(modelUrl(id))
  const wrap = useRef<THREE.Group>(null)

  const data = useMemo(() => {
    const root = cloneSkinned(scene)
    root.position.set(0, 0, 0)
    root.updateMatrixWorld(true)
    const bones: Record<string, THREE.Bone> = {}
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone
      const m = o as THREE.SkinnedMesh
      if (m.isMesh) {
        const map = (m.material as THREE.MeshStandardMaterial).map
        if (map) map.anisotropy = 8
        m.frustumCulled = false // a caixa de repouso não cobre o Shark Attack
        const mat = m.material as THREE.MeshStandardMaterial
        // cabelo, cílios, sobrancelhas e olhos (recorte alfa): sem auto-sombra entre as camadas
        if (mat && mat.name.endsWith('_pele')) m.material = makeSkin(mat)
        else if (mat && mat.name.endsWith('_atlas')) m.material = makeCloth(mat)
        else if (mat && mat.name.endsWith('_olhos')) m.material = makeEyes(mat)
        const cutout = !!mat && mat.alphaTest > 0
        m.castShadow = !cutout && shadow && !mat?.name.endsWith('_olhos')
        m.receiveShadow = !cutout
        if (cutout) {
          const nm = mat.name.toLowerCase()
          if (/high-poly|eye(?!brow|lash)/.test(nm)) {
            // olhos: córnea úmida (reflexo nítido)
            const eye = mat as THREE.MeshPhysicalMaterial
            if (eye.isMeshPhysicalMaterial) { eye.clearcoat = 1; eye.clearcoatRoughness = 0.04 }
            eye.roughness = 0.35
            eye.envMapIntensity = 1
          } else if (/eyebrow|eyelash/.test(nm)) {
            mat.envMapIntensity = 0.4
            mat.alphaToCoverage = true
          } else {
            m.material = makeHair(mat)
          }
        }
      }
    })
    const restOf = (n: string) => bones[n].getWorldQuaternion(new THREE.Quaternion())
    const bound: Record<string, Bound> = {}
    for (const n of NAMES) {
      if (!bones[n] || !bones[PARENT[n]]) continue
      bound[n] = { bone: bones[n], rest: restOf(n), invParentRest: restOf(PARENT[n]).invert() }
    }
    const hips = bones.hips
    const lids = [bones.palp0, bones.palp1].filter(Boolean).map((bone) => ({ bone, rest: bone.quaternion.clone() }))
    return {
      root, bound, lids,
      hipsRest: hips.position.clone(),
      invRootRest: restOf('root').invert(),
    }
  }, [scene, shadow])

  useEffect(() => {
    onReady(true)
    return () => onReady(false)
  }, [data, onReady])

  const blink = useMemo(() => ({ t: -1 - Math.random() * 4, q: new THREE.Quaternion() }), [])
  const delta = useMemo(() => new THREE.Vector3(), [])
  const { camera } = useThree()
  const look = useMemo(() => ({
    yaw: 0, pitch: 0,
    qc: new THREE.Quaternion(), qcInv: new THREE.Quaternion(), qh: new THREE.Quaternion(),
    dc: new THREE.Quaternion(), dn: new THREE.Quaternion(), dh: new THREE.Quaternion(),
    qn: new THREE.Quaternion(), qhl: new THREE.Quaternion(), tmp: new THREE.Quaternion(), id: new THREE.Quaternion(),
    v: new THREE.Vector3(), f: new THREE.Vector3(), hp: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'),
  }), [])
  useFrame((_, dtRaw) => {
    const g = session.g
    const w = wrap.current
    const r = rig ?? g?.players[index]?.anim.rig
    if (!w || !r) return
    const dt = Math.min(dtRaw, 0.05)
    w.position.copy(r.root.position)
    w.quaternion.copy(r.root.quaternion)
    w.scale.copy(r.root.scale)
    for (const n of NAMES) {
      const b = data.bound[n]
      if (!b) continue
      b.bone.quaternion.copy(b.invParentRest).multiply(rigNode(r, n).quaternion).multiply(b.rest)
    }
    lookAtTarget(r, dt)
    // piscar: fecha em ~0,06 s, abre em ~0,1 s, a cada 2–6 s (às vezes duas seguidas)
    blink.t += dt
    if (blink.t > 0.17) blink.t = Math.random() < 0.15 ? -0.12 : -2 - Math.random() * 4
    const shut = blink.t <= 0 ? 0 : blink.t < 0.06 ? blink.t / 0.06 : Math.max(0, 1 - (blink.t - 0.07) / 0.1)
    blink.q.setFromAxisAngle(AX, Math.min(1, shut) * (BLINK[id] ?? 1))
    for (const l of data.lids) l.bone.quaternion.copy(l.rest).multiply(blink.q)
    // agachamento / amortecimento: deslocamento vertical do quadril
    const hb = data.bound.hips
    if (hb) {
      delta.set(r.hips.position.x, r.hips.position.y - HIPS_Y, r.hips.position.z).applyQuaternion(data.invRootRest)
      hb.bone.position.copy(data.hipsRest).add(delta)
    }
  })

  /**
   * Olhar vivo (só no visual; o rig do motor e a hitbox não mudam): pescoço e cabeça acompanham a
   * bola — na escalação, a câmera — com limites anatômicos e suavização. Some durante a chapa, o
   * peito e a cabeçada, quando a pose do motor manda.
   */
  function lookAtTarget(r: Rig, dt: number) {
    const L = look
    const nb = data.bound.neck, hb = data.bound.head
    if (!nb || !hb) return
    let wgt = 1
    if (rig) L.v.copy(camera.position)
    else {
      const g = session.g
      const p = g?.players[index]
      if (!g || !p) return
      L.v.set(g.ball.x, g.ball.y, g.ball.z)
      if (p.anim.action !== 'none') wgt = 1 - p.anim.actW
    }
    r.head.getWorldPosition(L.hp)
    r.chest.getWorldQuaternion(L.qc)
    L.qcInv.copy(L.qc).invert()
    L.v.sub(L.hp).applyQuaternion(L.qcInv) // alvo no referencial do peito
    r.head.getWorldQuaternion(L.qh)
    L.f.set(0, 0, 1).applyQuaternion(L.qh).applyQuaternion(L.qcInv) // frente atual da cabeça
    const yawT = Math.atan2(L.v.x, L.v.z)
    // alvo atrás das costas: não torce o pescoço, volta ao neutro
    if (Math.abs(yawT) > 2.0) wgt *= Math.max(0, 1 - (Math.abs(yawT) - 2.0) / 0.6)
    const pitchT = Math.atan2(L.v.y, Math.hypot(L.v.x, L.v.z))
    const yaw0 = Math.atan2(L.f.x, L.f.z)
    const pitch0 = Math.atan2(L.f.y, Math.hypot(L.f.x, L.f.z))
    const cl = (x: number, a: number) => Math.max(-a, Math.min(a, x))
    const dy = cl(cl(yawT, 1.15) - yaw0, 1.15) * wgt
    const dp = cl(cl(pitchT, 0.75) - pitch0, 0.7) * wgt
    const k = 1 - Math.exp(-7 * dt)
    L.yaw += (dy - L.yaw) * k
    L.pitch += (dp - L.pitch) * k
    L.dc.setFromEuler(L.e.set(-L.pitch, L.yaw, 0, 'YXZ'))
    // 40% no pescoço, 60% na cabeça (mesmo eixo: a composição é exata)
    L.dn.copy(L.id).slerp(L.dc, 0.4)
    L.dh.copy(L.id).slerp(L.dc, 0.6)
    L.qn.copy(L.dn).multiply(r.neck.quaternion) // pescoço local'
    // cabeça local' = inv(Qn') · Dh · Qn' · Qh
    L.qhl.copy(L.qn).invert().multiply(L.dh).multiply(L.qn).multiply(r.head.quaternion)
    nb.bone.quaternion.copy(nb.invParentRest).multiply(L.qn).multiply(nb.rest)
    hb.bone.quaternion.copy(hb.invParentRest).multiply(L.qhl).multiply(hb.rest)
  }

  return (
    <group ref={wrap}>
      <primitive object={data.root} />
    </group>
  )
}


/** Se um .glb falhar, mantém o visual procedural em vez de derrubar a cena. */
export class ModelBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.warn('[modelo 3D] falhou ao carregar, usando visual procedural:', e) }
  render() { return this.state.failed ? (this.props.fallback ?? null) : this.props.children }
}
