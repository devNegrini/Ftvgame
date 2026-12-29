import * as THREE from 'three'

/**
 * Detalhe procedural de areia aplicado por cima da textura (onBeforeCompile), em coordenadas do mundo:
 *  - manchas amplas de tom (quebram a repetição da textura e o aspecto de "carpete");
 *  - dentro da quadra, areia revolvida pelos jogadores: torrões e buracos de pisada com relevo
 *    (bump por derivadas da altura) e tom um pouco mais escuro, que se desfaz perto das bordas.
 * Custo: alguns ruídos de valor por pixel, sem texturas extras (ok para GPU integrada).
 */
/** sombras de nuvens passando: x = tempo (s), y = força (0 = sem nuvens, à noite ou no ginásio) */
export const cloudShade = { value: new THREE.Vector2(0, 0) }

const mats = new Set<THREE.MeshStandardMaterial>()
let bump = false

/** relevo e grão fino da areia só no modo Alto; o tom (manchas, torrões, pisadas) vale nos dois */
export function setSandBump(on: boolean) {
  bump = on
  for (const m of mats) applyBump(m)
}
function applyBump(m: THREE.MeshStandardMaterial) {
  const has = !!m.defines && 'SAND_BUMP' in m.defines
  if (has === bump) return
  m.defines = { ...(m.defines ?? {}) }
  if (bump) m.defines.SAND_BUMP = ''
  else delete m.defines.SAND_BUMP
  m.needsUpdate = true
}

export function addSandDetail(m: THREE.MeshStandardMaterial, half: { x: number; z: number }, strength = 1) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSandHalf = { value: new THREE.Vector2(half.x, half.z) }
    sh.uniforms.uSandK = { value: strength }
    sh.uniforms.uNuvem = cloudShade
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSandW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSandW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSandW;
        uniform vec2 uSandHalf;
        uniform float uSandK;
        uniform vec2 uNuvem;
        float sHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float sNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float sCourt(vec2 p) { return 1.0 - smoothstep(-0.6, 1.4, max(abs(p.x) - uSandHalf.x, abs(p.y) - uSandHalf.y)); }
        float sTrod(vec2 p) {
          // torrões (≈40 cm) + pisadas (≈15 cm), mais marcados no meio de cada lado da quadra
          float a = sNoise(p * 2.4 + 3.1), b = sNoise(p * 6.3 - 7.7);
          return a * 0.6 + b * 0.4;
        }
        float sPits(vec2 p) {
          // buracos de pisada (≈12 cm): só uma oitava e transição larga, para sair manchas redondas
          // (com duas oitavas e limiar estreito saíam contornos finos que pareciam rachaduras)
          float n = sNoise(p * 8.7 + 21.3);
          return smoothstep(0.6, 0.92, n);
        }
        float sGrainFade(vec2 p, float f) {
          // grão fino só onde há pixels suficientes para ele (evita cintilar ao longe)
          return 1.0 - smoothstep(0.25, 0.8, length(fwidth(p)) * f);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // tom (manchas, torrões e pisadas): só cor, barato — vale também no modo Leve
          vec2 sp = vSandW.xz;
          float mottle = sNoise(sp * 0.33) * 0.6 + sNoise(sp * 0.95 + 11.0) * 0.4;
          diffuseColor.rgb *= mix(0.93, 1.05, mottle);
          if (uNuvem.y > 0.0) {
            vec2 np = sp * 0.055 + vec2(uNuvem.x * 0.035, uNuvem.x * 0.012);
            float nv = sNoise(np) * 0.7 + sNoise(np * 2.3 + 5.0) * 0.3;
            diffuseColor.rgb *= 1.0 - uNuvem.y * smoothstep(0.52, 0.74, nv) * vec3(1.0, 0.92, 0.8);
          }
          #ifndef SAND_FAR
          // areia revolvida: mais escura nos buracos, levemente mais quente
          float court = sCourt(sp) * uSandK;
          float trod = sTrod(sp);
          float pits = sPits(sp);
          diffuseColor.rgb *= 1.0 - court * (0.03 + 0.11 * (1.0 - trod) + 0.07 * pits);
          diffuseColor.r *= 1.0 + court * 0.015;
          #ifndef SAND_BUMP
          // Leve: sem relevo, as pisadas e torrões precisam de mais contraste de tom para aparecer
          diffuseColor.rgb *= 1.0 - court * (0.07 * (1.0 - trod) + 0.10 * pits);
          #endif
          #ifdef SAND_BUMP
          // grão fino: grãos claros e escuros misturados (só no Alto)
          float gr = sGrainFade(sp, 38.0);
          diffuseColor.rgb *= 1.0 + gr * (sNoise(sp * 38.0) - 0.5) * 0.09;
          #endif
          #endif
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #if defined(SAND_BUMP) && !defined(SAND_FAR)
        {
          vec2 sp = vSandW.xz;
          float court = sCourt(sp) * uSandK;
          float h = court * (sTrod(sp) * 0.05 - sPits(sp) * 0.012)
            + sGrainFade(sp, 38.0) * sNoise(sp * 38.0) * 0.0035;
          vec3 dpdx = dFdx(-vViewPosition), dpdy = dFdy(-vViewPosition);
          float hx = dFdx(h), hy = dFdy(h);
          vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
          float det = dot(dpdx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - grad);
        }
        #endif`)
  }
  m.customProgramCacheKey = () => 'areia-detalhe-v5'
  // fora da quadra (strength 0) só a variação de tom: o terreno cobre quase a tela toda e o resto não apareceria
  if (strength <= 0) m.defines = { ...(m.defines ?? {}), SAND_FAR: '' }
  mats.add(m)
  applyBump(m)
  m.addEventListener('dispose', () => mats.delete(m))
  return m
}
