# CNC — entrega para apresentação ao Edemir

11/12/2026 · Processo Columbia Machine

Implementação na branch local `codex/cnc-edemir`, baseada em `e68e297` (`origin/main` consultada nesta sessão). Checkout: `C:\Users\User\.codex\worktrees\cnc-edemir\processo-columbia-machine`. A pasta original, com alterações não concluídas de engenharia, foi preservada. Não houve push, publicação ou merge.

## O que mudou

- Tela branca/azul com 3D em largura total e painel fechado inicialmente. Cabeçalho com programa/OS, ferramenta, tempo e cavidades. Retomar, Planejar paradas e Exportar TAP à vista; Simular e reprodução na barra inferior.
- Detalhes técnicos, código, geometria, avisos extensos e ajustes abrem sob demanda. Avisos críticos e identificação de demonstração permanecem visíveis. Percursos são opcionais em Camadas; numeração discreta segue a ordem real.
- A retomada mantém geometria, numeração e setup originais e executa somente a seleção. O renderer, o motor de material, o interpretador e o parser foram preservados; na cena, mudou apenas a margem de enquadramento para telas estreitas.
- O download existente de TAP validado ficou acessível na barra principal. O arquivo usa os bytes do candidato conferido, preservando o original.
- Demonstrações não viram produção ao passar pela retomada: a restrição acompanha metadados, texto e derivações posteriores. Respostas antigas do processamento não são aceitas após trocar o programa ou alterar a seleção/plano/piloto.
- M0 mostrado não é liberado por play, espaço, passos, timeline ou clique em código. Continuar simulação é a ação de liberação; Voltar ao início reinicia explicitamente.
- Planos M0 podem baixar um relatório `_PLANEJAMENTO_NAO_EXECUTAVEL.json`, sem código CNC, com `executavel:false` e `perfilMaquina:null`.

## Validado no software × demonstrativo

| Recurso | Evidência e alcance |
| --- | --- |
| Interface desktop/mobile | Revisão visual e testes de largura, controles, seleção e enquadramento em retrato/paisagem. Capturas locais anexadas à entrega. |
| Retomada e download | Testes com programa sintético e O003 histórico do repositório; seleção contínua/não consecutiva, encerramento original/reconstruído, equivalência de cortes e estado modal, download real e bloqueios de candidatos com pendências. |
| Geometria e setup | Doze cavidades permanecem no derivado; só as escolhidas executam. Setup por SHA/cadastro e agrupamento físico multipasse preservados. |
| Parada M0/M1 | Pausa no bloco e continuação explícita; testes de M0 a 1×, 100× e 1000×, M1 condicionado à opção existente. É comportamento do simulador. |
| Calibração piloto | Proposta demonstrativa restrita ao cadastro existente: O005/T8 Ø25 e O007/T6, incluindo raio de ponta 0,0 informado no CAM. O003 continua sem calibração; T5 continua com a condição de não aplicabilidade cadastrada. |
| Inspeção por operação | Fluxo existente preservado, inclusive não conformidade sem liberação automática. Registros locais demonstrativos não são evidência de auditoria. |
| Manutenção/produção com paradas inseridas | **Bloqueada.** Não há posição ou sequência de manutenção/retorno validada por máquina. Nenhum movimento, limite ou coordenada foi criado. |

A conferência virtual de uma retomada não certifica colisões, fixação, offsets, folgas ou comportamento físico da máquina. A execução real continua dependendo da validação técnica e supervisão previstas no projeto.

## Verificações

- `npm run build`: passou; HTML gerado pelas fontes, sem edição manual.
- `npm run check`: passou (lint sem erros, seis avisos nas mesmas categorias já existentes; contrato, parser, garras, armazenamento e dez suítes de domínio).
- Integridade: os 21 TAPs originais mantiveram seus hashes.
- Oráculo: posições finais conferidas em 195.591 linhas dos 21 programas; divergência conhecida de `GG53` no O009 permanece documentada.
- As onze suítes de navegador passaram: faceamento, status, fluxo simples, propostas in-process, estudo/progresso, ferramentas em andamento, jornada, simulador, retomada, apresentação e a nova interface/exportação.
- A execução integrada de `npm test` foi interrompida durante a investigação dos problemas descritos abaixo. Depois dos ajustes, as suítes afetadas e restantes foram reexecutadas diretamente, com sucesso. Não se afirma uma última execução integral sem interrupção do comando único.
- A apresentação validou M0 a 1×, 100× e 1000×, M1 opcional, seleção no 3D, setup completo, piloto e demais cavidades sem perda da marca demonstrativa, e inspeção conforme/não conforme.
- A regressão nova validou download de bytes reais, relatório JSON sem G-code, bloqueio após M0, resposta atrasada após troca de programa/seleção e enquadramento em 390×844 e 844×390.
- Revisão independente das guardas: sem achado crítico restante identificado. Revisão visual desktop e celular concluída; linha problemática do candidato agora abre corretamente no código virtual.

As regressões cobrem origem demonstrativa, derivações sucessivas, respostas atrasadas depois de trocar programa/seleção, painel inicialmente aberto e enquadramento móvel. Os testes centrais novos foram vistos falhar antes das correções correspondentes. As verificações existentes de calibração/inspeção também foram mantidas.

A base apresentou falhas de recarregamento com limite de 30 s. Um recarregamento foi medido em 29,9 s; os testes legados agora aceitam o servidor local de forma consistente e usam prazo de navegação de 120 s, mantendo as assertions. As suítes CNC continuam abrindo o site offline por arquivo. A falha de click depois de multitoque CDP foi reproduzida na base e num canvas vazio sem handlers; o teste de tap nativo foi separado dos gestos injetados, preservando ambas as assertions. Nenhum fallback de toque foi acrescentado ao produto.

## Limites e pendências

- O TAP privado O003 de 07/12/2026 não está disponível neste checkout nem na pasta privada consultada; seu caso específico foi pulado. Nenhum arquivo industrial novo foi enviado para serviços ou adicionado ao repositório.
- Perfil de manutenção ainda é contrato futuro: identidade física da máquina/comando, revisão, aprovador/evidência, referenciais, saída, posição de manutenção, parada/intertravamentos e retorno precisam de validação específica. Campos desconhecidos permanecem `null`; não existe atalho de liberação na tela. Contrato em `docs/simulador/perfil-maquina.md`.
- A remoção de material continua estimada; programas anteriores da sequência não são acumulados automaticamente. Limites e colisões continuam sem certificação.
- Dependências não foram atualizadas. O audit da base apontou quatro alertas de desenvolvimento, incluindo um crítico em cross-spawn; atualização fica para uma rodada própria com validação das ferramentas.

## Arquivos e uso

Versão local: http://127.0.0.1:4183/index.html#simulador (servidor restrito a este computador).

O worktree contém o código e o `index.html` gerado. O patch `cnc-edemir-fontes.patch` contém fontes, testes e documentação; exclui o HTML gerado. Ao aplicá-lo em um checkout limpo compatível com a base indicada, executar `npm run build`. Não aplicar sobre a pasta original com alterações não concluídas.

Capturas: `cnc-desktop.png`, `cnc-retomada.png`, `cnc-mobile.png`.

Roteiro curto para apresentar:

1. Em Programas da OS, abrir O003.TAP. Mostrar o setup completo e os controles simples.
2. Retomar → escolher 6, 9 e 12 → Gerar retomada → Simular retomada. As doze cavidades continuam representadas; só três são executadas.
3. Mostrar Exportar TAP habilitado para o candidato conferido, sem confundir essa conferência virtual com aprovação física da máquina.
4. Voltar ao original → Planejar paradas → quatro cavidades por parada → Simular com M0. Mostrar a pausa e Continuar.
5. Mostrar que o TAP demonstrativo fica bloqueado pelo motivo técnico e que o relatório de planejamento pode ser baixado. Calibração e inspeção podem ser apresentadas depois como propostas, sem registrar resultados reais.

## Revisões futuras sugeridas

Quatro ciclos, sem execução automática: (1) geração/exportação e proveniência; (2) geometria/setup e numeração multipasse; (3) desktop/mobile, teclado e M0; (4) regressões, privacidade e documentação.

Prompt pronto: “Revise somente leitura o diff da branch codex/cnc-edemir contra e68e297, com foco em [um dos quatro temas]. Leia AGENTS.md. Informe apenas achados concretos com severidade, arquivo/linha e reprodução. Não altere dados, não presuma coordenadas, não publique nem libere demonstrações para produção. Confirme os checks pertinentes e distinga validação virtual de validação física.”
