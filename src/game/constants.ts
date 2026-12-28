/**
 * Quadra em 3D: X = comprimento (rede em x = 0), Z = largura, Y = altura.
 * halfW/halfD são as metades da área de jogo (16 × 9 m); a rede cobre toda a largura.
 */
export const COURT = { halfW: 8, halfD: 4.5, netH: 2.2, netHalfD: 5.0 }
/** largura da fita da quadra (m), centrada na medida da quadra */
export const LINE_W = 0.05
/**
 * Lance de linha: a bola que cai com a borda a até `out` m por fora da fita, ou entrou por até `in` m
 * (contados da borda de fora), abre o visor de zoom; o ponto espera `dur` s para dar tempo de ver.
 */
export const CLOSE_CALL = { out: 0.45, in: 0.5, dur: 3 }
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
/** impulsão do Shark: põe o pé do chicote (e do bloqueio) ~3 m do chão; depende da altura do quadril (rig.ts) */
export const SHARK_JUMP_V = 10.56
export const RUN_V = 8.2
export const RUN_ACC = 75
export const FIXED_DT = 1 / 120
/** ritmo do jogo: o motor roda este tanto mais rápido que o relógio (bola, jogadores e CPU juntos) */
export const GAME_SPEED = 1
/** pausa depois de cada ponto (s) */
export const POINT_DUR = 1.1
export const WIN_SCORE = 12
export const ATTACK_DUR = 0.55
/** janela do chicote do Shark Attack (pé descendo sobre a bola: vale como cortada) */
/** (o Shark é o ataque difícil: janela curta e pé com alcance menor que a cabeçada) */
export const ATTACK_WIN: [number, number] = [0.3, 0.4]
/** raios da hitbox do pé (varredura) e da canela no chicote do Shark */
export const SHARK_R = { toe: 0.3, shin: 0.24 }
/** instante (s desde o salto) em que o chicote do Shark encontra a bola (CPU e buffer do humano) */
export const SHARK_STRIKE_T = 0.32
/**
 * Buffer de entrada: o aperto adiantado fica guardado e o motor o executa na hora certa
 * (o jogador antecipa, o jogo cronometra).
 *  - shark: quanto um Shark apertado cedo pode esperar a bola chegar ao ponto do chicote
 *  - defense: quanto antes do anel verde o aperto de defesa fica guardado
 */
export const BUFFER = { shark: 0.28, defense: 0.25 }
/**
 * Segurar e soltar (LEVANTAR / MANDAR): aperta para escolher, segura e SOLTA pouco antes
 * do contato. O toque sai melhor conforme o tempo entre soltar e tocar na bola:
 *  - perfect: soltou até `perfect` s antes · good: até `good` s antes · normal: antes disso
 *  - held: ainda segurando no contato (o toque sai pior)
 *  - err: multiplicador do erro de mira de cada faixa
 */
export const RELEASE = { perfect: 0.4, good: 0.8, err: { perfect: 0.2, good: 0.6, normal: 1, held: 1.8 } }
/**
 * Força do golpe do humano (segurar e soltar): enche em `time` s com o botão seguro.
 * aimLoss: quanto a força máxima tira do alcance da mira · bike: força para a bicicleta
 * bikeSpeed / downT: velocidade da bicicleta e tempo caído na areia depois dela
 */
/**
 * Saque viagem (rasante): chance da CPU receber por dificuldade (sem receber = ace) e
 * risco de rede, que cresce com a força
 */
export const VIAGEM = { recv: { easy: 0.62, normal: 0.75, hard: 0.86 }, netRisk: [0.05, 0.15] as [number, number] }
/**
 * Janelas de tempo dos botões, medidas no jogo de referência (Summer Heat, 60 quadros/s):
 *  - attackLead: o ataque (Shark/cabeçada) só sai se o botão vier ≥ 0,58 s antes do golpe
 *    (35 quadros: tempo de correr e saltar); mais tarde o atleta devolve de manchete
 *  - lateLead: passe/levantada apertados a menos de 0,17 s do contato saem ruins (10 quadros)
 *  - earlyLead: apertar com mais de 0,6 s de antecedência faz chegar antes e tocar mais limpo
 */
export const WINDOW = { attackLead: 0.58, lateLead: 0.17, earlyLead: 0.6 }
export const CHARGE = { aimSpeed: 7.5, time: 0.85, aimLoss: 0.55, bike: 0.97, bikeSpeed: 24, downT: 1.2 }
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
/** soft: chance de o bloqueio espirrar para cima no próprio campo (amortecido) */
export const BLOCK = { soft: 0.25, netDist: 1.7, reach: 0.6, speed: 9, power: 0.6, chance: { easy: 0.1, normal: 0.2, hard: 0.3 }, mate: 0.3 }
/** queda depois do Shark (como na final do CFB): parado no chão `still` s, de pé de novo em `up` s */
export const FALL = { still: 0.34, up: 0.95 }
export const DEFENSE = { window: 0.55, dur: 0.6, scale: 1.5, diveMax: 12, assistSpeed: 1.15, humanFast: 0.85, lunge: 0.62, lungeQ: 0.5 }
/** jogadores por time no futevôlei */
export const TEAM_SIZE = 2
/**
 * Saque do futevôlei: a bola fica num montinho de areia atrás da linha de fundo,
 * o sacador mira, carrega a força, corre alguns passos e chuta com o peito do pé.
 *  - setup: tempo até poder sacar · runup: duração da corrida até a bola
 *  - mound: altura do montinho · back: distância da bola atrás da linha de fundo
 *  - meter: velocidade da barra de força (vai e volta) · good: faixa que entra
 */
export const SERVE = { setup: 0.45, runup: 0.42, mound: 0.1, back: 0.5, runDist: 2.4, meter: 1.15, good: [0.45, 0.88] as [number, number] }
/** distância mínima entre parceiros (não se atravessam) */
export const MATE_GAP = 0.75
export const TEAMS = [
  { name: 'AZUL', color: '#2f7bff' },
  { name: 'LARANJA', color: '#ff8a1f' },
]
