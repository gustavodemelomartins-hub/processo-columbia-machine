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
| `app/simulador/cavity_resume.js` | Retomar usinagem: cavidades, programa só com as escolhidas, conferência de equivalência (puro, Worker e Node) |
| `app/simulador/resume_ui.js` | Aba **Retomar** e destaque 3D das cavidades |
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

Suportado e testado (`tests/unit/test_fanuc_interpreter.cjs`): G0/G1/G2/G3 (I/J/K e R, círculo completo, helicoidal), G17/G18/G19, G20/G21, G90/G91, G94/G95, G54–G59, G53, G28/G30, G52, G92, G68/G69 (G17), G40/G41/G42 (nominal), G43/G44/G49, G80/G81/G82/G83/G73/G84/G74/G85/G86/G88/G89 com G98/G99 e K/L, G4; M0/M1/M2/M3/M4/M5/M6/M7/M8/M9/M19/M30, M98/M99 (subprograma no mesmo arquivo); Macro B (`#n`, expressões, funções, IF/GOTO/THEN, WHILE/DO/END); salto de bloco `/`. G05/G05.1/G08 são reconhecidos com aviso (suavização não modelada); o estado de G05 P e G05.1 Q fica no estado modal (`g05`, `g051`).

Comparação com o motor de referência (`npm run test:oracle`, ~35 s): nos 21 TAPs, as posições finais coincidem em 195.591 linhas (tolerância 0,001 mm). Divergências esperadas e escritas no teste: `GG53` no O009 (aqui não é executado) e eixos após G53 (aqui ficam sem posição).

Política para código desconhecido: o bloco é sinalizado, **não gera movimento**, e a tela passa a dizer que o estado CNC não está confirmado a partir daquela linha. Exemplos reais: `M32` no O001 e `GG53` no O009. Subprograma ausente interrompe a interpretação.

## Reconstrução geométrica

Usa os movimentos interpretados, não os comentários do CAM. Os percursos de corte são varridos com o raio da ferramenta numa grade em XY (célula de 0,5 a ~1,2 mm conforme o tamanho); componentes conectados viram elementos. Medidas finais vêm do centro das passadas ± raio, não da grade.

- **Faceamento**: área ≥ 60 % do envelope e rasa.
- **Cavidade (contorno)**: anel fechado; o interior não usinado é marcado como "vazio do laser ou ilha". Por padrão o 3D trata como **já aberto no laser** (processo usual informado pelo Gustavo); desmarcável na aba Geometria.
- **Contorno externo**, **Bolsão / rebaixo**, **Percurso aberto** e **Furos** (dos ciclos fixos).
- **Padrões**: elementos iguais (±0,5 mm) agrupados; grade, centros e passos.

Caso sintético com a geometria informada para o O003 de 07/12/2026 (`tests/fixtures/simulador/sintetico_12_cavidades.nc`, Ø32 R3): 12 cavidades, grade 2 × 6, centros X −275 … 275, Y ±105, passos 110 e 210, envelope 97,30 × 197,30, Z −79,973. Quando o arquivo real chegar, entra como regressão em `data/cnc/recebidos` e no teste.

## Retomar usinagem (aba Retomar)

Para retomar um programa a partir de uma cavidade, ou usinar só algumas, sem desenho, CAM nem cadastro de fixação.

1. Abrir o TAP (ou um programa da OS) e ir à aba **Retomar**. As cavidades aparecem numeradas na ordem de execução, com o bloco N de início; o 3D mostra o número de cada uma e o percurso das escolhidas em laranja.
2. Escolher: toque liga e desliga uma cavidade; **Todas**, **Nenhuma** e **Da N até a última**; no computador, Shift + clique marca um intervalo.
3. **Gerar programa** monta um **candidato** e o interpreta de novo. **Simular e ver código** abre o próprio TAP candidato no simulador, com o código completo na aba Código (não é a simulação original com partes escondidas). Isso vale também quando há pendência: o candidato pode ser analisado, e as linhas com problema ficam marcadas no código e listadas na aba Retomar ("ver linha N").
4. **Exportar TAP** só aparece quando o candidato foi conferido sem pendência. O arquivo tem nome novo (`O003_RETOMADA_C6-12.TAP`, `..._C2_5_9.TAP`); o original nunca é alterado.

Como o programa é montado (`cavity_resume.js`):

- **Cavidade** = trecho de corte entre reposicionamentos em rápido (XY muda); trechos seguidos com envelopes sobrepostos e mesma ferramenta são a mesma cavidade. Faixa de blocos: do reposicionamento até a subida em rápido.
- **Copiado do original, linha a linha (N incluído)**: cabeçalho até antes da primeira cavidade, os blocos das cavidades escolhidas e o fim do programa. Cavidades seguidas no original (ex.: 6–12) saem como o texto original contínuo.
- **Entrada numa cavidade que não segue a anterior**: estado modal reconstruído do original naquele ponto (G17/G21/G40/G80/G90/G94/origem, F, S/M3), XY de entrada do original em Z de máquina, descida com o mesmo `G43 Z H D` do próprio programa, a mesma altura de chegada do original e a refrigeração. Entre cavidades não seguidas, sobe antes com o bloco `G53` do próprio programa. Nenhuma altura ou coordenada nova é inventada; números sempre com ponto decimal.
- **Encerramento**: quando a seleção termina na última cavidade do original e o estado modal e a posição antes do encerramento são os mesmos do original, o encerramento original é copiado como está, inclusive movimentos X/Y. Quando termina numa cavidade intermediária (ou o estado diverge, por exemplo um T pré-selecionado numa cavidade que ficou de fora), o programa sobe com o seu próprio bloco `G53` e segue o encerramento original; cada movimento desse encerramento é conferido (só `G53`, X/Y na altura de máquina ou vertical acima do corte mais alto). Movimento lateral fora disso bloqueia a exportação e a linha fica marcada.
- **Sem candidato** (não dá para montar sem inventar): desvio de fluxo ou subprograma (M98/GOTO/WHILE); programa sem `G43` com Z quando é preciso entrar numa cavidade; sem retorno `G53` quando há transição entre cavidades não seguidas.
- **Candidato com exportação bloqueada** (cada pendência aponta a linha do candidato): código não interpretado antes ou dentro das cavidades escolhidas ou no encerramento; G52/G92/G68/G91/G20; compensação de raio ou ciclo fixo ativo na entrada; troca de ferramenta entre o início e a cavidade; cabeçalho que não termina em Z de máquina; altura de chegada abaixo do corte mais alto; encerramento com movimento lateral sem retração verificável; qualquer diferença na conferência abaixo.
- **Equivalência**: o gerado é interpretado pelo mesmo interpretador; cada linha copiada tem de produzir os mesmos pontos (X, Y, Z, tipo, F, S, ferramenta, compensação), começar no mesmo ponto e ter o mesmo estado modal (T pré-selecionado sem M6 só conta no encerramento); os pontos de corte têm a mesma impressão digital dos das cavidades escolhidas; fora das linhas copiadas só há rápidos em Z de máquina, XY na altura de máquina ou descidas verticais acima do corte mais alto.
- **Limites**: ciclos fixos e programas com várias ferramentas entre as cavidades ainda são bloqueados. O material simulado do gerado parte do bruto estimado (não traz as cavidades já usinadas). A validação virtual não substitui a conferência de fixação, offsets, folgas e a execução supervisionada na máquina.

Programas reais: o repositório é público, então o O003 de 07/12/2026 não entra nele. Os testes usam um **programa sintético** com a mesma forma (12 cavidades, cavidade 6 em N11335 e 8 em N16003, encerramento com ou sem X/Y, `tests/fixtures/simulador/sintetico_retomada.cjs`) e o O003 que já está no repositório (cavidade 6 em N53517; nele N11335 fica dentro da cavidade 2). O caso real roda em `npm run check` quando o arquivo está em `data/cnc/privados/` (ignorada pelo Git) ou em `COLUMBIA_O003_REAL`.

## G05, In-Process de acabamento e peça anterior (16/12/2026)

- Retomar e In-Process preservam o G05 (P) e o G05.1 (Q) do original: a transição usa só blocos do próprio programa (desliga antes do G53 se o original também desliga; religa no ponto equivalente ao do original). Sem o bloco no programa, a exportação fica bloqueada; nenhum parâmetro é inventado. A conferência continua comparando o estado modal (inclusive G05) de cada linha copiada.
- In-Process para TAP de acabamento aberto (cavidades e raios dos cantos): aparece quando uma única ferramenta corta com G41/G42 nos percursos identificados e cada lugar recebe todos os passes. Fluxo: escolher cavidades → gerar (todos os passes, conferido) → simular → exportar → usinada na máquina → medir e registrar correções → aprovar → gerar as restantes; repasse = mesma cavidade, tentativa seguinte. Nada é marcado como usinado ou aprovado pela simulação.
- Rápido dentro do material: com o bruto estimado, a descida do próprio original numa cavidade já aberta (laser, desbaste) aparece como rápido no material. O aviso continua; para conferir, carregue a peça anterior (TAP do desbaste) ou marque o vazio interno como aberto no laser.

## Apresentação ISO 9001 (11/12/2026)

- Tela principal: 3D em largura total, OS e programa, ferramenta ativa, decorrido/restante e cavidades. Avanço e rotação permanecem nos detalhes técnicos/HUD opcional. Código, geometria, ferramentas e avisos do interpretador abrem pelo menu "Detalhes"; nenhum painel fica aberto inicialmente. Retomar e Planejar paradas abrem só o painel da ação; Fechar devolve o foco ao 3D. Percursos ficam opcionais em Camadas; bruto, zero, identificação completa do arquivo e M1 ficam em "Avançado".
- Setup do Processo: o programa aberto é reconhecido pelo SHA-256 e recebe a montagem da etapa (calços ou mesa, garras de cima, laterais ou por dentro) com os mesmos modelos do Processo (`app/simulation/setup_models.js`). T3 aparece como cabeçote com 3 insertos (`tool_inserts` em `data/process.json`).
- Cavidades físicas: regiões do mesmo contorno em passes diferentes (O005: 36 regiões = 12 cavidades × 3 passes) viram uma cavidade numerada na ordem de execução; clique direto no 3D.
- Programas derivados (retomada, paradas, piloto, demais) desenham a geometria e o setup do original; só as cavidades escolhidas são executadas.
- M0: para no bloco em qualquer velocidade (inclusive 1000×), mostra motivo, cavidades concluídas na simulação, próximo passo e "Continuar simulação". M1 só com a parada opcional ligada.
- Aba Parada programada: escolhe a máquina (posição de troca carregada do cadastro dela: `data/machines.json` → `toolChangeStop`, ou cadastrada neste navegador com "Conferido por"), paradas a cada N cavidades ou tocando nas cavidades (chips ou 3D, em amarelo). Com posição de troca, "Simular com parada programada" gera `O003_PARADA_TESTE_C4_8.TAP` (`tool_change_stop.js`, no Worker): cópia do original com, depois de cada cavidade escolhida, `G0Z<retração>` → M9 → M5 → `G53` (X) Y → `G53` Z → `M00(...)` → bloco G53 Z do próprio programa → modais → XY de entrada da próxima cavidade → S/M3 → G43 do programa → M8 / G05 / F do original. O gerado é reinterpretado: todas as linhas do original iguais e em ordem, cortes idênticos (impressão digital), sequência Z antes de XY, spindle/refrigeração desligados na troca e estado modal restabelecido. No 3D a ida à troca é tracejado amarelo **fora de escala** (G53 não tem relação cadastrada com o zero peça). Exportação só com máquina conferida; o TAP é sempre de TESTE (bloco a bloco, rápido reduzido) e lista as pendências físicas (T1/G49 × ferramenta do programa, G53 com G43, G05, colisão). Teste: `tests/unit/test_tool_change_stop.cjs`, `tests/browser/verify_parada_programada.cjs`.
- Sem posição de troca: plano de virar/trocar insertos a cada N cavidades ou manual, replanejar o restante, tempo estimado até cada parada, consumo planejado × confirmado. "Simular com as paradas" gera `_PARADAS_DEMO.TAP` (só comentário + M0 depois da cavidade; não exportável).
- Aba In-Process (O005 T8 Ø25 e O007 T6 Ø10; antes "Calibração"): escolher a cavidade no 3D, gerar o programa da cavidade piloto com TODOS os passes de acabamento (O005: 0,3/0,1/0,0; O007: RAIO 0,2/0,1/0,0, sem a furação CANTO R5), simular, exportar o programa de teste conferido, registrar medições (histórico acumulado, corretor anterior/atualizado, responsável, data e hora), repassar quantas vezes precisar, validar e gerar as demais cavidades (com ou sem a piloto). Ver `inprocess_calibration.js`.

## Limitações desta versão

- O bruto, quando não informado, é a **menor caixa que contém os cortes**, centrada no zero quando o programa é centrado, com espessura igual à descida máxima. Por isso a mesa ilustrativa aparece logo abaixo dessa espessura.
- A mesa e o pórtico são ilustrativos (mesmo modelo do 3D da jornada); cursos, cone e dimensões da Mini Portal não estão cadastrados.
- G41/G42: percurso programado, sem o valor real de D.
- Tempo: só o de corte (comprimento ÷ F programado). Rápidos sem tempo, porque a velocidade de rápido não está cadastrada. A animação usa 10.000 mm/min nos rápidos só para ter movimento na tela.
- Ferramenta na tela: Ø do cabeçalho do CAM; comprimento exposto = descida + 10 mm (regra usual de montagem, não medida). Sem Ø, aparece um marcador e as medidas vêm do centro da ferramenta.
- Mapa de alturas: um intervalo [fundo, topo] por célula. Serve para fresamento vertical de 3 eixos e para tombar a peça (função `flip`, testada), mas não representa rebaixo negativo (ferramenta T). O encadeamento entre programas e o tombamento ainda não estão na tela.
- Colisão, limites de curso e comparação de programas ainda não implementados (ver plano). Retomada: ver a seção acima.

## Simplificação para apresentação ao Edemir (11/12/2026)

- **Exportar TAP** permanece na barra de ações e só habilita quando há retomada com equivalência conferida. Baixa os bytes do candidato, com nome `_RETOMADA_C...TAP`; o original é preservado. Simular o derivado conferido fecha o painel e mantém todas as cavidades originais e o setup cadastrado.
- Origem marcada como demonstração, seja pelo cabeçalho do programa ou pelos metadados locais, continua bloqueada em derivações sucessivas. A conferência de cortes não valida manutenção nem transforma uma demonstração em programa de produção.
- **Exportar relatório de planejamento** baixa `_PLANEJAMENTO_NAO_EXECUTAVEL.json`: origem/hash, paradas, `executavel:false` e `perfilMaquina:null`. Não contém G-code nem coordenadas de manutenção. Nunca renomear o relatório para TAP.
- M0/M1 mostrado não é liberado por Simular, espaço, passos, timeline ou clique em código. Somente **Continuar simulação** libera aquela parada. Voltar ao início é uma ação explícita de reinício; busca programática de tempo é interface de teste, não comando de produção.
- A calibração e a inspeção existentes continuam demonstrativas e independentes por operação/ferramenta. A calibração continua restrita aos vínculos cadastrados de O005/T8 Ø25 e O007/T6; não foi estendida a outras ferramentas, incluindo as declaradas não aplicáveis no cadastro.
- Perfil de máquina e condição para futura produção: [perfil-maquina.md](perfil-maquina.md).

Validação de navegador inclui `verify_cnc_desktop.cjs`: 3D amplo com painel fechado, download real, relatório sem código CNC, geometria completa em seleção não consecutiva, bloqueio M0 e viewport retrato/paisagem.

Resultados de geração e geometria carregam a identidade da abertura; resultados de geração também carregam a versão da seleção/plano. Respostas atrasadas são descartadas após troca de programa ou alteração de cavidades/paradas, sem liberar um TAP de uma escolha anterior.

## O007 e controles no Processo — rodada de 11/12/2026

O007 não tem 168 cavidades. Os 168 ciclos preparatórios (T5/T6) são separados dos 224 trechos T6 de acabamento, que são classificados pelos doze polígonos de `DATA.contours`. O vínculo só é usado no TAP reconhecido por SHA/cadastro. `physical_cavities.js` mantém a primeira ocorrência como ordem física: contornos 6, 7, 8, 5, 2, 1, 3, 4, 9, 10, 11 e 12. Conclusão multipasse usa a última passagem de cada cavidade, sem presumir ordem de conclusão.

A vista O007 usa a mesma extrusão de contornos e espessura do Processo e o mesmo setup cadastrado. A estimativa dexel continua separada da referência visual; esta vista não pretende reconstruir a remoção anterior da sequência. Os percursos permanecem opcionais. Seleção laranja e o botão Números funcionam independentemente: ocultar rótulos não apaga a seleção nem os alvos clicáveis.

Em Como fazer, Recortar/retomar, Planejar paradas e a proposta In-process abrem a mesma instância do simulador dentro do Processo, mantendo `#processo` e os registros. Voltar ao 3D do Processo restaura a referência nativa. As etapas/ferramentas da calibração ficam recolhidas.

Animar manutenção faz somente uma transformação visual relativa da ferramenta: sobe, avança à frente e retorna pelo botão. Não adiciona coordenadas, blocos, limites ou posição de manutenção ao TAP; não altera relógio, ponto CNC ou material. A identificação ilustrativa permanece à vista. A ferramenta ativa é preservada inclusive após G53; fechar/trocar programa cancela e restaura. Durante M0, Continuar aguarda o retorno visual antes de liberar a reprodução.

O007 ainda não tem recorte produtivo conferido: contém ciclos e troca T5/T6, com diferenças modais detectadas pelo gerador. Não liberar o TAP nem simular um piloto como se tivesse equivalência. Seleção física correta e animação de manutenção estão disponíveis; a calibração O005 e os demais fluxos continuam como antes. Testes: `test_physical_cavities.cjs` e `verify_process_cnc.cjs`.

Registros O007/T6 sem `cavityMapping=o007-contornos-v1` são migrados de forma aditiva para `archivedCalibrations`; a piloto/aprovação atual é reiniciada, sem apagar o histórico. Novas escritas recebem essa revisão. O histórico exportável inclui `reconhecimentoAnterior`; O005 e inspeções permanecem independentes.


### Atualização: demonstração do último repasse O007

Decisão do Gustavo: por enquanto, somente simulação in-process; o repasse executa apenas a última estratégia RAIO 0,0 L1_G41 com T6. O programa completo continua disponível intacto. A piloto e as demais selecionadas usam blocos do original reconhecido, excluindo ciclos T5/T6 e passes 0,2/0,1.

`inprocess_demo.js` exige vínculo SHA do cadastro e assinatura integral normalizada do original. Restabelece o avanço modal extraído do original, compara todos os cortes e seus estados modais com o último passe, depois exige a conferência do gerador existente para a seleção. Falha de estrutura, geometria ou equivalência não gera texto utilizável. Os IDs físicos são mapeados pelo contorno, pois a ordem do último repasse difere da primeira visita.

O resultado é sempre marcado DEMONSTRACAO / NAO USAR NA MAQUINA, sem exportação TAP de produção. A piloto recebe M0 depois do último trecho e exige o botão Continuar mesmo a1000x. A animação de manutenção continua apenas visual: sobe e avança sem inserir coordenadas no programa.

## In-Process com exportação (13/12/2026)

Substitui a limitação demonstrativa da aba de calibração. O O007 passou a ter recorte conferido: o cabeçalho do programa é unido ao bloco da T6 (a T5 fica fora), e os cortes da T6 nesse recorte são comparados com o original (posição, F, S, compensação e estado modal de cada bloco) antes de qualquer geração. A divergência modal antes vista era a refrigeração: o original desliga (M9) entre estratégias; o gerador agora repõe o M9 na transição quando o original chega à cavidade assim.

Conferências que liberam a exportação (lista `checks`): passes e estratégias por cavidade; coordenadas e profundidades; G41/G42/G40 e D; G43 e H; S, F e refrigeração; aproximações e retrações; estados modais; encerramento. Qualquer falha bloqueia com o motivo. Exportado = programa de teste, executar bloco a bloco com rápido reduzido; a simulação não certifica colisão. Testes: `tests/unit/test_inprocess_calibration.cjs`, `verify_apresentacao.cjs` (O005) e `verify_process_cnc.cjs` (O007).

## Faceamento multipasse e In-Process num programa só (14/12/2026)

- **Faceamento multipasse** (aba Faceamento, aparece só para programas de passe único em Z constante, hoje o O001): Z inicial, Z final, redução por passe (0,20 / 0,50 / 1,00 / outro), primeiro passe opcional em Z inicial e M00 a cada N passes. O último passe é ajustado para terminar exatamente no Z final; não há parada depois dele. Cada passe repete o corpo original (G53 Z, S/M3, G43, M32, corte, M9/M5, G53) trocando só a aproximação e o Z do corte. A parada fica na posição final G53 do próprio programa (onde a máquina já para no fim de cada execução), sem inventar posição. O gerado é reinterpretado e conferido (passes, coordenadas, modal, movimentos, paradas, encerramento). "Usar Z final" sugere a remoção da face pelo Recebimento; o operador confirma. O empenamento aparece só como referência.
- **In-Process completo**: "Gerar programa completo" = cavidade piloto com todas as estratégias → G53 Z do programa → M9 → M5 → M00 → demais cavidades na ordem original. A simulação para no M00 com "Parada para inspeção da cavidade piloto" e Continuar. A conferência `stop` exige um único M00, pilotos antes e demais depois, e S, giro, G43 e refrigeração restaurados. "Repassar cavidade piloto", "Só a piloto" e "Só as demais" continuam como alternativas.
- O simulador não registra mais medidas; a inspeção dimensional está na aba Inspeção dimensional do Processo.
- Limitação: M32 (O001) continua desconhecido; a partir dele a visualização é nominal. Todos os gerados são programas de TESTE e precisam de validação na máquina.

## Máquina de destino, acabamento e simulador no Processo (14/12/2026, 2ª rodada)

- **Máquina de destino**: seletor no topo das ações. Padrão é a máquina do Processo; pode ser qualquer máquina cadastrada (`data/machines.json`: Portal 1, Portal 2, Mini Portal) sem mudar a OS. Mostra o comando (ou "não levantado") e avisos. Vale para Faceamento, Retomar, Parada programada e In-Process. O arquivo gerado leva `(MAQUINA DE DESTINO …)` e, quando o destino não é a origem, o nome ganha `_PORTAL2` etc. Um programa escrito para outra máquina que tenha G53 (posições de máquina) ou comando diferente/não levantado é simulado, mas não exporta. Nenhuma coordenada é copiada de uma máquina para outra.
- **Último passe de acabamento** no Faceamento multipasse: sobremetal (0,20), M0 para virar insertos (ligado), avanço 50%/60%/outro do F de corte e rotação (900). O desbaste para exatamente no Z final + sobremetal; o acabamento troca só o S do corpo e o F dos cortes (mergulho, aproximação e saída mantêm o original). No 3D o acabamento fica verde-água; a simulação para com "Virar insertos para o acabamento".
- **M32 (linha 22 do O001, `N16M32`)**: entre o G43 e a descida. Não é M padrão do FANUC (função do fabricante ou macro por código M). O simulador não o interpreta: não gera movimento e, depois dele, a vista é nominal. No faceamento ele é copiado igual em cada passe, na mesma posição, e não muda nenhuma coordenada gerada. Se for macro com movimento, isso precisa ser conferido na máquina.
- **Layout no Processo**: largura total, altura da tela, reprodutor sempre visível, Tela cheia (Esc volta), 3D redimensiona ao abrir/fechar o painel.
- **Portal 1 (14/12/2026)**: posição de parada G53 X−74,277 Y−1696,939 Z−457,692 cadastrada para o faceamento multipasse. Paradas a cada N passes e antes do acabamento: sobe no G53 Z do programa, vai em X/Y (G53), desce em Z (G53), M00, volta pelo G53 Z do programa antes do XY. A conferência `route` bloqueia a exportação se a troca mover X, Y e Z no mesmo bloco ou se a volta não começar subindo em Z. Sem retração Z de peça, a Parada programada por cavidade segue bloqueada na Portal 1. O O001 da OS (Mini Portal) com destino Portal 1 continua bloqueado (G53 da Mini Portal); para a Portal 1 use o TAP feito para ela (Abrir TAP ou processo da Portal 1 em Processos).
- **Retomar sobre programa já modificado (15/12/2026)**: um TAP com parada programada exportado pelo simulador e reaberto é reconhecido (`program_lineage.js`); a retomada usa os blocos do original de dentro, e as paradas seguintes ficam mantidas por padrão (chips "Paradas programadas" na aba Retomar para tirar ou pôr). Ex.: paradas 9/18/27, retomada 10–34 → paradas 18 e 27, sem repetir a da 9. Programa retomado reaberto mostra a numeração original das cavidades. Quando tudo confere: "Programa conferido — pronto para exportar."; com problema, a descrição curta e os detalhes técnicos recolhidos.
