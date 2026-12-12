# Perfil de máquina para manutenção, parada e retomada

Contrato futuro, sem sequência de produção implementada nesta entrega. Um perfil é específico da máquina física e da versão do comando. O cadastro da peça, o nome TAP ou um G53 existente não validam uma posição de manutenção.

Campos mínimos a levantar e aprovar tecnicamente:

| Campo | Estado atual |
| --- | --- |
| Identidade física da máquina e comando/versão | Perfil de manutenção não cadastrado |
| Revisão do perfil, aprovador e evidência da validação | null |
| Referencial, unidades e offsets aplicáveis | null |
| Posição de manutenção e folgas com peça/fixação/ferramenta | null |
| Sequência validada de saída da cavidade | null |
| Estado de spindle/refrigeração e intertravamentos na parada | null |
| Sequência validada de retorno e retomada | null |
| Limites de curso e condições de uso | null |

Nenhum valor é inferido. Não usar fim de curso como destino nem uma direção usual de outra máquina como padrão. Perfis de máquinas distintas não compartilham validação.

A futura exportação de um programa com manutenção precisa verificar identidade e revisão do perfil, montagem aplicável, sequência de saída, M0, intertravamentos e retorno aprovados. Ausência de qualquer evidência mantém o TAP bloqueado. Não há checkbox para substituir essa validação nesta versão.

Hoje: retomada sem manutenção usa somente blocos do programa e a conferência virtual existente; planos M0 acrescentados são apenas demonstrativos. O relatório exportável traz `perfilMaquina:null` e não contém código executável.

## Atualização 12/12/2026: parada programada por máquina

Pedido do Gustavo: implementar a parada para troca/giro de insertos com a posição levantada no painel da **Portal 2** (exclusiva dela). Implementado em `data/machines.json` → `machines[].toolChangeStop`:

| Campo | Portal 2 | Portal 1 / Mini Portal |
| --- | --- | --- |
| Retração inicial | Z150.000 no zero peça (G54), com G43 ativo | null |
| X na ida | mantém a posição atual | null |
| Troca Y / Z | G53 Y-1497.876 / G53 Z-406.281 | null |
| Parada | M00 | null |
| Conferido por | Gustavo, painel da máquina, T1 e G49 ativos (11/12/2026) | — |
| Validação física (trajetória, G53 com G43, posição com a ferramenta do programa) | **pendente** (`physicalValidation:null`) | — |

Regras: a configuração é lida só da própria máquina (nunca do perfil base nem de outra máquina do mesmo modelo; o check de contrato falha se houver). Uma máquina sem valores pode ser cadastrada no navegador; sem "Conferido por" o programa simula, mas a exportação fica bloqueada. Alterar qualquer coordenada apaga a conferência. O TAP gerado é sempre de **TESTE**: rodar em bloco a bloco e com rápido reduzido antes da produção. O simulador não prova ausência de colisão.
