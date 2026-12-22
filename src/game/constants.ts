/**
 * Quadra em 3D: X = comprimento (rede em x = 0), Z = largura, Y = altura.
 * halfW/halfD são as metades da área de jogo (16 × 9 m); a rede cobre toda a largura.
 */
export const COURT = { halfW: 8, halfD: 4.5, netH: 2.2, netHalfD: 5.0 }
/** quanto o jogador pode sair da quadra pelas laterais / fundo */
export const RUN_OUT = { back: 1.5, side: 2.5 }
/** raio da bola (m): ~30 cm de diâmetro — um pouco acima da real (22 cm) para ler bem na câmera de TV */
export const BALL_R = 0.15
/** raio usado no contato com os jogadores (mantém o alcance de toque calibrado da jogabilidade) */
export const BALL_HIT_R = 0.34
export const GRAVITY = 20
/** arrasto horizontal linear da bola (1/s) */
export const BALL_DRAG = 0.1
export const PLAYER_G = 34
export const JUMP_V = 11.2
export const RUN_V = 8.2
export const RUN_ACC = 75
export const FIXED_DT = 1 / 120
export const WIN_SCORE = 12
export const ATTACK_DUR = 0.55
/** janela do chicote do Shark Attack (pé descendo sobre a bola: vale como cortada) */
/** (o Shark é o ataque difícil: janela curta e pé com alcance menor que a cabeçada) */
export const ATTACK_WIN: [number, number] = [0.3, 0.4]
/** raios da hitbox do pé (varredura) e da canela no chicote do Shark */
export const SHARK_R = { toe: 0.3, shin: 0.24 }
export const ATTACK_CD = 0.8
export const HIT_CD = 0.16
/**
 * Ataque de cabeça: pulo (Espaço) com a bola chegando na cabeça perto do ápice.
 * win: janela (s desde a impulsão; o ápice é JUMP_V / PLAYER_G ≈ 0,33 s) · speed: velocidade
 * horizontal da cabeçada · netDist: distância máxima da rede para valer como ataque
 */
export const HEADER = { win: [0.13, 0.5] as [number, number], speed: 14, netDist: 4.6, power: 0.8 }
/**
 * Defesa contra ataques (Shark / cabeçada):
 *  - assistida: o jogador humano ativo corre sozinho para onde a bola vai chegar;
 *  - no tempo certo (Espaço ou F com a bola a menos de `window` s do contato) faz a defesa
 *    limpa: hitbox maior, mergulho até a bola e levantada perfeita para o parceiro.
 */
/**
 * Bloqueio de Shark: perto da rede, o Shark contra um ataque adversário rebate a bola
 * para baixo no campo de quem atacou.
 *  - netDist: distância máxima da rede para bloquear · reach: quanto o pé passa da rede
 *  - speed/power: velocidade e "força" do rebote · chance: CPU que tenta bloquear
 */
export const BLOCK = { netDist: 1.7, reach: 0.6, speed: 9, power: 0.6, chance: { easy: 0.1, normal: 0.2, hard: 0.3 }, mate: 0.3 }
export const DEFENSE = { window: 0.55, dur: 0.6, scale: 1.5, diveMax: 12, assistSpeed: 1.15, humanFast: 0.85 }
/** jogadores por time no futevôlei */
export const TEAM_SIZE = 2
/**
 * Saque do futevôlei: a bola fica num montinho de areia atrás da linha de fundo,
 * o sacador mira, carrega a força, corre alguns passos e chuta com o peito do pé.
 *  - setup: tempo até poder sacar · runup: duração da corrida até a bola
 *  - mound: altura do montinho · back: distância da bola atrás da linha de fundo
 *  - meter: velocidade da barra de força (vai e volta) · good: faixa que entra
 */
export const SERVE = { setup: 0.9, runup: 0.55, mound: 0.1, back: 0.5, runDist: 2.4, meter: 1.15, good: [0.45, 0.88] as [number, number] }
/** distância mínima entre parceiros (não se atravessam) */
export const MATE_GAP = 0.75
export const TEAMS = [
  { name: 'AZUL', color: '#2f7bff' },
  { name: 'LARANJA', color: '#ff8a1f' },
]
