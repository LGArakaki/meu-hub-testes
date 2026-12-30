# Auditoria de exclusão e preservação de relacionamentos

**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Status:** análise estática documentada; nenhuma regra de validação ou bloqueio foi ativada.

## Objetivo

Documentar como os fluxos atuais arquivam, excluem ou movem entidades financeiras para a lixeira, distinguindo referências operacionais de registros financeiros independentes e snapshots históricos.

## Achados confirmados

### 1. Contas financeiras

O fluxo de exclusão verifica se existem transações associadas à conta por `accountId` ou `toAccountId`.

- Quando existem transações correspondentes, a conta é arquivada e pode ser reativada.
- A exclusão física ocorre somente quando não há transações nesses dois campos.

**Implicação para validação:** não tratar automaticamente toda referência a uma conta ausente como corrupção. A regra precisa considerar o ciclo de arquivamento e a semântica de cada transação.

### 2. Cartões e pagamentos de fatura

Ao mover um cartão para a lixeira, o aplicativo captura as compras e os pagamentos de fatura vinculados por `cardId`, armazena esses dados no pacote de lixeira e remove os registros das coleções ativas. A restauração do cartão recoloca os registros associados.

O pagamento de fatura também gera um lançamento independente em `finance.transactions`, identificado por `cardInvoiceId`. Esse lançamento permanece na coleção de transações quando o cartão é movido para a lixeira.

**Implicação para validação:** compras e pagamentos de fatura ativos podem ser verificados quanto à presença do cartão ativo, mas transações não devem ser obrigadas a apontar para um cartão ou pagamento atualmente ativo. O vínculo pode representar um lançamento financeiro histórico independente.

### 3. Investimentos e eventos

Ao mover um investimento para a lixeira, o aplicativo captura os eventos associados por `investmentId`, armazena investimento e eventos no pacote de lixeira e remove ambos das coleções ativas.

Eventos de investimento podem gerar lançamentos independentes em `finance.transactions`, identificados por `invEventId`. Esses lançamentos permanecem na coleção de transações quando o investimento/evento é movido para a lixeira.

**Implicação para validação:** eventos ativos podem ser verificados quanto à presença do investimento ativo. Não exigir que toda transação com `invEventId` encontre um evento na coleção ativa.

### 4. Metas e depósitos

A estrutura `goals[].deposits[]` existe e é utilizada para registrar depósitos. A inspeção realizada não confirmou uma referência obrigatória a `finance.accounts[].id`.

**Decisão:** não presumir nem validar um vínculo com contas até que os fluxos completos de criação, edição e exclusão confirmem sua semântica.

### 5. Histórico e snapshots

Os registros em `history` e `finance.finHistory` podem preservar informações sobre entidades que já foram removidas ou arquivadas. Demonstrativos também podem conservar dados de empresas por meio de snapshots, como `companyNameSnapshot`.

**Decisão:** referências históricas e snapshots não devem ser tratados como vínculos operacionais obrigatórios para entidades atualmente ativas.

## Matriz de tratamento seguro

| Relação | Comportamento confirmado | Tratamento nesta etapa |
|---|---|---|
| Transação → conta | Conta com transações é arquivada; exclusão física somente sem transações por `accountId`/`toAccountId` | Não bloquear por ausência sem análise semântica |
| Cartão → compras | Compras acompanham o cartão na lixeira e na restauração | Diagnóstico de vínculo ativo permitido |
| Cartão → pagamentos de fatura | Pagamentos acompanham o cartão na lixeira e na restauração | Diagnóstico de vínculo ativo permitido |
| Pagamento de fatura → transação | Lançamento com `cardInvoiceId` permanece independente na coleção de transações | Não exigir pai ativo |
| Investimento → eventos | Eventos acompanham o investimento na lixeira e na restauração | Diagnóstico de vínculo ativo permitido |
| Evento de investimento → transação | Lançamento com `invEventId` permanece na coleção de transações | Não exigir evento ativo |
| Meta → depósitos | Referência a conta não confirmada | Não validar vínculo presumido |
| Histórico/snapshot → entidade | Pode sobreviver à remoção da entidade | Não exigir entidade ativa |

## Relação com o validador diagnóstico

O módulo `relationship_validation.js` implementa uma primeira camada conservadora e somente de leitura:

- IDs duplicados nas coleções enumeradas geram `DUPLICATE_ID` com severidade `warning`.
- Compras de cartão e pagamentos de fatura sem cartão ativo geram `POSSIBLE_ORPHAN_REFERENCE`, com severidade `warning`.
- Eventos de investimento sem investimento ativo geram o mesmo diagnóstico.
- Referências ambíguas em transações, histórico, Ponto, conferências e holerites não são verificadas nesta etapa.
- Dados dentro de `finance.trash` não são tratados como entidades ativas.

O validador não altera o estado, não repara IDs, não bloqueia gravação/importação/restauração e não altera o schema nem o formato MHBK2.

## Próximas etapas

1. Ampliar fixtures para representar exclusão, arquivamento, lixeira, restauração e transações históricas independentes.
2. Confirmar o modelo de metas/depósitos e os vínculos de conferências e empresas com dados legados.
3. Executar o workflow de CI no commit que contém o validador e seus testes.
4. Somente após testes representativos com backups legados, avaliar se algum diagnóstico deve participar de importação/restauração. Qualquer bloqueio exige regra explícita, mensagem clara e garantia de que nenhum dado será parcialmente gravado.

## Limites

Esta documentação registra inspeção estática dos fluxos identificados; não constitui prova de comportamento em execução. Nenhum dado real foi alterado. Nenhuma migração, exclusão, reparo automático ou mudança no comportamento do aplicativo foi realizada. A criptografia integral do armazenamento local continua planejada e não está ativada.


## Falha de persistência nas ações de lixeira do Ponto

A revisão dos fluxos de exclusão encontrou quatro ações em `ponto.js` (empresa, registro de ponto, dependente e despesa fixa) que chamavam `atomicStateUpdate()` sem verificar o retorno booleano.

`atomicStateUpdate()` restaura o snapshot em memória e retorna `false` quando a persistência falha. Sem verificar esse retorno, a interface podia fechar o modal, atualizar a tela e mostrar uma mensagem de sucesso mesmo que a exclusão para a lixeira não tivesse sido persistida. Os dados permaneciam no estado anterior, mas a confirmação visual era incorreta.

As quatro ações agora verificam o resultado. Em caso de falha, interrompem o fluxo, mantêm o modal/estado coerente e exibem mensagem de erro informando que os dados foram preservados. Não foi alterada a semântica de exclusão, lixeira ou histórico.

O teste de regressão em `test_security_rendering.js` verifica que as quatro ações tratam o retorno de `atomicStateUpdate()`. As referências de `ponto.js` e `financas.js` foram atualizadas para `v51` e `v50`; o cache do Service Worker foi atualizado para `meu-hub-testes-v58`.

**Limite da validação:** o teste estrutural protege a presença dos guardas no código; a execução em navegador e o comportamento real de quota/abort continuam sujeitos à validação de CI e, depois, aos testes físicos no Android.

## Validação de identidade na restauração da lixeira

A revisão posterior encontrou restaurações que recolocavam entidades diretamente nas coleções ativas, sem verificar colisões de identificadores. O risco abrangia lançamentos, investimentos, metas, ativos, dívidas, cartões, empresas, registros de ponto, dependentes e despesas fixas. Nos pacotes de cartão/investimento/empresa, também era necessário verificar os IDs dos registros associados.

A restauração agora valida, antes de retirar o pacote da lixeira:

- Se o ID principal já existe na coleção ativa de destino.
- Se os IDs dos registros associados são únicos entre si e não colidem com registros ativos.
- Se os vínculos dos eventos de investimento, compras/pagamentos de cartão e registros/pagamentos da empresa correspondem à entidade restaurada.
- Se o registro de ponto ainda possui a empresa correspondente.
- Se o tipo de pacote é reconhecido; tipos desconhecidos não são removidos da lixeira.

Se a validação falhar, o mutator retorna `false`, a atualização atômica é interrompida e a interface informa que o item continua na lixeira. A restauração não tenta renumerar IDs nem fundir registros, pois essas ações poderiam alterar referências históricas.

O teste estrutural em `test_security_rendering.js` verifica a presença dos guardas para entidades e relações associadas. A suíte de CI deve confirmar sintaxe e regressões gerais.

**Limite da validação:** os guardas são preventivos e conservadores. Não constituem uma rotina automática de reconciliação de dados legados, não corrigem colisões existentes e não substituem testes manuais de restauração em navegador com cópias descartáveis. Nenhum dado real foi alterado.

### Integridade estrutural dos pacotes restaurados

Uma segunda verificação identificou que tratar um campo de relações ausente ou malformado como uma lista vazia poderia restaurar a entidade principal e descartar, junto com a remoção do item da lixeira, a informação associada que não pôde ser interpretada. Isso é especialmente relevante para pacotes de empresas, investimentos e cartões.

A restauração agora exige que os pacotes contenham explicitamente as coleções relacionadas esperadas, mesmo quando vazias: `records` e `payments` para empresas; `investmentEvents` para investimentos; `cardPurchases` e `cardInvoicePayments` para cartões. Campo ausente ou com tipo incorreto interrompe a restauração e mantém o pacote na lixeira. A validação estrutural correspondente foi acrescentada à suíte de regressão.

Isso não reconstitui relações que já tenham sido perdidas antes de o pacote ser criado; evita, porém, que uma estrutura incompleta seja tratada silenciosamente como uma restauração completa.


## Empresa na lixeira: vínculos financeiros, histórico e anexos

A inspeção dos fluxos de exclusão/restauração da empresa confirmou os seguintes comportamentos:

- A entrada de lixeira da empresa contém o snapshot da empresa e os arrays completos de registros de ponto e pagamentos associados por `companyId`. As três coleções ativas são removidas na mesma atualização atômica.
- A restauração exige que os arrays `extra.records` e `extra.payments` existam, sejam arrays, não contenham IDs duplicados/colidentes e que todos os registros apontem para o ID da empresa restaurada. Se a validação falhar, o pacote permanece na lixeira.
- Pagamentos registrados pelo Ponto podem gerar lançamentos em `finance.transactions`, com `linkedPaymentId`. O pacote de empresa versão 2 captura os pagamentos e os lançamentos financeiros que apontam para esses pagamentos. A exclusão move ambos para a lixeira, removendo-os das coleções ativas; a restauração recoloca o conjunto em uma única atualização atômica.
- `paymentConferences` e `payslipStatements` vinculados por `companyId` também integram o pacote versão 2. São removidos das coleções ativas junto com a empresa e restaurados com ela. A restauração valida IDs duplicados/colidentes e confirma que os registros apontam para a empresa e que cada transação incluída aponta para um pagamento do mesmo pacote.
- Pacotes antigos de empresa (sem `extra.version: 2`) continuam restauráveis usando os arrays históricos `records` e `payments`; as novas coleções relacionadas são tratadas como vazias apenas para esses pacotes legados. Pacotes versão 2 precisam conter explicitamente todos os arrays relacionados, mesmo quando vazios.
- Fotos de relatórios diários ficam em IndexedDB, separadas do estado principal, com IDs derivados de `recordId` (`dr_<recordId>`). A exclusão da empresa move os registros para a lixeira sem apagar essas fotos, o que preserva a possibilidade de restauração.
- A exclusão definitiva de uma entrada de lixeira do tipo `company` atualmente remove o pacote do estado principal, mas não percorre os registros contidos em `extra.records` para remover suas fotos diárias do IndexedDB. Isso pode deixar anexos órfãos ocupando armazenamento. Não foi adicionada limpeza automática nesta etapa: apagar anexos antes/depois da confirmação do estado exige um protocolo de falha parcial e recuperação para não destruir fotos se a exclusão da lixeira não persistir. O comportamento fica registrado como pendência de projeto.

## Retenção e alcance do histórico

- `logHistory` acrescenta eventos à coleção `state.history`, incluindo exclusão/restauração de empresa, com ID da empresa, ação, data/hora, resumo, ID relacionado e snapshot anterior quando fornecido. A coleção é limitada aos **100 eventos mais recentes**; eventos mais antigos são descartados em novas gravações.
- `logFinHistory` grava em `finance.finHistory`, com data/hora, origem, tipo, entidade/ID, valores e snapshot opcional. A coleção é limitada aos **300 eventos mais recentes**.
- A exclusão de empresa observada registra evento no histórico geral, mas não gera por si só um evento financeiro específico. A transação financeira vinculada permanece com seu próprio registro; o histórico financeiro não é uma trilha imutável ou ilimitada.
- O backup JSON serializa o estado principal, incluindo `history`, `trash`, `finance.finHistory` e `finance.trash`, mas não exporta os anexos armazenados em IndexedDB. O backup criptografado unificado inclui os registros de holerites/fotos e documentos lidos dos respectivos bancos IndexedDB, além do estado principal.

**Atualização após a correção do pacote de empresa:** a lixeira e a restauração agora preservam em conjunto registros de ponto, pagamentos, conferências, demonstrativos manuais e transações financeiras vinculadas aos pagamentos. A restauração verifica a integridade do pacote antes de reativá-lo. A compatibilidade com pacotes antigos foi mantida. Permanecem duas limitações importantes: o histórico tem limites de retenção e a exclusão definitiva de uma empresa ainda pode deixar fotos diárias órfãs no IndexedDB. Portanto, o histórico não deve ser tratado como auditoria de longo prazo e a lixeira ainda não é um mecanismo completo de descarte de anexos.


## Pacote ampliado de exclusão/restauração de empresa — versão 2

A exclusão de empresa agora grava em `extra.version: 2` um pacote contendo:

- `records` e `payments` da empresa;
- `paymentConferences` e `payslipStatements` relacionados por `companyId`;
- transações financeiras cujo `linkedPaymentId` corresponde a um dos pagamentos capturados.

A remoção dessas coleções ativas e a criação do pacote ocorrem dentro da mesma atualização atômica do estado principal. A restauração verifica os arrays obrigatórios, colisões de IDs e a consistência dos vínculos antes de reintroduzir todos os registros. Uma falha mantém a entrada na lixeira.

O pacote legado sem versão continua aceito, preservando a compatibilidade com registros antigos que continham somente `records` e `payments`; versões explicitamente desconhecidas ou pacotes sem versão que tragam campos novos são rejeitados para evitar descarte silencioso de relações. Os anexos binários de holerites/fotos permanecem no IndexedDB, não são copiados para `extra`; continuam incluídos no backup unificado e podem voltar a ser acessíveis quando a empresa é restaurada. A limpeza segura desses anexos após exclusão definitiva permanece pendente, pois requer coordenação transacional entre o estado principal e o IndexedDB.

O teste estrutural em `test_security_rendering.js` verifica a captura, remoção, validação e restauração das novas relações. A execução final de CI e CodeQL deve ser consultada no commit mais recente da branch.

## Auditoria complementar dos anexos binários — 31/12/2026

A leitura dos fluxos de armazenamento e descarte confirmou que há dois repositórios IndexedDB distintos, com ciclos de vida diferentes:

- Documentos digitalizados ficam em `meu_hub_testes_docs_db_v1`, store `documents`. A exclusão definitiva pela lixeira remove o registro por ID e aguarda a conclusão da transação `docsTx`. A rotina de expiração da lixeira também remove documentos individualmente e interrompe a limpeza ao primeiro erro.
- Holerites e fotos de relatórios diários ficam em `meu_hub_testes_files_db_v1`, store `payslips`. Fotos diárias usam `kind: 'daily_report'`, `recordId` e ID determinístico `dr_<recordId>`. O backup unificado lê a coleção inteira, portanto inclui também fotos que já não tenham um registro ativo correspondente.

### Achados adicionais

1. **Exclusão definitiva de empresa:** a entrada da empresa contém `extra.records`, mas a rotina de descarte definitivo atualmente remove somente a entrada de `state.trash`. Não percorre os IDs dos registros para apagar as fotos `dr_<recordId>`. A exclusão pode deixar anexos órfãos no IndexedDB.
2. **Exclusão definitiva de registro de ponto:** o fluxo chama `removeDailyReportPhoto(entry.item.id)` de dentro do mutator síncrono de `safeAtomicFinUpdate`, sem aguardar a Promise. A gravação da lixeira pode ser confirmada independentemente do resultado da exclusão binária. Uma falha no IndexedDB não impede a confirmação visual da exclusão do item.
3. **Remoção manual de foto:** `removeDailyReportPhoto` possui verificações de persistência e tenta restaurar o indicador `hasReportPhoto` quando a exclusão falha, mas essas garantias só são observadas pelo chamador que aguarda e trata o retorno. O fluxo de descarte definitivo não o faz.
4. **Backup e recuperação:** o backup unificado inclui todos os registros da store `payslips`, inclusive fotos diárias órfãs. Isso preserva os bytes em backups futuros, mas não corrige a relação nem elimina o consumo de armazenamento. O backup JSON legado não contém os anexos IndexedDB.

### Diretriz para correção futura

Não executar a limpeza dos anexos antes de a exclusão principal estar confirmada. Também não considerar a exclusão concluída apenas porque a Promise foi iniciada. Uma correção deve usar um estado persistente e retomável de descarte (ou uma fila/tombstone equivalente), impedir restauração concorrente enquanto o descarte estiver em andamento e manter a operação pendente/repetível se qualquer remoção binária falhar. A rotina precisa ser idempotente para suportar encerramento do navegador, falha de quota e retomada posterior.

**Status:** achados confirmados por inspeção estática dos fluxos em `ponto.js`, `financas.js` e `storage.js`. Nenhuma exclusão, limpeza de anexos ou alteração de dados foi executada. A implementação do protocolo de descarte fica pendente até que possa ser testada com falhas injetadas e restauração concorrente simulada.

### Holerites anexados às conferências e descarte definitivo

A revisão dos fluxos de anexos encontrou uma segunda categoria de arquivo binário vinculado à empresa:

- Holerites anexados diretamente à empresa e às conferências são gravados na store `payslips` com `companyId`; os anexos de conferência recebem um ID `ps_<timestamp>` e a conferência guarda esse ID em `payslipId`.
- Esses arquivos não são copiados para `entry.extra` no pacote de empresa versão 2. Permanecem no IndexedDB quando a empresa vai para a lixeira, o que permite que voltem a aparecer quando a empresa é restaurada.
- A exclusão definitiva da empresa também não percorre os registros binários por `companyId`. Portanto, holerites anexados podem ficar órfãos junto com as fotos diárias.
- A exclusão manual de um holerite individual aguarda `deletePayslipById` e verifica o resultado retornado; esse fluxo é diferente do descarte em lote da empresa.

### Ordem da exclusão de foto de registro individual

Há um risco adicional no descarte definitivo de um `ponto_record`: a chamada assíncrona `removeDailyReportPhoto(entry.item.id)` é iniciada dentro do mutator síncrono de `safeAtomicFinUpdate`, antes de a atualização principal confirmar sua persistência. Como a Promise não é aguardada, a exclusão binária pode terminar mesmo que a atualização do estado principal falhe e mantenha a entrada na lixeira. Nesse cenário, o registro continuaria restaurável, mas sua foto poderia já ter sido apagada.

Isso é mais grave que um simples anexo órfão: a ordem atual permite que uma operação de descarte secundária se conclua antes da confirmação da operação principal. A chamada não deve permanecer como efeito colateral dentro do mutator atômico.

### Trilha de auditoria do descarte

A restauração de entidades do Ponto registra evento em `state.history`. A exclusão definitiva de entidades financeiras registra `permanent_delete` em `finance.finHistory`. Já a exclusão definitiva pelo escopo Ponto apenas remove a entrada de `state.trash`; não registra evento correspondente em `history` ou `finHistory`. Assim, após o descarte, o histórico não permite distinguir que uma empresa, registro de ponto, dependente ou despesa fixa foi apagado definitivamente. Mesmo quando eventos são registrados, a retenção geral permanece limitada a 100 eventos e a financeira a 300; nenhum dos dois históricos é imutável ou ilimitado.

**Conclusão desta rodada:** o pacote versão 2 preserva as relações estruturadas no estado principal, mas ainda não implementa um ciclo de vida coordenado para os binários da empresa. O descarte definitivo precisa abranger holerites e fotos diárias, aguardar a confirmação do estado principal antes de iniciar operações irreversíveis, registrar falhas e permitir retomada idempotente. A trilha de auditoria também deve registrar o descarte definitivo sem reintroduzir dados pessoais desnecessários.
