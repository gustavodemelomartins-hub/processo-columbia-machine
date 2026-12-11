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
