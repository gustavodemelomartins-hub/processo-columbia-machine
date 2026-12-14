# Processo Columbia Machine — instruções para agentes

Protótipo estático de padronização do processo da OS 10-713 (FP 16F H8 12V) na Mini Portal, publicado no GitHub Pages a partir de `main`. Produto e escopo: [PRODUCT.md](PRODUCT.md). Como o Gustavo e o Claude trabalham: [docs/METODO_DE_TRABALHO.md](docs/METODO_DE_TRABALHO.md). Este arquivo vale para qualquer cliente (Claude Code importa por `CLAUDE.md`); regras novas do projeto entram aqui.

## Stack e comandos

HTML/CSS/JavaScript sem framework (Three.js e gviewer em `vendor/`), Python 3.11+ (Pillow) para build/parser, Node.js 22.13+ com npm e Playwright para testes. Execute da raiz.

- Instalar: `python -m pip install -r requirements.txt` e `npm ci` (navegador local: `npx playwright install chromium`).
- Desenvolver: `npm run build` e `npm run dev` (http://127.0.0.1:4173/).
- Lint: `npm run lint` (ESLint; legado medido avisa, erro novo falha).
- Verificar base: `npm run check` (lint, contrato, hash dos originais, parser, garras internas, domínios). Roda em segundos.
- Testes completos: `npm test` (domínios, oráculo do simulador + 9 suítes de navegador, ~12 min). Na nuvem, use `COLUMBIA_CHROMIUM_PATH=/opt/pw-browsers/chromium npm test`.
- Build: `npm run build` (gera `index.html`, que inclui o Simulador CNC na vista `#simulador`; a CI confere que está atualizado).
- Tipos: indisponível (JavaScript sem TypeScript). O que cada check prova: [docs/quality.md](docs/quality.md).

## Mapa

- `data/process.json`: cadastro, fonte única do processo. `data/cnc/originals/`: TAPs imutáveis (hash conferido). `data/derived/`: extraído dos TAPs.
- `app/`: interface e domínios (regras puras em `*_domain.js`). `design/tokens.json`: fonte única do visual.
- `scripts/`: build, parser, contrato e checks. `tests/unit`, `tests/browser`: testes. `index.html`: gerado, nunca editar. `simulador.html`: só redireciona para `index.html#simulador` (endereço publicado mantido).
- `app/simulador/`: Simulador CNC (abrir TAP → geometria → play), vista `#simulador` do mesmo site, com navegação Processo | Simulador CNC e botão "Simular" na etapa; [docs/simulador/README.md](docs/simulador/README.md). Código desconhecido é sinalizado e não gera movimento; geometria reconhecida é sempre estimativa. Ids do simulador têm prefixo `sim-` e o CSS fica sob `.cnc-sim` (não tocar na jornada). Material: cada segmento varrido uma vez, igual em qualquer velocidade (teste por impressão digital). Aba **Retomar** (`cavity_resume.js` + `resume_ui.js`): gera um candidato só com as cavidades escolhidas (simulável e com o código à vista sempre que pode ser montado), copia os cortes linha a linha, usa só alturas e blocos do próprio programa, preserva o encerramento original quando termina na última cavidade com estado igual e o reconstrói com o G53 do programa nos outros casos, interpreta o candidato de novo e só libera a exportação sem pendência. Programas reais fora do repositório (público) ficam em `data/cnc/privados/` (ignorada pelo Git); testes usam o sintético `tests/fixtures/simulador/sintetico_retomada.cjs`.
- Estrutura e fronteiras: [docs/arquitetura.md](docs/arquitetura.md). Modelo do processo: [docs/modelo-processo.md](docs/modelo-processo.md). Visual: [docs/design-system.md](docs/design-system.md). Programas recebidos: [docs/rastreabilidade/MATRIZ_PROGRAMAS.md](docs/rastreabilidade/MATRIZ_PROGRAMAS.md). Decisões e perguntas: [docs/informacoes-a-confirmar.md](docs/informacoes-a-confirmar.md). Setup das ferramentas de IA: [docs/setup.md](docs/setup.md).

- Parada programada (aba Parada programada, `tool_change_stop.js` + `tool_stop_ui.js`): troca/giro de insertos depois de cavidades escolhidas, na posição de troca da **própria máquina** (`data/machines.json` → `machines[].toolChangeStop`; só a Portal 2 tem valores, levantados pelo Gustavo em 11/12/2026). Nunca copiar coordenadas entre máquinas nem pôr no perfil base (check de contrato). Sequência: Z de retração com G43 → M9 → M5 → G53 (X) Y → G53 Z → M00 → G53 Z do próprio programa → XY de entrada → S/M → G43 do programa → M8/G05/F do original. O gerado é cópia: todas as linhas do original iguais e em ordem; é reinterpretado e conferido. Sempre programa de TESTE (bloco a bloco, rápido reduzido); G53 com G43, posição com a ferramenta do programa (levantada com T1/G49) e colisão ficam pendentes de validação física. Máquina sem valores conferidos: simula, não exporta.
- Processos (`#processos`, `app/engenharia/`): engenharia cria uma peça nova (desenho, máquina, TAPs de uma vez), o sistema extrai do cabeçalho e do texto ferramentas, tipo de operação, S, F, Z mín e tempo do CAM, recupera o setup compatível da OS 10-713 por tipo/ferramenta/Ø/percurso/máquina (nunca pelo número; `ProcessDomain.referenceLibrary`, somente leitura) e copia para o processo novo com fixação, origem, profundidade, compensação e posições de segurança **a conferir**. Programa faltante aparece como não recebido; divergência nome do percurso × ferramenta vai para a engenharia sem corrigir o TAP; medida do desenho só vale depois de confirmada. Simulação nunca depende de liberação; liberação exige zero pendências. Desenho e TAPs da peça ficam só no navegador (IndexedDB `columbia-processos-v1`) ou em pacote `.json` fora do Git: **nunca versionar nem publicar programas/desenhos de outras peças sem autorização da empresa** (`scripts/check_private.py` no `npm run check`). Testes só com sintéticos (`tests/fixtures/processos/`). Plano de parada de processo local usa chave `proc:<id>:<arquivo>`.
- In-Process (aba In-Process do simulador, `inprocess_calibration.js` + `sim_panels.js`; acesso pelo botão "Abrir In-Process" da etapa): só `calibration_plans` (O005/T8 Ø25 e O007/T6 raios; nunca desbaste nem ciclo de furação). Passes = percursos (PERCURSO) da ferramenta do plano fora de ciclo; a cavidade é provada por todos os trechos dentro de um contorno, sem ambiguidade, cada trecho numa só estratégia e toda estratégia passando por toda cavidade; senão bloqueia. Ação principal (14/12): **programa completo** = piloto com todas as estratégias → G53 Z do próprio programa → M9/M5 → M00 de inspeção → demais cavidades (piloto não é usinada de novo; check `stop` confere S/M3, G43 e refrigeração restaurados). Alternativas: repasse (tentativa N), só piloto e demais (com ou sem a piloto), sempre cópia do original pelo gerador da retomada, reinterpretado e conferido ponto a ponto (coordenadas, G41/G42/G40, D, G43/H, S, F, refrigeração, modal, encerramento). Exportado é PROGRAMA DE TESTE. O0019/T6 está cadastrado e é bloqueado como incompatível (contornos L1 não casam com os percursos L2). O simulador **não registra medidas** (14/12): o registro dimensional fica na aba Inspeção dimensional do Processo; dados antigos em `calibrations[programa|Tn]` aparecem no histórico.
- Faceamento multipasse (aba Faceamento do simulador, `facing_multipass.js` no worker + `facing_ui.js`): só programas de passe único em Z constante (O001). Z inicial, Z final, redução por passe (0,20/0,50/1,00/outro), primeiro passe opcional em Z inicial, M00 a cada N passes (nunca depois do último). O último passe é ajustado para chegar exatamente no Z final. Cada passe é cópia do corpo original (do G53 Z até antes do M30) com só a aproximação e o Z de corte trocados; a parada usa a posição final G53 do próprio programa (não inventa posição); conferido passe a passe. Programa de TESTE. Sem G53 de estacionamento no original, não exporta.
- Contexto Processo ↔ Simulador: `CNCSim.setContext` guarda OS, peça, máquina, operação, etapa e programa em sessionStorage `columbia-sim-contexto-v1`; o botão da etapa é "Simular e ajustar usinagem".
- Tela de processo: navegação lateral `.pc-rail` (etapas da jornada + programas da operação na sequência original), conteúdo com uma ação principal, faixa compacta de métricas (≤72 px), "Como fazer" recolhível (`columbia-processo-tela-v1`), sem atalhos rápidos e **sem UI de vida do insert** (14/12; dados e domínio preservados, aba escondida). Abas inferiores: Ferramentas, Programa/TAP, Inspeção dimensional, Histórico (`app/journey/layout.css`, último CSS).
- Inspeção dimensional (aba do Processo, `app/quality/inspection_ui.js`, `data/process.json` → `process_inspections`): espessura antes do T.T. depois do O001 da 2ª face (esperado vem do alvo cadastrado) e forma das cavidades do O005 (cavidade pré-selecionada pela piloto do In-Process). Rodadas acumulam em `columbia-os10713-qualidade-demo-v1` → `measurements[etapa]`. Raios O007 sem formulário. Nunca bloqueia.
- Recebimento: empenamento medido (zero ≠ não informado) comparado ao sobremetal só como informação (`warpageCheck`); nunca bloqueia nem muda as faces. Cada conclusão/reconferência acumula em `receiving[OS]`.checks.
- Paradas planejadas e M0 (aba Paradas, `plan_domain.js`): o simulador para em todo M0 em qualquer velocidade e só continua por ação do usuário; M1 só com "Parada opcional" ligada. Sem posição de troca cadastrada, o programa de paradas só acrescenta comentário + M0 depois do fim da cavidade, é demonstração e nunca é exportável; posição de manutenção por máquina não é inventada (não usar fim de curso como destino). `#melhorias`: mapa ISO 9001 e proposta de preset, sem percentuais inventados nem promessa de certificação.

## Regras do domínio (não mudar sem decisão do Gustavo)

- Pasta oficial: `software` dentro de Processo Columbia Machine. Não reconstruir o aplicativo nem editar o HTML de saída.
- Preservar um caso real na Mini Portal: duas faces O001; sete etapas O002–O008 mais O009–O0013 no mesmo setup e O0014–O0017 com garras por dentro (14/10); 3ª operação na mesa O0018–O0021 (14/10); O004 único com T12/T4. Ordem O001→O008 obrigatória.
- Programas novos entram por `data/cnc/recebidos` (ver docs/METODO_DE_TRABALHO.md). Nunca mapear programa a operação por suposição ou pela numeração do arquivo.
- IDs persistidos e chave `columbia-os10713-demo-v2` não mudam sem migração. Play/navegação não registram execução.
- Manter campos Descida máxima no programa / Montagem recomendada separados; dados físicos desconhecidos `null`. Montagem recomendada ceil(descida+margem), padrão 10; T1 limite operacional 1 separado de Z nominal 0; corretor Mini Portal (real−nominal)/2, ação explícita.
- Faceamento por sobremetal e ceil/0,7 editável; sem medida, tempo "A definir"; margem de tempo 20%. Preparação ~45 min e tempos do TAP são estimativas, nunca tempo real.
- Espessura antes do T.T. = 95,75 mm (decisão do responsável em 13/10/2026, só para esta peça); não reintroduzir 96,0 nem alerta de divergência. Sobremetal: Face A apenas limpa (0,20 editável) e Face B fecha.
- Jornada: Recebimento → 1ª → 2ª → 3ª → Tratamento térmico → Retorno pós-TT (`data/process.json` → receiving, journey). Retorno pós-TT em levantamento (neutro, sem pendência).
- Princípio da V1: o operador não alimenta ERP nem responde questionário. Nada de perguntas de descoberta, Controle, inspeção formal, confirmação de responsável ou estados "a confirmar" na tela; perguntas vão para docs/informacoes-a-confirmar.md. Não recolocar checklist antigo de preparação. Exceção decidida pelo Gustavo em 11/12/2026: inspeção dimensional depois do O005 e do O007 e calibração da cavidade piloto (só O005/T8 Ø25 e O007/T6 Ø10, nunca O003) aparecem como demonstração ISO 9001 (`app/quality/`, planos em `data/process.json` → inspection_plans/calibration_plans, chave `columbia-os10713-qualidade-demo-v1`); registros demonstrativos não são evidência de auditoria; não conforme nunca libera sozinho. Em 14/12 o registro saiu do simulador e virou a aba Inspeção dimensional do Processo (espessura antes do T.T. e O005).
- Uma única ação principal por estado (Iniciar operação → Concluir operação → Ir para próxima etapa).
- Propostas O005/O007 continuam propostas. Coluna direita do 3D só com "Como fazer"; técnica em abas abaixo do 3D.
- Vida do insert = um único domínio de ciclo por aresta (passes no O001/T1, cavidades no O003/T3), um clique, opcional, nunca bloqueia. Desde 14/12 a UI fica escondida no Processo (pedido do Gustavo); domínio e dados mantidos.
- Visual: fonte do sistema (Segoe UI), rótulos em caixa normal, sem mono na interface.
- Nenhuma rede, autenticação, conexão CNC ou múltiplas máquinas na V1. Perfis antigos ficam isolados. Renderer, TAPs, parser, desenho e registros existentes preservados. Não preencher fotos/medidas de testes na entrega.

## Acordos de trabalho

- Ler instruções e código pertinentes antes de agir. Separar extraído, confirmado, derivado, sugestão e pendente; nunca inventar dados de engenharia nem corrigir em silêncio.
- Rodadas pequenas, sem reconstruir nem acrescentar burocracia. Menor mudança completa; reutilizar o que existe.
- Definir aceite e comando antes de implementar. Correção de bug tem reprodução e teste de regressão quando viável.
- Depois de editar: `npm run build`, `npm run check`, `npm test`; conferir 3D, desenho, mobile, hash dos originais e fontes de L/N.
- Atualizar o documento responsável junto da mudança (cadastro, comandos, fronteiras, visual). Regra que falhar de novo vira teste ou check, não mais texto.
- Publicar só no Pages existente, por push fast-forward em `main`, depois dos testes e com autorização do Gustavo. Publicação, mensagens a terceiros, custos e ações destrutivas dependem de autorização. Instalar ferramenta não autoriza usá-la para publicar.
- Um bloqueio afeta só o que depende dele. Ao retomar, conferir checkout, arquivos e checks reais antes de confiar no resumo anterior.

## Ferramentas de IA

Configuradas por projeto em `.claude/settings.json`; estado e pendências em [docs/setup.md](docs/setup.md).

- **Superpowers:** processo proporcional ao pedido. Rodada pequena e execução já autorizada dispensam aprovações repetidas.
- **Ponytail (full):** menor solução completa, sem abstração para necessidade não pedida. `stop ponytail` desativa.
- **Caveman:** conversa concisa em português do Brasil, com frases completas quando ajudam a clareza. Código, documentação e commits com redação normal. `stop caveman` desativa.
- **Context7:** documentação atual de bibliotecas, um conceito por consulta, sem enviar código privado ou dados do processo. Se indisponível, usar documentação oficial e registrar.
- **Chrome DevTools MCP:** console, rede e desempenho do `index.html` servido em localhost; perfil próprio, nunca o navegador pessoal nem produção.
- **web-design-guidelines** (skill local): revisão de UI e acessibilidade antes de concluir mudança visual.
- **Graphify:** grafo só de código (`graphify-out/`, não versionado); confirmar no código o que o grafo sugerir.
- **RTK:** quando instalado com hook, usar comandos normais; `rtk proxy <cmd>` para saída completa.

## Delegação e revisão

- Delegar só quando isolamento de contexto, especialização ou paralelismo independente compensarem. Modelo mais leve para busca, inventário e mudança mecânica; capacidade maior para engenharia, dados e revisão crítica. Preservar o modelo principal e a autenticação.
- Cada tarefa delegada recebe objetivo, arquivos permitidos, aceite e checks; um escritor por arquivo; revisores só leem. O coordenador confere diff e checks antes de aceitar.
- Após cada ciclo de implementação ou correção, sugerir de **3 a 8 ciclos de code review** (quantidade e focos pelo risco), com prompt pronto. É convenção do projeto, não garantia; não dispara revisões sozinha.
- Sem hooks Git, bloqueio de `main` ou exigência de branch/worktree.
