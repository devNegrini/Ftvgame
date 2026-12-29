/**
 * Roupas variadas para os cartões da torcida sem renderizar o atlas de novo (public/torcida/atlas.webp): as camisas
 * lisas mudam de cor e, na praia, a calça vira bermuda com a perna de fora. Usado por BeachCrowd e Gym.
 */
export const FAN_GLSL = `
  vec3 fanColor(float k) {
    k = floor(fract(k) * 8.0);
    if (k < 1.0) return vec3(0.62, 0.07, 0.07);
    if (k < 2.0) return vec3(0.78, 0.47, 0.09);
    if (k < 3.0) return vec3(0.06, 0.34, 0.32);
    if (k < 4.0) return vec3(0.72, 0.21, 0.08);
    if (k < 5.0) return vec3(0.05, 0.15, 0.42);
    if (k < 6.0) return vec3(0.14, 0.34, 0.13);
    if (k < 7.0) return vec3(0.60, 0.20, 0.27);
    return vec3(0.80, 0.80, 0.76);
  }
  /** altura do cós da calça de cada figura do atlas (fração do quadro) */
  float fanWaist(float v) {
    if (v < 1.5) return 0.465; if (v < 2.5) return 0.53; if (v < 3.5) return 0.385; if (v < 4.5) return 0.445;
    if (v < 6.5) return 0.50; if (v < 7.5) return 0.475; if (v < 10.5) return 0.44; return 0.48;
  }
  /** pele do rosto de cada figura (linear) */
  vec3 fanSkin(float v) { return v > 10.5 || v < 0.5 ? vec3(0.13, 0.062, 0.036) : vec3(0.62, 0.34, 0.22); }
  /** 1 = pele no desenho original (mãos e barriga não mudam de cor) */
  float fanIsSkin(vec3 c) { return smoothstep(1.35, 1.75, c.r / max(c.b, 0.004)) * smoothstep(1.08, 1.2, c.r / max(c.g, 0.004)); }
  /** troca a cor da camisa azul ou branca (c em linear), guardando dobras e sombras */
  vec3 fanShirt(vec3 c, float v, float y, vec3 tint, float white) {
    float lum = dot(c, vec3(0.3, 0.55, 0.15));
    float blue = smoothstep(1.7, 2.6, c.b / max(c.r, 0.01)) * smoothstep(1.3, 1.9, c.b / max(c.g, 0.01));
    float pale = (abs(v - 2.0) < 0.5 || abs(v - 3.0) < 0.5 || v > 10.5) ? white * smoothstep(0.1, 0.2, min(c.r, min(c.g, c.b))) * smoothstep(0.66, 0.8, c.b / max(c.r, 0.01)) : 0.0;
    vec3 n = mix(c, tint * clamp(lum / 0.085, 0.45, 1.5), blue);
    return mix(n, tint * clamp(lum / 0.72, 0.4, 1.1), pale);
  }`
