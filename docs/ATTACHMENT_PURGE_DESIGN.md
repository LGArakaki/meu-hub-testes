# Protocolo proposto para descarte definitivo de anexos

**Branch de trabalho:** `audit/consolidacao-documentacao-2026-12-25`  
**Status:** proposta técnica; não implementada.  
**Escopo:** documentos binários de holerites e fotos diárias na store IndexedDB `payslips`.

## 1. Problema que o protocolo resolve

O estado principal e os arquivos binários vivem em bancos IndexedDB diferentes. Uma transação não pode confirmar ou reverter os dois bancos como uma única unidade atômica.

Os fluxos atuais apresentam dois riscos:

- A exclusão de uma foto de registro de ponto é iniciada dentro do mutator síncrono da lixeira, antes de a persistência do estado principal ser confirmada.
- A exclusão definitiva de uma empresa remove o pacote estruturado da lixeira sem eliminar todos os arquivos binários associados por `companyId` e `recordId`.

O objetivo é impedir perda de anexos restauráveis, tornar falhas visíveis e permitir retomada depois de fechamento do navegador ou interrupção do dispositivo.

## 2. Invariantes obrigatórios

1. Nenhum arquivo binário pode ser excluído antes de a intenção de descarte estar persistida no estado principal.
2. Um item marcado como `purging` não pode ser restaurado enquanto o descarte estiver incompleto ou sem verificação.
3. A conclusão do descarte só pode ser registrada depois de uma leitura estrita confirmar a ausência de todos os IDs-alvo.
4. Falhas de IndexedDB não podem ser interpretadas como sucesso nem provocar remoção da entrada de lixeira.
5. A operação deve ser idempotente: repetir a mesma tentativa não pode apagar dados não relacionados nem gerar corrupção.
6. O mutator de `atomicStateUpdate` deve permanecer síncrono e não pode executar operações assíncronas de IndexedDB como efeitos colaterais.
7. A lixeira deve continuar preservando os anexos durante uma exclusão recuperável normal.

## 3. Identificação dos anexos

Para uma empresa, a seleção de anexos deve incluir:

- Todos os registros da store `payslips` cujo `companyId` corresponda à empresa.
- Fotos diárias associadas aos IDs de `entry.extra.records`, usando o padrão `dr_<recordId>`.
- IDs `payslipId` encontrados nas conferências da empresa, como proteção para registros legados cujo metadado `companyId` esteja ausente ou inconsistente.

Para um registro de ponto individual, o alvo é somente `dr_<recordId>`.

A rotina deve validar e deduplicar os IDs antes de abrir a transação. Não deve excluir arquivos de outra empresa nem registros de tipo desconhecido sem uma relação confirmada.

## 4. Máquina de estados proposta

```text
ACTIVE_TRASH
    |
    | confirmação explícita do usuário
    v
PURGE_PENDING (intenção persistida; restauração bloqueada)
    |
    | leitura dos IDs-alvo + transação IndexedDB de exclusão
    v
VERIFYING
    |                 |
    | todos ausentes  | erro, interrupção ou resultado incerto
    v                 v
FINALIZED         PURGE_PENDING
    |
    | remoção do pacote da lixeira + evento de histórico
    v
DONE
```

Os metadados de progresso devem ser pequenos e não conter cópias dos arquivos. A entrada de lixeira deve conservar o pacote estruturado até a confirmação final.

## 5. Sequência transacional

1. Ler a entrada de lixeira e construir um plano determinístico de IDs-alvo.
2. Persistir `purgeStatus: 'pending'`, um identificador estável de operação e a data/hora da solicitação em uma atualização atômica do estado principal.
3. Após a confirmação dessa gravação, abrir uma única transação `readwrite` na store `payslips` e excluir os IDs-alvo.
4. Aguardar `tx.oncomplete`; erros e abortos mantêm a operação pendente.
5. Fazer uma nova leitura estrita da store e confirmar que nenhum ID-alvo permanece.
6. Se algum alvo ainda existir, repetir a exclusão de forma idempotente ou manter a operação pendente com diagnóstico explícito.
7. Somente após a verificação, remover o pacote da lixeira e registrar o evento de descarte definitivo na mesma atualização atômica.
8. Exibir sucesso apenas depois da confirmação da etapa 7.

Se o navegador encerrar após a etapa 3 e antes da etapa 7, a próxima inicialização deve detectar `purgeStatus: 'pending'`, verificar os IDs e retomar a operação. A restauração permanece bloqueada até a resolução.

## 6. Falhas e recuperação

| Falha | Comportamento obrigatório |
|---|---|
| Estado principal não persiste a intenção | Não tocar no IndexedDB; item permanece restaurável |
| IndexedDB indisponível antes da exclusão | Manter pacote e estado pendente/restaurável conforme a etapa alcançada |
| Transação IndexedDB abortada | Não remover pacote; permitir nova tentativa |
| Navegador fecha após exclusão binária | Retomar por leitura estrita e finalizar se todos os alvos estiverem ausentes |
| Leitura de verificação falha | Não declarar sucesso; manter estado pendente e restauração bloqueada |
| Exclusão parcial legada ou fora do protocolo | Gerar diagnóstico; não inventar recuperação nem apagar registros adicionais |
| Falha ao remover o pacote após anexos ausentes | Manter a entrada em estado finalizável; nova tentativa não deve exigir os arquivos novamente |

A implementação deve definir explicitamente a política para quota, armazenamento temporário, migração de IndexedDB e múltiplas abas abertas.

## 7. Auditoria

Quando a operação for finalizada, registrar pelo menos:

- tipo da entidade e ID;
- identificador da operação de descarte;
- data/hora da solicitação e da conclusão;
- quantidade de anexos-alvo e quantidade efetivamente removida;
- resultado final.

Não registrar conteúdo binário, data URLs, nomes de arquivos sensíveis ou snapshots completos desnecessários. Os históricos atuais têm limites de retenção (100 eventos gerais e 300 financeiros); isso deve continuar documentado como limitação, não como trilha imutável.

## 8. Plano de testes comportamentais

Implementar testes com dados sintéticos e IndexedDB falso/injetável para cobrir:

1. Exclusão de empresa com zero, um e vários anexos.
2. Empresa com fotos diárias e holerites convencionais na mesma store.
3. Anexo com `companyId` ausente, mas referenciado por `payslipId`.
4. Exclusão de registro individual com foto.
5. Falha ao persistir `PURGE_PENDING`: nenhum anexo pode ser excluído.
6. Abort da transação IndexedDB: pacote permanece e não há sucesso visual.
7. Encerramento simulado entre exclusão binária e finalização do estado.
8. Retomada após reinicialização e repetição idempotente.
9. Tentativa de restauração enquanto o estado é `purging`.
10. Colisão ou referência cruzada para outra empresa: arquivo não relacionado permanece intacto.
11. Falha na verificação por leitura: operação não é finalizada.
12. Backup unificado durante estados pendentes, garantindo que o backup não anuncie uma restauração impossível.

Todos os testes devem usar bancos e IDs isolados, nunca o banco real do usuário. Testes de quota e encerramento real do Android permanecem necessários antes de considerar o fluxo aprovado.

## 9. Critério de conclusão

O protocolo só poderá ser considerado implementado quando:

- os fluxos de empresa e registro individual usarem o mesmo mecanismo de descarte retomável;
- a restauração respeitar o estado de descarte;
- testes de falha cobrirem todas as fronteiras entre estado principal e IndexedDB;
- CI e CodeQL passarem;
- testes físicos no Android confirmarem retomada após fechamento e interrupção;
- documentação e versões de cache PWA estiverem alinhadas.

Até lá, a limpeza automática de anexos vinculados a empresas não deve ser ampliada nem declarada concluída.
