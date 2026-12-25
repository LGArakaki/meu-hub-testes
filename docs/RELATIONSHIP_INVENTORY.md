# Inventário preliminar de relacionamentos entre registros

**Branch:** \`audit/consolidacao-documentacao-2026-12-25\`  
**Status:** levantamento estático; nenhuma regra de rejeição foi ativada por este documento.

## Princípio de segurança

IDs e referências devem ser verificados sem apagar, reescrever ou "consertar" automaticamente registros históricos. Antes de validar, é necessário distinguir referências obrigatórias, opcionais, referências para entidades arquivadas e relações que representam snapshots históricos.

## Relacionamentos observados

| Registro de origem | Campo de referência | Destino esperado | Observação / risco de falso positivo |
|---|---|---|---|
| \`records[]\` (Ponto) | \`companyId\` | \`companies[].id\` | Relação usada para exibir e calcular jornadas por empresa. Conferir registros antigos e fluxos de arquivamento antes de tornar obrigatória. |
| \`payments[]\` | \`companyId\` | \`companies[].id\` | Usada para totalizar pagamentos por empresa. Verificar comportamento quando empresa é removida/arquivada. |
| \`paymentConferences[]\` | \`recordId\` (se presente) | \`records[].id\` | Confirmar o campo no modelo completo e se conferências históricas sobrevivem à remoção da jornada. |
| \`finance.transactions[]\` | \`accountId\` | \`finance.accounts[].id\` | Pode ser nulo/ausente em operações externas ou legadas; não exigir conta para todos os tipos. |
| \`finance.transactions[]\` | \`toAccountId\` | \`finance.accounts[].id\` | Aplicável a transferências internas; condicional ao tipo da transação. |
| \`finance.investmentEvents[]\` | \`investmentId\` | \`finance.investments[].id\` | Evento é associado ao investimento; conferir eventos históricos após arquivamento/exclusão. |
| \`finance.investmentEvents[]\` | \`accountId\` | \`finance.accounts[].id\` | Opcional conforme origem/destino externo, reinvestimento ou resgate. |
| \`finance.transactions[]\` | \`invEventId\` | \`finance.investmentEvents[].id\` | Vínculo usado para classificar transações relacionadas a eventos de investimento; verificar se todo tipo de evento gera transação. |
| \`finance.cardPurchases[]\` | \`cardId\` | \`finance.cards[].id\` | Compra pertence a cartão. Confirmar preservação de compras após arquivamento do cartão. |
| \`finance.cardInvoicePayments[]\` | \`cardId\` | \`finance.cards[].id\` | Pagamento de fatura associado ao cartão e competência. |
| \`finance.cardInvoicePayments[]\` | \`accountId\` | \`finance.accounts[].id\` | Conta de origem; confirmar se pagamento pode ser externo ou legado sem conta. |
| \`finance.goals[].deposits[]\` | referência ainda não confirmada | possivelmente \`finance.accounts[].id\` | Não inferir a partir do formulário; inspecionar modelo e exclusão de contas/metas antes de validar. |
| \`history[]\` | \`companyId\`, \`recordId\` | empresa/jornada | Histórico pode ser snapshot/auditoria; referência quebrada pode ser legítima após exclusão. |
| \`finance.finHistory[]\` | \`entityType\`, \`entityId\`, \`refId\` | entidade indicada pelo tipo | Referência polimórfica e histórica; validar apenas com allowlist de tipos e sem exigir existência atual. |
| \`payslipStatements[]\` | \`companyId\` | \`companies[].id\` ou snapshot arquivado | O código já prevê opção para empresa arquivada com \`companyNameSnapshot\`; não rejeitar vínculo histórico ausente sem preservar snapshot. |

## Regras de implementação recomendadas

1. Validar duplicidade de IDs dentro de cada coleção separadamente, sem assumir que IDs de domínios diferentes compartilham namespace.
2. Distinguir referência obrigatória de opcional por tipo de registro e por versão do schema.
3. Não exigir que referências históricas em \`history\`, \`finHistory\` ou snapshots apontem para entidades ainda existentes.
4. Para transações, condicionar \`accountId\`, \`toAccountId\` e \`invEventId\` ao tipo e à semântica da operação.
5. Para investimentos, diferenciar evento interno, externo, reinvestido e resgate antes de validar conta/destino.
6. Preservar empresas arquivadas em demonstrativos por meio de snapshots, sem recriar empresas silenciosamente.
7. Executar a validação primeiro em modo diagnóstico/teste sobre fixtures representativas; só depois considerar bloqueio de importação/restauração.
8. Nunca corrigir IDs ou referências automaticamente durante a restauração. Em inconsistência, apresentar caminho do campo e cancelar antes de gravar qualquer dado.

## Próximos passos de auditoria

- Inspecionar exclusão/arquivamento de contas, cartões, investimentos e empresas para descobrir se os vínculos são preservados, nulificados ou convertidos em snapshots.
- Confirmar o esquema real de depósitos de metas e conferências de pagamento.
- Criar fixtures com relações válidas, opcionais, arquivadas e quebradas.
- Implementar validador semântico puro e testes unitários sem alterar o formato MHBK2 nem o schema persistido.
