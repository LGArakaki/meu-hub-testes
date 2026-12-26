# Projeto do adaptador de persistência criptografada

**Status:** especificação técnica; nenhuma integração com o aplicativo foi ativada.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Base:** commit `1190246226a9b2a3073c4ee710013ad23b3cf5a9`.

## 1. Objetivo e limites

Substituir gradualmente a persistência legível do estado principal e dos anexos por armazenamento IndexedDB com criptografia autenticada em repouso, sem perder compatibilidade com os dados existentes.

Esta especificação não autoriza:
- apagar ou sobrescrever dados legados;
- ativar o cofre automaticamente;
- migrar dados reais;
- alterar o contrato síncrono atual antes de atualizar e testar todos os chamadores;
- usar serviços externos, sincronização em nuvem ou dependências pagas.

O PIN atual continua sendo apenas bloqueio de interface. A frase-senha do cofre será independente.

## 2. Estado atual confirmado

- O estado principal é lido e gravado sincronamente em `localStorage` por `loadState()`, `saveState()` e `atomicStateUpdate()`.
- Documentos, holerites e fotos são armazenados em bancos IndexedDB separados.
- O código de documentos/holerites possui fallback temporário em memória e indicadores persistentes de degradação; o fallback não sobrevive ao encerramento do navegador.
- O backup e a restauração coordenam estado principal e stores IndexedDB em etapas separadas.
- `vault.js` e `vault_codec.js` oferecem primitives isolados e testados, mas não são carregados pelo HTML nem conectados aos armazenamentos.
- O codec tem limite binário total de 48 MiB por pacote; esse limite deve ser considerado no desenho de lotes e não pode ser contornado por alocações ilimitadas.

## 3. Arquitetura-alvo proposta

Criar um módulo independente, por exemplo `encrypted_storage.js`, com API assíncrona explícita e sem acesso direto à interface:

- `initialize()`: detectar modo legado, cofre ativo, migração interrompida ou estado inconsistente.
- `unlock(passphrase)`: derivar a chave e validar um registro de verificação autenticado; nunca persistir a frase-senha nem a chave derivada.
- `lock()`: descartar referências à chave em memória e limpar caches sensíveis.
- `readState()`: abrir, autenticar, decodificar e validar o estado principal.
- `commitState(nextState, expectedRevision)`: preparar ciphertext fora da transação IndexedDB; dentro de uma transação readwrite, conferir revisão e gravar envelope + nova revisão atomicamente.
- `readDocument(id)` / `commitDocument(record, expectedRevision)`: operações equivalentes para documentos.
- `readPayslip(id)` / `commitPayslip(record, expectedRevision)`: operações equivalentes para holerites e fotos.
- `replaceAll(snapshot, expectedRevision)`: substituição coordenada para restauração, com validação prévia e commit atômico.
- `getHealth()`: retornar estado de saúde sem expor conteúdo sensível.

A API deve retornar resultados discriminados, nunca booleanos ambíguos ou Promises interpretadas como sucesso:
`{ ok: true, revision }`, `{ ok: false, code: 'CONFLICT' | 'LOCKED' | 'QUOTA' | 'CORRUPT' | 'STORAGE' }`.
Falhas inesperadas devem rejeitar a Promise depois de limpar recursos e preservar o último commit confirmado.

## 4. Modelo de armazenamento

Criar um banco dedicado e versionado, por exemplo `meu_hub_vault_db_v1`, com stores:
- `meta`: versão do banco, modo, revisão global, marcador de migração e saúde;
- `state`: um envelope autenticado para o estado principal;
- `docs`: envelopes de documentos, incluindo páginas e anexos;
- `payslips`: envelopes de holerites e fotos;
- opcionalmente `journal`: somente metadados de operação necessários à recuperação, sem conteúdo pessoal em claro.

IDs, tipo do registro, schema e revisão devem ser autenticados como contexto criptográfico. `vault.js` agora oferece as APIs isoladas `sealRecord`/`openRecord` e `sealStructuredRecord`/`openStructuredRecord`, que vinculam `store`, `id` e `revision` ao AAD do AES-256-GCM. Os testes dedicados verificam a rejeição de troca de contexto. Essas primitives ainda não implementam persistência nem controle transacional de concorrência. Não reutilizar IV com a mesma chave.

O banco legado permanece intacto. A nova camada não deve gravar dados pessoais em claro em stores auxiliares, logs, nomes de chaves ou mensagens de erro.

## 5. Regra crítica: Web Crypto fora da transação IndexedDB

Não aguardar `crypto.subtle.encrypt()` ou `decrypt()` dentro de uma transação IndexedDB aberta: a transação pode ficar inativa e ser encerrada automaticamente enquanto a operação assíncrona acontece.

Fluxo de escrita proposto:
1. validar estado e revisão em memória;
2. serializar com `MeuHubVaultCodec` e cifrar fora da transação;
3. abrir uma transação readwrite curta envolvendo os stores necessários;
4. ler a revisão atual dentro da transação;
5. se diferente de `expectedRevision`, abortar e retornar `CONFLICT`;
6. gravar envelopes preparados e incrementar a revisão na mesma transação;
7. aguardar `complete`;
8. reler em transação readonly, decifrar fora dela e verificar revisão, IDs, contagens e conteúdo;
9. só então informar sucesso à interface.

A verificação pós-gravação é uma confirmação adicional; o commit atômico do IndexedDB e a revisão são a autoridade para resolver concorrência. Se a verificação falhar, marcar o cofre como inconsistente, bloquear novas escritas e oferecer recuperação. Não tentar restaurar cegamente uma revisão antiga sobre uma gravação concorrente.

## 6. Concorrência entre abas

- A revisão global deve ser monotônica e atualizada na mesma transação que grava os dados.
- Cada gravação informa a revisão que leu; uma revisão divergente produz conflito explícito, nunca sobrescrita silenciosa.
- Serializar gravações dentro da mesma aba com uma fila/mutex.
- Usar `BroadcastChannel` apenas como aviso para atualizar interface/cache; não como mecanismo de exclusão mútua ou autoridade.
- Revalidar revisão no IndexedDB para toda gravação, mesmo após receber aviso de outra aba.
- Bloquear o cofre em todas as abas quando houver evento de bloqueio explícito; não transmitir frase-senha nem chave.

## 7. Migração sem destruição

A migração deve ser uma máquina de estados persistente, idempotente e retomável:
1. exigir backup exportado e validado pelo fluxo atual;
2. confirmar espaço disponível aproximado e limites do codec antes de começar;
3. abrir fontes legadas em modo somente leitura;
4. ler e validar o estado principal, documentos, holerites e fotos;
5. gerar um novo destino de staging com identificador de migração;
6. cifrar e gravar lotes limitados, registrando somente progresso e hashes/contagens não sensíveis;
7. reler, decifrar e comparar profundamente cada registro, inclusive bytes e MIME dos blobs;
8. validar referências entre estado principal e anexos;
9. executar uma transação final curta que marque o novo conjunto como ativo e registre a revisão inicial;
10. manter todas as fontes legadas intactas até validação manual posterior.

Se o navegador fechar, faltar quota, houver conflito ou falhar qualquer verificação, o destino de staging fica inativo e a aplicação continua usando a fonte anterior. A retomada deve verificar o checkpoint e repetir com segurança; não deve assumir que uma gravação parcial foi concluída.

## 8. Restauração e backup

Restauração precisa preparar e validar o snapshot inteiro antes de alterar a revisão ativa. Estado principal e registros de anexos devem ser aplicados em uma única transação IndexedDB quando couberem no mesmo banco; se a operação exceder limites operacionais, usar staging + troca atômica de geração ativa, nunca uma sequência de stores independentes sem protocolo de recuperação.

O backup MHBK continua independente do cofre e deve exportar dados lógicos descriptografados somente após confirmação explícita do usuário, cifrando o arquivo de backup pelo mecanismo já existente. O cofre não substitui backup. A frase-senha do cofre esquecida não pode ser recuperada pelo aplicativo.

## 9. Ciclo de vida da chave e dados em memória

- A frase-senha é solicitada localmente e nunca enviada a rede.
- Derivar a chave com salt aleatório e parâmetros versionados; calibrar o custo em Android de entrada e desktop antes de fixar parâmetros de produção.
- Manter a chave apenas em memória enquanto desbloqueado; minimizar cópias de plaintext e buffers.
- Bloquear por inatividade configurável, bloqueio manual, fechamento/ocultação prolongada da página e eventos de segurança aplicáveis.
- Ao bloquear, limpar estado em memória, caches, URLs de Blob e previews quando seguro; não prometer apagamento físico garantido da memória JavaScript.
- O PIN não pode desbloquear criptograficamente o cofre.

## 10. Migração do contrato de chamadas

Não transformar `saveState()` em async isoladamente. Criar primeiro uma API nova e adaptar módulos por etapas:
1. inicialização e bloqueio/desbloqueio do app;
2. `saveState` / `atomicStateUpdate` e todos os handlers de `app.js`;
3. helper `safeAtomicFinUpdate` e consumidores de `financas.js`;
4. operações de `ponto.js`, incluindo fotos e operações compostas;
5. preferências de `documentos.js`;
6. backup, importação e restauração em `backup.js`;
7. Service Worker, ciclo de atualização e múltiplas abas.

Cada etapa precisa converter handlers para `await`, controlar estados de carregamento, impedir duplo envio e só exibir confirmação depois do commit. Uma Promise nunca pode ser tratada como booleano de sucesso.

## 11. Testes obrigatórios antes da ativação

- Contrato API: locked, unlock, lock, erro de senha, envelope adulterado, contexto incompatível.
- Atomicidade: falha antes da transação, falha em cada put, abort, quota, fechamento de aba e falha de verificação.
- Concorrência: duas abas salvando a mesma revisão, gravações sequenciais rápidas e conflito após atualização externa.
- Migração: vazio, dados grandes, todos os tipos de Blob/File, dados legados, corrupção, duplicatas, quota e interrupção em cada checkpoint.
- Integridade: comparação profunda de estado, IDs, relações, bytes, MIME e datas.
- Backup/restore: round-trip completo e rollback sem perda.
- Compatibilidade: MHBK1, MHBK2 e JSON legado, preservando o comportamento de recuperação.
- Navegadores: Android real e desktop; modo offline; atualização do Service Worker durante operação.
- Desempenho: tempo de derivação, latência de gravação, memória e impacto em dispositivos móveis.

## 12. Critérios de liberação

O cofre só poderá ser ativado quando:
- todos os chamadores tiverem contrato assíncrono revisado;
- estado principal, documentos, holerites e fotos estiverem cifrados;
- metadados sensíveis não vazarem em claro;
- migração, rollback, backup e restauração passarem testes de falha;
- concorrência entre abas estiver protegida por revisão transacional;
- CI e CodeQL estiverem verdes;
- testes manuais em Android e desktop forem concluídos;
- o usuário tiver feito backup válido e confirmado explicitamente a ativação.

**Situação atual:** este documento permanece a especificação arquitetural. Um protótipo isolado de adaptador foi iniciado em `encrypted_storage.js` e está descrito em `docs/ENCRYPTED_STORAGE_ADAPTER_IMPLEMENTATION.md`; ele ainda não está integrado ao app e não implementa migração, restauração ou ativação.


## 13. Contexto autenticado por registro — implementação isolada

A implementação atual de `vault.js` acrescentou primitives para vincular criptograficamente cada envelope à sua identidade lógica. O contexto autenticado contém:

- `store`: nome lógico da store, normalizado e validado por padrão restrito;
- `id`: identificador string limitado ou inteiro seguro;
- `revision`: revisão inteira segura, iniciando em 1.

As APIs disponíveis são:

- `sealRecord(value, passphrase, schema, iterations, context)` e `openRecord(envelope, passphrase, expectedContext)`;
- `sealStructuredRecord(value, passphrase, schema, context, iterations)` e `openStructuredRecord(envelope, passphrase, expectedContext)`.

As variantes estruturadas aplicam `MeuHubVaultCodec` antes da cifragem e depois da autenticação/decifragem, preservando os tipos binários suportados pelo codec. O contexto participa do AAD do AES-256-GCM; portanto, mover um envelope para outra store, ID ou revisão deve causar falha de autenticação. O chamador de leitura deve fornecer o contexto esperado obtido da estrutura confiável do armazenamento, e não confiar no contexto declarado pelo próprio envelope.

### Limites e regras de uso

- Essas APIs são primitives criptográficas isoladas; não criam nem abrem banco IndexedDB e não persistem registros.
- A revisão autenticada por si só não implementa controle de concorrência. A comparação e o incremento de revisão ainda precisam ocorrer dentro da transação IndexedDB de escrita.
- O contexto deve ser validado antes de trabalho caro de serialização/codificação sempre que possível.
- A validação do envelope continua obrigatória antes de derivar a chave; não aceitar algoritmo, KDF, iterações, schema, salt, IV ou ciphertext fora dos limites definidos pelo módulo.
- Não reutilizar IV com a mesma chave. Cada envelope novo deve continuar usando salt e IV aleatórios.
- Não registrar plaintext, frase-senha, chave, ciphertext integral ou dados pessoais em logs.

### Verificação automatizada

O CI do commit `75187d293518625ef6b7294faed907372d6d95f9` executou com sucesso os testes de cofre local, codec binário e registros autenticados, além da suíte de regressão e E2E offline. O CodeQL do mesmo commit também concluiu com sucesso.

Isso confirma a cobertura automatizada existente para as primitives e não representa validação em dispositivos físicos, integração com o app, persistência criptografada ou migração de dados.
