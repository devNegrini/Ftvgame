import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { session } from '../game/session'
import { modelUrl } from '../game/characters'
import { HIPS_Y, type Rig } from '../game/rig'
import { replay } from '../game/replay'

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
    color: new THREE.Color(0.80, 0.80, 0.80), // a luz direta das arenas é forte: guarda margem para o rosto não estourar
    normalMap: src.normalMap,
    normalScale: src.normalScale,
    roughnessMap: src.roughnessMap,
    roughness: 0.78,
    metalness: 0,
    // aveludado discreto e quase neutro (o tom quente vem do espalhamento, não do brilho)
    sheen: 0.08,
    sheenColor: new THREE.Color('#ffd2c2'),
    sheenRoughness: 0.45,
    specularIntensity: 0.42,
    specularColor: new THREE.Color('#fff1ea'),
    envMapIntensity: 0.45, // só o ginásio tem reflexo de ambiente: branco e de todos os lados, empalidecia a pele
  })
  m.onBeforeCompile = (sh) => {
    // o sol de fundo não faz sombra: sem isto ele atravessava a cabeça e acendia riscos ao lado do nariz e na boca
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vCara;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCara = smoothstep( 1.78, 1.82, position.y ) * smoothstep( 0.07, 0.12, position.z ) * smoothstep( 0.105, 0.075, abs( position.x ) );')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCara;').replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        /float dotNL = saturate\( dot\( geometryNormal, directLight.direction \) \);/,
        `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
        dotNL *= 1.0 - vCara * smoothstep( 0.0, -0.35, dot( directLight.direction, geometryViewDir ) );`,
      ).replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
        float ndlRaw = dot( geometryNormal, directLight.direction );
        float sssAmt = max( saturate( ( ndlRaw + 0.55 ) / 1.55 ) - saturate( ndlRaw ), 0.0 );
        reflectedLight.directDiffuse += directLight.color * sssAmt * vec3( 1.0, 0.66, 0.52 ) * BRDF_Lambert( material.diffuseColor ) * 0.3;`,
      ),
    ).replace(
      // tom de pele um pouco menos alaranjado: a luz quente da praia já soma cor
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), diffuseColor.rgb, 0.97 );
      diffuseColor.rgb = max( diffuseColor.rgb, vec3( 0.0 ) );`,
    ).replace(
      // mais luz de preenchimento (segue a luz da arena): sombra suave de animação, sem escurecer o rosto
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
      // a areia clara devolve luz de baixo: queixo, pescoço e sob a testa não apagam na luz do teto
      float praCima = inverseTransformDirection( normal, viewMatrix ).y;
      reflectedLight.indirectDiffuse *= 1.25 + 0.6 * ( 0.5 - 0.5 * praCima );`,
    ).replace(
      // testa e ombros sob luz forte: o brilho satura aos poucos, em vez de estourar em amarelo
      '#include <opaque_fragment>',
      `// dentro da boca e das narinas (cor quase preta) não bate sol: a luz de trás, sem sombra, atravessava a cabeça
      outgoingLight *= smoothstep( 0.006, 0.045, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
      float forte = max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
      if ( forte > 0.5 ) outgoingLight *= ( 0.5 + ( forte - 0.5 ) / ( 1.0 + ( forte - 0.5 ) * 1.1 ) ) / forte;
      #include <opaque_fragment>`,
    )
  }
  m.customProgramCacheKey = () => 'pele-sss-v14'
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

/** Cabelo, sobrancelhas e barba esculpidos: brilho macio, sem o aveludado do tecido (anisotropia aqui virava pontos acesos no modo alto). */
function makeStrands(src: THREE.MeshStandardMaterial) {
  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale,
    roughness: 0.62,
    metalness: 0,
    specularIntensity: 0.35,
    envMapIntensity: 0.6,
    side: src.side,
  })
}

/** deslocamento do cabelo (no espaço da cabeça) e da roupa (no do quadril), em metros, e o tremular do tecido */
interface Soft { pelo: { value: THREE.Vector3 }; pano: { value: THREE.Vector3 }; vento: { value: THREE.Vector2 } }
const newSoft = (): Soft => ({ pelo: { value: new THREE.Vector3() }, pano: { value: new THREE.Vector3() }, vento: { value: new THREE.Vector2() } })

/**
 * Cabelo e barra da roupa soltos: cada ponto se afasta conforme o peso gravado no modelo (_solto, de
 * assets/blender/maciez.py). O tecido só abre para longe do corpo, para não entrar na pele.
 */
function addSoft(m: THREE.Material, u: Soft) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPelo = u.pelo; sh.uniforms.uPano = u.pano; sh.uniforms.uVento = u.vento
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _solto; uniform vec3 uPelo; uniform vec3 uPano; uniform vec2 uVento;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += uPelo * _solto.r;
        if (_solto.g > 0.0) {
          // para fora do tronco (camisa) ou da coxa (bermuda)
          float coxa = step(position.y, 0.93);
          vec2 fora = normalize(vec2(position.x - coxa * sign(position.x) * 0.133, position.z - 0.02) + 1e-4);
          float abre = max(dot(uPano.xz, fora), 0.0);
          float onda = sin(uVento.y + position.x * 19.0 + position.z * 13.0 - position.y * 16.0);
          transformed.xz += (uPano.xz * 0.12 + fora * (abre * 0.9 + uVento.x * max(onda + 0.45, 0.0))) * _solto.g;
          transformed.y += uPano.y * _solto.g;
        }`)
  }
  m.customProgramCacheKey = () => 'solto-v1'
}

/** mãos: quanto cada uma fecha (rad por dedo) e medidas da mão no modelo (extras.mao, de maciez.py) */
interface Hands { fecha: { value: THREE.Vector2 }; joia: { value: THREE.Vector2 }; base: { value: THREE.Vector3 }; polegar: { value: THREE.Vector2 } }
/** dobra os dedos em arco para a palma e recolhe o polegar (posição de repouso: braço para baixo, palma para o corpo) */
function addHands(m: THREE.Material, u: Hands) {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m)
  m.onBeforeCompile = (sh, r) => {
    before(sh, r)
    sh.uniforms.uFecha = u.fecha; sh.uniforms.uJoia = u.joia; sh.uniforms.uMao = u.base; sh.uniforms.uPolegar = u.polegar
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 _mao; uniform vec2 uFecha; uniform vec2 uJoia; uniform vec3 uMao; uniform vec2 uPolegar;
      void dobraMao(inout vec3 p, inout vec3 n) {
        float lado = p.x < 0.0 ? -1.0 : 1.0, fecha = lado > 0.0 ? uFecha.x : uFecha.y;
        if (_mao.r > 0.5) {
          float s = max(uMao.x - p.y, 0.0), comp = max(_mao.g * 0.25, 0.03), k = fecha / comp, a = k * s;
          float d = (p.x * lado - uMao.y), c = cos(a), sn = sin(a), kk = max(k, 0.01);
          // arco: a linha do dedo curva para dentro (−x) e a espessura gira junto
          p.x = lado * (uMao.y - (1.0 - c) / kk + d * c); p.y = uMao.x - sn / kk - d * sn;
          p.z = mix(p.z, uMao.z, min(s / comp, 1.0) * clamp(fecha * 0.16, 0.0, 0.3)); // fechando, os dedos se juntam
          n = vec3(lado * (n.x * lado * c + n.y * sn), n.y * c - n.x * lado * sn, n.z);
        } else if (_mao.b > 0.0) {
          // joia: o polegar abre para longe da palma em vez de fechar sobre os dedos
          float a = _mao.b * mix(clamp(fecha * 0.34, 0.0, 0.85), -0.12, lado > 0.0 ? uJoia.x : uJoia.y), c = cos(a), sn = sin(a);
          vec2 q = p.yz - uPolegar;
          p.yz = uPolegar + vec2(q.x * c + q.y * -sn, q.x * sn + q.y * c) * vec2(1.0);
          n.yz = vec2(n.y * c - n.z * sn, n.y * sn + n.z * c);
          p.x -= lado * a * 0.012;
        }
      }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 mPos = position; if (_mao.r + _mao.b > 0.0) dobraMao(mPos, objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = mPos;')
  }
  m.customProgramCacheKey = () => key() + '+mao-v2'
}

/** olhos: giro do globo (guinada, inclinação) em volta do centro de cada um; os dentes, na mesma malha, não giram */
interface Gaze { giro: { value: THREE.Vector2 }; olho: { value: THREE.Vector4 } }
function addGaze(m: THREE.Material, u: Gaze) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGiro = u.giro; sh.uniforms.uOlho = u.olho
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      uniform vec2 uGiro; uniform vec4 uOlho;
      vec3 giraOlho(vec3 v) {
        float cy = cos(uGiro.x), sy = sin(uGiro.x), cp = cos(uGiro.y), sp = sin(uGiro.y);
        v = vec3(v.x, v.y * cp + v.z * sp, v.z * cp - v.y * sp);
        return vec3(v.x * cy + v.z * sy, v.y, v.z * cy - v.x * sy);
      }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nbool ehOlho = abs(position.y - uOlho.y) < uOlho.w * 1.1;\nif (ehOlho) objectNormal = giraOlho(objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (ehOlho) { vec3 co = vec3(sign(position.x) * uOlho.x, uOlho.yz); transformed = co + giraOlho(position - co); }')
  }
  m.customProgramCacheKey = () => 'olhar-v1'
}
/** centro e raio dos globos, medidos na malha (os olhos são os pontos de cima; os dentes ficam bem abaixo) */
function eyeSpec(g: THREE.BufferGeometry) {
  const p = g.attributes.position; let top = -9
  for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i))
  let x0 = 9, x1 = -9, y0 = 9, z1 = -9
  for (let i = 0; i < p.count; i++) if (p.getX(i) > 0 && p.getY(i) > top - 0.09) { x0 = Math.min(x0, p.getX(i)); x1 = Math.max(x1, p.getX(i)); y0 = Math.min(y0, p.getY(i)); z1 = Math.max(z1, p.getZ(i)) }
  const r = (x1 - x0) / 2
  return new THREE.Vector4((x0 + x1) / 2, (top + y0) / 2, z1 - r, r)
}

/** areia grudada em quem caiu: quanto na frente e quanto nas costas (0..1) */
interface Dirt { value: THREE.Vector2 }
/** grãos na roupa e na pele, em manchas que diminuem conforme a areia cai (posição de repouso: a mancha anda com o corpo) */
function addDirt(m: THREE.Material, u: Dirt) {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m)
  m.onBeforeCompile = (sh, r) => {
    before(sh, r)
    sh.uniforms.uAreia = u
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest; uniform vec2 uAreia;
      float aHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float aNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(aHash(i), aHash(i + vec3(1, 0, 0)), f.x), mix(aHash(i + vec3(0, 1, 0)), aHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(aHash(i + vec3(0, 0, 1)), aHash(i + vec3(1, 0, 1)), f.x), mix(aHash(i + vec3(0, 1, 1)), aHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (uAreia.x + uAreia.y > 0.01) {
        float frente = smoothstep(-0.03, 0.07, vRest.z);
        float k = mix(uAreia.y, uAreia.x, frente) * (1.0 - 0.6 * smoothstep(1.85, 1.95, vRest.y));
        float mancha = aNoise(vRest * 23.0) * 0.45 + aNoise(vRest * 71.0 + 7.0) * 0.55;
        float grao = aNoise(vRest * 260.0);
        float a = smoothstep(0.0, 0.22, mancha - (1.0 - 0.5 * k)) * (0.35 + 0.65 * smoothstep(0.35, 0.6, grao));
        a = max(a, step(1.0 - 0.1 * k, aNoise(vRest * 190.0 + 3.0)) * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.45, 0.24) * (0.8 + 0.4 * grao), a * min(k * 2.0, 0.9));
      }`)
  }
  m.customProgramCacheKey = () => key() + '+areia-v2'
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
const BLINK: Record<string, number> = { bruninho: 1.14, zeca: 1, caua: 1.21, taina: 1.01, pedrao: 1.27 }
const AX = new THREE.Vector3(0, 1, 0)

/**
 * Mola no mundo presa a um osso: k = rigidez, c = amortecimento, ar = quanto o ar segura (atraso na corrida),
 * g = quanto pende para baixo quando o corpo vira, max = limite (m).
 */
interface SpringSpec { k: number; c: number; ar: number; g: number; max: number }
const HAIR: SpringSpec = { k: 190, c: 11, ar: 2.6, g: 19, max: 0.2 }
const CLOTH: SpringSpec = { k: 330, c: 17, ar: 2.6, g: 7, max: 0.06 }
const newSpring = () => ({ on: false, at: new THREE.Vector3(), d: new THREE.Vector3(), v: new THREE.Vector3() })
const sw = { a: new THREE.Vector3(), m: new THREE.Vector3(), up: new THREE.Vector3(), q: new THREE.Quaternion() }

/** avança a mola e devolve em `out` o deslocamento no referencial do osso; retorna a velocidade do osso (m/s) */
function swing(s: ReturnType<typeof newSpring>, bone: THREE.Object3D, dt: number, S: SpringSpec, out: THREE.Vector3) {
  const { a, m, up, q } = sw
  a.setFromMatrixPosition(bone.matrixWorld)
  bone.getWorldQuaternion(q)
  m.copy(a).sub(s.at); s.at.copy(a)
  if (!s.on || m.length() > 0.6 || dt <= 0) { s.on = true; s.d.set(0, 0, 0); s.v.set(0, 0, 0); out.set(0, 0, 0); return 0 }
  // d = ponta solta − osso; v = velocidade da ponta no mundo
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, vx = m.x / dt, vy = m.y / dt, vz = m.z / dt
  up.set(0, 1, 0).applyQuaternion(q) // de pé = (0, 1, 0): a gravidade já está no formato do modelo
  for (let i = 0; i < n; i++) {
    s.v.x += (-S.k * s.d.x - S.c * (s.v.x - vx) - S.ar * s.v.x + S.g * up.x) * h
    s.v.y += (-S.k * s.d.y - S.c * (s.v.y - vy) - S.ar * s.v.y + S.g * (up.y - 1)) * h
    s.v.z += (-S.k * s.d.z - S.c * (s.v.z - vz) - S.ar * s.v.z + S.g * up.z) * h
    s.d.x += (s.v.x - vx) * h; s.d.y += (s.v.y - vy) * h; s.d.z += (s.v.z - vz) * h
  }
  const l = s.d.length()
  if (l > S.max) s.d.multiplyScalar(S.max / l)
  out.copy(s.d).applyQuaternion(q.invert())
  return Math.hypot(vx, vy, vz)
}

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
    const soft = newSoft(), dirt: Dirt = { value: new THREE.Vector2() }
    const hands: Hands = { fecha: { value: new THREE.Vector2(0.5, 0.5) }, joia: { value: new THREE.Vector2(rig && id === 'pedrao' ? 1 : 0, 0) }, base: { value: new THREE.Vector3() }, polegar: { value: new THREE.Vector2() } }
    const gaze: Gaze = { giro: { value: new THREE.Vector2() }, olho: { value: new THREE.Vector4() } }
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone
      const m = o as THREE.SkinnedMesh
      if (m.isMesh) {
        const map = (m.material as THREE.MeshStandardMaterial).map
        if (map) map.anisotropy = 8
        m.frustumCulled = false // a caixa de repouso não cobre o Shark Attack
        const mat = m.material as THREE.MeshStandardMaterial
        // cabelo, cílios, sobrancelhas e olhos (recorte alfa): sem auto-sombra entre as camadas
        if (mat && mat.name.endsWith('_pele')) {
          m.material = makeSkin(mat)
          const med = (m.userData.mao ?? m.parent?.userData.mao) as number[] | undefined
          if (med && m.geometry.getAttribute('_mao')) { hands.base.value.set(med[0], med[1], med[2]); hands.polegar.value.set(med[3], med[4]); addHands(m.material as THREE.Material, hands) }
        }
        else if (mat && mat.name.endsWith('_atlas')) {
          m.material = makeCloth(mat)
          if (m.geometry.getAttribute('_solto')) addSoft(m.material as THREE.Material, soft)
        }
        else if (mat && mat.name.endsWith('_fios')) {
          m.material = makeStrands(mat)
          if (m.geometry.getAttribute('_solto')) addSoft(m.material as THREE.Material, soft)
        }
        else if (mat && mat.name.endsWith('_olhos')) { m.material = makeEyes(mat); gaze.olho.value.copy(eyeSpec(m.geometry)); addGaze(m.material as THREE.Material, gaze) }
        if (mat && !rig && /_(pele|atlas)$/.test(mat.name)) addDirt(m.material as THREE.Material, dirt)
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
      root, bound, lids, soft, dirt, hands, gaze,
      hipsRest: hips.position.clone(),
      invRootRest: restOf('root').invert(),
    }
  }, [scene, shadow, rig, id])

  useEffect(() => {
    onReady(true)
    return () => onReady(false)
  }, [data, onReady])

  const blink = useMemo(() => ({ t: -1 - Math.random() * 4, q: new THREE.Quaternion() }), [])
  const effort = useMemo(() => ({ v: 0 }), [])
  const delta = useMemo(() => new THREE.Vector3(), [])
  const lag = useMemo(() => ({ pelo: newSpring(), pano: newSpring(), t: 0 }), [])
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
    const pl = rig ? undefined : g?.players[index]
    // esforço: aperta os olhos no golpe e no mergulho
    effort.v += ((pl && (pl.attackT >= 0 || pl.dive.t >= 0 && pl.dive.t < pl.dive.tc + 0.3 || pl.hitT > 0.38) ? 0.38 : 0) - effort.v) * Math.min(1, 14 * dt)
    const shut = Math.max(effort.v, blink.t <= 0 ? 0 : blink.t < 0.06 ? blink.t / 0.06 : Math.max(0, 1 - (blink.t - 0.07) / 0.1))
    // mãos: soltas paradas, fechadas na corrida, abertas para apoiar na queda e no ar
    {
      const F = data.hands.fecha.value, sp = pl ? Math.min(1, Math.hypot(pl.vx, pl.vz) / 5) : 0
      const low = r.hips.matrixWorld.elements[13] < 0.6, air = !!pl && !pl.onGround
      for (let i = 0; i < 2; i++) {
        const up = r.elbow[i].matrixWorld.elements[13] > r.neck.matrixWorld.elements[13] // braço erguido: punho na comemoração
        const party = !!g && (g.phase === 'point' || g.phase === 'over') && up && !air
        const want = rig ? (i === 0 && id === 'pedrao' ? 4.1 : i === 0 && id === 'caua' ? 1.25 : 0.55) : low ? 0.12 : air ? 0.3 : party ? 2.7 : 0.5 + 1.7 * sp + (i ? 0.1 : 0)
        const c = i === 0 ? F.x : F.y, n = c + (want - c) * Math.min(1, 11 * dt)
        if (i === 0) F.x = n; else F.y = n
      }
    }
    blink.q.setFromAxisAngle(AX, Math.min(1, shut) * (BLINK[id] ?? 1))
    for (const l of data.lids) l.bone.quaternion.copy(l.rest).multiply(blink.q)
    {
      swing(lag.pelo, r.head, dt, HAIR, data.soft.pelo.value)
      const sp = swing(lag.pano, r.hips, dt, CLOTH, data.soft.pano.value)
      lag.t += dt * (7 + Math.min(sp, 7) * 2.2)
      data.soft.vento.value.set(0.002 + 0.0022 * Math.min(sp, 7), lag.t)
    }
    if (!rig && g) {
      // deitado na areia ela gruda do lado que encosta; de pé vai caindo em uns 12 s (e some no saque seguinte devagar)
      const D = data.dirt.value, e = r.chest.matrixWorld.elements, y = r.hips.matrixWorld.elements[13]
      if (y < 0.42) {
        const down = -e[9] // para onde o peito aponta: 1 = bruços, −1 = de costas
        D.x = Math.min(1, D.x + dt * 4 * Math.max(0, down + 0.25)); D.y = Math.min(1, D.y + dt * 4 * Math.max(0, 0.25 - down))
      } else if (!replay.active) { const f = dt / 12; D.x = Math.max(0, D.x - f); D.y = Math.max(0, D.y - f) }
    }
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
    // os olhos chegam antes da cabeça e cobrem o que ela não vira
    {
      const G = data.gaze.giro.value, seen = Math.abs(yawT) < 1.9 ? 1 : 0, e = 1 - Math.exp(-22 * dt)
      G.x += (cl(yawT - yaw0 - L.yaw, 0.42) * seen - G.x) * e
      G.y += (cl(pitchT - pitch0 - L.pitch, 0.26) * seen - G.y) * e
    }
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
