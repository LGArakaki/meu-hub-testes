# Implementação isolada do adaptador IndexedDB criptografado

**Status:** protótipo técnico isolado; coordenação Web Locks (E2E 81–90) e bloqueio por inatividade (E2E 91–100) implementados e aprovados em CI/CodeQL; não integrado ao Meu Hub.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`

## Escopo desta etapa

O módulo `encrypted_storage.js` cria um banco IndexedDB dedicado e versionado, com duas stores técnicas:

- `meta`: verificador criptográfico, revisão global, envelope autenticado da revisão e manifesto cifrado de identidades;
- `records`: envelopes cifrados, acompanhados somente dos metadados mínimos de roteamento (`store`, `id`, `revision`).

O nome do banco é restrito ao padrão `mh_vault_test_*` para impedir que esta versão experimental abra acidentalmente os bancos atuais do aplicativo.

## API disponível

- `MeuHubEncryptedStorage.create({ dbName })`
- `initialize(passphrase)`: cria o verificador criptográfico se o banco estiver vazio ou tenta desbloquear um cofre já inicializado.
- `unlock(passphrase)`: exige lock exclusivo da Web Locks API antes de autenticar o verificador e manter a frase-senha em memória.
- `lock()`: invalida a sessão, descarta a referência à frase-senha e libera o lock de sessão entre abas.
- `getRevision()`: autentica o envelope da revisão global e exige correspondência exata com o inteiro auxiliar.
- `read(store, id)`: lê e autentica um registro usando o contexto esperado.
- `commit(store, id, value, expectedRevision)`: autentica o snapshot, codifica/cifra o registro e a próxima revisão antes da transação; compara contador + envelope observado dentro da transação e grava registro + contador + envelope da revisão + manifesto autenticado na mesma transação curta.
- `close()`: bloqueia, libera o lock de sessão e fecha a conexão.

Resultados são discriminados por `ok` e `code`; conflitos retornam `CONFLICT`, tentativas bloqueadas retornam `LOCKED`, e falhas de leitura/autenticação retornam `CORRUPT`.

## Integridade da revisão global

O módulo adicional `revision_integrity.js` usa o contexto criptográfico reservado `meta/revision/1` e autentica um payload `MHREV` com o valor inteiro da revisão. O contador em claro é apenas auxiliar. O adaptador verifica a correspondência entre ambos no desbloqueio, em `getRevision`, antes de ler registros e antes de gravar. Divergência ou falha de autenticação retorna `CORRUPT` e invalida a sessão.

A gravação usa comparação transacional do contador e do envelope integral observado, impedindo que duas instâncias com snapshots diferentes confirmem ambas a mesma revisão. Registro, contador e envelope são gravados atomicamente.

A leitura consulta o contador, o envelope autenticado e o registro na mesma transação readonly do IndexedDB. A autenticação criptográfica acontece depois que a transação termina. Isso evita combinar uma revisão global observada antes de uma gravação com um registro observado depois dela. A leitura também rejeita metadados de registro inconsistentes ou uma revisão individual maior que a revisão global autenticada.

## Garantias testadas nesta fase

O teste E2E isolado no Chromium cobre:

- inicialização e verificador protegido por AES-GCM;
- persistência e leitura de Blob através do codec estruturado;
- lock/unlock e rejeição de frase-senha incorreta;
- rejeição de adulteração do contexto autenticado;
- rejeição de gravação com revisão obsoleta;
- concorrência de duas gravações com a mesma revisão: somente uma pode confirmar;\n- adulteração do contador auxiliar e do envelope de revisão (E2E 56/57);\n- concorrência entre duas instâncias independentes (E2E 58);\n- falha ao gravar o envelope autenticado com rollback integral (E2E 59);\n- inicialização simultânea em duas instâncias (E2E 60);
- falha individual em cada gravação da inicialização, sem metadados parciais (E2E 61);
- falha individual nas três gravações do commit, com rollback atômico (E2E 62);
- adulteração dos metadados de roteamento `store`, `id` e `revision`, com invalidação da sessão (E2E 63);
- quota excedida simulada, rollback atômico e nova gravação válida após a falha (E2E 64).
- fechamento do adaptador durante commit, com abort e sem persistência parcial (E2E 65);
- fechamento e reabertura por nova instância, recuperação do registro persistido e rejeição de senha incorreta (E2E 66).

## Limites conhecidos — não liberar para uso real

- O módulo ainda não é carregado pelo HTML nem chamado por `app.js`, `storage.js`, `documentos.js`, `ponto.js`, `financas.js` ou `backup.js`.
- Não existe migração, staging, rollback de migração ou restauração integrada.
- O adaptador experimental aceita somente bancos com prefixo `mh_vault_test_`; essa restrição é intencional.
- A frase-senha permanece como string em memória enquanto desbloqueado; `lock()` remove a referência do módulo, mas JavaScript não garante apagamento físico da memória.
- Os metadados de roteamento (store, ID e revisão) ficam visíveis; conteúdo do registro e anexos ficam no envelope autenticado.
- A suíte automatizada atual cobre quota excedida por injeção de falha (não uma condição real de armazenamento cheio), falhas em cada um dos três writes iniciais e em cada um dos três writes do commit. CI e CodeQL passaram nas execuções posteriores documentadas abaixo. Os E2E 69–72 cobrem encerramento abrupto de aba e crash do renderer; os E2E 81–90 cobrem coordenação Web Locks entre abas. Ainda faltam ensaios em Android físico e desempenho em dispositivos móveis.
- Política automática de inatividade implementada: timeout de 5 minutos, aviso 30 segundos antes e bloqueio ao retornar após 60 segundos oculto; eventos sintéticos são ignorados e relógio inconsistente falha fechado. A validação de visibilidade no E2E usa estado simulado no harness; ainda faltam ensaios de suspensão real e Android físico.
- Esta implementação não substitui backups e não deve receber dados pessoais reais.

**Conclusão:** esta etapa fornece um protótipo transacional com revisão global autenticada e coordenação de sessão entre abas, com cobertura automatizada ampliada. Os resultados de CI e CodeQL documentados nas seções posteriores não substituem testes em dispositivos reais nem cobrem todos os cenários de falha. Ela não conclui a criptografia integral do Meu Hub e não autoriza ativação ou migração.


### E2E 67 — persistência após reload real

O teste grava um registro criptografado no IndexedDB, fecha o adaptador, executa `Page.reload` no Chromium para descartar o contexto JavaScript, carrega novamente os módulos criptográficos e desbloqueia o mesmo banco. Confirma conteúdo, array e revisão autenticada. É um teste de reload da página em Chromium headless; não equivale a encerramento do processo/navegador nem a ensaio físico em Android.


### Validação posterior — E2E 68 a 72 (2026-12-26)

O commit `2bacae41d08404c16b7ce7f7583da714dc5fadb3` passou na execução CI #280 e no CodeQL #230. O log da suíte Chromium registra PASS explícito para E2E 68, 69, 70, 71 e 72. O E2E 67 também foi executado novamente e passou na mesma suíte.

- E2E 68: concorrência entre duas abas reais; apenas um commit com a mesma revisão vence.
- E2E 69: recuperação em nova aba após encerramento abrupto da aba anterior.
- E2E 70: interrupção do renderer durante a primeira escrita.
- E2E 71: interrupção após a gravação do contador auxiliar.
- E2E 72: interrupção após a gravação do envelope autenticado.

Nos três cenários de crash, a recuperação verificou revisão zero e ausência do registro parcial, confirmando o abort transacional nos pontos simulados.

Execuções:
- CI #280: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51914844595
- CodeQL #230: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51914844636

**Limites:** os ensaios são automatizados em Chromium headless. E2E 69 encerra abruptamente uma aba, não o processo inteiro do navegador. Ainda são necessários testes em Android físico, cenários de armazenamento realmente esgotado, política de inatividade, coordenação de lock entre abas, migração e recuperação integrada. O adaptador permanece isolado e não deve receber dados reais.


### Catálogo autenticado de registros — implementação inicial

O adaptador agora mantém na store `meta` uma row `catalog`, cujo payload cifrado/autenticado contém `format: 1`, a revisão global lógica e a lista ordenada de chaves canônicas `JSON.stringify([store, id])`. Os IDs não são expostos no manifesto em claro. A lista rejeita duplicatas, chaves não canônicas, stores reservadas, IDs inválidos e campos extras.

Limites explícitos da versão inicial: até 4.096 identidades e até 1 MiB de JSON do manifesto. Ao atingir o limite, um novo ID é recusado com `CATALOG_LIMIT`; não há truncamento. A identidade codificada admite até 1.600 caracteres para acomodar o escape JSON de IDs válidos.

O contexto criptográfico do manifesto usa a revisão lógica + 1, pois a primitiva de contexto autenticado exige revisão positiva. A revisão lógica continua dentro do payload autenticado e precisa coincidir exatamente com a revisão global autenticada.

- Inicialização cria manifesto vazio na revisão lógica zero.
- `unlock`, `getRevision`, `read` e `commit` autenticam o manifesto.
- `read` compara a presença física da linha com a presença da identidade no manifesto; divergência invalida a sessão como `CORRUPT`.
- `commit` autentica o registro anterior antes de substituí-lo, atualiza o manifesto e grava registro/revisão/envelope/manifesto na mesma transação IndexedDB.
- O CAS compara a revisão e o envelope do manifesto observado; concorrência continua protegida pela transação readwrite.
- Falha na escrita do manifesto aborta o commit completo.

**Testes E2E 75–80:** CI #297 passou integralmente. Além dos cenários 75–78, E2E 79 confirma que um commit não substitui silenciosamente um registro corrompido; E2E 80 confirma que `getRevision` também detecta manifesto adulterado. O log do CI registra PASS explícito para os dois grupos.

**Limitações:** o manifesto integral precisa ser recriptografado a cada commit e cresce com o número de IDs; 4.096 identidades/1 MiB são limites provisórios, ainda sem benchmark em Android. Não existe operação de exclusão/tombstone, compactação, migração, staging ou recuperação integrada. O catálogo detecta remoção isolada, mas não impede rollback de uma cópia antiga completa e válida do banco. O adaptador continua isolado e não pode receber dados reais.


**Execução CI #297:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51916576166 — sucesso, incluindo E2E 75–80.


### Coordenação de sessão entre abas — E2E 81 a 90 (2026-12-26)

Foi implementado no adaptador o lock exclusivo Web Locks namespaced por banco, retido durante toda a sessão desbloqueada. `initialize()` e `unlock()` adquirem o lock antes de acessar metadados. Ausência da API/contexto seguro retorna `COORDINATION_UNAVAILABLE`; uma segunda sessão para o mesmo banco recebe `SESSION_IN_USE`. O mecanismo mantém o CAS IndexedDB e não o substitui.

Os E2E 81–90 passaram em Chromium real no CI:
- exclusividade entre abas e bloqueio de leitura pela segunda sessão;
- transferência após `lock()`;
- sessões simultâneas para bancos distintos;
- falha fechada quando a API está ausente;
- cancelamento de aquisição sem lock residual;
- liberação após senha incorreta;
- liberação por `close()`;
- liberação após reload do documento;
- inicializações concorrentes sem sessões simultâneas/metadados parciais;
- regressão do CAS transacional.

**CI:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51919912598 — sucesso.  
**CodeQL:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51919912494 — sucesso.

**Limites:** E2E 88 é reload do documento, não encerramento abrupto do processo do navegador; os cenários de encerramento de aba e crash do renderer são cobertos separadamente pelos E2E 69–72. Ainda faltam ensaios em Android físico, política de inatividade, migração/staging/rollback, recuperação integrada e quota física. O adaptador continua experimental e não deve receber dados reais.


### Bloqueio automático por inatividade — E2E 91 a 100 (2026-12-26)

A política de sessão foi implementada no adaptador experimental. O monitor é iniciado somente durante sessão desbloqueada, considera apenas eventos confiáveis de interação, avisa 30 segundos antes do limite de cinco minutos, bloqueia por expiração e usa a mesma rotina de `lock()` para invalidar a sessão e liberar o Web Lock. Ao retornar de página oculta, recalcula o intervalo; inconsistência do relógio resulta em bloqueio fail-closed. Leitura, gravação e consulta de revisão verificam a expiração antes de operar.

A suíte Chromium registrou PASS explícito para E2E 91–100:
- cinco minutos de inatividade;
- aviso de expiração sem bloqueio antecipado;
- atividade real reinicia o contador;
- eventos sintéticos não mantêm a sessão ativa;
- retorno após estado oculto;
- retorno antecipado com recálculo do limite;
- retrocesso do relógio civil;
- recusa de operações protegidas após expiração;
- liberação do Web Lock e exigência de nova autenticação;
- limpeza de timers/listeners e isolamento de callbacks antigos.

**CI:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51927835236 — sucesso.  
**CodeQL:** https://github.com/LGArakaki/meu-hub-testes/actions/runs/51927835124 — sucesso.

**Limitação de evidência:** E2E 95–96 simulam `document.visibilityState` e disparam `visibilitychange` no harness; não demonstram suspensão real de timers por uma aba efetivamente em segundo plano. São necessários ensaios em Chromium com aba real suspensa e em Android físico. A interface ainda não apresenta aviso visual; os eventos `meuhub:vault-idle-warning` e `meuhub:vault-idle-expired` são pontos de integração futuros. Nenhuma mudança foi feita no HTML ou nos módulos do aplicativo.
