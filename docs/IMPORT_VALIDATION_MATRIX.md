# Matriz de validação de importação e restauração

**Escopo:** estado local do Meu Hub (schema 3.8), importação JSON legado e restauração MHBK1/MHBK2.
**Branch:** `audit/consolidacao-documentacao-2026-12-25`.
**Status:** inventário técnico inicial; não representa validação integral implementada.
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
- Verificação superficial de objetos e tipos básicos de identificadores nas listas.
- Validação de domínio para `payslipStatements`, incluindo linhas, valores e soma de proventos/descontos.
- Validação estrutural antes de salvar o estado, cobrindo todas as coleções raiz e financeiras, mapa de orçamentos e entradas da reserva de emergência.
- Backup MHBK usa AES-GCM; MHBK2 também verifica SHA-256 do conteúdo.
- Restauração MHBK faz snapshot anterior e tenta rollback dos componentes em caso de falha.

Esses controles são parciais: estrutura válida não significa que os dados de cada domínio sejam semanticamente válidos.

## 3. Lacunas confirmadas nesta leitura

1. **Datas reais:** a data de pagamento dos holerites agora usa validação de calendário real, incluindo anos bissextos. Outros campos de data nos demais domínios ainda precisam de inventário e validação específica.
2. **Identificadores:** listas verificam tipo e tamanho básico de ID, mas não verificam sistematicamente ID vazio, duplicidade na mesma coleção ou referências cruzadas.
3. **Domínios:** Ponto, empresas, dependentes, pagamentos, despesas e a maioria das coleções financeiras ainda não possuem validação semântica completa por domínio.
4. **Moedas e números:** falta validar códigos de moeda por allowlist, valores finitos, limites razoáveis e regras específicas de cada tipo de registro.
5. **Referências:** transações/lançamentos ligados a contas, eventos ligados a investimentos, registros ligados a empresas e documentos ligados a entidades precisam de regras compatíveis com registros legados.
6. **Anexos:** a validação MIME atual é insuficiente para provar que os bytes correspondem ao tipo declarado; aplicar allowlist e inspeção de assinatura para formatos suportados.
7. **Limites agregados:** documentar e aplicar limites compatíveis com dispositivos móveis para tamanho total do MHBK, número total de páginas, tamanho por página e soma de anexos.
8. **Restauração:** após gravação, conferir não só contagens/IDs, mas também os bytes e metadados persistidos dos anexos.

## 4. Sequência segura de implementação

### Fase A — validações semânticas sem alterar dados

- [x] Implementar helper de data ISO real para pagamento de holerites.
- [x] Adicionar testes para datas válidas, inválidas, anos bissextos e limites no domínio de holerites.
- [ ] Estender a validação de datas aos demais domínios, após inventário dos formatos legados.
- Inventariar os campos obrigatórios/opcionais de cada domínio a partir dos pontos de criação/edição atuais.
- Definir allowlists e limites sem rejeitar formatos legítimos usados pelos dados antigos.

### Fase B — coleções e referências

- Validar IDs vazios e duplicados por coleção, depois de confirmar exceções históricas.
- Validar referências apenas quando o modelo exige vínculo; não rejeitar snapshots históricos legítimos.
- Validar números finitos, intervalos e moedas conforme cada entidade.
- Criar fixtures de backup legado representativas e testes negativos por domínio.

### Fase C — arquivos e IndexedDB

- Definir allowlist de MIME/extensões suportados por tipo de documento.
- Conferir assinatura binária quando o formato permitir.
- Aplicar limites por arquivo, por página e agregados.
- Verificar conteúdo persistido após restauração, além de contagem e IDs.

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

