import { SIZE } from './rig'

/**
 * Quadra em 3D: X = comprimento (rede em x = 0), Z = largura, Y = altura.
 * halfW/halfD são as metades da área de jogo (16 × 9 m); a rede cobre toda a largura.
 */
export const COURT = { halfW: 8, halfD: 4.5, netH: 2.2, netHalfD: 5.0 }
/**
 * Regras que mudaram ao longo da história do futevôlei (a carreira joga cada época com as dela):
 *  - shark: o Shark Attack já existe (Léo Tubarão, 2002). Sem ele o ataque é de cabeça e o bloqueio é com o salto
 *  - netH: altura da rede (2,43 m até o começo dos anos 90)
 *  - minTouches: toques obrigatórios antes de passar a bola (eram 2 com a rede alta; a recepção não voltava direto)
 *  - halfW: metade do comprimento da quadra (a oficial tem 18 × 9 m; fora da carreira o jogo usa 16 × 9)
 *  - side: jogadores de cada lado · reserve: trinca, dois em quadra e um reserva que pode entrar
 *  - sets: formato de cada set (3 = melhor de três). Vazio = um set até winScore com diferença de 2
 *  - bike2: ponto de bicicleta vale 2 (Mundial 4x4)
 */
export interface SetSpec {
  to: number
  /** diferença mínima e placar em que ela deixa de valer (0 = sem limite) */
  lead: 1 | 2
  cap: number
  /** com vantagem: só marca ponto quem saca; quem ganha o rali na recepção ganha o saque */
  sideOut: boolean
  /** troca de quadra a cada tantos pontos somados */
  swap: number
}
export interface Rules { shark: boolean; netH: number; minTouches: 1 | 2; halfW: number; side: 2 | 4; reserve: boolean; sets: SetSpec[]; bike2: boolean }
export const RULES: Rules = { shark: true, netH: 2.2, minTouches: 1, halfW: 8, side: 2, reserve: false, sets: [], bike2: false }
/** largura da fita da quadra (m), centrada na medida da quadra */
export const LINE_W = 0.05
/**
 * Lance de linha: a bola que cai com a borda a até `out` m por fora da fita, ou entrou por até `in` m
 * (contados da borda de fora), abre o visor de zoom; o ponto espera `dur` s para dar tempo de ver.
 */
export const CLOSE_CALL = { out: 0.45, in: 0.5, dur: 2.4 }
/** quanto o jogador pode sair da quadra pelas laterais / fundo */
export const RUN_OUT = { back: 1.5, side: 2.5 }
/** raio da bola (m): ~30 cm de diâmetro — um pouco acima da real (22 cm) para ler bem na câmera de TV */
export const BALL_R = 0.15
/** raio usado no contato com os jogadores (mantém o alcance de toque calibrado da jogabilidade) */
export const BALL_HIT_R = 0.34
/**
 * gravidade da bola: um pouco acima da real (9,8) para o passe e a levantada andarem ligeiros sem acelerar os
 * jogadores. As alturas continuam reais; só o tempo de voo encurta
 */
export const GRAVITY = 13.7
/** arrasto horizontal linear da bola (1/s) */
export const BALL_DRAG = 0.1
/** saltos de atleta na areia: ~0,65 m na cabeçada e no bloqueio, ~0,85 m no Shark (com corrida e impulso de perna) */
export const PLAYER_G = 11
export const JUMP_V = 3.78
/** o corpo de cabeça para baixo é que leva o pé acima da fita: ~2,7 m do chão */
export const SHARK_JUMP_V = 4.32
export const RUN_V = 6.2
export const RUN_ACC = 42
/**
 * Distância (m) do centro do corpo à rede: o pé esticado do Shark e do bloqueio fica do próprio lado.
 *  - brake: perto dela a velocidade cai junto com a distância (1/s), em vez de bater numa parede
 *  - skin: folga entre o osso mais avançado e a rede (o tênis e a roupa passam um pouco do osso)
 */
export const NET_GAP = { body: 0.95, brake: 9, skin: 0.1 }
/**
 * Contato com a bola: ela chega até o corpo, é amortecida e sai empurrada, em vez de inverter no ar.
 *  - in / out: limites (s) da chegada e do empurrão · hit: duração do gesto depois do contato
 *  - atkIn / atkOut: limites no ataque e no bloqueio, em que o contato é seco (a hora do bloqueio depende disso)
 * A hitbox só diz quem alcança a bola: ela segue no próprio voo até encostar (ou até o ponto mais perto do corpo),
 * e sai da pele. Antes era puxada de uns 80 cm e parecia ter ímã.
 */
export const TOUCH = { in: [0.008, 0.1] as [number, number], out: [0.05, 0.09] as [number, number], atkIn: 0.03, atkOut: 0.02, hit: 0.5 }
export const FIXED_DT = 1 / 120
/** ritmo do jogo: o motor roda este tanto mais rápido que o relógio (bola, jogadores e CPU juntos) */
export const GAME_SPEED = 1.1
/** pausa depois de cada ponto (s) */
export const POINT_DUR = 0.9
export const WIN_SCORE = 12
export const ATTACK_DUR = 0.72
/** janela do chicote do Shark Attack (pé descendo sobre a bola: vale como cortada) */
/** (o Shark é o ataque difícil: janela curta e pé com alcance menor que a cabeçada) */
export const ATTACK_WIN: [number, number] = [0.3, 0.4]
/** raios da hitbox do pé (varredura) e da canela no chicote do Shark */
export const SHARK_R = { toe: 0.3, shin: 0.24 }
/** instante (s desde o salto) em que o chicote do Shark encontra a bola (CPU e buffer do humano) */
export const SHARK_STRIKE_T = 0.32
/** altura da bola nesse instante (m): cresce com a perna, não com o salto */
export const SHARK_Y = 2.6 + 1.85 * (SIZE - 1)
/**
 * Salto guiado: na impulsão o atleta ajusta a direção e a altura para o pé (Shark) ou a testa (cabeçada) encontrar a
 * bola no instante t. front/side/up: onde a bola fica em relação ao corpo nesse instante (m, medido no esqueleto);
 * v: velocidade máxima no plano · vy: limites do salto
 */
export const STRIKE = {
  shark: { t: 0.335, front: 0.704, side: 0.352, up: 1.742, v: 5.5, vy: [3.7, 4.9] as [number, number] },
  header: { t: 0.33, front: -0.053, side: 0, up: 1.866, v: 4, vy: [3.4, 4.2] as [number, number] },
}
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
export const VIAGEM = { recv: { easy: 0.62, normal: 0.75, hard: 0.86, ultimate: 0.95 }, netRisk: [0.05, 0.15] as [number, number] }
/**
 * Janelas de tempo dos botões, medidas no jogo de referência (Summer Heat, 60 quadros/s):
 *  - attackLead: o ataque (Shark/cabeçada) só sai se o botão vier ≥ 0,48 s antes do golpe (tempo de correr e saltar;
 *    no jogo de referência são 0,58 s); mais tarde o atleta devolve de manchete
 *  - lateLead: passe/levantada apertados a menos de 0,17 s do contato saem ruins (10 quadros)
 *  - earlyLead: apertar com mais de 0,6 s de antecedência faz chegar antes e tocar mais limpo
 */
export const WINDOW = { attackLead: 0.48, lateLead: 0.17, earlyLead: 0.6 }
export const CHARGE = { aimSpeed: 7.5, time: 0.85, aimLoss: 0.55, bike: 0.97, bikeSpeed: 24, downT: 1.2 }
export const ATTACK_CD = 1
export const HIT_CD = 0.16
/**
 * Ataque de cabeça: pulo (Espaço) com a bola chegando na cabeça perto do ápice.
 * win: janela (s desde a impulsão; o ápice é JUMP_V / PLAYER_G ≈ 0,34 s) · speed: velocidade
 * horizontal da cabeçada · netDist: distância máxima da rede para valer como ataque
 */
export const HEADER = { win: [0.12, 0.6] as [number, number], speed: 12.5, netDist: 4.6, power: 0.8 }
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
/**
 * jump: quando saltar (s desde o salto do atacante) · foot: raio a mais do pé no bloqueio (o corpo
 * fica mais longe da rede, NET_GAP)
 */
/** soft: chance de o bloqueio espirrar para cima no próprio campo (amortecido) */
export const BLOCK = { soft: 0.25, netDist: 1.7, reach: 0.6, jump: [0.17, 0.24] as [number, number], foot: 0.14, speed: 9, power: 0.6, chance: { easy: 0.1, normal: 0.2, hard: 0.3, ultimate: 0.5 }, mate: 0.3 }
/**
 * Salvar a bola se jogando na areia, quando correndo ele chegaria atrasado no toque (mesmo com ela perto).
 *  - h: altura em que ele prefere pegar a bola, y: faixa que o pé alcança (m) · reach: o que a passada normal já alcança (m)
 *  - late: quanto faltaria para o lugar certo do toque na hora em que a bola chega (m); mais que isso, ele se joga
 *  - win: com quanta antecedência sai do chão (s) · v: velocidade do voo · far: até onde vale tentar mesmo sem chance (m)
 *  - turn: com menos tempo que isso não dá para virar o corpo · min: velocidade em que vale se jogar (m/s);
 *    near: chegando atrasado ou com a bola já passando dele, vale até com ela colada (a perna dobra e o corpo segue)
 *  - try: quem não reagiu (CPU que não leu o ataque, humano que não apertou) também se joga, com menos antecedência e
 *    até `far` m; no ataque chega depois da bola em `miss` das vezes (o humano) ou sempre (a CPU); na
 *    bola mansa o humano que não apertou erra `slow` das vezes; quem erra fica `short` m curto, com o pé antes da bola
 *  - No futevôlei bola salva no chão é com o pé, na rasteira: ninguém defende de costas nem de cabeça para trás
 *  - off: distância do corpo ao pé esticado em cada rasteira · up: tempo para ficar de pé de novo (s)
 *  - slip: quanto escorrega (atrito, 1/s) · err: o passe sai menos certeiro
 */
export const DIVE = {
  h: 0.42, y: [0.3, 0.9] as [number, number], reach: 0.95, late: 0.25, win: [0.15, 0.44] as [number, number], turn: 0.26, min: 1.4, near: -2.2, close: 0.6, try: { win: 0.32, far: 3.1, late: 0.11, miss: 0.6, slow: 0.35, short: 0.5 }, v: 8.5, far: 0.8, slip: 5, err: 1.7,
  off: { carrinho: 1.0, lado: 0.9 },
  up: { carrinho: 0.65, lado: 0.9 },
}
/**
 * Ataque curto (botão CURTO + Shark ou cabeçada): a bola cai logo atrás da rede, longe de quem defende no fundo.
 *  - depth: faixa de profundidade depois da rede e ponto inicial da mira (m) · spread: erro na profundidade (m)
 *  - min: velocidade mínima (m/s; sai o mais rápido que ainda passa a fita) · over: com bloqueio na frente, fundura
 *    mínima para cair atrás de quem subiu, e lob: quanto passa acima da fita (m) ·
 *    fool: quanto cai a chance de o companheiro dele ler a jogada · power: força para a regra de defesa (mais lenta que a pancada)
 */
export const SHORT = { depth: [0.9, 3, 1.9] as [number, number, number], spread: 0.45, min: 3, over: 2.4, lob: 1.15, fool: 0.15, power: 0.75 }
/** queda depois do Shark (como na final do CFB): parado no chão `still` s, de pé de novo em `up` s */
export const FALL = { still: 0.34, up: 0.95 }
export const DEFENSE = { window: 0.44, dur: 0.6, scale: 1.5, diveMax: 12, assistSpeed: 1.15, humanFast: 0.85, lunge: 0.62, lungeQ: 0.5 }
/**
 * Nível Ultimate (só os rivais; o parceiro do humano continua o de sempre):
 *  - speed: m/s a mais no ataque · spreadZ: desvio lateral do ataque (nos outros níveis é 1,6 m)
 *  - reach: alcance do rival na bola atacada (nos outros níveis é 0,5) · defendMax: teto da chance de defender
 *  - over: chance de atacar por cima de quem subiu para bloquear · soft: de largar curtinho (nos outros níveis é 0,4)
 *  - window / assist / dive: defesa do humano com janela (s) menor, corrida assistida e mergulho mais lentos
 */
export const ULTIMATE = { speed: 2, over: 0.7, soft: 0.15, spreadZ: 0.7, reach: 0.85, defendMax: 0.88, window: 0.3, assist: 1, dive: 9 }
/** jogadores por time no futevôlei */
export const TEAM_SIZE = 2
/**
 * Saque do futevôlei: a bola fica num montinho de areia atrás da linha de fundo,
 * o sacador mira, carrega a força, corre alguns passos e chuta com o peito do pé.
 *  - setup: tempo até poder sacar · runup: duração da corrida até a bola
 *  - mound: altura do montinho · back: distância da bola atrás da linha de fundo
 *  - meter: velocidade da barra de força (vai e volta) · good: faixa que entra
 */
/** cpuAim: quanto a CPU mira antes de carregar (s): dá tempo de a câmera chegar atrás dela e de ler o saque */
export const SERVE = { setup: 0.3, cpuAim: [1.0, 1.3] as [number, number], runup: 0.42, mound: 0.1, back: 0.5, runDist: 2.4, meter: 0.92, good: [0.45, 0.88] as [number, number] }
/** distância mínima entre parceiros (não se atravessam) */
export const MATE_GAP = 0.75
export const TEAMS = [
  { name: 'AZUL', color: '#2f7bff' },
  { name: 'LARANJA', color: '#ff8a1f' },
]
