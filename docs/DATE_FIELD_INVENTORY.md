# Inventário inicial de campos temporais — Meu Hub

**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Baseline:** leitura estática de `ponto.js`, `financas.js`, `backup.js` e `storage.js`.  
**Status:** inventário preliminar de pontos de criação/uso; não é uma especificação final nem autoriza rejeitar dados antigos.

## Objetivo

Mapear campos temporais antes de aplicar validações semânticas. A aplicação possui registros históricos e formatos de datas diferentes (data civil, mês de referência e timestamp). Uma validação genérica aplicada a todos eles poderia rejeitar dados válidos.

## Campos observados no código

| Caminho / campo | Uso observado | Formato provável a confirmar | Cuidados |
|---|---|---|---|
| `records[].start`, `records[].end` | Jornada/Ponto; usados para calcular duração e agrupar dias | Data-hora local ou ISO com horário | Não validar como data simples sem conferir registros legados e o fluxo de edição. |
| `payments[].date` | Data informada no formulário de pagamento | Data civil `YYYY-MM-DD` via input date | Verificar dia real do calendário e preservar pagamentos antigos. |
| `finance.transactions[].date` | Lançamentos financeiros; também recebe datas de pagamentos e parcelas | Data civil `YYYY-MM-DD` | Campo central; confirmar importações CSV/OFX e backups antigos antes de rejeitar formatos. |
| `finance.fxRates[].date` | Data da cotação cambial informada no formulário | Data civil `YYYY-MM-DD` | A cotação deve manter a data histórica, sem recalcular. |
| `finance.goals[].deposits[].date` | Data do depósito em meta | Data civil `YYYY-MM-DD` | Verificar registros antigos e metas sem depósitos. |
| `finance.cardPurchases[].date` | Data da compra/lançamento no cartão | Data civil `YYYY-MM-DD` | Relaciona-se com `invoiceYM`; não inferir uma data a partir do mês. |
| `finance.cardPurchases[].invoiceYM` | Ciclo/fatura do cartão | Mês `YYYY-MM` | Validar como mês, não como data completa. |
| `finance.cardInvoicePayments[].date` | Data de pagamento da fatura | Data civil `YYYY-MM-DD` | Preservar o vínculo com cartão, conta e ciclo. |
| `finance.investments[].valuations[].date` e `lastValuationDate` | Histórico de avaliação de investimento | Data civil `YYYY-MM-DD` | Não alterar valores históricos durante validação. |
| `finance.investmentEvents[].date` | Eventos de aporte, resgate e rendimento | Data civil, formato ainda a confirmar no formulário | Confirmar todos os tipos de evento e registros antigos. |
| `finance.finHistory[].date` | Histórico financeiro | Data civil ou valor derivado da operação | O histórico pode conter eventos gerados por diferentes módulos. |
| `paymentConferences[].createdAt` | Data/hora de criação da conferência | Timestamp ISO com fuso/UTC | Não aplicar regra de data civil. |
| `history[].at` | Data/hora de eventos do Ponto | Timestamp ISO | Confirmar a origem em todas as versões. |
| `docs[].createdAt`, anexos com `createdAt` | Data/hora de criação do anexo | Timestamp ISO | Dados de IndexedDB exigem validação separada do JSON. |
| `payslipStatements[].paymentDate` | Data de pagamento do demonstrativo manual | Data civil `YYYY-MM-DD` ou vazio | Já possui validação de calendário real no validador de holerites. |
| `payslipStatements[].referenceMonth` | Competência do holerite | Mês `YYYY-MM` | Já possui validação de mês no domínio de holerites. |

## Evidências de fluxo identificadas

- O formulário de pagamento do Ponto lê `pay-date` e grava o valor em `payments[].date`; quando sincronizado, replica o mesmo valor em `finance.transactions[].date`.
- O formulário de transação financeira usa `tx-date` ou `toLocalDateStr()`; parcelas subsequentes são geradas por `addMonthsToLocalDateStr()`.
- Depósitos de metas usam o valor de `goal-dep-date`.
- Cotações cambiais usam `fx-date`.
- Compras e pagamentos de faturas usam datas de formulário e funções de cálculo de ciclo.
- O código de conferência de pagamento cria `paymentConferences[].createdAt` com `new Date().toISOString()`.

## Achado confirmado na conciliação CSV/OFX

A leitura do importador identificou dois riscos de integridade corrigidos nesta branch:

- OFX sem data válida usava a data atual como substituta, podendo atribuir uma data falsa a uma movimentação histórica.
- CSV verificava apenas o formato `YYYY-MM-DD` após conversão, permitindo datas impossíveis como 31/02/2024.

O importador agora usa o validador de calendário real já existente, ignora linhas com data inválida/ausente e contabiliza essas linhas em `invalidDateCount`. A interface informa quantos lançamentos foram ignorados. Nenhuma data ausente é substituída silenciosamente pela data atual.

Foi criado `test_finance_import.js` para cobrir CSV, OFX, ano bissexto, data impossível e data ausente; o teste foi incluído no workflow de CI. A correção deve ser considerada pendente de aprovação automatizada até o workflow do commit mais recente terminar.

## Regras para a próxima etapa

1. Diferenciar data civil (`YYYY-MM-DD`), competência mensal (`YYYY-MM`) e timestamp ISO.
2. Identificar formatos efetivamente presentes em fixtures e backups legados antes de definir allowlists.
3. Não converter automaticamente timestamps em datas civis nem o inverso.
4. Não rejeitar registros históricos apenas porque um campo opcional está ausente.
5. Validar relações entre campos somente quando a regra for comprovada no modelo e nos fluxos de criação.
6. Criar fixtures legadas representativas e testes de aceitação antes de ativar validação na importação/restauração.
7. Em caso de formato desconhecido, preservar a origem e interromper a restauração com mensagem clara, sem sobrescrever os dados atuais.

## Próxima atividade técnica

Comparar este inventário com as funções de importação CSV/OFX, criação/edição de jornadas e amostras de backups versionados. Só depois definir validadores reutilizáveis por tipo temporal e integrá-los ao fluxo de backup/restauração.
