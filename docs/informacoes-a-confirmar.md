# Perguntas para o responsável pelo projeto

Estas perguntas **não aparecem na interface do operador**. Servem para a próxima rodada de levantamento com o responsável pelo projeto, antes de implementar.

## Já decidido (13/10/2026)

| Tema | Decisão | Onde está no cadastro |
|---|---|---|
| Espessura antes do T.T. | 95,75 mm é a verdade operacional desta peça | `fixture.face_method.pre_heat_target_mm` |
| Divisão do sobremetal | Face A apenas limpa (0,20 mm inicial, editável); Face B fecha a espessura. Divisão igual só como opção secundária | `receiving.stock_rule` |
| Inspeção | Sem fluxo formal na V1; os próprios operadores medem, conferem e liberam | — |
| Etapas de Controle | Fora da V1 até existir regra real | `journey.nodes` |
| Tempos de programa | Estimativa do TAP + 20%; não há tempo real registrado | `process_timing` |
| Preparação/setup | ~45 min estimados, provisório | `process_timing.setup_estimate_minutes` |
| Ordem dos programas | Obrigatória: O001 → O002 → … → O008 | `runtime.operations[].phases` |
| Tratamento térmico | Depois da 3ª operação; segue o retorno pós-TT | `journey.nodes` |
| Propostas O005/O007 | Continuam como propostas, para avaliação; TAPs não alterados | `inprocess_proposals` |
| Responsável/login | Sem nome nem aprovação adicional agora; login por funcionário fica para depois | — |

## Já decidido (14/10/2026)

| Tema | Decisão | Onde está |
|---|---|---|
| Método de trabalho | Gustavo traz conhecimento e direção; Claude organiza, analisa, implementa e valida. Não inventar dados de engenharia | `docs/METODO_DE_TRABALHO.md` |
| 95,75 mm | Vale só para esta peça (OS 10-713); não generalizar para outras | — |
| Estratégia de sobremetal | Depende do caso (limpar uma face e fechar na outra, ou dividir). O padrão desta peça continua Face A limpa / Face B fecha | `receiving.stock_rule` |
| Medições na produção | Opcionais; nunca bloqueiam o fluxo | — |
| Programas novos | Vínculo com operação só com evidência; numeração do arquivo não prova sequência | `docs/rastreabilidade/MATRIZ_PROGRAMAS.md` |
| O0014–O0017 | Operação com as garras por dentro da peça, ainda no alto, sobre os calços (Gustavo, 05:18) | `docs/rastreabilidade/MATRIZ_PROGRAMAS.md` |
| Depois de O0017 | Tirar a peça, tombar, rebarbar bem a parte de baixo, retirar os calços, limpar a mesa e montar a peça direto na mesa com as mesmas 4 garras por fora; nesta peça alinhar e zerar por fora. Depois as garras voltam para dentro, trocando uma de cada vez (tira uma de fora, põe uma dentro) | — |
| Organização das operações | O0014–O0017 ficam no fim da 2ª operação (troca de garras, ainda nos calços). O setup na mesa, depois do tombo, é a 3ª operação (Gustavo, 14/10 12:25) | `data/process.json` (2ª e 3ª op) |
| 3ª operação | O0018 → O0021 rodam na mesa, nessa ordem. "Ouvinte um" = orelha 1 (O0020): antes dela as garras voltam para dentro, uma de cada vez (Gustavo, 14/10 12:28) | `data/process.json` fases 21–24 |
| Garras por dentro (3D) | Barra com rasgo, parafuso e porca (foto IMG_9422), no meio da peça, onde a ferramenta não desce; posições derivadas dos percursos (Gustavo, 14/10 13:41–13:43). Na 2ª operação as garras passam para dentro a partir do O009, porque O009–O0013 passam sobre as garras de cima (Gustavo, 14:06; conferido nos percursos) | `fixture.inner_clamps` |
| Ponto zero | Referência X0/Y0/Z0 só na primeira etapa de cada operação (O001, O002, O0018); as demais seguem a sequência (Gustavo, 14/10 14:07) | `journey_ui.js` |
| Preset no topo | Cada ferramenta que entra pela primeira vez na operação recebe "Presetar Tn no topo da peça" antes do programa; se repete na mesma operação, não pede de novo. Derivado das ferramentas dos programas, sem lista manual (Gustavo, 14/10 14:31–14:35) | `operator_layer.js` (`toolsToPreset`) |
| Lixadeira antes do faceamento | 1ª operação começa com "Passar a lixadeira na peça para tirar todas as irregularidades antes de colocar na mesa" (Gustavo, 16/10) | `steps[0].instructions` |
| Ferramentas no Recebimento | A lista "Ferramentas do trabalho" aparece no Recebimento para preparar a máquina; o cartão da ferramenta da etapa continua só nas operações (Gustavo, 16/10) | `journey.css` |
| Fotos das ferramentas | 9 das 12 fotos de 17/10 entram como foto de referência (T1, T9, T3, T12, T4, T8, T5, T6, T10), associadas pela ordem dos programas e conferidas pelo tipo; a foto do operador substitui a de referência neste navegador | `tool_reference_photos`; `data/cnc/recebidos/2026-10-17_fotos_ferramentas/LEIAME.md` |
| Cavidades no desenho | Seleção da cavidade no 3D, no desenho e nas linhas do TAP em todos os programas com cavidade (Gustavo, 14/10 15:54). O desenho pág. 1 foi registrado pelas 12 cavidades (resíduo 3,6 px); como a peça é simétrica a 180°, o lado segue o 3D (tombada no eixo X) | `scripts/build_cavity_data.py` |

## Ainda a levantar

1. Tempos de preparação e medidas físicas da 3ª operação (como nas demais).
2. Programas e setup do retorno pós-TT.
3. Cadastro real das ferramentas (corte útil de T1, T3, T12, T4, T8, T5, T6; cabeçote e fresas).
4. Tempos reais de usinagem e de preparação, quando forem medidos.
5. Regra de inspeção dimensional, se e quando for reintroduzida (instrumento, pontos, tolerância).
6. Folha e região do desenho para cada etapa.
7. Revisões aprovadas de processo, desenho e programas.
8. Validação física de calços e garras (posição, altura, folga).
9. Cadastro físico da Mini Portal (`data/machines.json`, campos `null`).
10. O009–O0013 (14/10): a ordem de execução é O009 → O0010 → O0011 → O0012 → O0013, logo depois do O008?
11. O004/T12: o nome no cabeçalho diz "ABACAXI D25MM R0.8", mas a coluna de raio da mesma tabela diz 0 (O004.TAP, linha 8). Qual vale para a ferramenta real? Impacto: apenas cadastro/visual da ferramenta; o percurso não muda.
12. O0013 rosca 5/8-11 UNC até Z −10, mas o desenho (p.2) pede ↧39 e a broca do O0011 vai a Z −46. Qual profundidade vale? Impacto: rosca 29 mm mais curta que o desenho.
13. O0010 grava "OS 10713" em Z −6,35, sobre o fundo do rebaixo do O009 (Z −6,347). A gravação fica com ~0,003 mm. É intencional?
14. O009 tem blocos `GG53` (linhas 10, 16, 5715). O comando da Mini Portal aceita?
15. O0012 escareador: desenho pede Ø15,5 × 90°; em Z −6 um cone de 90° com ponta teórica marca Ø12. Como T14 é presetado (ponta ou diâmetro de referência)?
16. A face para cima na 2ª operação é o lado "Grid inferior" do desenho (p.2)? Se sim, o Rebaixo Superior 9,5 (p.1) é da 3ª operação?
17. O0014–O0021: O0014–O0017 confirmados no fim da 2ª operação; o setup na mesa é a 3ª operação (14/10 12:25). O0018 → O0021 na mesa confirmados (14/10 12:28). Leitura dos TAPs: O0016 é L1; O0019, O0020 e O0021 são L2; O0014, O0015, O0017 e O0018 não dizem o lado.
18. L1/L2 nos comentários do CAM significam lado 1 (2ª operação) e lado 2 (peça tombada, 3ª operação)?
19. O0015 (externo X) desce até Z −89,973 e O0017 acaba o externo X só até Z −54,997, enquanto o externo Y vai a −98,97 (O0014) e −86,997 (O0017). As alturas diferentes por eixo são intencionais (abas/orelhas)?
20. ~~"Ouvinte um" = orelha 1?~~ Respondido em 14/10 12:28: é a orelha 1 do O0020; as garras voltam para dentro antes dela.
21. A peça é tombada no eixo X (a cavidade de cima do desenho continua em cima) ou no eixo Y? A peça é simétrica a 180°, então nem o desenho nem os TAPs decidem; o 3D e o destaque no desenho usam o eixo X.

22. Fotos das ferramentas (17/10): vieram 12 fotos para 14 ferramentas. As fotos 9 (IMG_9484, fresa de topo fina revestida), 10 (IMG_9485, cabeçote com pastilhas) e 11 (IMG_9486, ferramenta pequena em pinça) são de quais ferramentas? Faltam T11 broca de centro, T22 broca Ø13,5, T14 escareador 45° Ø56, T13 macho 5/8-11 e T2 girassol Ø63; a ordem dos programas não fecha com o que aparece nas fotos.

## Simulador CNC (08/12/2026)

Confirmado pelo Gustavo: FANUC Series 0i-MF Plus, iHMI, eixos X/Y/Z, DNC modo REMOTE, CIMNET, CONT.TOOL; ~90 % das peças zeradas X/Y no centro e Z no topo; peças chegam do laser com cavidades abertas. Pendentes (o simulador mostra "não verificado" enquanto faltarem):

23. Cursos X/Y/Z, mesa, cone, velocidade de rápido e distância do nariz do fuso à mesa em `G53 Z0` da Mini Portal.
24. Valores reais de D para os programas com G41 (O005, O007, O0017, O0019, O0021), ou confirmação de que o CAM já gera o centro da ferramenta.
25. O que M32 faz na Mini Portal (O001).
26. Arquivo do O003 de 07/12/2026 (27.014 blocos) para entrar como regressão. Para a retomada (09/12): colocar em `data/cnc/privados/` na máquina local (fora do Git) ou apontar `COLUMBIA_O003_REAL`; o teste confere 12 cavidades e a cavidade 6 em N11335. Não vai para o repositório público.

## Retomar usinagem (09/12/2026)

27. O repositório no GitHub é público e o site (Pages) carrega o texto dos 21 TAPs da OS 10-713 (`data/cnc/originals`, `data/derived/cnc_payload.b64`). Isso já estava assim antes da retomada. Manter públicos ou tornar o repositório privado / tirar os TAPs do site? Decisão do Gustavo; nada foi mudado.
28. Transição entre cavidades não seguidas: o gerado sobe com o bloco do próprio programa (`G53G0Z0H0`), vai ao XY de entrada em Z de máquina e desce com o mesmo `G43 ... Z H D` do início do programa, com a refrigeração ligada. Esse padrão é aceito na Mini Portal ou preferem desligar M8 na subida?
29. Programa gerado começa com comentários de identificação (`(RETOMADA GERADA NO SIMULADOR ...)`) depois do cabeçalho do CAM. O DNC/CIMNET aceita comentários nessa posição e o nome `O003_RETOMADA_C6-12.TAP`?


## Apresentação ISO 9001 (11/12/2026)

30. Posição de manutenção para virar/trocar insertos: **Portal 2 cadastrada em 12/12/2026** (Gustavo: G54 Z150 de retração, X mantém, G53 Y-1497.876, G53 Z-406.281, M00; levantada no painel com T1 e G49). Portal 1 e Mini Portal continuam sem posição (simulam, não exportam). Nunca usar fim de curso como destino nem copiar a posição de outra máquina.

## Parada programada na Portal 2 (12/12/2026)

36. Comando da Portal 2: o cadastro de máquina ainda traz Mitsubishi M80A como referência provisória e o simulador interpreta FANUC 0i-MF Plus. Qual é o comando físico da Portal 2?
37. G53 com G43 ativo: o comando desconsidera o comprimento da ferramenta (H) no G53? (parâmetro do comando; a posição foi levantada com T1/G49 e o programa usa T3 com G43 H3).
38. A posição G53 Y-1497.876 Z-406.281 serve para a T3 (Ø32, comprimento diferente da T1)? Validar em bloco a bloco e com rápido reduzido antes de produção.
39. G05 P20000 (versão do O003 citada em 12/12/2026): a parada desliga com G05P0 antes de sair da peça e religa com o bloco do original na volta. Confirmar no manual se G53 e M00 têm restrição nesse modo. Esse O003 com G05 ainda não está no repositório; o teste real usou o O003 de 09/10/2026 (SHA-256 b013f402…, sem G05) e o caso G05 só no sintético.
40. Retomada depois da troca usa `G53G0Z0H0` (bloco do próprio programa) e `G43G0Z10.H3D3`: conferir no bloco a bloco a altura da ponta antes de descer à peça.
31. T3 (cabeçote Ø32 R3, 3 insertos virados juntos): quantas arestas úteis por inserto e quantas cavidades por jogo de arestas? Hoje só existe a referência aproximada do operador (revisar a cada 5 cavidades), sem durabilidade presumida.
32. Plano de inspeção do O005 usa 105,7 ±0,1 e 243,4 ±0,1 (desenho p.1, detalhe B, leitura visual já usada na proposta in-process). A qualidade confirma essas cotas, os limites e o instrumento?
33. O007 (T6 Ø10, raios): qual cota e limites a qualidade quer medir no raio de canto? Hoje só a concordância T8/T6 sem degrau (atributo) e o raio sem limite cadastrado.
34. Compensação real de raio (D8 para T8, D6 para T6) e método de correção de desgaste na Mini Portal: o registro da calibração não altera nada no comando.
35. Revisão dos programas: os TAPs não trazem número de revisão; a ficha de inspeção mostra "rev. não informada". Como o Rafael identifica revisões?
36. Preset padronizado: método de medição (presetador fora da máquina? apalpador?) e tempos medidos hoje × proposto para o cálculo da tela Melhoria contínua.

## Rodada 14/12/2026 (multipasse, In-Process completo, inspeção no Processo)

- O que faz o M32 no O001? O multipasse repete o M32 em cada passe, como no original; o simulador não o interpreta.
- Mini Portal sem posição de troca de insert cadastrada: a parada do multipasse usa a posição final do próprio O001 (G53 X0 Y900, Z150). Confirmar que é segura para virar/trocar insertos do T1.
- Parada de inspeção do In-Process: a ferramenta sobe ao G53 Z do próprio programa e fica sobre a piloto. Confirmar se dá acesso para medir ou se é preciso afastar em X/Y (posição a levantar por máquina).
- O0019 (T6, raios na 2ª op): os contornos L1 não casam com os percursos L2; fica bloqueado como incompatível até o programador confirmar os contornos.
- Espessura antes do T.T.: o formulário usa o alvo cadastrado (95,75) sem tolerância; tolerância a confirmar.

## Rodada 14/12/2026 (2ª) (máquina de destino e acabamento)

- Comando CNC da Mini Portal (cadastro `control: null`): sem ele, programas da OS 10-713 não podem ser liberados para outra máquina.
- Comando real da Portal 1 e da Portal 2 (cadastro provisório Mitsubishi M80A; a página do fabricante cita Siemens 828D).
- "Eurotech" citada pelo Gustavo: hoje não há máquina com esse nome em `data/machines.json` (as Portais estão como Eurostec FVM 2016). Cadastrar se for outra máquina.
- Posição de referência (G53 Z/XY) de cada máquina, para um dia reescrever programas de uma máquina para outra.
- Função do M32 na Mini Portal (se é macro com movimento).
- Acabamento: S, F % e sobremetal são do operador; confirmar valores de referência por ferramenta/inserto/material.

## Portal 1 · parada do faceamento multipasse (14/12/2026)

- Posição informada pelo Gustavo: G53 X−74,277 Y−1696,939 Z−457,692 (cadastrada). Pendente: validação física da ida (X/Y juntos em rápido, depois Z) e da volta com o T1, em bloco a bloco e rápido reduzido.
- Retração Z em coordenada de peça da Portal 1 não informada: sem ela a Parada programada por cavidade (O003 etc.) não exporta na Portal 1.

## Programas reabertos e validação física (15/12/2026)

- O O003 de 34 cavidades do teste real não está no repositório (público): os testes usam o O003.TAP de 12 cavidades com paradas 4/8 e retomada 5–12, o mesmo mecanismo. Conferir na fábrica o arquivo `O003_PARADA_TESTE_C9_18_27.TAP` retomado da 10 à 34 com paradas 18 e 27.
- Validações físicas registradas: Portal 1 (posição segura; faceamento multipasse com M0) e Portal 2 (posição segura; parada programada no desbaste). Faceamento na Portal 2 e parada por cavidade na Portal 1 seguem sem validação; a Portal 1 ainda não tem retração Z de peça.

## G05 e In-Process de acabamento (16/12/2026)

- O O005 de 34 cavidades do teste real não está no repositório (público): os testes usam o O005.TAP de 12 cavidades com G05 P10000 sintético (`tests/fixtures/simulador/o005_g05.cjs`), nas duas posições (depois do G54 e depois do G43). Conferir no arquivo real onde o CAM liga e desliga o G05.
- Mitsubishi M80A: confirmar no manual se G53 e M00 são aceitos com G05 P10000 ligado. O simulador segue o próprio original (desliga antes do G53 só quando o original desliga).
- Validação física pendente do primeiro programa In-Process de acabamento na Portal 1 (programa de teste).
