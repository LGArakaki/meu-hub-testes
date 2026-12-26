# Auditoria dos primitives do cofre local

**Data:** 2026-12-26  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Escopo:** revisão estática de `vault.js` e `test_local_vault.js`; nenhuma integração com dados reais.

## Resultado

Os primitives atuais implementam um envelope versionado com AES-256-GCM, PBKDF2-SHA-256, salt de 16 bytes, IV de 12 bytes, tag autenticada de 128 bits e autenticação dos metadados do envelope como AAD. O teste cobre round-trip JSON, aleatoriedade de salt/IV, frase-senha incorreta, adulteração, normalização Unicode e parâmetros inválidos.

**Isso ainda não é criptografia integral do Meu Hub.** O módulo não foi integrado ao armazenamento, aos módulos de negócio, aos anexos ou aos backups.

## Bloqueio identificado: dados binários

O primitive `seal()` usa `JSON.stringify(value)` e `open()` usa `JSON.parse()`. Esse contrato não preserva automaticamente tipos estruturados do IndexedDB, especialmente `Blob`, `File`, `ArrayBuffer`, `Uint8Array` e `Date`.

O teste atual representa o documento com `bytes: [1, 2, 3, 4]`; isso não equivale a testar um `Blob` real. Sem um codec explícito e versionado, anexos e páginas digitalizadas podem ser convertidos, omitidos ou reconstruídos incorretamente durante a migração.

### Critério para desbloqueio

Antes de qualquer integração, implementar e testar um codec binário explícito que:
- preserve `Blob.type`, tamanho e bytes;
- preserve ordem e associação entre páginas/anexos e seus documentos;
- valide limites de tamanho e contagens antes de alocar buffers;
- rejeite tipos não suportados, em vez de serializá-los silenciosamente;
- seja autenticado pelo envelope AES-GCM;
- tenha testes com `Blob`, `File` quando disponível, `ArrayBuffer`, `Uint8Array`, valores vazios, Unicode e payloads no limite.

A restauração deve comparar os bytes reabertos com os originais, não apenas metadados ou JSON.

## Outros pontos de revisão

1. A chave derivada é não exportável, o que é positivo; ainda assim, strings e buffers de texto claro permanecem sujeitos ao gerenciamento de memória do JavaScript e não há garantia de apagamento físico.
2. A normalização NFKC da frase-senha precisa permanecer documentada como parte do formato, pois mudar a regra futuramente exigirá versionamento.
3. Os limites do envelope devem ser aplicados também ao tamanho total do arquivo importado, antes de decodificação e alocação.
4. A integração precisa tratar concorrência, revisão de registros e rollback em uma camada separada; o primitive criptográfico não fornece transação de armazenamento.

## Decisão

Manter `vault.js` isolado. O próximo incremento deve ser o codec binário versionado e seus testes; somente depois disso deve começar o repositório assíncrono criptografado. Não migrar nem reescrever dados reais nesta etapa.
