# Auditoria da revisão global do adaptador criptografado

**Status:** implementação experimental isolada; CI e CodeQL aprovados no commit `816810b79e77f4b00c2de861caa9fb118a753f8c`. Não integrada ao aplicativo.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`

## 1. Achado confirmado

No protótipo atual, `meta.revision` armazena somente um inteiro em claro. O conteúdo dos registros é autenticado pelo AES-256-GCM com contexto `store`, `id` e `revision`, mas o valor que coordena a revisão global não possui autenticação criptográfica própria.

Consequências:

- adulterar o inteiro pode provocar negação de serviço por conflitos ou inconsistências;
- reduzir o inteiro pode permitir que o adaptador tente reutilizar uma revisão antiga;
- os registros existentes continuam protegidos contra alteração direta do ciphertext, mas a camada não possui uma âncora autenticada que prove que a revisão global lida é legítima;
- a revisão em claro não deve ser tratada como autoridade de integridade.

Não foi demonstrada exploração contra dados reais: o adaptador continua isolado em bancos `mh_vault_test_*` e não está integrado ao aplicativo.

## 2. Propriedades necessárias

A revisão global precisa oferecer:

1. **Autenticidade:** o valor lógico deve ser validado por AES-GCM antes de ser aceito pela API.
2. **Atomicidade:** registro, valor de revisão e prova autenticada precisam ser gravados na mesma transação IndexedDB.
3. **CAS transacional:** uma gravação deve comparar o estado exato que leu com o estado atual dentro da transação.
4. **Criptografia fora da transação:** derivação de chave e Web Crypto não podem ser aguardadas dentro de uma transação IndexedDB.
5. **Falha fechada:** inconsistência ou falha de autenticação deve bloquear novas gravações e nunca ser convertida silenciosamente em revisão zero.
6. **Concorrência:** duas instâncias com o mesmo snapshot não podem confirmar ambas a mesma próxima revisão.

## 3. Desenho candidato

Usar um envelope autenticado separado para a revisão, com contexto estável reservado, por exemplo:

- store: `meta`;
- id: `revision`;
- revision do contexto criptográfico: `1`;
- plaintext autenticado: versão do formato + valor inteiro da revisão.

A revisão numérica em claro pode permanecer como índice/CAS auxiliar, mas deixa de ser confiável isoladamente. O envelope autenticado será a autoridade do valor lógico.

Fluxo de leitura:

1. ler em uma transação readonly a linha auxiliar e o envelope autenticado;
2. fechar a transação;
3. autenticar/decifrar o envelope fora da transação;
4. exigir que o valor autenticado corresponda exatamente ao valor auxiliar;
5. se divergirem, retornar `CORRUPT` e bloquear a sessão.

Fluxo de gravação:

1. obter e autenticar o snapshot atual fora da transação;
2. verificar que a revisão autenticada corresponde a `expectedRevision`;
3. preparar o novo envelope autenticado fora da transação;
4. abrir uma transação readwrite curta;
5. reler as linhas auxiliares e envelope atual;
6. comparar, de forma síncrona, o valor auxiliar e a identidade integral do envelope atual com o snapshot lido;
7. se houver qualquer diferença, abortar com `CONFLICT`;
8. gravar registro, revisão auxiliar e novo envelope autenticado na mesma transação;
9. só confirmar sucesso após `complete`.

A comparação do envelope deve usar campos canônicos e estritamente validados, não `JSON.stringify` de objetos arbitrários. O snapshot criptográfico impede que uma alteração concorrente entre a leitura e o commit passe despercebida.

## 4. Limite importante: rollback de banco inteiro

Autenticar a revisão não impede, por si só, que alguém restaure uma cópia antiga e íntegra de todo o banco, incluindo seus envelopes válidos. Sem uma âncora monotônica externa confiável ou um segundo dispositivo/backup confiável, um aplicativo puramente local não consegue distinguir um banco antigo autêntico do estado atual autêntico.

Portanto, o objetivo realista é detectar adulteração inconsistente e concorrência dentro do banco observado, não prometer proteção absoluta contra rollback integral do perfil/navegador.

## 5. Testes exigidos antes de aceitar o desenho

- alteração isolada do inteiro auxiliar deve ser detectada;
- alteração do envelope autenticado deve falhar na autenticação;
- divergência entre valor auxiliar e valor autenticado deve bloquear leitura e escrita;
- duas instâncias lendo a mesma revisão: somente uma gravação deve vencer;
- falha ao gravar cada um dos três componentes deve abortar a transação inteira;
- lock/close durante leitura, preparação criptográfica e commit deve continuar retornando `LOCKED`;
- revisão ausente, inválida ou incompatível não pode ser reinterpretada como zero;
- inicialização concorrente em duas instâncias precisa produzir um único estado inicial válido.

## 6. Implementação experimental atual

O módulo `revision_integrity.js` implementa o envelope autenticado `MHREV`, usando o contexto reservado `meta/revision/1` e os primitives autenticados do cofre. O valor lógico da revisão fica dentro do plaintext autenticado; o inteiro em claro permanece apenas como índice/CAS auxiliar.

O adaptador `encrypted_storage.js`:

- cria atomicamente o verificador, o contador auxiliar e o envelope autenticado inicial;
- autentica a revisão durante o desbloqueio, em `getRevision`, antes de ler e antes de gravar;
- compara, dentro da transação readwrite, o contador e o envelope completo com o snapshot previamente autenticado;
- grava registro, contador e envelope na mesma transação;
- invalida a sessão quando identifica adulteração ou divergência;
- agora lê o contador, o envelope autenticado e o registro na mesma transação readonly, evitando combinar estados observados em instantes diferentes;
- rejeita registros cuja revisão individual seja maior que a revisão global autenticada.

Os E2E 56 e 57 cobrem adulteração isolada do contador e do envelope. O E2E 58 cobre concorrência entre duas instâncias independentes. O E2E 59 injeta falha na gravação do envelope e verifica rollback completo. O E2E 60 cobre inicialização simultânea.

## 7. Limites e critérios ainda pendentes

Mesmo com CI e CodeQL aprovados para a rodada anterior, a alteração mais recente da leitura atômica precisa passar novamente pela suíte completa. Permanecem pendentes:

- testes direcionados para a leitura consistente do snapshot e metadados de registro inválidos;
- falhas em cada um dos três writes da inicialização (E2E 61);
- falhas em cada um dos três writes do commit, com rollback (E2E 62);
- adulteração de metadados de roteamento `store`, `id` e `revision` (E2E 63);
- quota excedida simulada, rollback e nova gravação após a falha (E2E 64); essa injeção não substitui teste em dispositivo com armazenamento realmente limitado;
- fechamento durante commit com abort sem gravação parcial (E2E 65);
- reabertura em nova instância, recuperação do registro persistido e rejeição de senha incorreta (E2E 66);
- encerramento abrupto, recuperação após fechamento inesperado, múltiplas conexões/abas e desempenho em Android físico;
- política de bloqueio por inatividade e coordenação entre abas;
- plano de compatibilidade/migração para bancos experimentais antigos sem `revisionEnvelope`; esses bancos devem falhar fechados, nunca virar revisão zero.

A autenticação do contador e envelope detecta adulteração inconsistente, mas não detecta rollback integral para uma cópia antiga e internamente autêntica do banco. Isso continua sendo uma limitação de armazenamento puramente local sem âncora monotônica externa confiável.

**Estado:** implementação experimental em branch de auditoria e banco de teste. A suíte CI e a análise CodeQL passaram no commit indicado no cabeçalho; ainda há cenários de interrupção, recuperação, múltiplas abas e validação física pendentes. Não está integrada ao aplicativo, não migra dados reais e não autoriza ativação.


**Validação adicional:** CI aprovado para os commits E2E 65 (`5f3ecdf`) e E2E 66 (`89fd0d8`). CodeQL permanecia em execução na última consulta. Os testes são automatizados em Chromium headless e não substituem ensaios em dispositivos móveis reais.


## 8. Validação posterior — E2E 67 a 72 (2026-12-26)

**Commit validado:** `2bacae41d08404c16b7ce7f7583da714dc5fadb3`.

A execução CI #280 foi concluída com `success` e todos os 17 passos do job passaram, incluindo a suíte completa de navegador. O log confirma explicitamente:

- E2E 67: recuperação após reload real da página;
- E2E 68: concorrência e isolamento entre duas abas reais;
- E2E 69: recuperação em nova aba após encerramento abrupto da aba anterior;
- E2E 70: crash do renderer durante a primeira escrita da transação;
- E2E 71: crash após a gravação do contador auxiliar;
- E2E 72: crash após a gravação do envelope autenticado.

Em E2E 70–72, a nova sessão verificou revisão zero e ausência do registro parcial. O CodeQL #230 para o mesmo commit também concluiu com `success`.

Links:
- CI: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51914844595
- CodeQL: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51914844636

**Interpretação e limites:** os resultados demonstram atomicidade nos pontos de interrupção simulados em Chromium headless. E2E 69 cobre encerramento abrupto de uma aba, não encerramento forçado do processo inteiro do navegador. Esses testes não substituem ensaios em Android físico, condições reais de falta de espaço, recuperação de perfil/dispositivo nem uma âncora externa contra rollback integral. O adaptador continua experimental, restrito a bancos `mh_vault_test_*`, sem integração ou migração de dados reais.
