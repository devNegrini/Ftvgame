# Melhorias gráficas da noite (24/12)

## Resumo

16 melhorias, uma por commit, no branch `grafico/noite-24-12` (sem push). Build passando em todas.

- **Areia**: pisadas e torrões na quadra (alto e leve), ondulações de vento sinuosas fora da quadra, beira-mar com borda suave.
- **Luz por arena**: Farol sem estourar, Ipanema com pôr do sol de verdade (sombras lilás), refletores de Jericoacoara com poça de luz, ginásios com clima próprio (Planalto frio, Gerais quente), torcida da praia iluminada pela arena.
- **Céu e mar**: céu azul na faixa que a câmera vê; mar à noite sem faixa branca.
- **Efeitos**: poeira translúcida, faíscas/clarão com brilho, sombra quadriculada da rede.
- **Ginásio**: placa de LED com o nome da arena.
- **Correções de erros meus durante a noite**: #10 (faíscas que viraram fumaça na #5), #12 (pisadas da #1 que pareciam rachaduras no ginásio) e a limpeza de código copiado por engano.

**Para conferir de manhã** (as capturas foram em SwiftShader, sem GPU):
1. Rodar no seu PC e ver o FPS no modo alto e no leve (nenhuma mudança adiciona luz, passe de pós-processamento ou textura grande; a mais "cara" é a #7, ~5 ruídos/pixel na areia do leve, sem diferença medida).
2. Olhar especialmente Ipanema (#3), os ginásios (#11) e a sombra da rede balançando (#14) — são as mudanças de gosto mais pessoal.
3. Se alguma não agradar: `git revert <hash>` só dela.

Branch: `grafico/noite-24-12`. Uma melhoria por commit; screenshots em `/tmp/claude-1000/graficos/`
(tiradas com Chrome headless + SwiftShader, modo gráfico **alto**; o FPS medido lá não vale para GPU real).

Script de captura: `/tmp/claude-1000/s/349351271447/scratchpad/shot.mjs`.

| # | Mudança | Antes | Depois |
|---|---------|-------|--------|
| 1 | Areia da quadra pisoteada: buracos de pisada, torrões mais altos e grão fino que some ao longe (só modo alto, `sandDetail.ts`) | `it00-antes/farol-fundo.png` | `it01-areia/farol-fundo.png` (comparação: `cmp-it01-fundo.png`) |
| 2 | Praia do Farol menos lavada: areia com tom dourado de fim de tarde (antes multiplicava por branco puro e estourava) e névoa começando mais longe (`arenas.ts`) | `it01-areia/farol-diagonal.png` | `it02-farol/farol-diagonal.png` (comparação: `cmp-it02-diagonal.png`) |
| 3 | Pôr do Sol em Ipanema: a areia parecia saibro laranja porque toda a luz era laranja. Agora o sol é quente e o preenchimento do céu é lilás (sombras arroxeadas), areia rosada (`arenas.ts`) | `it03-antes/ipanema-fundo.png` | `it03-ipanema2/ipanema-fundo.png` (comparação: `cmp-it03b.png`) |
| 4 | Mar à noite (Jericoacoara): reflexo e espuma tinham cor e força fixas de sol de dia e viravam uma faixa branca de "neve". Agora seguem a luz da arena; de dia fica igual (`World.tsx`, `Sea`) | `it03-antes/jeri-fundo.png` | `it04-mar/jeri-fundo.png` (comparação: `cmp-it04-mar.png`) |
| 5 | Poeira de areia: as nuvens eram discos opacos que só encolhiam (pareciam bolas de algodão cinza, inclusive no ar). Agora são tufos irregulares translúcidos que se desfazem aos poucos, respeitando o tone mapping (`Effects.tsx`, `proctex.ts`) | `it00-antes/circuito-lateral.png` | `it05-poeira/circuito-fundo.png` (zoom: `zoom-it05.png`) |
| 6 | Torcida da praia com a luz da arena: antes era sempre luz fixa de fim de tarde (clara demais à noite, neutra no pôr do sol). Agora segue sol/céu da arena e os refletores à noite (`BeachCrowd.tsx`) | `it04-mar/jeri-fundo.png`, `it03-ipanema2/ipanema-fundo.png` | `it06-torcida/` (zoom: `zoom-it06.png`) |
| 7 | Modo **Leve** (padrão em GPU integrada) também com areia pisoteada: o tom de manchas, torrões e pisadas (só cor, ~5 ruídos/pixel) vale nos dois modos, com contraste maior no Leve; relevo e grão fino seguem só no Alto. FPS medido antes/depois sem diferença (`sandDetail.ts`) | `it07-leve/farol-fundo.png` | `it07-leve-depois/farol-fundo.png` (comparação: `cmp-it07.png`) |
| 8 | Areia fora da quadra: as ondulações eram retas e iguais em toda a praia e viravam listras de "veludo cotelê" ao longe. Agora são sinuosas, em manchas, com areia remexida entre elas; textura com anisotropia 8 (`proctex.ts` `makeSand`, `World.tsx`) | `it03-antes/copacabana-lateral.png` | `it08-dunas/copacabana-lateral.png` (zoom: `zoom-it08.png`) |
| 9 | Céu menos desbotado: a câmera do jogo só vê até ~25° de altura, mas o gradiente só chegava ao azul lá no alto — na tela aparecia quase só o bege do horizonte. Gradiente concentrado na faixa visível (`World.tsx`, `Sky`). (Testei também mais `normalBias` na sombra: sem ganho visível, revertido.) | `it09-sombra/farol-diagonal.png` | `it09-ceu/farol-diagonal.png` (comparação: `cmp-it09.png`) |
| 10 | Faíscas e clarão do impacto voltaram a brilhar: na #5 eles passaram a usar a textura de poeira e viraram fumaça/bolinhas opacas. Agora vão numa malha própria com disco suave e mistura aditiva (poeira continua translúcida) (`Effects.tsx`). Captura com impacto forçado: script `flash.mjs` | `it10-flash-antes.png` | `it10-flash-depois.png` (comparação: `cmp-it10.png`) |
| 11 | Ginásios com clima próprio: torcida e luz ambiente/hemisfério eram fixas e quentes, então os três ginásios pareciam iguais. Agora seguem a luz de cada um, com temperaturas um pouco mais marcadas (Planalto frio, Gerais quente; Circuito igual) (`Gym.tsx`, `arenas.ts`) | `it11-antes/` | `it11-ginasios2/` (comparação: `cmp-it11b.png`) |
| 12 | **Correção da #1**: os buracos de pisada formavam contornos finos que, de perto e com a luz de cima do ginásio, pareciam rachaduras de barro seco. Agora são manchas redondas e mais rasas (`sandDetail.ts`). Também limpei declarações copiadas por engano na #10 (`Effects.tsx`, commit separado) | `it11-antes/circuito-lateral.png` (e `cmp-rachas.png`: antes da noite × depois da #1) | `it12-pisadas/circuito-lateral.png` (comparação: `cmp-it12.png`) |
| 13 | Varredura de regressão nas 8 arenas (sem problemas novos; céus da noite e do pôr do sol conferidos em `cmp-it13-sel.png`). Melhoria: refletores de Jericoacoara formam uma poça de luz que cai nas bordas — antes os 4 somados deixavam a quadra estourada como de dia (`Scene.tsx`, mesmas 4 luzes) | `it13-geral/jeri-*.png` | `it13-refletor/jeri-*.png` (comparação: `cmp-it13.png`) |
| 14 | Sombra da rede: era uma placa escura sólida na areia (material transparente sem alphaTest; o three copia map/alphaTest da malha para a sombra e ignora `customDepthMaterial`). Agora uma cópia invisível da malha projeta a sombra com os furos (textura sem mipmap + alphaTest): quadriculado claro + linha da fita (`World.tsx`). Captura com câmera fixa no início do ponto: script `net.mjs` | `it14-try1.png` (zoom: `zoom-net-fix.png`, 1º recorte) | `it14-fix1.png`, `it14-fix2.png` (zoom: `zoom-net-fix.png`, 2º e 3º) |
| 15 | Beira-mar: a faixa de areia molhada era um retângulo de borda dura (linha marrom reta entre areia e água). Agora tem bordas largas e onduladas que se fundem com a areia e a água (`World.tsx`). Também conferi: folhas dos coqueiros já usam alphaTest (sombra certa) e a rede corrigida na #14 é a mesma no ginásio | `it14-fix2.png` (faixa superior de `cmp-it15.png`) | `it15-praia1.png`, `it15-praia2.png` (faixas de baixo) |
| 16 | Placas de LED do ginásio: a placa da casa dizia "ARENA COPACABANA" em todos os ginásios (inclusive Brasília e BH). Agora mostra o nome do ginásio atual (`Gym.tsx`) | `it13-geral/planalto-lateral.png` | `it16-led/` (recortes: `cmp-it16.png`) |
