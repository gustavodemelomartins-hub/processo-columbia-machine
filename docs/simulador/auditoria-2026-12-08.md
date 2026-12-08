# Simulador CNC — auditoria técnica e plano (08/12/2026)

Primeira entrega da missão "Simulador CNC Columbia Machine": estado atual, cobertura comprovada do interpretador, lacunas e plano por fases. **Nenhum código foi alterado nesta rodada.** O desenvolvimento começa depois da aprovação do Gustavo.

Legenda de procedência: **E** extraído dos arquivos · **C** confirmado pelo Gustavo · **D** derivado por cálculo/medição · **S** sugestão · **P** pendente.

## 1. O que existe hoje

| Peça | Onde | O que faz | Limite para o simulador |
|---|---|---|---|
| Interpretador | `vendor/easy_gcode_plot` 1.9.8 (MIT, Python puro, commit fixado) | Executa G-code FANUC/ISO de fresamento: modal, arcos, ciclos, macros, subprogramas, corretores | Roda **só no build**, em Python. O navegador nunca interpreta G-code |
| Adaptador | `scripts/cnc_adapter.py` (105 linhas) | Roda o motor nos 21 TAPs, extrai ferramentas do cabeçalho do CAM, S/F por ferramenta, limites, tempo cinemático; grava `data/derived/cnc_payload.b64` (6,3 MB, segmentos já calculados) | Tudo pré-calculado. Programa novo exige `cnc_adapter.py` + `build.py` (recompilar) |
| 3D | `app/simulation/gviewer-precomputed.js` (linhas prontas) e `three_interaction.js` (órbita/zoom) + template | Desenha o percurso nominal por etapa; "Play percurso" anima uma ferramenta pelo percurso | Não há bloco, estado modal, coordenada nem ferramenta sincronizados; não há remoção de material nem colisão. O cadastro diz: `simulation.status = "ilustrativa; sem certificação de colisão"` |
| Máquina | `data/machines.json` | Perfil "MINI PORTAL" com **todos os campos físicos `null`** (`A_CONFIRMAR`) | Não há cursos, mesa, velocidade de rápido, nariz do fuso nem cone. O perfil `portal-base` (Portal 1/2) diz Mitsubishi M80A, provisório |
| Ferramental | `app/ferramental/*`, `data/process.json → tool_mounting` | Montagem recomendada (descida + 10), comprimentos de corte quando informados, fotos de referência, vida do insert | Não há biblioteca de inserto/corpo/cone/prolongador; a montagem é só um comprimento |
| Fixação | `data/process.json → fixture`, `scripts/check_inner_clamps.py` | Calços e garras esquemáticos; check garante que as garras internas ficam fora dos percursos (XY) | Esquemático; `physical_collision_validation: false` |
| Peça | `simulation.part_mm` 1104,9 × 568,3 × 95,75 | Caixa retangular aproximada ("não substitui CAD") | Sem bruto parametrizado nem geometria 3D importada |

Arquitetura atual: TAP → `cnc_adapter.py` (Python) → `data/derived` → `build.py` → `index.html` único de 15,3 MB, offline, publicado no Pages. A jornada operacional está toda dentro desse HTML.

## 2. Cobertura comprovada nos 21 TAPs reais (D, medido hoje)

196.255 linhas no total. O003 tem **127.982 blocos** (caso real acima de 100 mil). Medição: `execute_program(..., language='fanuc_mill')` em cada original.

Códigos que aparecem nos programas (contagem de palavras):

| Grupo | Códigos | Observação |
|---|---|---|
| Movimento | G0 (3.224), G1 (190.543), G2 (400), G3 (888) | Arcos só com I/J; **nenhum arco helicoidal** nos TAPs |
| Plano/unidade/modo | G17, G21, G90, G94, G95 | G95 só no O0013 (macho, F2,309 = passo) |
| Origens | G54 (43), G53 (79, sempre `G53G0Z0H0` ou `Z150H0`) | Só G54. O009 tem `GG53` em 3 linhas |
| Compensação | G43 H#1 (24), G41 (769) / G40 (793) com D#1 | G41 em O005, O007, O0017, O0019, O0021 |
| Ciclos | G81 (9), G83 (1, O0011), G84 (1, O0013), G80, G98 | Sem G73/G76/G85+ |
| Macro | `#1=n` e `T#1`, `H#1D#1` | Só variável local simples; sem IF/WHILE/GOTO; **sem M98/M99/G65** |
| M | M3, M5, M6, M8, M9, M30, M01 (1), **M32 (1, O001)** | M32 é específico da máquina |

Resultado do motor por programa: todos `complete = True`. Avisos:

| Aviso | Onde | Significado |
|---|---|---|
| `UNSUPPORTED_M_CODE` (M32) | O001 | O motor não sabe o que M32 faz na Mini Portal. Correto avisar |
| `UNVERIFIED_CUTTER_COMPENSATION` | O005 (6.720), O007 (3.648), O0017 (216), O0019 (3.935), O0021 (8.964) | O percurso com G41 é calculado sem o valor real de D. **A trajetória exibida é a nominal do CAM, não a do centro real da ferramenta** |

Tempo: O003 leva 23 s no Python nativo; o total dos 21 leva ~35 s.

Testes de borda feitos agora no motor (programas sintéticos):

| Caso | Resultado | Avaliação |
|---|---|---|
| Arco helicoidal G2 com Z | Correto | Suportado |
| G10 L2, G52, G68 | Aplicados | Suportados |
| `#100` + `WHILE…DO1…END1` | Correto | Macro B suportada |
| `M98P1000` sem o subprograma | Para com `SUBPROGRAM_MISSING` | Correto: não inventa |
| G12.1 | `UNSUPPORTED_G_CODE` | Correto |
| **`GG53G0Z150`** (O009) | **Aceito sem aviso**, executado como G53 | **Lacuna**: o comportamento real do 0i-MF com `GG53` não está comprovado (já é a pergunta 14 de `informacoes-a-confirmar.md`). O simulador deve marcar como "não interpretado", não executar em silêncio |

Conclusão: o motor é bom e cobre com folga o que os TAPs da Mini Portal usam. As lacunas são (a) ele só roda no build, (b) aceita algumas palavras malformadas em silêncio, (c) a correção de raio depende de dados que não temos, (d) não há geometria de ferramenta, máquina ou peça para remoção e colisão.

## 3. Lacunas frente aos 18 requisitos

| # | Requisito | Hoje | Lacuna |
|---|---|---|---|
| 1 | Auditoria | Este documento | — |
| 2 | Preservar jornada e originais | Hash conferido no check | Manter: o simulador fica separado do `index.html` |
| 3 | Módulo independente | Não existe | Criar página e pasta próprias |
| 4 | Importar TAP/NC/CNC sem recompilar | Só no build | Interpretador no navegador |
| 5 | FANUC 0i-MF Plus modal | No build (Python) | Interpretador no navegador + matriz de cobertura + modo estrito |
| 6 | Ferramentas, profundidades, F, S, tempos, limites | Parcial (build) | Recalcular no navegador; tempo de rápido depende da máquina (P) |
| 7 | Biblioteca inserto/corpo/cone/prolongador/montagem | Só comprimento | Modelo de dados novo, separando código de estoque, posição no magazine, T do programa e montagem efetiva |
| 8 | Bruto por dimensões e geometria 3D | Caixa fixa | Bruto paramétrico + importação STL (ver 5.4) |
| 9 | Posicionar peça, origens, garras, calços | Esquemático fixo | Editor de cena simples |
| 10 | Remoção de material | Não existe | Mapa de alturas no Worker |
| 11 | Material entre programas | Não existe | Estado do bruto encadeado por setup |
| 12 | Colisão e limites | Não existe | Checagens com nível de confiança explícito |
| 13 | 3D + coordenadas + modal + ferramenta + bloco sincronizados | Não existe | Linha do tempo única indexada por bloco |
| 14 | Velocidade variável, pausa, bloco a bloco, navegação | Play simples | Controles de reprodução |
| 15 | Comparação e retomada | Não existe | Diff de programas e cabeçalho de retomada **só para revisão** |
| 16 | >100 mil blocos sem travar | Pré-calculado | Worker + buffers binários + desenho por faixas |
| 17 | TAPs reais como regressão | Parser testado em 3 TAPs | Os 21 TAPs comparados com o motor de referência |
| 18 | Offline e compatível | Sim | Manter arquivo local, sem rede |

## 4. Arquitetura proposta

```mermaid
flowchart LR
  F[Arquivo TAP/NC/CNC<br/>escolhido pelo usuário] --> W
  subgraph W[Web Worker]
    L[Leitor de blocos] --> I[Interpretador FANUC<br/>modal + macro + ciclos]
    I --> T[Linha do tempo binária<br/>bloco, ponto, ferramenta, modal]
    T --> R[Remoção de material<br/>mapa de alturas]
    T --> C[Checagens<br/>limites e colisão]
  end
  B[Biblioteca de ferramentas<br/>e montagens] --> W
  M[Perfil da máquina] --> W
  S[Bruto, peça, fixação] --> W
  W --> U[Página Simulador CNC<br/>3D, bloco, coordenadas, modal]
  O[(easy_gcode_plot<br/>no build/CI)] -. oráculo de regressão .-> I
```

Pontos centrais:

1. **Página separada**: `simulador.html`, gerada por `scripts/build_simulador.py`, com código em `app/simulador/`. O `index.html` e a jornada não mudam; no máximo um link "Simulador CNC". Funciona aberta direto do disco, sem rede.
2. **Interpretador em JavaScript dentro de um Web Worker**, escrito para o subconjunto FANUC 0i-MF que for comprovado, com **modo estrito**: qualquer palavra, código ou combinação não coberta para a simulação naquele bloco e marca o resultado como "interpretação incompleta". Nada de segurança é afirmado depois desse ponto.
3. **easy_gcode_plot vira oráculo**: no `npm run check`, os 21 TAPs (e cada TAP novo recebido) são executados pelos dois motores e os pontos finais de cada movimento precisam coincidir (tolerância 0,001 mm). Divergência reprova.
4. **Três camadas sempre separadas na tela e nos dados**: (a) trajetória (o que o programa manda), (b) remoção de material (o que sobraria da peça, com a geometria de ferramenta cadastrada), (c) checagem de colisão/limites (com o que foi cadastrado de máquina, montagem e fixação). Cada uma mostra sua procedência e o que falta.
5. **Dados desconhecidos ficam `null`** e a checagem correspondente aparece como "não verificável: falta X", nunca como "ok".

### Alternativa considerada

Rodar o próprio easy_gcode_plot no navegador via Pyodide (Python em WebAssembly). Ele é Python puro, então funciona. Contra: ~10 MB a mais para levar offline, O003 deve levar 1 minuto ou mais (23 s já no Python nativo) e a semântica estrita continuaria presa a um código de terceiros. Medi a leitura dos 127.982 blocos do O003 em JavaScript: 160 ms. Por isso a recomendação é o interpretador próprio com o motor Python como juiz.

## 5. Decisões técnicas por tema

### 5.1 Interpretador (requisito 5)

Cobertura em ordem de entrega. Só entra na matriz como "suportado" o que tiver teste e, quando existir no motor de referência, concordância com ele.

1. **Já usado nos TAPs da Mini Portal (fase 1)**: G0/G1/G2/G3 (I/J/K e R), G17/18/19, G20/21, G90/91, G94/95, G53, G54–G59, G43/G49 com H, G40/41/42 com D, G80/81/83/84/98/99, M0/1/3/4/5/6/8/9/30, T, S, F, N, `#n=` e `#n` em endereço, comentários, `%`, `/` (salto de bloco: estado explícito).
2. **Comum no 0i-MF (fase 1b)**: helicoidal, G28/G30, G52, G92, G10 L2/L20/L10–L13, G54.1 Pn, G73/G74/G76/G82/G85–G89, G68/G69, G51/G50, G15/G16, Macro B completa (aritmética, funções, IF/GOTO/WHILE, variáveis de sistema mínimas), M98/M99 e G65 com subprogramas importados junto.
3. **Fora da V1, sempre "não interpretado"**: G05.1/AICC (afeta tempo, não trajetória: marcado), G12.1/G13.1, G41.1, eixos rotativos, chamadas por M/T personalizadas, parâmetros da máquina.

Compensação de raio G41/G42: com D desconhecido o simulador mostra a trajetória nominal e marca "raio real não verificado". Com o valor de D cadastrado para o trabalho, calcula o centro deslocado (regra FANUC de entrada/saída, tipo B), com testes próprios.

### 5.2 Linha do tempo e sincronia (13, 14, 16)

O Worker gera arrays tipados: para cada movimento, bloco de origem, ponto final, tipo, ferramenta, F, S e um índice para o estado modal. Arcos são discretizados por erro de corda (0,01 mm na remoção, 0,02 mm no desenho). A página só pede faixas desse buffer; o slider de tempo, o bloco destacado, as coordenadas (programa e máquina, quando houver G53 conhecido) e o painel modal leem o mesmo índice. Velocidade variável, pausa, bloco a bloco e ir para um bloco/percurso/cavidade.

Meta de desempenho (aceite): O003 carregado, interpretado e navegável em menos de 5 s num PC comum, sem a página parar de responder (medido no teste de navegador).

### 5.3 Biblioteca de ferramental (7)

Entidades separadas, cada uma com procedência: **inserto** (código, raio de ponta, geometria), **corpo** (tipo, Ø, raio de ponta, comprimento útil, Ø do pescoço), **cone** (BT/CAT/HSK, dimensões do perfil), **prolongador/pinça**, **montagem do trabalho** (cone + prolongador + corpo + insertos, balanço medido). Campos separados para: código de estoque, posição no magazine, T usado no programa, H/D e montagem efetiva. O vínculo T do programa → montagem é feito por trabalho e confirmado na tela; nunca deduzido do número. Os cadastros existentes (`tool_mounting`, cabeçalhos do CAM, fotos) são importados como ponto de partida, com a procedência original. Guardado em JSON exportável e no armazenamento local do navegador, com uma chave nova que não toca `columbia-os10713-demo-v2`.

### 5.4 Bruto, peça e fixação (8, 9)

Bruto por dimensões (caixa e, depois, contorno). Geometria inicial/final: **STL** na fase 4 (binário e ASCII, leitura simples no navegador). STEP exige um núcleo CAD (OpenCascade em WebAssembly, dezenas de MB); fica para depois, e o Rafael pode exportar STL do mesmo CAM. Peça posicionada em relação à mesa e à origem G54 por valores numéricos; garras e calços como caixas paramétricas, reaproveitando o que já existe em `fixture`.

### 5.5 Remoção de material (10, 11)

Mapa de alturas (Z por célula de XY) dentro do Worker: adequado a 3 eixos com ferramenta vertical, que é o caso da Mini Portal. Perfis de ferramenta: topo reto, raio de ponta (toroidal), esférica, broca/ponta cônica e escareador. Resolução ajustável (padrão 0,5 mm: 2.210 × 1.137 células ≈ 10 MB para esta peça). Limitação declarada: não representa rebaixos negativos (ferramenta T/rasgo de chaveta) nem paredes mais finas que a célula. O estado do bruto é encadeado entre programas do mesmo setup e transformado (tombar) entre setups, com a transformação informada pelo usuário. Comparação com o STL final (sobra/excesso por cor) quando houver STL.

### 5.6 Colisão e limites (12)

Checagens, cada uma com o dado de que depende:

| Checagem | Depende de | Sem o dado |
|---|---|---|
| Rápido (G0) entrando em material | Bruto/estado da remoção | Sempre possível |
| Parte não cortante (pescoço, corpo, prolongador, cone) tocando material | Montagem cadastrada | "Não verificável" |
| Ferramenta/montagem tocando garra ou calço | Fixação cadastrada + montagem | Só ponta da ferramenta |
| Curso X/Y/Z da máquina | Cursos e relação G54↔máquina | "Não verificável" |
| Comprimento útil excedido | Comprimento de corte | "Não verificável" |

Toda detecção é "possível colisão": o simulador nunca declara um programa seguro para a máquina.

### 5.7 Comparação e retomada (15)

Comparar duas versões de um programa: blocos alterados, ferramentas, F/S, Z mínimos e diferença de trajetória. Retomada: o usuário escolhe operação (`PERCURSO`), cavidade ou bloco; o simulador reconstrói o estado modal naquele ponto (G90/91, plano, G54, ferramenta, H/D, S/M3, refrigeração, F, ciclo ativo, variáveis) e mostra uma proposta de cabeçalho de retomada **só para leitura**, com aviso de revisão obrigatória pelo programador. Nada é gravado sobre o original nem enviado à máquina.

### 5.8 O que o simulador nunca faz

Não conecta à máquina, não usa DNC/CIMNET, não escreve em `data/cnc/originals`, não sobe programa para lugar nenhum. Programas importados ficam só na memória do navegador (e, se o usuário quiser, numa lista local).

## 6. Plano incremental

Cada fase é um PR pequeno na branch `claude/simulador-cnc-qg2ohb`, com testes e documentação de limitações. Nada vai para `main`/Pages sem o "pode publicar no site" do Gustavo.

| Fase | Entrega | Aceite / testes |
|---|---|---|
| 0 | Esqueleto: `simulador.html` separado, build próprio, Worker, abrir arquivo local; o `index.html` continua idêntico | Build e check verdes; hash do `index.html` igual ao de `main` |
| 1 | Interpretador FANUC (5.1 item 1) em modo estrito + matriz de cobertura + oráculo nos 21 TAPs | Pontos finais iguais ao easy_gcode_plot nos 21 TAPs; `GG53` e M32 sinalizados; testes unitários por código |
| 2 | Tela: percurso, lista de blocos, coordenadas, modal, ferramenta, reprodução e navegação; O003 sem travar | Teste de navegador com O001, O004 e O003; meta de 5 s |
| 3 | Biblioteca de ferramental e montagens por trabalho | Testes de domínio; campos desconhecidos `null` |
| 4 | Bruto, STL, peça, origens, garras e calços | Leitura STL testada; posição conferida com o 3D atual |
| 5 | Remoção de material encadeada | Volumes removidos em casos sintéticos com resultado analítico; O001 face e O003 cavidade |
| 6 | Colisão e limites com níveis de confiança | Casos sintéticos de colisão conhecida; nunca "seguro" sem dado |
| 7 | Interpretador 1b (macros, subprogramas, ciclos restantes) | Casos sintéticos + oráculo |
| 8 | Comparação de programas e proposta de retomada | Estado modal reconstruído igual ao da execução contínua |

## 7. Pendências de dados (vão para `docs/informacoes-a-confirmar.md`)

1. O FANUC 0i-MF Plus é o comando da **Mini Portal**? (`data/machines.json` tem o comando `null` para ela e Mitsubishi M80A para as Portais.)
2. Cursos X/Y/Z, tamanho da mesa, velocidades de rápido, distância do nariz do fuso à mesa em `G53 Z0` e cone da Mini Portal (placa da máquina ou manual).
3. Valores reais de D (raio) para os programas com G41 (O005, O007, O0017, O0019, O0021), ou confirmação de que o CAM já gera o percurso do centro e D fica 0.
4. O que M32 faz na Mini Portal (aparece só no O001).
5. `GG53` (O009): o comando aceita? (pergunta 14 já aberta).
6. Velocidade de rápido e uso de AI contorno/G05.1, para tempos mais próximos do real.
7. Formato 3D que o Rafael consegue exportar (STL? STEP?) da peça bruta e acabada.
8. Montagens reais: cone, prolongador e balanço medidos, por ferramenta, para a checagem de colisão.
