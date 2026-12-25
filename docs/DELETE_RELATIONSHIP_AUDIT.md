# Auditoria de exclusão e preservação de relacionamentos

**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Base inspecionada:** `fce8ddd4ada2083e58c4b398fe6d2275b742ac21`  
**Status:** análise estática preliminar; nenhuma regra de validação ou bloqueio foi ativada.

## Objetivo

Verificar o que o código atual faz ao excluir, arquivar ou mover entidades financeiras para a lixeira. O objetivo é distinguir referências realmente inválidas de vínculos históricos que foram removidos intencionalmente pelo fluxo do aplicativo.

## Achados confirmados no código

### 1. Contas financeiras

No manipulador de exclusão de conta em `financas.js`, o fluxo registra `delete_account` no histórico e remove a conta de `finance.accounts`. Nesse trecho não há tratamento explícito dos lançamentos que possam conter o mesmo `accountId`.

**Risco:** transações históricas podem continuar apontando para uma conta que deixou de existir. Isso não deve ser corrigido automaticamente nem tratado como corrupção sem entender o comportamento de exibição, edição, relatórios e restauração.

**Próxima verificação:** procurar fluxos alternativos de arquivamento de contas, uso de contas ausentes nos relatórios e eventual possibilidade de reativação.

### 2. Cartões

Ao mover um cartão para a lixeira, o código:
- captura compras vinculadas por `cardId`;
- captura pagamentos de fatura vinculados por `cardId`;
- armazena cartão e coleções associadas em `finance.trash`;
- remove o cartão, compras e pagamentos das coleções ativas.

O fluxo de restauração do cartão recoloca o cartão, as compras e os pagamentos associados.

**Risco residual a investigar:** pagamentos de fatura também geram lançamentos em `finance.transactions`, com `cardInvoiceId` e `accountId`. O trecho de exclusão do cartão captura `cardInvoicePayments`, mas não demonstra captura ou remoção/restauração dos lançamentos financeiros correspondentes. É necessário verificar se esses lançamentos são independentes e devem permanecer no histórico, ou se precisam de vínculo restaurável.

### 3. Investimentos

Ao mover um investimento para a lixeira, o código captura seus eventos por `investmentId`, armazena investimento e eventos em `finance.trash`, e remove ambos das coleções ativas.

**Risco residual a investigar:** transações podem referenciar eventos por `invEventId`. O trecho de exclusão captura eventos, mas não captura explicitamente transações vinculadas a esses eventos. Antes de validar `invEventId`, precisamos determinar se essas transações são registros contábeis independentes que devem permanecer mesmo quando o investimento/evento sai das coleções ativas.

### 4. Metas financeiras

O código de exibição lê `goals[].deposits[]` como registros de depósito com, ao menos, data e valores exibidos. A inspeção realizada não confirmou que esses depósitos tenham referência a contas.

**Decisão:** não presumir relacionamento com `finance.accounts[].id`. Manter esse campo fora de qualquer validação até localizar o fluxo completo de criação, edição e exclusão de depósitos.

### 5. Histórico e snapshots

O código mantém registros de auditoria em `history` e `finance.finHistory`, incluindo campos de referência e snapshots. Esses registros podem sobreviver à exclusão da entidade original.

**Decisão:** referências em histórico não devem ser exigidas como vínculos vivos para entidades atuais. A validação futura deverá distinguir registros operacionais de snapshots/auditoria.

## Matriz preliminar de tratamento

| Relação | Comportamento observado | Tratamento seguro neste momento |
|---|---|---|
| Transação → conta | Conta pode ser removida sem tratamento explícito das transações no trecho inspecionado | Não bloquear nem reparar automaticamente; investigar fluxo e fixtures |
| Cartão → compras | Compras são movidas junto para a lixeira e restauradas com o cartão | Validar integridade do pacote de lixeira |
| Cartão → pagamentos de fatura | Pagamentos são movidos junto; lançamentos de transação associados ainda precisam de análise | Não presumir cascata completa |
| Investimento → eventos | Eventos são movidos junto e restaurados com o investimento | Validar integridade do pacote de lixeira |
| Transação → evento de investimento | Não há captura explícita da transação no trecho de exclusão do investimento | Preservar como histórico até definir semântica |
| Meta → depósitos | Estrutura de depósito existe; referência a conta não confirmada | Não validar referência presumida |
| Histórico → entidade atual | Snapshot/auditoria pode sobreviver à entidade | Não exigir existência atual |

## Próximas etapas

1. Inspecionar o ciclo completo de contas: arquivamento, exclusão, relatórios, edição e restauração.
2. Inspecionar os lançamentos gerados por pagamentos de fatura e eventos de investimento para determinar se são registros financeiros independentes.
3. Inspecionar o CRUD de metas e depósitos para documentar o formato real.
4. Criar fixtures que representem relações ativas, opcionais, arquivadas, removidas com histórico preservado e realmente quebradas.
5. Implementar primeiro um validador semântico puro, sem mutação, com diagnóstico por caminho do campo.
6. Somente após testes com backups legados considerar qualquer bloqueio de importação/restauração.

## Limites desta auditoria

Esta é uma leitura estática dos caminhos identificados, não uma prova de comportamento em execução. Não foram alterados dados, regras de validação, schema persistido ou formato MHBK2. Nenhuma exclusão ou migração foi executada.


## Implementação diagnóstica inicial (sem bloqueio)

Após a análise estática, foi adicionada a primeira implementação isolada:

- `relationship_validation.js`: função pura `validateStateRelationships(state)`, sem mutação do estado e sem integração com salvamento/importação.
- `test_relationship_validation.js`: fixtures de referências históricas/legadas, IDs duplicados, filhos sem pai ativo e verificação de ausência de mutação.
- `.github/workflows/ci.yml`: inclui verificação de sintaxe do novo módulo e execução do novo teste.

### Regras efetivamente verificadas

- IDs duplicados nas coleções enumeradas geram diagnóstico `DUPLICATE_ID` com severidade `warning`.
- Compras de cartão, pagamentos de fatura e eventos de investimento sem pai na coleção ativa geram `POSSIBLE_ORPHAN_REFERENCE`, também como `warning`.
- Campos de referência ambíguos (contas em transações, eventos em transações, vínculos de Ponto/empresa, conferências, holerites e históricos) não são validados nesta etapa.
- Payloads dentro da lixeira não são tratados como entidades ativas.

**Importante:** esta implementação é somente diagnóstica. Não bloqueia importação, restauração ou gravação, não repara referências e não altera schema, dados persistidos ou formato MHBK2.

**Validação automatizada:** o workflow foi atualizado para executar o teste, mas ainda não havia execução/status disponível no momento do registro. O código deve ser considerado aguardando CI, não aprovado.


## Correção após inspeção ampliada do ciclo de contas e transações

A primeira leitura da exclusão de contas estava incompleta. O manipulador completo confirma:

- Se existe transação com `accountId` ou `toAccountId`, a conta é arquivada e permanece disponível para reativação.
- A exclusão física ocorre somente quando não há transações correspondentes nesses dois campos.
- Eventos de investimento criam lançamentos em `finance.transactions` com `invEventId`; o fluxo de exclusão do investimento move o evento para a lixeira, mas não remove essas transações.
- Pagamentos de fatura criam uma transação independente com `cardInvoiceId`; ao mover o cartão para a lixeira, os pagamentos de fatura são capturados no pacote de restauração, mas a transação permanece na coleção de transações.

Esses achados reforçam que transações podem ser registros financeiros independentes e sobreviver ao arquivamento/lixeira de uma entidade de origem. Por isso, o diagnóstico inicial deliberadamente não valida `transaction.accountId`, `toAccountId`, `invEventId` ou `cardInvoiceId` como referências obrigatórias para entidades ativas.

**Correção documental:** o parágrafo anterior sobre contas foi substituído por esta descrição completa. Nenhum comportamento do aplicativo foi alterado.
