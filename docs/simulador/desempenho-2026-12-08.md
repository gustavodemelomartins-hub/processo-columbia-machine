# Simulador CNC · desempenho antes e depois (08/12/2026)

Pedido do Gustavo: play travando a 50×; medir com o O003 antes de mudar, depois comparar.

## Como foi medido

- Programa: O003 histórico (127.982 linhas, 128.068 pontos), a partir de 30 % do tempo, 4 s de play por velocidade.
- Navegador: Chromium sem placa de vídeo (SwiftShader: o desenho 3D é feito pela CPU), 1440 × 900. **Os quadros/s daqui são o pior caso**; num PC com placa de vídeo o desenho custa uma fração disso.
- Por isso a medição separa o que não depende da placa: **JavaScript por quadro** (CDP `ScriptDuration`), que é o trabalho da página em qualquer computador.
- "Antes" = `simulador.html` publicado (ddbc17d). "Depois" = `index.html#simulador` desta rodada (a memória inclui o site do Processo inteiro, que antes não estava na página).
- Scripts: `/tmp/perf.cjs` na sessão (Playwright + CDP); o teste permanente de correção é `tests/browser/verify_simulador.cjs`.

## Resultado

| Velocidade | Quadros/s antes → depois | JS por quadro (ms) antes → depois | Velocidade efetiva antes → depois |
|---|---|---|---|
| 1× | 3,9 → 11,7 | 16,3 → 2,9 | 0,3× → 1,0× |
| 10× | 3,1 → 13,1 | 71,1 → 3,2 | 2,8× → 9,7× |
| 50× | 3,8 → 13,2 | 30,1 → 4,4 | 16,9× → 48,9× |
| 100× | 3,6 → 13,3 | 35,2 → 4,4 | 31,1× → 98,3× |
| 500× | 3,2 → 12,2 | 72,1 → 4,7 | 148× → 483× |
| 1000× | 3,1 → 8,9 | 78,9 → 7,0 | 289× → 891× |

Tempo de quadro p50 (SwiftShader): 250–330 ms antes, 63–105 ms depois. Tarefas longas: todos os quadros continuam acima de 50 ms no SwiftShader porque o desenho é feito pela CPU; o JavaScript da página caiu para 3–7 ms por quadro, o que cabe com folga em 16 ms (60 quadros/s) numa máquina com placa de vídeo.

Antes, a 50× o simulador andava a um terço da velocidade escolhida sem avisar. Agora a velocidade efetiva acompanha a escolhida; quando não acompanha, aparece "efetiva N×" ao lado.

## Correção (precisão acima de velocidade)

- Impressão digital do material ao fim do O003: `5c7cf4a2` indo direto ao fim, voltando a 30 % e 10 % e avançando, e tocando do início ao fim a 1000×. Os 128.068 segmentos são varridos uma vez em cada caminho.
- Pausa congela o relógio; retomar continua do mesmo ponto; bloco a bloco e linha do tempo continuam funcionando (teste de navegador).

## Onde estava o custo

Perfil a 50× antes: `computeVertexNormals` da malha inteira (165 mil vértices) e o envio do buffer inteiro à GPU a cada quadro; o percurso desenhado duas vezes (executado + futuro, 256 mil segmentos); a lista de código recriada por `innerHTML`; dois laços de quadros (play e câmera).

## Pendente

- Medir num PC com placa de vídeo: abrir `index.html?medir#simulador`, dar play e anotar quadros/s e p95. A meta é 60 quadros/s, mínimo 30 sustentado.

## Celular (09/12/2026)

Pedido do Gustavo: simular no celular também. Emulação Pixel 7 (412 × 915, toque, densidade 2,625), CPU da página 4× mais lenta (CDP), O003 a partir de 30 %, 5 s por velocidade, desenho ainda pela CPU (SwiftShader).

| Velocidade | Quadros/s antes → depois | JS por quadro (ms) antes → depois | Velocidade efetiva depois |
|---|---|---|---|
| 1× | 16,2 → 34,7 | 7,0 → 3,3 | 1× |
| 50× | 16,2 → 30,7 | 9,4 → 5,9 | 49,7× |
| 1000× | 12,8 → 23,9 | 11,3 → 8,3 | 989× |

Layout antes: no retrato a lista de código cobria o player; na paisagem o player ficava fora da tela (abaixo de 412 px). Depois: barra do site compacta só na vista Simulador, 3D com 55 % da altura no retrato e toda a altura livre na paisagem, player fixo embaixo, HUD numa linha, camadas recolhidas. O seletor de arquivo não filtra extensões (no celular `.TAP` ficava bloqueado). Gestos: um dedo gira, pinça aproxima, dois dedos deslocam (também na jornada). Em tela de toque a resolução vai até 1,5× e, com densidade ≥ 2, sem MSAA. Teste: `tests/browser/verify_simulador.cjs`, passo 11.
