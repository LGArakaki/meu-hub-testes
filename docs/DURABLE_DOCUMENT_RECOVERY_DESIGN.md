# Projeto: recuperação durável de documentos pendentes

**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Data:** 2026-12-26  
**Status:** desenho técnico; não implementado e não habilitado em produção.

## Problema

O armazenamento de documentos usa IndexedDB. Quando uma operação de escrita falha, `docsTx` mantém os registros enviados por `put` em `memoryDocsFallback`, marca a store como degradada e rejeita a operação. Leituras conseguem combinar o conteúdo persistido com o fallback enquanto a sessão permanece aberta.

O indicador de degradação sobrevive ao reinício, mas o conteúdo de `memoryDocsFallback` não. Portanto, uma aba fechada, recarregamento ou encerramento do navegador pode perder alterações que existiam apenas em memória. O indicador persistente é um aviso, não um journal de dados.

## Objetivos e invariantes

1. Nenhum documento pendente pode ser apresentado como persistido sem confirmação estrita.
2. Nenhum mecanismo de recuperação pode apagar ou sobrescrever silenciosamente documentos já persistidos.
3. Um artefato parcial deve ser identificado como parcial; nunca deve ser chamado de backup completo.
4. O conteúdo de anexos (Blob), MIME, páginas, metadados e IDs precisa ser preservado e verificado.
5. A recuperação deve ser idempotente: repetir a importação não duplica registros nem altera documentos não relacionados.
6. O indicador de degradação não é limpo por uma leitura isolada nem por uma gravação individual.
7. O fluxo deve funcionar sem serviço pago, servidor ou envio de dados para terceiros.
8. O desenho futuro do cofre deve permitir criptografar o artefato de recuperação, sem misturar o formato interno do cofre com MHBK2 legado.

## Opções avaliadas

| Opção | Vantagem | Limitação | Decisão |
|---|---|---|---|
| Manter somente memória + flag local | Simples; já implementado | O payload desaparece no encerramento da sessão | Insuficiente como recuperação durável |
| Gravar Blob/base64 no localStorage | Sobrevive a reload quando cabe | Quota pequena, síncrono, custo de memória, falha provável justamente em quota cheia; pode bloquear a thread | Não usar como journal principal |
| Criar outro banco IndexedDB | Isola falhas específicas de uma store/banco | Continua sujeito à quota, bloqueio e indisponibilidade global do IndexedDB | Pode ser redundância futura, nunca garantia única |
| Cache API / Service Worker | Pode persistir recursos offline | Sem semântica adequada de dados do usuário, risco de limpeza/evicção e ciclo de vida próprio | Não usar para dados recuperáveis |
| OPFS | Arquivos binários e escrita assíncrona | Suporte/quotas/permissões variam; também pode falhar por espaço ou modo privado | Avaliar como redundância opcional, não como base universal |
| Artefato de recuperação exportado pelo usuário | Independente do armazenamento local; pode conter Blob e ser guardado fora do navegador | Exige ação do usuário enquanto a sessão e os bytes temporários ainda existem | Estratégia primária de recuperação imediata |

## Estratégia recomendada

### A. Sessão degradada ainda aberta

- Manter o fallback em memória e o indicador persistente.
- Exibir estado claro de armazenamento degradado e oferecer uma ação explícita para exportar um **pacote de recuperação de documentos pendentes**.
- O pacote deve conter somente registros pendentes e metadados mínimos de formato, sem substituir o backup completo da aplicação.
- Usar criptografia autenticada e derivação de chave versionada, preferencialmente reutilizando primitivas já auditadas do fluxo MHBK2, mas com identificador/magic/version próprios para evitar confusão entre backup completo e fragmento de recuperação.
- Depois da exportação, reabrir o arquivo gerado, descriptografar em memória e comparar IDs, campos, MIME, número de páginas, tamanhos e bytes antes de informar que a cópia de recuperação foi verificada.
- Não apagar o fallback nem limpar a flag após exportar; manter a cópia em memória até que a persistência ou a restauração seja verificada.

### B. IndexedDB voltou a responder na mesma sessão

- Fazer leitura estrita da store, sem fallback.
- Criar um plano de reconciliação por ID: inserir/atualizar somente registros pendentes; não limpar a store inteira.
- Aguardar conclusão da transação.
- Fazer nova leitura estrita e comparar integralmente cada registro pendente, inclusive os bytes dos Blobs e MIME.
- Remover do fallback apenas os IDs cuja persistência foi confirmada.
- Manter o indicador global ativo até uma verificação integral da store e resolução explícita de todos os registros pendentes.

### C. Aplicativo reiniciado com flag de degradação, mas sem payload em memória

- Não presumir que os dados foram recuperados.
- Mostrar aviso de que uma sessão anterior teve gravação não confirmada e que o conteúdo temporário pode não ter sobrevivido.
- Permitir importar um pacote de recuperação válido, se o usuário o tiver salvo.
- A importação deve fazer merge por ID e preservar registros não relacionados; deve oferecer prévia de conflitos e nunca executar `clear()` da store.
- Se não houver pacote, manter a indicação de atenção até o usuário revisar um backup íntegro ou reconhecer explicitamente que não há alterações pendentes a recuperar. Essa confirmação não deve ser confundida com prova técnica de recuperação.

## Formato proposto do pacote

Envelope versionado separado de MHBK2, por exemplo `MHDR1` (nome provisório):

- magic/version e parâmetros KDF explícitos;
- salt e IV aleatórios;
- payload autenticado AES-GCM;
- `kind: "document-recovery-fragment"`;
- timestamp de criação e versão do schema;
- lista de documentos pendentes com IDs, metadados e páginas binárias;
- contagem e tamanho total declarados, validados antes de alocar grandes buffers.

O pacote não deve conter o estado financeiro, PIN, assinatura ou outras áreas que não sejam necessárias para recuperar os documentos pendentes. O backup completo criptografado continua sendo um fluxo separado.

## Limites e condições de bloqueio

- Se a leitura estrita da store falhar, não afirmar que o pacote de fragmento contém todos os documentos existentes.
- Se o pacote exceder limites de memória/quota ou falhar na verificação após exportação, manter o fallback e informar falha.
- Não limpar a flag após exportação não verificada, importação parcial ou gravação sem releitura estrita.
- Não permitir que importação de fragmento sobrescreva documentos diferentes sem uma política explícita de conflito.
- Não depender de localStorage, Cache API ou de um segundo IndexedDB como única cópia durável.

## Testes de aceitação obrigatórios

1. Falha de escrita de um documento simples e exportação de recuperação verificada.
2. Falha com múltiplas páginas Blob, preservando bytes, MIME e ordem.
3. Quota cheia, IndexedDB bloqueado, banco indisponível e falha de leitura.
4. Exportação interrompida, senha incorreta, arquivo truncado e adulteração de ciphertext.
5. Reimportação repetida sem duplicação.
6. Conflito de ID com conteúdo diferente, sem sobrescrita silenciosa.
7. Reconciliação após IndexedDB voltar a funcionar, com comparação integral posterior.
8. Reload/fechamento após exportação: flag persiste e o pacote continua restaurável.
9. Reload/fechamento sem exportação: aviso não afirma que o payload foi recuperado.
10. Compatibilidade dos backups MHBK1/MHBK2 e JSON legado, sem alterações de formato.

## Decisão

Implementar primeiro o pacote criptografado de recuperação de fragmentos e o fluxo de merge verificável. Avaliar OPFS ou segundo banco apenas como redundância complementar após testes de compatibilidade e quota. Não introduzir persistência silenciosa em localStorage.

Nenhuma mudança de código de produção é autorizada por este documento. A implementação deverá ocorrer em etapas pequenas na branch de auditoria, com testes e CI, preservando o repositório oficial e os dados legados.
