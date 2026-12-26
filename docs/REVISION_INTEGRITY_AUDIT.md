# Auditoria da revisão global do adaptador criptografado

**Status:** implementação experimental isolada concluída; validação automatizada em andamento. Não integrada ao aplicativo.  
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

## 6. Decisão desta auditoria

Não alterar o protocolo atual apenas para adicionar um campo sem testes de migração e concorrência. Primeiro implementar o envelope autenticado em um novo banco de teste, manter compatibilidade isolada com o protótipo anterior e executar toda a matriz acima. O banco legado do Meu Hub e os dados reais permanecem fora do escopo.

**Estado:** achado confirmado; desenho candidato documentado; implementação pendente de testes.