# Futevôlei & Altinha Arcade 3D

Jogo web 2.5D/3D: React + TypeScript + Tailwind + Three.js (`@react-three/fiber` / `drei`) e física arcade própria.

```bash
npm install
npm run dev      # desenvolvimento
npm run build    # build de produção (dist/)
```

## Modos
| Tecla | Modo |
|---|---|
| 1 | Futevôlei 1v1 contra a CPU (Fácil / Normal / Difícil) |
| 2 | Futevôlei 1v1 local (2 jogadores) |
| 3 | Altinha cooperativa com parceiro CPU |
| 4 | Altinha cooperativa 2 jogadores |

- **Futevôlei:** até 12 pontos (diferença mínima de 2), 3 toques por lado (indicador 1/3, 2/3, 3/3 sobre o jogador).
  Ponto: bola na areia do lado adversário, bola fora das linhas ou 4º toque.
- **Altinha:** sem rede, contador de toques seguidos e recorde salvo em `localStorage`.
  A cada 10 toques entra uma rajada de vento (com areia e folhas voando) e a gravidade aumenta.

## Controles
- **J1:** `A`/`D` mover · `W` pular · `Espaço` Shark Attack (nos modos vs CPU/solo as setas e `Enter` também funcionam)
- **J2:** `←`/`→` mover · `↑` pular · `Enter` ataque
- `P`/`Esc` pausa · `R` reiniciar · `Q` menu (pausado) · `M` som · `H` mostra a hitbox dinâmica (debug)
- **Fundamentos automáticos:** parado no chão o jogador prepara **peito** (bola na altura do tronco) ou **chapa**
  (bola na cintura/joelho); **pulando** ele faz a **cabeçada**; o ataque é o **Shark Attack** (o direcional
  encurta/alonga a cortada).

## Arquitetura
- `src/game/engine.ts` — física 2.5D (plano X/Y, Z=0), regras, colisores (rede com fita, jogadores em cápsula), passo fixo de 120 Hz. Sem dependência de DOM/React, então roda em Node para testes.
- `src/game/rig.ts` — esqueleto articulado (`THREE.Group` aninhados: `hips → spine → chest → neck → head`,
  `leg → knee → foot`, `arm → elbow`), canais de pose e `damp` independente do frame-rate.
- `src/game/pose.ts` — biomecânica: corrida na areia, peito, chapa, cabeçada, Shark Attack em 3 fases
  (impulsão → tesoura → chicote/aterrissagem) e flexão na queda. Roda no passo fixo do motor e lê
  `getWorldPosition` do pé, tórax e cabeça: a colisão com a bola usa esses ossos (hitbox dinâmica).
- `src/game/ai.ts` — CPU: prevê o ponto de queda (balística), se posiciona, planeja levantada/ataque/devolução e decide pulo e Shark Attack.
- `src/game/session.ts`, `store.ts` — estado mutável do jogo (lido por `useFrame`) e store Zustand só para a HUD.
- `src/components/` — cena 3D (céu, mar animado, coqueiros, rede), personagens procedurais (copiam a pose do rig do motor), bola Mikasa, efeitos, HUD e menu.
