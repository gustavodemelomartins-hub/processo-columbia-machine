# Simulador CNC

Página independente (`simulador.html`) para abrir um programa TAP/NC/CNC e ver, sem cadastro, o que ele faz: **abrir TAP → gerar geometria → dar play**. Não substitui nem altera a jornada da OS (`index.html`). Funciona offline, aberta direto do disco ou pelo Pages.

Auditoria e decisões iniciais: [auditoria-2026-12-08.md](auditoria-2026-12-08.md). Decisões do Gustavo de 08/12/2026 (prioridade de produto, processo real, dados da máquina): [plano.md](plano.md).

## Como usar

1. Abrir `simulador.html` (ou o link "Simulador CNC" quando publicado).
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
| `app/simulador/simulador_ui.js`, `simulador_scene.js` | Interface e cena Three.js (fragmentos de um mesmo escopo) |
| `app/simulador/simulador-template.html`, `simulador.css` | Página e estilo (tokens de `design/tokens.json`) |
| `scripts/build_simulador.py` | Gera `simulador.html` (Three.js, código e exemplos de `data/derived/simulador_exemplos.json`, conferidos contra o SHA-256 dos originais; `--exemplos` regenera) |
| `scripts/oracle_simulador.py` | Executa os TAPs no easy_gcode_plot para comparação |

O código de interpretação roda num **Web Worker** criado a partir do próprio HTML (sem arquivos externos), então programas grandes não travam a página. O Worker devolve arrays binários de pontos (X, Y, Z, linha, tipo de movimento, ferramenta, F efetivo, S, compensação) e o estado modal de cada linha.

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
