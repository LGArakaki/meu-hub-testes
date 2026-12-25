# Auditoria estática: restauração de backups e persistência de anexos

**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Arquivos consultados:** `backup.js`, `storage.js`, `ponto.js`.  
**Status:** auditoria atualizada em 2026-12-26 após correções de persistência; os fluxos descritos foram conferidos na branch, mas não substituem os testes automatizados.

## Objetivo

Registrar como o aplicativo restaura estado principal, documentos, holerites/anexos e assinatura digital, e identificar requisitos para a futura persistência criptografada sem perda de dados.

## Restauração unificada de backup criptografado

O fluxo em `backup.js`:

1. Valida o conteúdo e prepara documentos/holerites restaurados.
2. Captura snapshot do estado principal, estado de corrupção, assinatura digital e conteúdo atual das stores de documentos e holerites.
3. Cancela preventivamente se não conseguir ler os dados necessários do IndexedDB.
4. Marca `window.isCriticalOpRunning` para impedir atualização do Service Worker durante a operação.
5. Migra o estado do backup e grava o estado principal por `saveState(true)`.
6. Substitui as stores de holerites e documentos em transações IndexedDB.
7. Relê os dados e compara IDs esperados/obtidos; também verifica a assinatura digital restaurada quando presente.
8. Só depois atualiza fallbacks em memória, limpa o estado de corrupção, atualiza a interface e informa sucesso.
9. Em falha, tenta restaurar estado principal, holerites, documentos e assinatura; se alguma etapa de rollback falhar, comunica explicitamente que a reversão ficou incompleta.

**Pontos positivos confirmados no código:** snapshot prévio; cancelamento se não consegue obter snapshots do IndexedDB; gravação das stores em transações; verificação de IDs na restauração unificada; rollback por componente com rastreamento de falhas; bloqueio temporário de atualização do Service Worker.

## Restauração JSON legada

`executeLegacyJsonRestore` valida a árvore, cria uma cópia de segurança em memória, migra o objeto e tenta gravá-lo com `saveState(true)`. Se a gravação falha, restaura a variável `state` em memória e informa erro. A operação não substitui as stores de anexos nessa rotina.

**Requisito futuro:** converter a gravação para assíncrona sem tratar uma Promise como booleano; manter a sequência de validação, migração, persistência confirmada e só então atualizar interface/limpar o estado de recuperação.

## Persistência de holerites e documentos

### Holerites — `storage.js`

- `savePayslipRecord` tenta gravar no IndexedDB. Se falhar, armazena em `memoryPayslipsFallback`, marca armazenamento temporário e retorna `{ ok: true, temporary: true }`.
- `listAllPayslipRecords` tenta IndexedDB, mas retorna o fallback em memória quando a leitura falha.
- `replaceAllPayslipsTransactional` limpa e regrava a store numa transação e agora verifica a igualdade integral dos registros por ID, conteúdo e bytes de anexos. A verificação usa leitura estrita do IndexedDB.

**Risco a testar:** como a leitura de verificação pode recorrer ao fallback em memória, uma futura camada de persistência deve distinguir explicitamente “confirmado no IndexedDB” de “disponível apenas temporariamente em memória”. A verificação por contagem, isoladamente, também não prova igualdade integral do conteúdo.

### Documentos — `storage.js`

- `listAllDocRecordsStrict` exige leitura do IndexedDB e propaga falha.
- `replaceAllDocsTransactional` substitui a store em transação e verifica igualdade integral dos registros, incluindo IDs, estruturas e bytes de anexos Blob/MIME.
- `docsTx` rejeita operações de escrita quando a transação não é confirmada. Em leitura, retorna fallback quando a store não pode ser lida; quando a leitura do IndexedDB funciona, combina os registros persistidos com o fallback em memória, dando precedência ao fallback para o mesmo ID.
- Falhas de escrita guardam no fallback em memória os registros enviados por `put`. Uma gravação posterior confirmada remove apenas os IDs efetivamente gravados; não limpa o indicador global de degradação.
- Os indicadores de degradação de documentos e holerites são persistidos em chaves locais e recarregados na inicialização. A limpeza exige substituição integral e verificação estrita.
- Chamadores interativos de favoritos, metadados, lixeira, restauração, cópia para envio e OCR agora interrompem a confirmação visual quando a escrita falha. O scanner propaga a falha para o tratamento de erro próprio.

**Limite:** o fallback em memória não sobrevive ao encerramento da aba/navegador. A flag persistente registra que houve degradação, mas não armazena os bytes pendentes. A recuperação durável precisa de um artefato separado e explicitamente verificável; não se deve tratar o simples retorno do IndexedDB como prova de que nenhum dado temporário foi perdido.

## Operações compostas de fotos no Ponto

O fluxo de foto diária em `ponto.js` coordena o blob salvo como registro de holerite/anexo e a flag `hasReportPhoto` no estado principal.

- Na inclusão, grava o arquivo primeiro; só então altera a flag e salva o estado.
- Se o estado não for salvo, restaura a flag em memória e tenta apagar o arquivo recém-criado.
- Na remoção, primeiro persiste a flag desligada; depois exclui o arquivo.
- Se a exclusão falhar, restaura a flag e tenta persistir o estado anterior.

Essa ordem e os rollbacks explícitos devem ser preservados ou melhorados na migração. Uma operação assíncrona não pode exibir sucesso entre a gravação do blob e a confirmação do estado.

## Lacunas e limites que exigem testes

1. **Verificação integral de anexos:** contagem não basta. Verificar IDs, metadados, MIME, tamanhos, páginas e hashes quando aplicável.
2. **Fallback temporário:** distinguir persistência confirmada de fallback em memória em todas as APIs e chamadores.
3. **Rollback verificável:** depois de restaurar cada store, reler e comparar conteúdo, não apenas confiar no retorno da transação.
4. **Falha em cada etapa:** simular erro após gravar estado principal, após gravar holerites, após gravar documentos, durante assinatura e durante rollback.
5. **Encerramento/interrupção:** testar aba fechada, reload, quota, IndexedDB indisponível e atualização do Service Worker.
6. **Criptografia:** preservar MHBK2 e JSON legado como mecanismos independentes de recuperação; não misturar formato de backup com envelope interno do cofre.
7. **Atomicidade entre stores:** IndexedDB não fornece uma transação única que cubra stores em bancos distintos e `localStorage`; a aplicação precisa de protocolo de migração/commit e recuperação explícita.

## Próximas etapas recomendadas

1. Criar testes de falha por etapa para restauração unificada e rollback, sem alterar o comportamento de produção.
2. Projetar e testar um artefato de recuperação durável para documentos pendentes, sem depender exclusivamente do mesmo IndexedDB que falhou.
3. Documentar estados de operação: preparado, gravando, conferindo, confirmado, revertendo e rollback incompleto.
4. Só então desenhar a camada assíncrona comum para estado e anexos.
5. Implementar o cofre criptografado em branch isolada, com ativação opcional e migração sem destruição dos dados legados.

## Limites e salvaguardas

- As conclusões são de leitura estática dos caminhos identificados; não são prova de execução.
- Nenhum dado real, store IndexedDB, estado principal, schema ou formato de backup foi alterado.
- Nenhuma criptografia em repouso foi ativada.
- A versão oficial e a branch `main` não foram modificadas por esta auditoria.
