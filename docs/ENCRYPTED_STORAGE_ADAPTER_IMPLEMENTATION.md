# Implementação isolada do adaptador IndexedDB criptografado

**Status:** protótipo técnico isolado; não integrado ao Meu Hub.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`

## Escopo desta etapa

O módulo `encrypted_storage.js` cria um banco IndexedDB dedicado e versionado, com duas stores técnicas:

- `meta`: verificador criptográfico e revisão global;
- `records`: envelopes cifrados, acompanhados somente dos metadados mínimos de roteamento (`store`, `id`, `revision`).

O nome do banco é restrito ao padrão `mh_vault_test_*` para impedir que esta versão experimental abra acidentalmente os bancos atuais do aplicativo.

## API disponível

- `MeuHubEncryptedStorage.create({ dbName })`
- `initialize(passphrase)`: cria o verificador criptográfico se o banco estiver vazio ou tenta desbloquear um cofre já inicializado.
- `unlock(passphrase)`: autentica o verificador antes de manter a frase-senha em memória.
- `lock()`: descarta a referência à frase-senha mantida pelo adaptador.
- `getRevision()`: autentica o envelope da revisão global e exige correspondência exata com o inteiro auxiliar.
- `read(store, id)`: lê e autentica um registro usando o contexto esperado.
- `commit(store, id, value, expectedRevision)`: autentica o snapshot, codifica/cifra o registro e a próxima revisão antes da transação; compara contador + envelope observado dentro da transação e grava registro + contador + envelope na mesma transação curta.
- `close()`: bloqueia e fecha a conexão.

Resultados são discriminados por `ok` e `code`; conflitos retornam `CONFLICT`, tentativas bloqueadas retornam `LOCKED`, e falhas de leitura/autenticação retornam `CORRUPT`.

## Integridade da revisão global\n\nO módulo adicional `revision_integrity.js` usa o contexto criptográfico reservado `meta/revision/1` e autentica um payload `MHREV` com o valor inteiro da revisão. O contador em claro é apenas auxiliar. O adaptador verifica a correspondência entre ambos no desbloqueio, em `getRevision`, antes de ler registros e antes de gravar. Divergência ou falha de autenticação retorna `CORRUPT` e invalida a sessão.\n\nA gravação usa comparação transacional do contador e do envelope integral observado, impedindo que duas instâncias com snapshots diferentes confirmem ambas a mesma revisão. Registro, contador e envelope são gravados atomicamente.\n\n## Garantias testadas nesta fase

O teste E2E isolado no Chromium cobre:

- inicialização e verificador protegido por AES-GCM;
- persistência e leitura de Blob através do codec estruturado;
- lock/unlock e rejeição de frase-senha incorreta;
- rejeição de adulteração do contexto autenticado;
- rejeição de gravação com revisão obsoleta;
- concorrência de duas gravações com a mesma revisão: somente uma pode confirmar.

## Limites conhecidos — não liberar para uso real

- O módulo ainda não é carregado pelo HTML nem chamado por `app.js`, `storage.js`, `documentos.js`, `ponto.js`, `financas.js` ou `backup.js`.
- Não existe migração, staging, rollback de migração ou restauração integrada.
- O adaptador experimental aceita somente bancos com prefixo `mh_vault_test_`; essa restrição é intencional.
- A frase-senha permanece como string em memória enquanto desbloqueado; `lock()` remove a referência do módulo, mas JavaScript não garante apagamento físico da memória.
- Os metadados de roteamento (store, ID e revisão) ficam visíveis; conteúdo do registro e anexos ficam no envelope autenticado.
- Ainda faltam testes de quota, interrupção, falhas de transação em cada ponto, inicialização concorrente e falhas em cada um dos três writes iniciais, múltiplas instâncias/conexões, recuperação de banco e desempenho em Android físico.
- Não há política automática de bloqueio por inatividade nem coordenação de lock entre abas.
- Esta implementação não substitui backups e não deve receber dados pessoais reais.

**Conclusão:** esta etapa fornece um protótipo transacional com revisão global autenticada, ainda sujeito à conclusão do CI, revisão dos casos de concorrência/falha e validação em dispositivos reais. Ela não conclui a criptografia integral do Meu Hub e não autoriza ativação ou migração.
