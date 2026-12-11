# CNC para apresentação ao Edemir — plano de implementação

**Escopo aprovado:** pedido de 11/12/2026 e direção branco/azul do chat ISO 9001 e inspeção. Executar sobre e68e297, preservando simulador, setups, programas e trabalho local não concluído. Branch isolada codex/cnc-edemir.

**Aceite:** 3D dominante sem painel aberto por padrão; cabeçalho mínimo; Simular, Retomar, Planejar paradas e Exportar TAP acessíveis; técnica recolhida; alertas críticos visíveis. Download real somente para retomada com equivalência conferida. Planos M0 sem manutenção validada permanecem demonstrativos. Relatório JSON sem código CNC é permitido. M0 a 1000x só continua por Continuar. Geometria original, IDs físicos e setup permanecem completos.

**Arquitetura:** aproveitar os fragmentos atuais de HTML/CSS e funções de painéis. Não alterar renderer, material, interpretador, parser ou dados. Estado de demonstração deve acompanhar o texto e a cadeia de derivados. Perfil de máquina é requisito futuro documentado, sem coordenadas inventadas nem liberação configurável na tela.

## Entregas e verificações

- [x] Inspecionar branch, alterações existentes e referências remotas; executar checks antes de editar.
- [x] Reproduzir download de retomada e bloqueio de planejamento; regressão para origem demonstrativa.
- [x] Fechar painéis por padrão e disponibilizar ações principais; técnica acessível em Detalhes e Avançado.
- [x] Expor download conferido, relatório não executável e motivo do bloqueio.
- [x] Impedir play/teclado/passos/timeline de atravessar uma parada M0 mostrada.
- [x] Executar build, check e suíte de navegador; revisar desktop/mobile, seleção, desenho, setup, inspeção e calibração.
- [x] Registrar limites e entregar sem push, publicação ou merge.

Arquivos: app/simulador/{simulador-view.html,simulador.css,simulador_ui.js,resume_ui.js,sim_panels.js,cavity_resume.js}; regressões em tests/browser e tests/unit; docs/simulador/README.md e relatório em docs/validacao.
