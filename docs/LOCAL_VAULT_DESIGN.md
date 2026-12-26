# Projeto do cofre local criptografado

## Objetivo

Proteger o estado principal, documentos, holerites e fotos armazenados no dispositivo. O PIN atual é um bloqueio de interface; ele não é uma chave de criptografia e não deve ser apresentado como tal.

## Decisões de segurança

1. **Criptografia nativa do navegador:** Web Crypto API, AES-256-GCM.
2. **Derivação de chave:** PBKDF2-HMAC-SHA-256 com salt aleatório por cofre e parâmetros registrados no envelope. O número de iterações será calibrado em dispositivos móveis antes de fixar o valor da versão.
3. **Frase-senha do cofre:** definida localmente pelo usuário no aplicativo, nunca enviada a servidor. A interface deve recomendar uma frase-senha longa, única e memorizável.
4. **Chave em memória:** manter a chave de dados desbloqueada apenas enquanto o cofre estiver aberto; bloquear após inatividade e quando o usuário bloquear manualmente.
5. **PIN de seis dígitos:** pode continuar como conveniência de bloqueio da interface, mas não será usado para proteger a chave de dados, pois o espaço de busca é pequeno demais para proteção offline.
6. **Nonce/IV:** gerar um IV aleatório novo para cada operação AES-GCM; nunca reutilizar IV com a mesma chave.
7. **Envelope versionado:** registrar versão do formato, KDF, iterações, salt, IV, algoritmo, schema e ciphertext. A autenticação GCM deve cobrir metadados relevantes como dados associados (AAD).

## Escopo de dados

- Estado principal hoje armazenado em `localStorage`.
- Holerites e fotos no IndexedDB.
- Documentos e páginas digitalizadas no IndexedDB.
- Metadados que possam revelar informações pessoais.

O conteúdo e os metadados sensíveis precisam ser protegidos de forma consistente. Não basta criptografar apenas o JSON principal e deixar anexos legíveis.

## Mudança de arquitetura necessária

A gravação atual é predominantemente síncrona. A Web Crypto API é assíncrona. Portanto, a implementação correta exige uma migração controlada:

1. Transformar `saveState` em operação assíncrona com resultado explícito.
2. Transformar `atomicStateUpdate` e wrappers financeiros em operações assíncronas, preservando snapshots e rollback.
3. Atualizar os handlers que hoje presumem gravação síncrona para aguardar a persistência antes de exibir sucesso ou permitir navegação/atualização.
4. Criar uma rotina central de serialização, criptografia, autenticação e validação.
5. Criptografar anexos do IndexedDB em transações verificáveis, mantendo tipo MIME, tamanho e IDs.
6. Tratar falhas de quota, aba concorrente, fechamento do navegador e interrupção do Service Worker sem perder o último estado confirmado.

Não usar gravação assíncrona em segundo plano fingindo sucesso síncrono: isso criaria risco de perda de dados se o navegador fechar antes da conclusão.

## Migração sem perda

1. Exigir exportação de backup MHBK válido antes de iniciar.
2. Ler e validar os dados legados sem removê-los.
3. Criptografar para um novo destino versionado.
4. Reabrir e descriptografar a cópia para conferir IDs, contagens, anexos e hashes.
5. Somente depois da validação, marcar o cofre criptografado como ativo.
6. Preservar os dados antigos até o usuário confirmar que o cofre abre e o backup pode ser restaurado.
7. Não apagar automaticamente dados legados durante a primeira versão da migração.

## Recuperação e experiência

- O cofre deve explicar que a frase-senha não pode ser recuperada pelo desenvolvedor.
- O backup MHBK deve permanecer um mecanismo independente de recuperação.
- Se a frase-senha for esquecida, a restauração depende de um backup válido e da senha desse backup.
- Não pedir ao usuário que envie sua senha ao ChatGPT, GitHub ou qualquer serviço.
- Não adicionar sincronização em nuvem nesta etapa.

## Critérios obrigatórios de aprovação

- Frase-senha incorreta não revela dados nem altera o cofre.
- Ciphertext adulterado, IV inválido e envelope incompatível são rejeitados.
- Testes de nonce/IV único por operação.
- Testes de migração com estado vazio, grande, legado, corrompido e quota excedida.
- Rollback de falhas de gravação em estado, holerites e documentos.
- Concorrência entre abas e atualização do Service Worker durante criptografia.
- Fechar/reabrir o navegador, bloquear/desbloquear e restaurar backup.
- Testes reais em Android e desktop antes de ativar por padrão.

## Implementação inicial isolada

Foi adicionado `vault.js` como módulo independente, ainda não carregado pelo aplicativo e sem acesso a `localStorage` ou IndexedDB. Ele implementa apenas os primitives criptográficos e o envelope V1:

- AES-256-GCM com tag de autenticação de 128 bits.
- PBKDF2-HMAC-SHA-256, salt aleatório de 16 bytes e IV aleatório de 12 bytes.
- 310.000 iterações como parâmetro inicial compatível com a referência já usada nos backups; a calibração em dispositivos móveis continua pendente antes de qualquer ativação.
- Metadados de algoritmo, KDF, parâmetros e schema autenticados por AAD.
- Envelope `MHBV` versionado, serialização JSON UTF-8 e limite de payload.
- Normalização Unicode NFKC da frase-senha, limite de tamanho verificado antes da decodificação Base64 e rejeição de frase-senha incorreta, ciphertext adulterado e metadados alterados.

O teste `test_local_vault.js` cobre round-trip, schema atual `3.8`, renovação de salt/IV, autenticação, normalização Unicode, adulteração e parâmetros inválidos. O workflow CI agora valida a sintaxe do módulo e executa esses testes.

**Limite desta etapa:** isto ainda não é o cofre integrado nem criptografia em repouso ativa. `storage.js`, documentos, holerites e o estado principal continuam usando os armazenamentos atuais. Nenhum dado existente foi migrado, cifrado, removido ou regravado por `vault.js`.

## Situação

**Primitives criptográficos implementados e isolados; integração e migração não iniciadas.** A branch atual ainda mantém o estado principal e os blobs no armazenamento local sem criptografia em repouso. A criptografia MHBK protege os arquivos exportados, não substitui este cofre.


## Codec binário versionado — etapa isolada

Foi adicionado `vault_codec.js`, separado do primitive criptográfico. O codec transforma valores suportados em uma árvore tipada versionada (`MHBC1`) para que a estrutura possa ser autenticada posteriormente pelo envelope AES-GCM sem perder tipos binários.

Tipos cobertos:
- `Blob`, preservando MIME, tamanho e bytes;
- `File`, preservando nome, MIME, tamanho, bytes e `lastModified`;
- `ArrayBuffer`, `DataView` e TypedArrays numéricos;
- `Date`, arrays, objetos simples, strings, booleanos, números finitos e valores nulos.

O codec impõe limites de profundidade, quantidade de nós e volume binário; rejeita ciclos, protótipos não suportados, valores indefinidos, funções, símbolos, BigInt e números não finitos. A decodificação valida os comprimentos e a contagem total de bytes.

O teste `test_vault_codec.js` cobre round-trip com Blob/File reais, anexos vazios, Unicode, tipos binários, adulteração de metadados e entradas inválidas. O CI executa esse teste e verifica a sintaxe de `vault_codec.js`.

**Limite:** o codec ainda é um módulo independente. Não está conectado a `vault.js`, IndexedDB, localStorage, documentos, holerites ou backups. Os testes não demonstram migração nem criptografia em repouso.


### Integração criptográfica isolada do codec

O módulo `vault.js` agora expõe `sealStructured()` e `openStructured()`, que encadeiam o codec binário ao envelope AES-GCM: primeiro codificam a estrutura tipada, depois autenticam e cifram o pacote; na abertura, autenticam/decifram antes de reconstruir os tipos binários. O teste do codec também executa esse percurso com Blob e File reais e rejeição de frase-senha incorreta.

Essa integração permanece apenas entre módulos de infraestrutura isolados. O aplicativo ainda não carrega o codec nem chama essas funções; IndexedDB, localStorage, documentos, holerites e backups não foram migrados.
