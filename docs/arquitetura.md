# Arquitetura V1

Frontend estático, sem framework novo. Mantém o renderer Three.js, o componente de percurso gviewer e o snapshot easy_gcode_plot. A separação é por responsabilidade; não há API, banco de dados, login ou operação de múltiplas máquinas.

```mermaid
flowchart LR
  TAP[21 TAPs imutáveis] --> Parser[cnc_adapter.py / parser preservado]
  Parser --> Derivados[data/derived]
  Processo[data/process.json] --> Build[scripts/build.py]
  Maquina[data/machines.json] --> Build
  Derivados --> Build
  Assets[assets: desenho, fotos, marca] --> Build
  App[app: interface e domínios] --> Build
  Vendor[vendor / licenses] --> Build
  Build --> HTML[index.html gerado]
  HTML --> Browser[Navegador / GitHub Pages]
  Browser <--> Estado[localStorage do operador]
```

## Responsabilidades

app/prototype-template.html conserva o shell e a montagem 3D existentes. app/operator_layer.js conecta o processo à navegação, às referências e aos registros manuais. app/storage.js recupera estruturas inválidas de armazenamento sem trocar a chave ou renumerar IDs.

app/tool_length_domain.js avalia descida e montagem; tool_visual_domain.js resolve a representação usando medida/refêrencia; tool_work_domain.js calcula uso/status e sugestão do corretor. app/job_timing_domain.js calcula passes/tempos/progresso; job_timing_ui.js apresenta os resultados. app/ferramental contém o domínio de montagens/fotos e insertos e seus componentes. app/simulation contém integração gviewer e interação Three.

O cadastro data/process.json usa steps para dados industriais e runtime para apresentação/navegação legada. runtime.phases preserva os IDs persistidos; runtime.operations seleciona somente nove etapas ativas. steps 1/3/7 preservam vínculos históricos; não devem aparecer como novos passos. Novas revisões precisam de migração explícita de IDs e registros. Não inferir posição física do magazine a partir de T lógico.

scripts/project_contract.py rejeita ferramentas desconhecidas, programas divergentes, IDs/etapas repetidos ou arquivados ativos, máquina inexistente, calços/espessura divergentes e alteração de originais. scripts/build.py expande os fragmentos internos do template e deixa as bibliotecas de terceiros intactas. Falhas interrompem o build antes de gravar index.html.

## Camada de jornada

app/journey/journey_domain.js (regras puras: objetivos candidatos, sobremetal, progresso, estados dos nós, próxima etapa, passaporte) e app/journey/journey_ui.js (cabeçalho da OS, mapa, recebimento, controles, roteiro de 8 seções, 3D contextual, passaporte, pendências) entram depois do operator layer pelo token __JOURNEY_LAYER__. Envolvem renderOperational, renderOperationNavigation, renderJobTiming e init3d sem alterar seus contratos. Estilos: design/tokens.json → scripts/design_tokens.py → __DS_TOKENS_CSS__; app/design/components.css; app/journey/journey.css (último). Registros novos: state.journey e startedAt/completedAt aditivos em state.operator.

## Simulador CNC (vista do mesmo site)

O simulador é a vista `#simulador` do `index.html` (barra azul com Processo | Simulador CNC). O build injeta `app/simulador/simulador-view.html` logo após o cabeçalho, `simulador.css` (todo sob `.cnc-sim`), o núcleo puro (`fanuc_macro.js`, `fanuc_interpreter.js`, `cavity_resume.js`, `geometry_inference.js`, `material_engine.js`, num `<script id="sim-coreSource">` reaproveitado pelo Worker) e a interface (`simulador_ui.js` + `simulador_scene.js` + `resume_ui.js` num único escopo). Trocar de vista só esconde a jornada (`body.sim-mode`): nada é recarregado e o `localStorage` da jornada não é tocado. Os programas da OS vêm do texto que o site já carrega (`cncReady`); os bytes são remontados (CRLF, windows-1252) e conferidos pelo SHA-256 do original. `simulador.html` só redireciona. O easy_gcode_plot continua no build da jornada e é oráculo de regressão do simulador (`scripts/oracle_simulador.py`).

Reprodução: um único `requestAnimationFrame` move relógio, ferramenta e desenho; o material (dexel) vive no Worker com pontos de retomada e devolve só a região alterada; a malha é dividida em blocos de 64 × 64 células com normais calculadas só nos blocos alterados. Detalhes e medições: [simulador/README.md](simulador/README.md), [simulador/desempenho-2026-12-08.md](simulador/desempenho-2026-12-08.md).

## Qualidade (demonstração ISO 9001, 11/12/2026)

- `app/quality/quality_domain.js` (puro): limites, classificação, estado da etapa, liberação e os 9 passos da calibração piloto. `quality_store.js`: registros em `columbia-os10713-qualidade-demo-v1` (separado da chave da jornada, sem migração).
- `app/quality/inspection_ui.js`: ficha de inspeção dentro do painel da etapa (só onde `inspection_plans` existe), histórico em "Registro da peça" e na exportação JSON, e a vista `#melhorias` (`melhorias-view.html`).
- `app/simulation/setup_models.js`: mesa, máquina, calços e garras usados pela jornada e pelo simulador (uma fonte só).
- `app/simulador/plan_domain.js` (puro, também no Worker): paradas planejadas, M0/M1 e texto de demonstração; `sim_panels.js`: painéis Simulação, Paradas e Calibração, KPIs e clique no 3D.

## In-Process e tela de processo (13/12/2026)

- `app/simulador/inprocess_calibration.js` (puro, também no Worker): `analyze` (estratégias pelos comentários PERCURSO, recorte da ferramenta do plano conferido contra o original, cavidades físicas pelos contornos com prova de completude), `generate` (piloto/repasse/demais via `CNCResume.generate` com identificação própria, segunda conferência ponto a ponto e lista `checks`), `wearSuggestion`. `cavity_resume.js` ganhou `opt.banner`/`opt.fileName` e repõe o M9 quando o original chega à cavidade com refrigeração desligada.
- `sim_panels.js`: aba In-Process (seleção no 3D, programa completo + alternativas, conferência; registro dimensional movido para o Processo em 14/12). Programa gerado abre como filho `kind:'calib'`; exportação só com `calib.exportable`.
- `app/journey/layout.css` + `.pc-shell/.pc-rail` no template: navegação lateral; `.process` usa `display:contents` dentro da grade.
- `inprocess_demo.js` continua só na aba Retomar do O007 (demonstração do último repasse, não exportável).

## Rodada 14/12/2026

- `app/simulador/facing_multipass.js` (`CNCFacing`, no worker): analisa programa de faceamento de passe único e gera o multipasse com conferência passe a passe. `facing_ui.js`: aba Faceamento e contexto Processo ↔ Simulador (`CNCSim.setContext`).
- `inprocess_calibration.js`: modo `completo` (piloto → M00 → demais) usando `opt.stopAfter`/`stopBlocks` de `cavity_resume.js`.
- `sim_panels.js`: aba In-Process simplificada, sem registro dimensional.
- `app/quality/inspection_ui.js`: aba Inspeção dimensional do Processo (`process_inspections`), seções `receiving` e `measurements` no `QualityStore`.
- `journey_domain.js` → `warpageCheck`; `journey_ui.js`: recebimento com empenamento, faixa compacta, Como fazer recolhível, sem atalhos e sem UI de insert.

## Rodada 14/12/2026 (2ª)

- `app/simulador/target_machine.js` (UI, depois de `facing_ui.js`): máquina de destino, avaliação (`targetGate`) e aplicação a todo resultado de geração (`applyTarget`, chamado em `onWorker`); o Worker escreve a máquina no cabeçalho (`tagTarget`).
- `facing_multipass.js`: último passe de acabamento e parada na posição de troca da máquina de destino.
- `process_bridge.js`: altura do simulador no Processo (`--pc-top`) e tela cheia (`body.sim-fullscreen`).

## Processos (engenharia → operador, 12/12/2026)

- `app/engenharia/process_domain.js` (puro): `readTap` (cabeçalho do CAM: data, tempo, tabela de ferramentas; texto: PERCURSO, T/M6, S, F em mm/min e mm/rot, Z mín, G05, G41/G42, ciclos, M00/M01), tipo de operação pelos nomes de percurso, `referenceLibrary` (setups da OS 10-713 a partir de `data/process.json` + `data/derived/project_data.json`), `matchSetup` (tipo 40, ferramenta 35, percurso 15, máquina 10), `setupFor` (cópia com conferências), `missingPrograms`, `pending`.
- `process_store.js`: IndexedDB `columbia-processos-v1` com os bytes originais; pacote `.json` (base64) conferido pelo SHA-256 na importação. Não toca na chave da jornada nem nos registros da OS 10-713.
- `engenharia_ui.js`, `engenharia_steps.js`, `engenharia_bind.js`, `operador_ui.js`, `engenharia.css`, `engenharia-view.html`: vista `#processos` (lista, `#processos/<id>` engenharia em 6 passos, `#processos/<id>/operador`). Build: `PE_VIEW`, `PE_CSS`, `PE_UI`.
- Simulador: `CNCSim.openLocal(nome, bytes, local, aba)` abre o programa com o bruto e a máquina do processo; `cur.setup` fica nulo (nada da geometria da OS é aplicado) e o rótulo mostra o setup reaproveitado. Paradas usam a máquina do processo e a chave `proc:<id>:<arquivo>`.
- Privacidade: `scripts/check_private.py` falha se programa/desenho for versionado fora dos lugares autorizados da OS 10-713 ou se um arquivo de `data/cnc/privados/` aparecer no Git ou no `index.html`.

## Fronteiras mantidas

Parser → derivados é uma mudança de engenharia, separada da apresentação. Para regenerar: python scripts/cnc_adapter.py, python scripts/build_strategy_data.py, python scripts/build_cavity_data.py (passagens por cavidade de todos os programas e registro das cavidades no desenho pág. 1), depois validar parser/linhas/hash e build. Execute da raiz. Relatórios históricos em data/derived/cnc são evidência; não são cadastro editável.

Processo → interface exige build. Estado do operador → localStorage não volta para JSON industrial. Não incorporar fixtures, medições ou fotos de testes ao HTML publicado. O runtime de máquina adicional é histórico e permanece isolado; o piloto não expõe seletor de máquinas.

A evolução futura pode extrair o restante do renderer e reduzir o HTML, com testes de comportamento antes/depois. Essa extração ampla ficou fora do prazo do protótipo para preservar a simulação.

## Rodada 15/12/2026 (programas reabertos)

- `app/simulador/program_lineage.js` (núcleo, Worker e Node): camadas de programas gerados pelo simulador (parada programada, retomada). Camada de parada aceita só com regeneração idêntica do corpo; retomada sobre o programa de dentro + paradas mantidas regeneradas com a máquina de destino. `CNCResume.generate` e `CNCToolStop.generate` aceitam `opt.labels`/`opt.labelTotal` (numeração original, só texto).
- Causa raiz do bloqueio no teste real: a detecção de cavidades do programa com paradas pegava o `G0 X Y` da volta da troca como entrada da cavidade seguinte; a altura de chegada vinha depois de um G53 (Z de peça desconhecido → ZNaN) e o estado modal ali tinha o H0 do bloco de retorno do programa (`G53G0Z0H0`), daí o `G43 H0` da transição e a divergência de posição no G43 copiado. As validações bloquearam corretamente; nada foi afrouxado.

## Rodada 16/12/2026 (G05, In-Process de acabamento, peça anterior)

- Causa raiz do bloqueio no teste real (O005 de 34 cavidades com G05, cavidade 11 → `O005_RETOMADA_C11_45_79`): a transição montada pela retomada repunha plano, unidades, F, S, XY, G43 e refrigeração, mas não o G05. Quando o original liga o G05 depois do G43 da 1ª cavidade do percurso (ou o religa no percurso seguinte), a cavidade do meio era copiada com o modo desligado e a conferência acusava `g05` diferente. Correção em `cavity_resume.js`: `detect` guarda os blocos G05/G05.1 do próprio programa (`det.hs`) e se o original vai ao G53 com o modo ligado; a transição desliga antes do G53 com o bloco de desligamento do próprio original (só se o original nunca vai ao G53 ligado) e religa com o último bloco do original que dá o estado em que ele chega à cavidade (antes do XY se o original liga antes do G43; senão logo depois do G43). Bloco ausente → pendência; conferência de equivalência inalterada (inclui `g05`/`g051`).
- `inprocess_calibration.js`: `compat(res,det)` reconhece programa de acabamento aberto fora da OS (uma ferramenta com G41/G42 fora de ciclo, comentários PERCURSO, todos os passes em todo lugar); `generate(..., {auto:true})` usa `CNCPhysical.groupByPasses` (lugar = trecho do 1º percurso; trechos de outros percursos pelo centro, unindo lugares quando um trecho cobre mais de um; ambíguo bloqueia). Finalidades novas `selecao` (uma ou mais cavidades, tentativa N) e `restantes`. Conferência nova `hs` (G05 em cada corte).
- `inprocess_ui.js` (UI, depois de `sim_panels.js`): aba In-Process para esses programas (botão ao lado de Retomar e Parada programada): seleção no 3D/números, gerar, conferência, exportar, "Usinada na máquina" (só depois de exportar), medição e correção do operador (registro), aprovar (só com medição daquela usinagem), restantes (só depois de aprovar e sem usinada pendente), repasse. Registros em `QualityStore` → `calibrations['arq:<sha16>|T<n>']`. Simulação nunca marca usinada/aprovada.
- `prepareCavities`: TAP compatível usa os lugares do In-Process (mesma numeração em Retomar, Parada programada e In-Process).
- Material: "Peça anterior" (Configurações avançadas ou botão no aviso) usina no bruto os TAPs que a peça já recebeu (ferramentas do cabeçalho de cada um, mesmo zero) antes deste (`mat-init` com `prior`, `mat-prior` para a página); o aviso de rápido no material diz se o bloco é do próprio programa, copiado do original ou da transição, e continua ativo quando o espaço livre não está confirmado.
