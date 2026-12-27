# Matriz de validação de importação e restauração

**Escopo:** estado local do Meu Hub (schema 3.8), importação JSON legado e restauração MHBK1/MHBK2.
**Branch:** `audit/consolidacao-documentacao-2026-12-25`.
**Status:** validação parcial implementada; IDs presentes agora são verificados quanto a vazio, tipo, tamanho e duplicidade por coleção. Validação semântica completa dos domínios permanece pendente.
**Regra de segurança:** validar antes de qualquer gravação. Rejeições devem preservar o estado atual e os dados de origem. Compatibilidade com backups antigos é obrigatória.

## 1. Estrutura atualmente identificada

### Estado raiz

| Campo | Tipo esperado | Validação atual observada |
|---|---|---|
| `companies` | array de objetos | lista e objetos; empresa exige nome ou ID |
| `records` | array de objetos | estrutura superficial |
| `history` | array de objetos | estrutura superficial |
| `dependents` | array de objetos | estrutura superficial |
| `payments` | array de objetos | estrutura superficial |
| `paymentConferences` | array de objetos | estrutura superficial |
| `payslipStatements` | array de objetos | validador de domínio e coerência dos totais |
| `expenses` | array de objetos | estrutura superficial |
| `trash` | array de objetos | estrutura superficial |
| `finance` | objeto | tipo de objeto e arrays conhecidos |
| `docAlertDays` | número/configuração | sem validação semântica completa identificada |
| `userName`, `theme`, `accent` | strings/enums | validar tamanho e allowlist antes de aplicar/renderizar |

### Domínio financeiro

Arrays identificados no estado padrão e/ou na rotina de migração:

- `accounts`
- `transactions`
- `investments`
- `otherAssets`
- `debts`
- `goals`
- `fxRates`
- `netWorthSnapshots`
- `investmentEvents`
- `cards`
- `cardPurchases`
- `cardInvoicePayments`
- `finHistory`
- `trash`
- `emergencyReserve.entries`

Também existem `baseCurrency`, `budgets` e parâmetros de `emergencyReserve`, que exigem validação de tipo, limites e moeda.

### Armazenamentos IndexedDB incluídos no backup unificado

- Documentos: registros com metadados e páginas Blob.
- Holerites/fotos: registros associados a empresas e tipos de conteúdo.

A validação dos registros IndexedDB não pode depender apenas da validação do objeto JSON. É necessário validar metadados, quantidade de páginas, tamanho agregado, MIME permitido e assinatura binária do conteúdo.

## 2. Controles já existentes

- Limite de 25 MiB para importação JSON legada.
- Validação da árvore JSON: profundidade, quantidade de nós, tamanho máximo de listas e rejeição de chaves reservadas/protótipos inesperados.
- Verificação de objetos, tipo/tamanho dos IDs, rejeição de IDs vazios e detecção de IDs duplicados dentro de cada coleção validada; IDs ausentes continuam permitidos para compatibilidade com registros legados.
- Validação de domínio para `payslipStatements`, incluindo linhas, valores e soma de proventos/descontos.
- Validação estrutural antes de salvar o estado, cobrindo todas as coleções raiz e financeiras, mapa de orçamentos e entradas da reserva de emergência.
- Backup MHBK usa AES-GCM; MHBK2 também verifica SHA-256 do conteúdo.
- Restauração MHBK faz snapshot anterior e tenta rollback dos componentes em caso de falha.
Esses controles são parciais: estrutura válida não significa que os dados de cada domínio sejam semanticamente válidos.

## 3. Lacunas confirmadas nesta leitura

1. **Datas reais:** a data de pagamento dos holerites agora usa validação de calendário real, incluindo anos bissextos. Outros campos de data nos demais domínios ainda precisam de inventário e validação específica.
2. **Identificadores:** IDs presentes em coleções validadas agora precisam ser não vazios, string/número válido, dentro do limite e únicos dentro da própria coleção. IDs ausentes continuam aceitos para preservar compatibilidade legada. Referências cruzadas entre coleções ainda não são verificadas sistematicamente.
3. **Domínios:** Ponto, empresas, dependentes, pagamentos, despesas e a maioria das coleções financeiras ainda não possuem validação semântica completa por domínio.
4. **Moedas e números:** falta validar códigos de moeda por allowlist, valores finitos, limites razoáveis e regras específicas de cada tipo de registro.
5. **Referências:** transações/lançamentos ligados a contas, eventos ligados a investimentos, registros ligados a empresas e documentos ligados a entidades precisam de regras compatíveis com registros legados.
6. **Anexos:** a validação MIME atual é insuficiente para provar que os bytes correspondem ao tipo declarado; aplicar allowlist e inspeção de assinatura para formatos suportados.
7. **Limites agregados:** documentar e aplicar limites compatíveis com dispositivos móveis para tamanho total do MHBK, número total de páginas, tamanho por página e soma de anexos.
8. **Restauração:** a conferência integral pós-gravação de documentos e holerites foi implementada e testada; a validação de outros componentes e domínios permanece separada.

## 4. Sequência segura de implementação

### Fase A — validações semânticas sem alterar dados

- [x] Implementar helper de data ISO real para pagamento de holerites.
- [x] Adicionar testes para datas válidas, inválidas, anos bissextos e limites no domínio de holerites.
- [ ] Estender a validação de datas aos demais domínios, após inventário dos formatos legados.
- Inventariar os campos obrigatórios/opcionais de cada domínio a partir dos pontos de criação/edição atuais.
- Definir allowlists e limites sem rejeitar formatos legítimos usados pelos dados antigos.

### Fase B — coleções e referências

- [x] Rejeitar IDs vazios e duplicados quando presentes nas coleções validadas; IDs ausentes permanecem aceitos por compatibilidade.\n- [ ] Validar referências cruzadas por domínio, depois de confirmar exceções históricas.
- Validar referências apenas quando o modelo exige vínculo; não rejeitar snapshots históricos legítimos.
- Validar números finitos, intervalos e moedas conforme cada entidade.
- Criar fixtures de backup legado representativas e testes negativos por domínio.

### Fase C — arquivos e IndexedDB

- Definir allowlist de MIME/extensões suportados por tipo de documento.
- Conferir assinatura binária quando o formato permitir.
- Aplicar limites por arquivo, por página e agregados.
- [x] Verificar conteúdo persistido após restauração para documentos (metadados, MIME, tamanho e bytes das páginas Blob) e holerites (conteúdo integral).

### Fase D — critérios de aceitação

- Backup legado válido continua restaurável sem perda de campos.
- Backup malformado é rejeitado antes de qualquer gravação.
- Falha durante restauração preserva o estado anterior e os bancos IndexedDB.
- IDs, referências, contagens, metadados e bytes de anexos são conferidos.
- Testes Node, E2E Chromium, atualização PWA e uso offline passam.
- Testes manuais em Android e desktop antes de publicação.

## 5. Regras de compatibilidade

- Não tornar obrigatório retroativamente um campo que não existia em schemas antigos sem uma migração explícita e testada.
- Não recalcular nem sobrescrever valores históricos durante a validação.
- Não apagar bancos/chaves legados como parte da validação.
- Não tratar dados ausentes como zero ou string vazia quando isso puder mudar o significado financeiro ou trabalhista.
- Não aplicar regras tributárias ou legais na validação de holerites; os valores são informados manualmente pelo usuário.
- Em caso de ambiguidade estrutural, interromper a restauração com mensagem clara, sem alterar os dados atuais.



## 6. Validação de identificadores em restauração MHBK — 2026-12-26

O validador comum `validateBackupObjectArray` agora:
- rejeita identificadores string vazios ou compostos apenas por espaços;
- rejeita IDs numéricos não finitos;
- rejeita IDs duplicados dentro da mesma coleção, preservando distinção entre IDs string e numéricos;
- mantém IDs ausentes permitidos para não quebrar automaticamente registros antigos sem identificador.

A restauração MHBK passou a executar `validateLegacyJsonBackup` sobre o estado completo do payload antes de capturar snapshots ou iniciar qualquer gravação. Assim, as mesmas validações das coleções raiz e financeiras também são aplicadas ao estado contido no backup criptografado.

**Testes adicionados:** backup MHBK com IDs duplicados em `records` e ID vazio em `finance.transactions` são rejeitados antes de qualquer gravação. O teste confirma preservação integral do estado anterior, documentos, holerites e assinatura.

**CI:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51929997197 — sucesso.  
**CodeQL:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51929997212 — sucesso.

**Limite:** esta etapa não valida unicidade entre coleções diferentes nem a integridade das referências entre empresas, jornadas, contas, transações, investimentos, documentos e anexos. Também não substitui validadores semânticos específicos por domínio.


## 7. Limite exato do payload binário MHBK — 2026-12-26

A restauração agora exige que o cursor de leitura das páginas Blob termine exatamente no fim do conteúdo descriptografado. Arquivos com bytes excedentes ou regiões binárias não referenciadas pelos metadados são rejeitados antes da captura de snapshots e de qualquer gravação.

**Teste de regressão:** foi criado um MHBK2 criptograficamente válido, com digest SHA-256 correto, mas com sete bytes extras após o payload esperado. A restauração rejeitou o arquivo e o teste confirmou que estado principal, documentos, holerites e assinatura permaneceram intactos.

- CI #351: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51931819350 — sucesso.
- CodeQL: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51931819349 — sucesso.
- E2E 1–100: aprovados na mesma execução CI.

**Resultado atualizado — conferência integral pós-gravação aprovada (2026-12-26):** documentos e holerites agora são verificados após a persistência. Metadados dos documentos são comparados canonicamente; páginas Blob são conferidas por quantidade, MIME, tamanho e bytes, em blocos de 1 MiB. Holerites são comparados integralmente por serialização determinística. Testes de injeção alteram metadados e bytes do documento (incluindo bit flip do mesmo tamanho em fixture de 1 MiB + 17 bytes) e o conteúdo do holerite após a gravação; em ambos os casos a restauração detecta a divergência e executa rollback.

- CI #352: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51932405375 — sucesso, incluindo a suíte Chromium E2E 1–100.
- CodeQL: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51932405430 — sucesso.

**Limite:** isso fecha a conferência pós-gravação dos documentos e holerites cobertos pelos verificadores, mas não valida semanticamente todos os demais domínios, referências cruzadas, assinaturas binárias/MIME permitido ou limites agregados do MHBK. Compatibilidade legada e testes em dispositivos físicos continuam como critérios separados.

### Confirmação de execução — revisão de continuidade (2026-12-27)

CI #352 (`51932405375`) e CodeQL (`51932405430`) foram consultados e concluíram com sucesso. O CI executou a suíte Chromium E2E 1–100, incluindo os cenários de adulteração pós-gravação de documentos/holerites e rollback. Esta confirmação não altera a lista de lacunas semânticas ainda abertas nas seções anteriores.

## 8. Auditoria de limites e consumo de memória — 2026-12-27

A leitura dos caminhos de importação, anexação e restauração confirmou os seguintes limites já existentes e lacunas:

| Caminho | Controle observado | Lacuna / consequência |
|---|---|---|
| Importação JSON legada | Arquivo limitado a 25 MiB antes de `FileReader`; árvore limitada a 500.000 objetos visitados, profundidade 50, arrays de 100.000 itens e chaves de 256 caracteres | Os limites estruturais não substituem medição de memória durante parse e validação |
| Restauração MHBK1/MHBK2 | AES-GCM; MHBK2 verifica SHA-256; árvore JSON usa os limites estruturais comuns; páginas são conferidas contra o tamanho restante do buffer e bytes excedentes são rejeitados | O seletor MHBK não aplica limite de tamanho ao arquivo; a rotina materializa o arquivo e o conteúdo descriptografado integralmente em buffers |
| Criação MHBK | Páginas Blob são concatenadas ao payload e o conteúdo é autenticado/cifrado | A operação ainda forma buffers integrais para digest e AES-GCM; a remoção da leitura Blob descartável reduz uma cópia, mas não torna o fluxo streaming |
| Anexos de holerites | MIME declarado é comparado ao tipo binário detectado; PDF e imagens passam por verificações de conteúdo | Não foi identificado limite explícito por arquivo nem soma agregada antes de `readAsDataURL` |
| Documentos digitalizados | Páginas Blob são persistidas no IndexedDB; geração de PDF/ZIP usa buffers e imagens decodificadas | Não foi identificado limite agregado persistido de páginas/bytes nem política global de tamanho por documento |

**Decisão desta auditoria:** não introduzir ainda um teto numérico para MHBK, páginas ou anexos. Um limite sem medição poderia rejeitar backups legítimos já existentes e comprometer a recuperação de dados. A prioridade é coletar evidência em dispositivos Android de referência e medir pico de memória, tempo de processamento e comportamento próximo aos limites reais do navegador.

**Próxima implementação candidata, condicionada a testes:** validação antecipada de tamanho por arquivo antes de conversões Base64/decodificação, com mensagens claras e limites derivados de medições. Para MHBK, projetar leitura/decifragem incremental somente se a compatibilidade criptográfica e os navegadores suportarem uma estratégia testável; WebCrypto AES-GCM atual opera sobre buffers integrais neste fluxo.

**Não alterado:** formato MHBK1/MHBK2, parâmetros criptográficos, dados existentes, armazenamento IndexedDB, importação JSON, limites atuais ou comportamento de restauração. Nenhum limite novo foi imposto nesta revisão.


## 9. Auditoria semântica inicial de Holerites e conferências — 2026-12-27

A inspeção cruzada de `financas.js`, `ponto.js` e `backup.js` confirmou:

- O formulário de Holerites arredonda cada linha de provento/desconto para duas casas decimais antes de persistir. A fixture do teste foi ajustada para refletir valores efetivamente persistidos, em vez de usar frações de centavo que a interface não grava.
- Os totais são calculados a partir das linhas já arredondadas; bruto, descontos e líquido são novamente arredondados para duas casas.
- O validador de backup aceita diferenças de até 0,01 entre somas e totais. Esse limiar é permissivo em até uma unidade de centavo e merece decisão técnica após testes de precisão; não foi alterado nesta etapa para evitar rejeição de backups existentes.
- `companyId` é obrigatório no registro manual, mas o validador de backup não exige que a empresa ainda exista na coleção ativa. Isso é compatível com o fluxo de edição de demonstrativos históricos que preserva `companyNameSnapshot` quando a empresa foi arquivada/removida. Não tornar a referência ativa obrigatória sem uma política explícita de arquivamento.
- A moeda é atualmente validada apenas como string não vazia no backup; a interface usa `normalizeCurrencyCode`. Uma allowlist precisa considerar moedas legadas e a precisão monetária por moeda antes de ser aplicada.
- O formulário atual de conferência de pagamento cria objetos com `companyId`, `period`, métricas, status, observações e `payslipId` opcional. Não cria `recordId`. O `payslipId` identifica um anexo no armazenamento IndexedDB separado, não um registro de jornada nem um demonstrativo manual.

**Não alterado:** regra de arredondamento em produção, tolerância do validador, moedas aceitas, dados históricos, formato de backup ou referências existentes. A revisão apenas alinhou a fixture do teste à precisão persistida e corrigiu o inventário de relacionamentos.

**Pendências:** testar limites de arredondamento e acumulação com muitas linhas; definir precisão decimal por moeda sem inferir legislação; confirmar ciclo de vida dos anexos e comportamento ao arquivar empresa; ampliar fixtures legadas antes de endurecer a validação.


## 10. Auditoria semântica inicial de transações financeiras — 2026-12-27

Inspeção de `financas.js`, `index.html` e `backup.js` (formulário de lançamento, persistência e validação de backup):

- A validação de backup verifica que as coleções financeiras são arrays de objetos, mas não valida semanticamente cada transação (tipo, data, valor, moeda ou referências de conta). Isso é compatível com o objetivo atual de preservar dados legados, porém deixa a integridade semântica para uma camada futura de diagnóstico.
- O formulário aceita valor com `step="any"` e o handler converte para `Number`, depois persiste `Number(perInst.toFixed(2))`. O campo declara `min="0"`, não um mínimo estritamente positivo. Não há uma validação explícita comum de `Number.isFinite` e valor positivo no handler para receitas/despesas/transferências ordinárias.
- Parcelamento: o HTML limita a 48 parcelas, e o navegador aplica a validação de formulário no fluxo normal; o handler, isoladamente, não repete esse limite. O valor é dividido e cada parcela arredondada separadamente para duas casas. Isso pode gerar diferença acumulada em relação ao valor original (ex.: 100 dividido em 3 parcelas resulta em 33,33 × 3 = 99,99). É um achado de precisão contábil a corrigir com regra explícita e testes, não uma alteração automática nesta auditoria.
- Transferências exigem contas diferentes e, quando há moedas distintas, exigem valor positivo de destino. O valor de origem e a tarifa ainda não têm validação explícita de finitude/positividade equivalente no handler. O valor de destino e tarifa são arredondados para duas casas na persistência; metadados de câmbio são calculados com seis casas.
- A data é um campo HTML obrigatório, mas o handler usa a data informada ou a data local como fallback e gera datas de parcelas com `addMonthsToLocalDateStr`. O validador de backup não confirma calendário real para transações, diferentemente do teste de data de holerites.
- A moeda da transação não é validada semanticamente no backup; o formulário usa `normalizeCurrencyCode`. Referências `accountId` e `toAccountId` também não são verificadas contra contas ativas/arquivadas, pois contas arquivadas podem legitimamente permanecer ligadas ao histórico.

**Riscos priorizados para a próxima etapa:** (1) divisão/arredondamento de parcelas com perda de centavos; (2) valores zero, negativos ou não finitos em dados importados; (3) datas inválidas em transações; (4) referências a contas removidas/arquivadas; (5) precisão monetária por moeda, sem presumir que todas usam duas casas.

**Não alterado:** formulário, cálculos, registros financeiros, importação, restauração ou schema. Nenhuma regra nova foi aplicada a dados existentes. A próxima implementação deve começar com testes reproduzíveis e estratégia compatível com transações legadas.


## 11. Estratégia isolada para precisão de parcelamento — 2026-12-27

- Foi adicionada a função pura `splitMoneyIntoInstallments(total, count, currency)` em `calculations.js`, com testes de unidade para BRL/USD (duas casas) e JPY (zero casas). O total é convertido em unidades mínimas inteiras e o resíduo é distribuído deterministicamente entre as primeiras parcelas, preservando exatamente a soma representável.
- A função rejeita valor não finito/não positivo, quantidade não inteira ou fora de 1–48 e total que não possa ser representado com inteiro seguro. O limite superior coincide com o limite observado no formulário atual.
- **Status atualizado:** a função foi integrada aos lançamentos de receitas/despesas e aos fluxos de compras, estornos e tarifas de cartão na seção 13. Transferências permanecem fora dessa integração nesta etapa. Nenhum registro legado é recalculado.
- Exemplo: R$ 100,00 em três parcelas resulta em R$ 33,34 + R$ 33,33 + R$ 33,33, em vez de R$ 33,33 × 3 = R$ 99,99.

- Teste adicional: a quantidade de parcelas não pode exceder o total em unidades mínimas da moeda. Isso evita parcelas de valor zero (por exemplo, R$ 0,01 em duas vezes ou ¥ 1 em duas vezes). A regra foi adicionada apenas à função isolada e não altera dados existentes.


## 12. Auditoria dos formulários de lançamentos e compras parceladas — 2026-12-27

Esta seção registra o estado observado **antes** da integração da seção 13. Os achados sobre perda de centavos, precisão de JPY e validação insuficiente de quantidade foram tratados nos novos envios de receitas/despesas e nos fluxos de cartão. Permanecem as seguintes ressalvas:

- **Transferências:** continuam fora da integração do parcelamento. A transferência força uma parcela. Em câmbio, o valor creditado no destino precisa ser positivo, mas ainda falta validação explícita equivalente para o valor de origem e a tarifa. toAmount continua sendo persistido com duas casas independentemente da moeda de destino; a tarifa é convertida por Number(...) || 0. Esse fluxo exige auditoria própria antes de qualquer alteração.
- **Datas:** ambos os formulários exigem data na interface, mas os handlers usam a data local atual como fallback se o campo vier vazio. A função addMonthsToLocalDateStr também possui fallback local para strings fora do formato esperado. Isso é uma tolerância de interface, não validação semântica do backup.
- **Importação/restauração:** a integração dos formulários não altera o validador semântico de backups. Transações históricas com valores, datas ou moedas incomuns ainda precisam de diagnóstico somente leitura antes de qualquer política de rejeição.
- **Próximo passo:** auditar transferências (origem, destino, tarifa e precisão de ambas as moedas), validar datas reais e inventariar transações legadas sem bloquear importação/restauração. Não recalcular registros históricos.


## 13. Integração controlada do parcelamento monetário — 2026-12-27

- O fluxo de lançamentos agora usa a distribuição em unidades mínimas para receitas e despesas parceladas. Transferências permanecem no caminho anterior, sem alteração nesta etapa.
- O fluxo de compras, estornos e tarifas de cartão usa a função monetária com a precisão da moeda do cartão. O histórico da compra registra a soma efetivamente distribuída, após arredondamento monetário.
- Ambos os handlers agora deixam de converter quantidades fracionárias ou fora de 1–48 em uma quantidade implícita de iterações. O helper rejeita valores não positivos/não finitos e parcelamentos que produziriam parcelas sem valor; o handler mostra erro e não grava registros.
- Testes E2E 101–105 verificam R$ 100,00 em três parcelas nos dois formulários, recusa de quantidade fracionária e recusa de parcelas de valor zero. Os logs do workflow CI 52029127051 confirmam os cinco cenários e a suíte completa aprovados; CodeQL 52029127019 também concluiu com sucesso.
- O arredondamento decimal é explícito (metade para cima para valores positivos) e considera as casas decimais da moeda: BRL/USD/EUR usam duas; JPY usa zero.
- **Validação automatizada aprovada:** commit 6e7857277e9a77c49a2cb526622ea86008524022; CI 52029127051 success; CodeQL 52029127019 success.
- Nenhum registro histórico foi recalculado ou migrado. A regra só atua em novos envios dos formulários.


## 14. Validação e precisão de transferências multi-moeda — 2026-12-27

- A transferência agora exige duas contas ativas e distintas; conta de origem/destino ausente ou arquivada é recusada antes da gravação.
- O valor de origem é validado como positivo/finito e normalizado para a precisão da moeda de origem. Em transferências entre moedas, o valor de destino também é validado e normalizado para a moeda de destino.
- A tarifa cambial deve ser finita e não negativa. Quando positiva, é normalizada para a precisão da moeda de origem; zero continua permitido.
- A taxa efetiva e a taxa utilizada são calculadas sobre os valores normalizados que serão persistidos, evitando divergência entre metadados de câmbio e valores registrados.
- Testes E2E 106–109 cobrem JPY → BRL, BRL → JPY, arredondamento do destino para duas/zero casas, origem zero e tarifa negativa. Os logs do workflow CI 52029578074 confirmam os cenários e a suíte completa aprovados; CodeQL 52029578112 também concluiu com sucesso.
- **Validação automatizada aprovada:** commit fb7ea6751a025ca83aeac35cb1463e574b28f472; CI 52029578074 success; CodeQL 52029578112 success.
- Nenhum registro histórico, formato de backup ou schema foi alterado. A validação atua apenas em novas transferências pelo formulário.


## 15. Diagnóstico financeiro semântico somente leitura — 2026-12-27

- Criado financial_validation.js com validateFinancialTransactions(finance), separado da validação estrutural do backup e do diagnóstico de relacionamentos.
- A rotina emite apenas warnings para valores não positivos/não finitos, datas ISO impossíveis, precisão incompatível com JPY/BRL/USD/EUR, moedas desconhecidas, referências de conta ausentes, transferência com mesma conta, destino incompleto/inválido e tarifa negativa/não finita.
- Contas arquivadas continuam válidas para referências históricas porque permanecem na coleção. Referências externas nulas não são tratadas como órfãs. Vínculos polimórficos invEventId/cardInvoiceId não são inferidos nem reparados.
- A rotina não altera estado, não é chamada pelo importador/restaurador e não bloqueia backups. É uma camada de diagnóstico independente para medir anomalias antes de qualquer decisão de compatibilidade.
- Testes unitários usam fixtures sintéticas válidas e inválidas e verificam a ausência de mutação. A CI 52030098467 concluiu com sucesso, incluindo o step dedicado ao diagnóstico financeiro; o CodeQL 52030098462 também concluiu com sucesso.
- **Validação automatizada aprovada:** commit a095ac69348fa80045076d7b1f14d26901892ac2; CI 52030098467 success; CodeQL 52030098462 success.


## 16. Compatibilidade de transações financeiras durante migração legada — 2026-12-27

- A inspeção de migrateState confirmou dois comportamentos históricos relevantes: (1) quando currency está ausente, a migração preenche a moeda a partir da conta vinculada ou da moeda-base; (2) transações com invEventId podem ter type reclassificado a partir do investmentEvent correspondente ou, quando o evento não existe, por prefixos históricos da descrição (por exemplo, Tarifa).
- A migração não arredonda amount, não reescreve date e não troca id das transações. Esse comportamento foi acrescentado à cobertura do teste S8 com fixtures sintéticas: aporte, rendimento recebido, tarifa legada e transação sem moeda.
- O teste compara ID, data e valor antes/depois da migração e confirma apenas as reclassificações documentadas e o fallback de moeda. Valores fracionários legados permanecem intactos; o diagnóstico financeiro pode alertar sobre precisão incompatível, mas não os repara.
- Nenhuma regra de backup/importação foi alterada. A migração permanece compatível com o comportamento existente; mudanças futuras exigem uma estratégia explícita de migração e rollback.
- O teste de migração S8 passou na CI 52030557142, assim como a suíte completa; o CodeQL 52030557121 também concluiu com sucesso.
- **Validação automatizada aprovada:** commit fa9f70e9e69ff61e3f5e7ccac2af4a6cefdb2b73; CI 52030557142 success; CodeQL 52030557121 success.


## 17. Repositório assíncrono de snapshots cifrados — 2026-12-27

- Criado encrypted_state_repository.js como camada de alto nível sobre o adaptador criptografado experimental. Usa um único registro lógico app_state/root para representar o snapshot principal, sem alterar o aplicativo.
- A API oferece load, save, flush, getRevision e close. Cada save captura um snapshot JSON imutável no momento da chamada e enfileira commits assíncronos em ordem; a revisão só avança após confirmação do adaptador.
- Conflito CAS, corrupção ou lock invalidam o estado local carregado e exigem novo load antes de gravar. Falha de armazenamento não é reportada como sucesso e não avança a revisão.
- A camada é independente, não é usada por storage.js e não substitui ainda os fluxos síncronos. Anexos/documentos continuam fora deste snapshot e exigirão migração coordenada própria.
- Testes usam adaptador falso para validar snapshots, fila serializada, commit confirmado, falha de persistência, conflito externo, recarga após conflito, lock durante operações pendentes e fechamento. A CI 52031458104 concluiu com sucesso, incluindo o teste dedicado ao repositório assíncrono; o CodeQL 52031458171 também concluiu com sucesso.
- **Validação automatizada aprovada:** commit dcd0a9136f8ddfe85cd2e718da06a426b4b82253; CI 52031458104 success; CodeQL 52031458171 success.
