# Auditoria de catálogo autenticado de registros

**Status:** primeira implementação isolada concluída; validação automatizada parcial registrada abaixo.  
**Escopo:** protótipo isolado `encrypted_storage.js`.  
**Não autorizado por este documento:** integração com o app, migração, exclusão de dados ou ativação do cofre.

## 1. Problema identificado

O adaptador atual autentica a revisão global e cada registro individual. Entretanto, `read(store, id)` retorna `{ ok: true, found: false }` quando a chave não existe no IndexedDB.

Esse resultado é correto para um ID realmente novo, mas não permite distinguir um registro que nunca foi criado de um registro removido ou perdido depois de um commit confirmado. A revisão global prova que houve commits, mas não informa quais identidades lógicas deveriam existir.

## 2. Requisito

Manter um inventário autenticado das identidades lógicas persistidas:
- identidade no inventário, mas linha ausente: `CORRUPT` e invalidar sessão;
- linha existente, mas identidade fora do inventário: `CORRUPT`;
- identidade ausente dos dois: `found: false`;
- inventário ausente, malformado, fora de revisão ou não autenticável: `CORRUPT`.

Não interpretar ausência como exclusão legítima sem operação explícita e autenticada.

## 3. Desenho implementado na primeira versão

Introduzir um manifesto cifrado e autenticado na store `meta`. O payload lógico deve conter formato/versão, revisão global exata, conjunto ordenado e sem duplicatas de pares `[store, id]`, e contagem total.

Usar `MeuHubVault.sealRecord/openRecord` com contexto reservado próprio (`store: meta`, `id: catalog`) e revisão vinculada à revisão global do manifesto. O payload repete a revisão para verificação após autenticação. A identidade deve preservar a distinção entre ID string e inteiro, com codificação canônica e sem concatenação ambígua.

### Commit
1. Ler revisão, envelope de revisão e manifesto na mesma transação readonly.
2. Encerrar a transação e autenticar o manifesto fora dela.
3. Validar a correspondência da revisão do manifesto com a revisão global autenticada.
4. Acrescentar a identidade se nova; atualização preserva o conjunto.
5. Preparar o manifesto cifrado fora da transação.
6. Abrir transação readwrite e comparar revisão e envelope anteriores (CAS).
7. Gravar registro, revisão, envelope de revisão e manifesto na mesma transação.
8. Confirmar somente após `complete`.

Manifesto ausente ou corrompido não deve ser reconstruído automaticamente a partir das linhas atuais: isso poderia normalizar silenciosamente uma exclusão. Deve bloquear escrita e exigir recuperação explícita.

### Read
Ler revisão, envelope de revisão, manifesto e registro na mesma transação readonly. Autenticar envelopes fora da transação. Só então decidir entre `found: false`, registro válido ou `CORRUPT`.

### Exclusão futura
Não adicionar exclusão física como operação comum. Definir primeiro tombstones autenticados, revisão de exclusão, retenção e restauração. Ausência física só será permitida após compactação autenticada e testada.

## 4. Limites e riscos

- **Crescimento:** manifesto integral cresce com cada ID e precisa ser recriptografado a cada commit. Definir limite explícito de identidades e bytes, medir Android e planejar páginas/árvore autenticada antes de atingir o limite. Não aceitar crescimento ilimitado.
- **Metadados:** IDs não devem aparecer em claro no manifesto. Campos mínimos de roteamento das linhas individuais continuam visíveis no protótipo e são um vazamento documentado.
- **Rollback:** restaurar cópia antiga completa e válida do banco também restaura manifesto, revisão e registros. Sem âncora monotônica externa confiável, armazenamento local não detecta todo rollback integral.
- **Atomicidade:** falha em qualquer put deve abortar o commit inteiro; testar erro síncrono/assíncrono, quota, fechamento e crash.
- **Concorrência:** manifesto participa do mesmo CAS transacional; BroadcastChannel não substitui CAS do IndexedDB.
- **Migração:** inventariar e comparar registros em staging, sem apagar origem.

## 5. Matriz mínima de testes

1. Inicialização cria manifesto vazio autenticado na revisão zero.
2. Primeiro commit adiciona identidade e avança manifesto/revisão atomicamente.
3. Atualização não duplica identidade.
4. Registro ausente, mas inventariado, retorna `CORRUPT`.
5. Registro presente, mas não inventariado, retorna `CORRUPT`.
6. ID inexistente em ambos retorna `found: false`.
7. Manifesto ausente, adulterado, com revisão divergente, duplicatas, ordenação inválida ou campos extras retorna `CORRUPT`.
8. Falha em cada put não deixa estado parcial.
9. Duas abas concorrentes não confirmam o mesmo manifesto/revisão.
10. Fechamento, quota e crash preservam o último commit confirmado.
11. Limite de capacidade explícito, sem truncamento ou escrita parcial.
12. Replay de cópia antiga documentado como limite residual.

## 6. Decisão de liberação

O catálogo é necessário para detectar remoção isolada de registros, mas não suficiente para declarar o cofre pronto. Permanecem pendentes: sincronização de bloqueio entre abas, bloqueio por inatividade, migração em staging, restauração/rollback, testes Android físico, quota real, integração assíncrona de todos os módulos e auditoria dos metadados roteadores.

**Conclusão:** implementar primeiro o manifesto autenticado no adaptador isolado, com limite de capacidade e testes de falha; só depois avaliar integração. Nenhuma alteração na `main` é autorizada por esta auditoria.


## 7. Implementação e evidências

A primeira versão foi implementada em `encrypted_storage.js`, sem integração com o aplicativo:
- row `meta/catalog` cifrada e autenticada com AES-GCM;
- payload `{ format: 1, revision, entries }`, com entradas canônicas ordenadas;
- limite de 4.096 identidades e 1 MiB de JSON;
- manifesto inicial vazio na revisão lógica zero;
- contexto autenticado usa revisão lógica + 1 para respeitar a exigência de revisão positiva da primitiva criptográfica;
- catálogo atualizado atomicamente com o registro e a revisão;
- desbloqueio, leitura, consulta de revisão e commit autenticam o manifesto;
- commit lê e autentica o registro anterior antes de substituí-lo, evitando sobrescrita silenciosa de conteúdo corrompido.

**Evidência confirmada:** CI #293 concluiu com sucesso e executou E2E 75–78:
- E2E 75: ID novo retorna ausência legítima; exclusão física isolada de registro já inventariado retorna `CORRUPT`.
- E2E 76: linha física sem entrada no manifesto retorna `CORRUPT`.
- E2E 77: falha na gravação do manifesto aborta registro e revisão, sem persistência parcial.
- E2E 78: manifesto adulterado impede desbloqueio.

**Validação adicional pendente:** E2E 79–80 (não sobrescrever registro corrompido; `getRevision` detecta manifesto adulterado) estão incluídos no CI #295, ainda sem resultado final no momento desta atualização.

A implementação permanece experimental. Não há exclusão legítima/tombstones, compactação, migração, restauração integrada, testes Android físicos ou âncora externa anti-rollback. O manifesto integral tem custo de recriptografia e crescimento; os limites atuais precisam de medição antes de qualquer decisão de integração.


**Evidência adicional — CI #297:** E2E 79 passou ao provar que o adaptador não substitui um registro corrompido durante novo commit. E2E 80 passou ao confirmar que `getRevision` detecta adulteração do manifesto mesmo depois do desbloqueio. A suíte CI #297 concluiu com sucesso: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51916576166.
