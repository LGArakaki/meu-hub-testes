# Carteira de Investimentos — arquitetura de evolução

**Status:** proposta técnica aprovada para implementação gradual  
**Escopo:** Meu Hub — repositório de testes, branch `work/evolucao-visual-seguranca-2027-01`  
**Restrições:** custo zero; sem credenciais, dados reais, ordens de compra/venda ou movimentação financeira real.

## 1. Objetivo

Evoluir a área atual de investimentos para um módulo de acompanhamento patrimonial capaz de suportar ativos negociados em bolsa e ativos sem cotação direta, com preparação para Brasil (B3), Japão e Estados Unidos.

A aplicação é um instrumento de registro e acompanhamento. Ela não é corretora, não executa ordens e não deve sugerir que cotações gratuitas sejam necessariamente em tempo real.

## 2. Diagnóstico da estrutura atual

O estado financeiro já contém:

- `finance.investments[]`: cadastro do ativo, moeda, tipo, valor atual, capital investido, rendimentos, arquivamento e avaliações manuais.
- `finance.investmentEvents[]`: eventos monetários legados de aporte, resgate e rendimento, com data, valor, conta relacionada, tarifas e dados cambiais.
- `investment.valuations[]`: histórico de avaliações manuais.
- `finance.transactions[]`: lançamentos financeiros vinculáveis aos eventos de investimento.
- `fxRates[]`, snapshots patrimoniais e histórico de auditoria.

A função `computeInvestmentPortfolioSummary` calcula resultados a partir dos valores e eventos existentes. O cadastro atual também usa `rate` para estimar rendimento mensal/anual e `currentValue` como valor atual.

**Limitação estrutural:** os registros atuais não guardam, de forma confiável, quantidade adquirida, preço unitário, mercado/bolsa e ticker normalizado. O valor de um aporte não permite deduzir quantas ações ou cotas foram compradas. Por isso, não converter automaticamente o histórico legado em operações de mercado.

## 3. Separação conceitual obrigatória

### 3.1 Instrumento / ativo

O cadastro identifica o que está sendo acompanhado:

- Identidade interna estável (`id`).
- Nome de exibição.
- Classe do ativo: ação, FII, ETF, BDR, REIT, fundo, renda fixa, cripto, depósito ou outro.
- Modo de avaliação: `market` ou `manual`.
- Mercado e bolsa, quando aplicável.
- Símbolo/ticker e identificador do provedor, quando aplicável.
- Moeda de negociação e, se necessário, moeda de referência.
- Situação ativa/arquivada.

Ticker isolado não é uma identidade suficiente. A chave de mercado deve considerar ao menos mercado/bolsa + símbolo + tipo de instrumento; provedores podem ter identificadores próprios.

### 3.2 Operações de mercado

Criar uma coleção independente `finance.investmentOperations[]` para compras e vendas. Cada operação deve ser imutável na origem e rastreável:

- `id`, `investmentId`, `side` (`buy` ou `sell`).
- `tradeDate` e, opcionalmente, `settlementDate`.
- `quantity`, `unitPrice`, `grossAmount`, `fees`, `taxes`, `netAmount`.
- `currency`, mercado/bolsa e precisão decimal aplicável.
- Conta de origem/destino, quando vinculada.
- Snapshot cambial explícito quando a conta e o ativo usam moedas diferentes.
- Origem do registro (`manual` inicialmente) e notas.

A quantidade líquida deve ser calculada pelas operações válidas. Vendas não podem exceder a posição disponível, salvo quando um tipo de operação futuro suportar explicitamente posição vendida.

Não misturar compra/venda de ativo com simples transferência entre contas. O vínculo com uma transação de conta deve impedir que a mesma saída/entrada seja contabilizada novamente como despesa/receita de consumo.

### 3.3 Cotações de mercado

Cada cotação deve registrar:

- `price`, `currency`, `symbol`, mercado/bolsa.
- `source` / provedor e identificador do instrumento no provedor.
- `observedAt` (momento informado pela fonte) e `fetchedAt` (momento da consulta).
- Tipo de dado (tempo real, atrasado, fechamento, indicativo ou desconhecido).
- Estado de validade/erro e, quando necessário, motivo.

A cotação mais recente não é automaticamente uma cotação atual. A interface deve distinguir: atualizada, atrasada, antiga, indisponível e nunca consultada. Em falha de rede, preservar a última cotação válida, mostrar sua data/hora e não rotulá-la como atual.

A consulta deve ficar atrás de adaptadores por provedor, sem acoplar o cálculo patrimonial a uma API específica. Não escolher nem integrar um provedor antes de verificar limites gratuitos, licença de uso, cobertura dos mercados e política de atualização.

### 3.4 Eventos corporativos e proventos

Planejar uma coleção independente `finance.investmentCorporateActions[]` para desdobramento, grupamento, bonificação, subscrição, incorporação, cisão, mudança de ticker e eventos semelhantes.

Cada evento deve conter ativo, tipo, data efetiva, fator/quantidade/valores necessários, fonte, referência externa, estado de conferência e trilha de aplicação. Eventos detectados automaticamente devem entrar como pendentes de conferência antes de alterar quantidade, custo ou histórico.

Dividendos/JCP e outros proventos devem ser registrados separadamente de valorização de preço, com data, valor bruto, retenções, líquido, moeda, fonte e destino. Não confundir provento recebido com rendimento reinvestido.

## 4. Compatibilidade e migração sem perda

1. Manter `finance.investments[]`, `finance.investmentEvents[]` e os campos legados durante a transição.
2. Ativos antigos sem ticker/quantidade explícita permanecem em modo `manual`; seu valor atual, moeda, avaliações, rendimentos, eventos e histórico continuam válidos.
3. Não estimar quantidade a partir de `amount`, `currentValue`, `investedCapital` ou de aportes antigos.
4. Não converter `rate` em rentabilidade real. A taxa legada pode continuar disponível apenas para ativos manuais cujo usuário tenha informado uma taxa contratual/estimada.
5. Um ativo legado só passa a modo `market` após o usuário informar e confirmar mercado, ticker, moeda e posição/quantidade inicial. Se não houver documentação suficiente para reconciliar o custo histórico, marcar a base de custo como incompleta, sem fabricar preço médio.
6. Para novos ativos negociados, calcular posição, custo e preço médio pelas operações de compra/venda; o valor de mercado deriva da quantidade líquida × cotação válida.
7. Não apagar ou reescrever eventos legados. Uma migração futura deve ser idempotente, versionada e precedida de backup exportável.

## 5. Modelo de dados incremental proposto

Exemplo ilustrativo de ativo negociado:

```js
{
  id: "inv_...",
  name: "Nome do ativo",
  type: "ETF",
  valuationMode: "market",
  market: "BR",
  exchange: "B3",
  symbol: "TICKER",
  quoteCurrency: "BRL",
  currency: "BRL", // manter compatibilidade com cálculos existentes
  archived: false,
  marketData: {
    provider: null,
    providerInstrumentId: null,
    lastQuote: null,
    quoteStatus: "not_fetched"
  }
}
```

Exemplo ilustrativo de operação:

```js
{
  id: "iop_...",
  investmentId: "inv_...",
  side: "buy",
  tradeDate: "YYYY-MM-DD",
  quantity: 10,
  unitPrice: 25.50,
  grossAmount: 255,
  fees: 0,
  taxes: 0,
  netAmount: 255,
  currency: "BRL",
  source: "manual",
  accountId: null,
  note: ""
}
```

Os exemplos são contratos conceituais, não dados reais. A implementação deverá validar números finitos, valores positivos, precisão decimal por moeda/mercado, datas, IDs relacionados e limites de quantidade.

## 6. Cálculos e apresentação

Para ativos `market`:

- Quantidade atual = compras − vendas ± eventos corporativos aplicados.
- Custo da posição e preço médio calculados a partir das operações, com método de custo documentado e consistente.
- Valor de mercado = quantidade atual × última cotação válida.
- Resultado não realizado separado de resultado realizado.
- Proventos recebidos e reinvestidos separados da variação de preço.
- Rentabilidade percentual somente quando a base de custo for suficiente e comparável.

Para ativos `manual`:

- Preservar avaliação manual e histórico existente.
- Não mostrar rendimento mensal/anual calculado por taxa genérica para ações, ETFs, FIIs, BDRs ou REITs.
- Exibir claramente a data da última avaliação manual.

A consolidação entre moedas só deve ocorrer quando houver taxa cambial válida para a data de referência; caso contrário, mostrar saldos por moeda e aviso, sem inventar conversão.

## 7. Integração com Finanças e prevenção de dupla contagem

- Operações de compra/venda representam aquisição/alienação de ativo, não consumo doméstico.
- Transferências entre conta e investimento não podem aparecer simultaneamente como despesa/receita comum e como variação patrimonial.
- Taxas e impostos de operação devem ter tratamento explícito, sem duplicar o lançamento de caixa.
- Resgates, dividendos e retiradas externas devem manter a semântica financeira existente, com referências rastreáveis.
- Os cálculos de patrimônio líquido devem usar o valor de mercado para ativos negociados e valor manual para ativos manuais, sem somar simultaneamente valor legado e valor derivado.

## 8. Plano de implementação

### Fase 0 — contrato e testes de compatibilidade
- Documentar os contratos de dados e as regras acima.
- Criar testes com fixtures sintéticas para ativos legados, múltiplas moedas, compras, vendas, taxas e cotações antigas.
- Confirmar que backup/restauração preserva campos desconhecidos e incluir validação das novas coleções quando forem introduzidas.

### Fase 1 — núcleo de domínio sem rede
- Adicionar funções puras para normalizar instrumentos, validar operações e calcular quantidade/custo/preço médio.
- Manter o modo manual atual sem alteração de comportamento.
- Testar cálculos com dados fictícios; nenhuma API ou interface de mercado ainda.

### Fase 2 — interface de operações
- Cadastro de ativo negociado por mercado + ticker.
- Registro manual de compra/venda com quantidade, preço, tarifas, data e conta opcional.
- Histórico de operações e posição calculada.
- Cotação manual temporária/última cotação identificada como manual, até existir provedor validado.

### Fase 3 — adaptadores de cotação
- Avaliar fontes gratuitas para B3, Japão e EUA separadamente.
- Implementar uma integração por vez, respeitando termos, limites e atrasos.
- Mostrar origem, horário e estado da cotação; falha nunca apaga último valor válido.

### Fase 4 — proventos e eventos corporativos
- Importação/detecção assistida.
- Conferência explícita do usuário antes de aplicar mudanças na posição.
- Auditoria, reversão controlada e testes de idempotência.

## 9. Critérios de aceite e testes

- Um backup antigo continua restaurável sem alteração de valores ou histórico.
- Ativos antigos continuam em modo manual e não recebem ticker/quantidade presumidos.
- Compra aumenta quantidade e custo; venda reduz quantidade e calcula custo/resultado sem permitir saldo negativo indevido.
- Tarifas e câmbio não causam dupla contagem nas contas nem no patrimônio.
- Cotação antiga ou indisponível aparece como desatualizada/indisponível.
- Cotação nova não reescreve operações históricas.
- Eventos corporativos não alteram posição antes da conferência.
- Arquivamento e lixeira preservam operações, cotações e eventos vinculados.
- Valores em moedas distintas não são somados sem conversão válida.
- Nenhum teste usa credenciais ou dados financeiros reais.

## 9.1 Replay cronológico inicial de eventos corporativos

Foi adicionada a função pura `replayMarketInvestmentHistory(investment, operations, corporateActions)`, ainda sem ligação à interface nem persistência de aplicação:

- Considera somente eventos com estado `confirmed` ou `applied`; eventos `pending` e `void` são ignorados e identificados no retorno.
- O fator é multiplicador total de quantidade: split 2:1 usa `2`; reverse split 1:2 usa `0.5`; bonificação de 10% usa `1.1`.
- Para operações anteriores ao evento, ajusta matematicamente quantidade e preço unitário em sentidos inversos, preservando o custo monetário; operações posteriores permanecem nas unidades vigentes após o evento.
- Quando evento e operação ocorrem na mesma data, exige `sequence` numérica em ambos para determinar a ordem; sem isso, bloqueia o replay.
- Evento confirmado/aplicado inválido, identificador ausente ou duplicado bloqueia o resultado. Operações inválidas também deixam a posição inconsistente.
- Não altera as coleções de origem, não grava snapshots, não cria eventos compensatórios e não executa liquidação de frações. É um cálculo derivado, não uma aplicação operacional auditada.

Testes adicionados cobrem split entre compras, preservação do custo, exclusão de eventos pendentes/anulados e bloqueio de evento inválido ou sequência ambígua. O replay ainda precisa de revisão para regras específicas de mercado e de testes adicionais para vendas antes/depois do evento, múltiplos eventos encadeados, bônus e frações antes de qualquer integração à UI.

## 10. Fora do escopo desta etapa

- Execução de ordens ou conexão com corretoras.
- Recomendação automatizada de compra/venda.
- Assinaturas ou provedores pagos.
- Dados de mercado em tempo real garantidos.
- Migração automática de ativos legados para posições de bolsa.
- Alteração da branch `main`, publicação de produção ou manipulação de dados reais.

## 11. Andamento registrado

- **Contrato de arquitetura:** documentado nesta especificação.
- **Núcleo e avaliação de mercado:** implementados `getInvestmentValuationMode`, `validateMarketInvestmentOperation`, `computeMarketInvestmentPosition`, `getLatestInvestmentQuote` e `getInvestmentValuationSnapshot` em `calculations.js`. O resumo da carteira e o patrimônio líquido já usam operações + cotação para ativos `market`; não recorrem ao `currentValue` legado quando falta cotação.
- **Persistência:** schema atualizado para `3.8`; `storage.js` cria e migra as coleções `investmentOperations`, `investmentQuotes` e `investmentCorporateActions`, mantendo `investmentEvents` legado.
- **Validação do estado:** as quatro coleções são exigidas pelo validador do estado atual; estados antigos recebem arrays vazios na migração, sem apagar investimentos ou eventos existentes.
- **Backup:** o validador JSON reconhece as novas coleções, continua aceitando backups anteriores que não as contêm e rejeita IDs duplicados dentro de cada coleção. O teste cobre validação do arquivo, não uma restauração completa ponta a ponta.
- **Lixeira:** exclusão de ativo move operações, cotações e eventos corporativos vinculados junto com os eventos monetários; restauração versão 2 verifica vínculo com o ativo e colisões de IDs. Formato antigo da lixeira continua suportado.
- **Testes:** 25 casos sintéticos passaram no harness isolado desta etapa: 11 do núcleo/avaliação, 4 de migração/estado, 3 de backup, 3 de integração da lixeira e 4 de interface. Os arquivos estão em `tests/investment-*.test.js`. O workflow `.github/workflows/ci.yml` inclui `node --test tests/investment-*.test.js`. O GitHub Actions run **#701** concluiu com sucesso: testes de investimentos, suíte de segurança, regressões, backup/restore e E2E offline passaram.
- **Sintaxe:** `storage.js`, `calculations.js`, `backup.js` e `financas.js` passaram pela análise sintática JavaScript.
- **Cache PWA:** referências dos scripts e cache atualizados para `calculations.js?v=52`, `storage.js?v=52`, `backup.js?v=50`, `financas.js?v=59` e cache `meu-hub-testes-v75`.
- **Ainda não implementado:** formulário de cadastro por ticker e operações de compra/venda, adaptadores reais de cotação, eventos corporativos automáticos e teste ponta a ponta de exportação/restauração. A avaliação de fornecedores está em `docs/investment-market-data-providers.md`. Não há conexão com corretora nem envio de ordens.


## Implementação da interface — cadastro e operações (2026-12-31)

- O formulário de investimento agora permite escolher entre acompanhamento manual e ativo negociado em bolsa.
- Para ativos de mercado, o cadastro registra ticker, bolsa/mercado e moeda de negociação; o valor manual e a taxa anual deixam de ser campos obrigatórios.
- A posição inicial de um ativo de mercado começa em zero. O usuário registra a posição por meio de operações confirmadas, incluindo uma operação inicial de abertura quando estiver migrando uma posição já existente.
- A interface permite registrar compra ou venda com data, quantidade, preço unitário, tarifas e impostos.
- A operação é validada contra a posição atual e novamente dentro da atualização atômica, para impedir venda acima da quantidade disponível.
- Cada operação recebe identificador próprio e registro de histórico financeiro; nenhuma ordem é enviada a uma corretora.
- A interface exibe ticker, bolsa, quantidade, preço médio, preço de cotação disponível e estado da cotação.
- Se qualquer operação do histórico de um ativo de mercado for inválida (por exemplo, venda acima da posição), a posição é marcada como inconsistente: o valor de mercado, preço médio e rentabilidade ficam indisponíveis até a revisão. O sistema não apresenta subtotais parciais como se fossem uma posição completa.
- A seção Minha Evolução é atualizada ao abrir a carteira de investimentos.
- Ainda não há consulta automática de ativos nem atualização real de cotações; campos de mercado são cadastro local até a integração com provedores.

### Validação e pendências desta etapa

- A execução CI nº 718 passou integralmente na etapa anterior.
- A execução CI nº 724 passou por sintaxe, cálculos, persistência, backup e segurança, mas falhou no E2E 11 ao conferir o texto da seção Minha Evolução.
- Foi ajustada a navegação para atualizar explicitamente essa seção ao abrir Investimentos. O commit posterior foi publicado no preview, mas ainda não teve uma execução CI confirmada neste registro.
- A interface de cadastro e operação foi publicada no preview; testes manuais em Android ainda estão pendentes.
- Não ativar integração com provedores até a implementação de adaptadores, proteção de credenciais, limites de consulta e política de atualização por mercado.


## Prévia segura de eventos corporativos (2027-01-01)

- Foram adicionadas funções puras `validateInvestmentCorporateAction` e `previewInvestmentCorporateAction` para validar e simular desdobramento, grupamento e bonificação por fator.
- A prévia informa quantidade anterior e posterior, custo total preservado, preço médio matematicamente ajustado e eventual fração resultante.
- A simulação é somente leitura: não grava evento, não altera posição/operações e exige confirmação explícita para qualquer futura aplicação.
- Posição inconsistente, evento inválido ou evento anulado não pode ser simulado.
- **Limite deliberado:** nesta etapa os eventos ainda não entram no replay da posição nem podem ser aplicados pela interface. Regras de frações, dinheiro por fração, calendário e efeitos fiscais variam por mercado e exigem validação antes da implementação operacional.
