# Simulador CNC — plano revisado (08/12/2026)

Substitui a tabela de fases da auditoria, conforme a decisão do Gustavo de 08/12/2026 (03:17): primeiro uma versão vertical, tipo simulador, com **abrir TAP → gerar geometria → dar play**, sem formulários nem cadastros obrigatórios. Configurações ficam num painel recolhido. A reconstrução geométrica a partir do TAP é a função central.

## Decisões registradas (C = confirmado pelo Gustavo)

- C: simulador independente do programador, do CAM e de CAD. STEP, STL e PDF são opcionais, nunca requisito.
- C: ~90 % das peças zeradas X/Y no centro e Z no topo; zero sugerido e editável.
- C: peças chegam do laser com as cavidades abertas; mede-se a espessura, limpa-se a 1ª face, vira-se e fecha-se a espessura na 2ª. Exemplo da OS atual: recebida 84 mm, antes do T.T. 76 mm, sobremetal 8 mm. **Não generalizar 95,75 mm** (vale só para o piloto).
- C: FANUC Series 0i-MF Plus, iHMI, eixos X/Y/Z, DNC modo REMOTE, CIMNET, CONT.TOOL. Cursos, dimensões, cone, rápido, corretores e funções específicas pendentes.
- C: montagem usual = comprimento exposto necessário + ~10 mm; é sugestão, não validação.
- C: motor Python é referência de regressão, não verdade do FANUC físico; GG53, M32 e compensações desconhecidas têm resultado esperado escrito.
- C: novo caso real O003 de 07/12/2026 (27.014 blocos, T3 Ø32 R3, S2000 F4800, Z −79,973, 12 cavidades 2 × 6). Diferente do O003 histórico de 127.982 blocos. Identificar por OS, revisão e SHA-256.

## Fases

| Fase | Entrega | Situação |
|---|---|---|
| V1 | Página independente; abrir TAP/NC/CNC (vários, por SHA-256); interpretador FANUC estrito no Worker; reconstrução geométrica (faces, cavidades, contornos, furos, padrões); 3D com mesa ilustrativa, material estimado, percurso e ferramenta; play, pausa, velocidade, bloco a bloco, linha do tempo, código e estado modal sincronizados; avisos; ajustes recolhidos (bruto, zero, ferramentas); exportação JSON da geometria | **Feita nesta rodada** (branch `claude/simulador-cnc-qg2ohb`) |
| V2 | Trabalho (OS): vários TAPs em sequência no mesmo material; tombar a peça entre setups (`Dexel.flip` já testado); espessura recebida e antes do T.T. (ex.: 84 → 76) com remoção por face; ajuste das cavidades existentes no bruto; seleção de cavidade com destaque no código | Próxima |
| V3 | Garras e calços posicionáveis; checagens: rápido em material, ferramenta/porta-ferramenta × material e × fixação, comprimento exposto; níveis de confiança e "não verificável: falta X" | |
| V4 | Comparação de programas e proposta de retomada (estado modal reconstruído, só para revisão) | |
| V5 | Biblioteca de componentes e montagens por trabalho; importação de catálogo CSV/XLSX/JSON; código de estoque, novo/reafiado, sem vínculo automático a T | |
| V6 | Corretor D real (G41/G42 com deslocamento), perfil da máquina quando houver dados, exportação STL da geometria estimada, STL/STEP opcional para comparar | |

Cada fase: testes automatizados, conferência visual, documentação das limitações. Publicação em `main`/Pages só com autorização escrita do Gustavo.
