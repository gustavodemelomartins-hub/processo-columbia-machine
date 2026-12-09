# Simulador CNC

Vista **Simulador CNC** do site do Processo (`index.html#simulador`, mesma barra e identidade) para abrir um programa TAP/NC/CNC e ver, sem cadastro, o que ele faz: **abrir TAP → gerar geometria → dar play**. Trocar entre Processo e Simulador não recarrega nada nem mexe no estado da jornada. Funciona offline, aberta direto do disco ou pelo Pages. O endereço antigo `simulador.html` redireciona para cá.

Auditoria e decisões iniciais: [auditoria-2026-12-08.md](auditoria-2026-12-08.md). Decisões do Gustavo de 08/12/2026 (prioridade de produto, processo real, dados da máquina): [plano.md](plano.md).

## Como usar

1. Clicar em **Simulador CNC** na barra azul, ou em **Simular O00x** ao lado de "Play percurso" numa etapa da jornada (abre o TAP daquela etapa).
2. **Abrir TAP** (ou arrastar o arquivo). Vários arquivos podem ser abertos; cada um é identificado por nome + SHA-256, então dois arquivos com o mesmo nome e conteúdo diferente não se confundem.
3. A página interpreta o programa, reconhece a geometria e mostra o 3D. **Play**, pausa, velocidade (1× a 1000×), bloco a bloco (botões ou teclas `,` e `.`), linha do tempo e clique numa linha do código.
4. Painel **Ajustes** (recolhido): bruto real, centro do bruto e topo em Z, diâmetro e raio de ponta por ferramenta, salto de bloco `/`.
5. **Exportar geometria**: JSON com elementos, furos, padrões e o aviso de estimativa.

## Arquitetura

| Arquivo | Papel |
|---|---|
| `app/simulador/fanuc_interpreter.js` | Interpretador FANUC (fresamento, 3 eixos), puro, roda no Worker e no Node |
| `app/simulador/fanuc_macro.js` | Expressões Macro B |
| `app/simulador/geometry_inference.js` | Reconstrução geométrica (elementos, furos, padrões) e remoção de material (`Dexel`) |
| `app/simulador/material_engine.js` | Remoção de material no Worker: varredura sequencial, pontos de retomada, região alterada, impressão digital |
| `app/simulador/simulador_ui.js`, `simulador_scene.js` | Interface e cena Three.js (fragmentos de um mesmo escopo) |
| `app/simulador/simulador-view.html`, `simulador.css` | Vista e estilo, injetados no `index.html` por `scripts/build.py` (ids `sim-`, CSS sob `.cnc-sim`, tokens de `design/tokens.json`) |
| `scripts/oracle_simulador.py` | Executa os TAPs no easy_gcode_plot para comparação |

O código de interpretação e o material rodam num **Web Worker** criado a partir do próprio HTML (sem arquivos externos, criado só no primeiro uso), então programas grandes não travam a página. O Worker devolve arrays binários de pontos (X, Y, Z, linha, tipo de movimento, ferramenta, F efetivo, S, compensação) e o estado modal de cada linha.

## Celular

Funciona no navegador do celular, retrato ou paisagem: **Abrir TAP** usa o seletor de arquivos do aparelho (sem filtro de extensão), o 3D ocupa a maior parte da tela e o player fica fixo embaixo. Um dedo gira, pinça aproxima e afasta, dois dedos deslocam. Camadas ficam recolhidas num botão; "Exportar geometria" fica só no computador. Medições em [desempenho-2026-12-08.md](desempenho-2026-12-08.md).

## Reprodução fluida e precisa

- Um único laço de quadros (`requestAnimationFrame`) move relógio, ferramenta (interpolada no segmento) e desenho; a câmera só pede quadro, nunca abre outro laço.
- O material fica no Worker. A cada quadro a página pede "até o ponto N"; o Worker varre os segmentos que faltam, em ordem, numa fatia de tempo, e devolve só a região alterada (transferida, sem cópia). Pontos de retomada (~1/24 do programa) tornam a volta na linha do tempo rápida.
- Se o material não alcança o ponto mostrado, o relógio espera: nenhum segmento é pulado, e a barra mostra **"efetiva N×"** ao lado da velocidade escolhida.
- Malha do material em blocos de 64 × 64 células: só os blocos alterados recalculam altura, normal (analítica) e cor e vão à GPU.
- HUD, lista de código e modos atualizam no máximo 10 vezes por segundo durante o play; a lista reaproveita as mesmas linhas.
- Só visual, quando o quadro passa de ~33 ms durante o play: reduz a resolução (até 60 %) e depois usa uma célula a cada duas e esconde o percurso futuro tênue. Parado, volta à nitidez total.
- Prova (`tests/unit/test_fanuc_interpreter.cjs` e `tests/browser/verify_simulador.cjs`): a impressão digital do material ao fim do O003 é a mesma indo direto, voltando e avançando e tocando a 1000×; os 128.068 segmentos são varridos uma vez.
- Medir no próprio computador: abrir `index.html?medir#simulador` e dar play; aparece quadros/s, tempo de quadro p95 e a resolução em uso.

## Os quatro modos, sempre separados

| Modo | O que garante | O que não garante |
|---|---|---|
| Trajetória nominal | Pontos programados, com arcos discretizados (erro de corda 0,01 mm) | Centro real da ferramenta com G41/G42 (corretor D não cadastrado) |
| Interpretação CNC | Estado modal confirmado até o primeiro código não interpretado (mostrado na tela) | Comportamento de funções específicas da máquina, parâmetros do comando |
| Remoção de material | Estimativa por mapa de alturas com a geometria de ferramenta disponível | Bruto real (estimado se não informado), sobremetal, rebarbas |
| Colisão | **Não verificada** nesta versão (só aviso de rápido em material) | Máquina, montagens e fixação não cadastradas |

## Cobertura do interpretador

Suportado e testado (`tests/unit/test_fanuc_interpreter.cjs`): G0/G1/G2/G3 (I/J/K e R, círculo completo, helicoidal), G17/G18/G19, G20/G21, G90/G91, G94/G95, G54–G59, G53, G28/G30, G52, G92, G68/G69 (G17), G40/G41/G42 (nominal), G43/G44/G49, G80/G81/G82/G83/G73/G84/G74/G85/G86/G88/G89 com G98/G99 e K/L, G4; M0/M1/M2/M3/M4/M5/M6/M7/M8/M9/M19/M30, M98/M99 (subprograma no mesmo arquivo); Macro B (`#n`, expressões, funções, IF/GOTO/THEN, WHILE/DO/END); salto de bloco `/`. G05.1/G08 são reconhecidos com aviso (suavização não modelada).

Comparação com o motor de referência (`npm run test:oracle`, ~35 s): nos 21 TAPs, as posições finais coincidem em 195.591 linhas (tolerância 0,001 mm). Divergências esperadas e escritas no teste: `GG53` no O009 (aqui não é executado) e eixos após G53 (aqui ficam sem posição).

Política para código desconhecido: o bloco é sinalizado, **não gera movimento**, e a tela passa a dizer que o estado CNC não está confirmado a partir daquela linha. Exemplos reais: `M32` no O001 e `GG53` no O009. Subprograma ausente interrompe a interpretação.

## Reconstrução geométrica

Usa os movimentos interpretados, não os comentários do CAM. Os percursos de corte são varridos com o raio da ferramenta numa grade em XY (célula de 0,5 a ~1,2 mm conforme o tamanho); componentes conectados viram elementos. Medidas finais vêm do centro das passadas ± raio, não da grade.

- **Faceamento**: área ≥ 60 % do envelope e rasa.
- **Cavidade (contorno)**: anel fechado; o interior não usinado é marcado como "vazio do laser ou ilha". Por padrão o 3D trata como **já aberto no laser** (processo usual informado pelo Gustavo); desmarcável na aba Geometria.
- **Contorno externo**, **Bolsão / rebaixo**, **Percurso aberto** e **Furos** (dos ciclos fixos).
- **Padrões**: elementos iguais (±0,5 mm) agrupados; grade, centros e passos.

Caso sintético com a geometria informada para o O003 de 07/12/2026 (`tests/fixtures/simulador/sintetico_12_cavidades.nc`, Ø32 R3): 12 cavidades, grade 2 × 6, centros X −275 … 275, Y ±105, passos 110 e 210, envelope 97,30 × 197,30, Z −79,973. Quando o arquivo real chegar, entra como regressão em `data/cnc/recebidos` e no teste.

## Limitações desta versão

- O bruto, quando não informado, é a **menor caixa que contém os cortes**, centrada no zero quando o programa é centrado, com espessura igual à descida máxima. Por isso a mesa ilustrativa aparece logo abaixo dessa espessura.
- A mesa e o pórtico são ilustrativos (mesmo modelo do 3D da jornada); cursos, cone e dimensões da Mini Portal não estão cadastrados.
- G41/G42: percurso programado, sem o valor real de D.
- Tempo: só o de corte (comprimento ÷ F programado). Rápidos sem tempo, porque a velocidade de rápido não está cadastrada. A animação usa 10.000 mm/min nos rápidos só para ter movimento na tela.
- Ferramenta na tela: Ø do cabeçalho do CAM; comprimento exposto = descida + 10 mm (regra usual de montagem, não medida). Sem Ø, aparece um marcador e as medidas vêm do centro da ferramenta.
- Mapa de alturas: um intervalo [fundo, topo] por célula. Serve para fresamento vertical de 3 eixos e para tombar a peça (função `flip`, testada), mas não representa rebaixo negativo (ferramenta T). O encadeamento entre programas e o tombamento ainda não estão na tela.
- Colisão, limites de curso, comparação de programas e retomada ainda não implementados (ver plano).
