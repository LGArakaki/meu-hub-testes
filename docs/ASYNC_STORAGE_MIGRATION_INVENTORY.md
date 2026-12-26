# Inventário de impacto: migração para persistência assíncrona

**Branch auditada:** `audit/consolidacao-documentacao-2026-12-25`  
**Base do inventário:** branch de auditoria consultada em 2026-12-26, com atualizações após as correções de persistência e fallback.  
**Status:** inventário técnico em evolução; a camada principal `localStorage` continua síncrona e a migração assíncrona ainda não foi iniciada.

## Objetivo

Mapear os pontos do aplicativo que dependem do contrato síncrono atual de `saveState()` e `atomicStateUpdate()`. A Web Crypto API é assíncrona; por isso, a futura criptografia em repouso exige uma migração coordenada, não apenas transformar duas funções em `async`.

## Contrato atual observado

Em `storage.js`:

- `loadState()` (linha 238) lê e interpreta o JSON do `localStorage` de forma síncrona e retorna o estado imediatamente.
- `saveState(forceOverwrite = false)` (linha 308) valida a estrutura, verifica conflitos entre abas, serializa o estado, grava e relê o conteúdo para conferir a persistência. Retorna booleano síncrono.
- `atomicStateUpdate(mutatorFn)` (linha 429) captura snapshot, executa o mutador, chama `saveState()` e restaura o snapshot se a gravação falhar. Também retorna booleano síncrono.
- O módulo já contém funções assíncronas para operações IndexedDB, mas isso não torna o estado principal assíncrono.

## Inventário de chamadas diretas

Contagem encontrada nos arquivos consultados:

| Arquivo | Chamadas encontradas | Observação |
|---|---:|---|
| `app.js` | 5 `saveState` | Chamadas diretas sem aguardar resultado |
| `documentos.js` | 1 `saveState` | Atualização de preferência de alerta |
| `financas.js` | 26 `atomicStateUpdate` | Inclui operações financeiras e helper `safeAtomicFinUpdate` |
| `ponto.js` | 22 chamadas combinadas | Mistura gravações diretas e transações atômicas |
| `backup.js` | 4 `saveState` | Fluxos de restauração e rollback que dependem do resultado imediato |
| `dashboard.js` | 0 | Nenhuma chamada direta encontrada |
| `storage.js` | Definições | Implementa o contrato síncrono atual |

As contagens são um retrato do snapshot auditado. Devem ser refeitas após alterações de código e não incluem chamadas indiretas feitas por wrappers cujo nome não seja `saveState` ou `atomicStateUpdate`.

## Pontos críticos por módulo

### Aplicação e preferências — `app.js`

Chamadas observadas nas linhas 129, 158, 172, 193 e 395.

- Alteração de tema e preferências chama `saveState()` e prossegue imediatamente para atualizar a interface.
- Carregamento de dados de demonstração e limpeza de dados financeiros também prosseguem sem aguardar o resultado booleano.
- A inicialização de um banco novo chama `saveState(true)` e fecha o modal/exibe sucesso em seguida.

**Requisito para migração:** a interface só pode confirmar a operação depois da persistência assíncrona terminar. Falha deve manter o modal/estado de recuperação coerente e não anunciar sucesso.

### Documentos — `documentos.js`

Chamada observada na linha 929, ao alterar `docAlertDays`.

**Requisito:** aguardar persistência antes de confirmar a preferência e tratar falha de forma visível.

### Finanças — `financas.js`

Foram encontradas 26 ocorrências de `atomicStateUpdate`, incluindo criação/edição de investimentos, transações, contas, depósitos, metas, câmbio, ativos, dívidas, arquivamento de contas, cartões, compras, pagamentos de fatura, reserva de emergência, conciliação e holerites.

A maioria dos handlers captura o retorno em `const ok` e só atualiza a interface quando a operação é aceita. Há também o helper `safeAtomicFinUpdate` (linha 1662), que encapsula a chamada.

**Requisito:** transformar o helper e seus consumidores em fluxo assíncrono consistente; não permitir que um handler esqueça `await` e interprete uma Promise como booleano verdadeiro. Revisar todos os caminhos de erro e fechamento de modais.

### Ponto — `ponto.js`

Chamadas observadas em:

- Gravações diretas: linhas 1049, 1104, 1271, 1574, 1590, 1658, 1750, 1788, 1808, 2228 e 2518.
- Verificações explícitas do resultado de `saveState`: linhas 1493, 2059, 2114, 2137 e 2675.
- Chamadas atômicas: linhas 1509, 1681, 1866 e 1889.

Há handlers que exibem sucesso ou renderizam a tela logo após uma gravação direta, sem verificar o retorno. Também há chamadas atômicas em callbacks de confirmação cujo retorno não é tratado no trecho de chamada.

O gerenciamento de fotos de relatório combina IndexedDB e o estado principal. Os fluxos em torno das linhas 2059–2143 já fazem rollback explícito e exigem cuidado especial para não criar divergência entre o blob e o indicador `hasReportPhoto`.

**Requisito:** auditar cada operação composta de Ponto e anexos como uma transação coordenada. Não concluir uma operação de foto antes de confirmar ambas as persistências ou de executar rollback verificável.

### Backup e restauração — `backup.js`

Chamadas observadas nas linhas 337, 404, 702 e 714.

A restauração unificada grava o estado principal e depois substitui conjuntos de holerites/documentos no IndexedDB; em caso de falha, tenta restaurar o estado anterior. A restauração JSON também depende do booleano síncrono de `saveState(true)`.

**Requisito:** redesenhar a sequência de restauração como operação transacional assíncrona, com etapas explícitas, snapshots, verificação pós-gravação e rollback. Não ativar criptografia enquanto a recuperação parcial entre estado principal e anexos não estiver coberta por testes.

## Controles de persistência acrescentados após o inventário inicial

A branch agora inclui controles adicionais para stores de documentos e holerites:

- Verificação pós-gravação estrita no IndexedDB, sem aceitar fallback em memória como prova de persistência.
- Comparação integral dos registros por ID, campos, estruturas e bytes dos anexos Blob, incluindo MIME.
- Indicadores de armazenamento degradado persistidos em chaves próprias do localStorage e recarregados na inicialização.
- Uma gravação isolada bem-sucedida não limpa o indicador de degradação global; a recuperação exige substituição integral e verificação da store.
- Falhas de gravação de documentos mantêm os registros enviados por `put` em um fallback em memória durante a sessão. Leituras da store mesclam esse fallback com os registros persistidos, dando precedência ao registro temporário de mesmo ID.
- Uma gravação posterior confirmada remove do fallback apenas os IDs efetivamente gravados; o alerta global permanece até a recuperação integral.
- Backups completos continuam bloqueados quando os indicadores de degradação estão ativos.

**Limite importante:** o fallback em memória não sobrevive ao fechamento/reinício do navegador. O indicador persistente sinaliza que houve degradação e impede tratar o armazenamento como saudável, mas não recupera os bytes temporários perdidos após o encerramento da sessão. A recuperação confiável desses dados depende de manter o app aberto até a persistência ser restabelecida ou restaurar um backup válido. Não se deve limpar o indicador apenas porque o IndexedDB voltou a responder.

Esses controles são mitigação de falhas, não substituem a futura camada assíncrona nem a criptografia em repouso.

## Riscos arquiteturais identificados

1. **Promise interpretada como sucesso:** código legado que espera booleano pode tratar uma Promise como valor verdadeiro se a conversão for parcial.
2. **Sucesso prematuro na interface:** toasts, fechamento de modais e renderização podem ocorrer antes de a criptografia/gravação terminar.
3. **Rollback incompleto:** mutações em memória, estado persistido e anexos IndexedDB podem divergir após falha ou encerramento do navegador.
4. **Concorrência entre abas:** a verificação atual compara o texto bruto do `localStorage`; o novo cofre precisará de coordenação equivalente no armazenamento criptografado.
5. **Atualização do Service Worker:** uma atualização/reload não pode interromper uma gravação ou migração em andamento.
6. **Quota e indisponibilidade:** erros de IndexedDB, quota, fechamento da aba e perda de contexto devem preservar a última versão confirmada.
7. **Compatibilidade de backup:** MHBK2 e JSON legado devem continuar restauráveis; o envelope do cofre não deve substituir silenciosamente o formato de backup existente.

## Progresso da implementação isolada

- `vault.js` e `test_local_vault.js` foram adicionados sem ativação no aplicativo.
- O workflow CI executa os testes do envelope MHBV e valida a sintaxe do módulo.
- O formato aceita a versão de schema `3.8`, autentica os metadados com AAD e limita parâmetros de KDF e tamanho do payload.
- Nenhuma função `saveState` ou `atomicStateUpdate` foi convertida ainda; todos os chamadores síncronos continuam dependendo do contrato atual.
- A camada criptográfica não deve ser conectada a `localStorage` ou IndexedDB antes de existir um repositório assíncrono com transação, concorrência, recuperação e rollback testados.

## Sequência recomendada antes de implementar criptografia

1. Criar uma camada de persistência assíncrona isolada, sem ativá-la por padrão.
2. Converter primeiro o fluxo de leitura/gravação em testes, com adaptadores simulados de sucesso, falha, quota, conflito e interrupção.
3. Migrar um módulo por vez para `await`, começando por preferências simples e seguindo para operações financeiras e Ponto.
4. Corrigir os handlers que hoje ignoram o retorno da gravação.
5. Tratar fotos/documentos/holerites como operações coordenadas com IndexedDB.
6. Refatorar restauração e rollback de backups por último, com fixtures antigas e testes de falha em cada etapa.
7. Só então adicionar Web Crypto, envelope versionado e migração de dados legados para o cofre.

## Limites e salvaguardas

- Esta análise é estática e baseada nos arquivos/linhas registrados; não é uma prova de execução.
- Nenhuma chamada foi convertida para `async`.
- Nenhum dado, schema, backup MHBK2 ou armazenamento real foi alterado.
- A criptografia integral em repouso continua planejada e não está ativa.
- A versão oficial e a branch `main` não fazem parte deste trabalho.
