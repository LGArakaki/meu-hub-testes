# Auditoria de prontidão para integrar a persistência criptografada

**Status:** análise estática concluída; nenhuma integração feita. O adaptador criptografado permanece experimental e restrito a bancos de teste.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Objetivo:** identificar as fronteiras síncronas e os requisitos de migração antes de conectar o cofre ao aplicativo.

## 1. Estado atual confirmado

- O estado principal é carregado sincronamente em `storage.js` no final do arquivo por `let state = loadState()`.
- `loadState()` lê JSON em claro de `localStorage`, chama `migrateState()` e devolve o objeto de estado imediatamente.
- `saveState(forceOverwrite)` serializa o estado inteiro com `JSON.stringify`, grava em `localStorage`, lê novamente e compara os bytes textuais. Em falha, tenta restaurar o snapshot anterior.
- `saveState` retorna booleano síncrono. `atomicStateUpdate(mutatorFn)` também é síncrona: clona o estado, executa o mutador, chama `saveState` e reverte o objeto em memória se a gravação falhar.
- Os anexos de holerites e documentos são persistidos em bancos IndexedDB separados, ainda sem criptografia integral.
- O backup MHBK2 já possui criptografia própria; isso não significa que o armazenamento operacional principal esteja cifrado.

## 2. Inventário estático de fronteiras de persistência

Varredura de `app.js`, `backup.js`, `documentos.js`, `financas.js`, `ponto.js` e `storage.js`:

| Arquivo | Chamadas observadas | Implicação |
|---|---:|---|
| `app.js` | 5 chamadas diretas a `saveState` | Preferências, redefinições e fluxos de inicialização dependem do retorno síncrono. |
| `backup.js` | 4 chamadas diretas a `saveState(true)` | Importação/restauração usa gravação forçada e rollback; precisa aguardar commit criptográfico. |
| `documentos.js` | 1 chamada direta a `saveState` | Alterações de metadados de documentos dependem da confirmação síncrona. |
| `ponto.js` | 16 chamadas diretas a `saveState` e 4 chamadas a `atomicStateUpdate` | Há fluxos que coordenam estado principal e anexos IndexedDB, com compensação em caso de falha. |
| `financas.js` | 26 chamadas a `atomicStateUpdate` | A maioria das mutações financeiras assume confirmação imediata ou rollback síncrono. |

A contagem é uma fotografia da branch nesta auditoria, não uma garantia de que não existam chamadas dinâmicas ou indiretas em outros arquivos.

## 3. Bloqueio arquitetural principal

O adaptador `encrypted_storage.js` usa IndexedDB e Web Crypto, portanto suas operações são assíncronas. Não é seguro substituir `saveState` por uma gravação iniciada em segundo plano que retorne `true` antes de confirmar a transação: isso permitiria que a interface anunciasse persistência antes de os dados estarem duráveis.

A integração exige uma transição explícita:

1. `saveState` torna-se assíncrona e só confirma após commit autenticado e durável.
2. `atomicStateUpdate` torna-se assíncrona; o rollback em memória ocorre quando o commit falha.
3. Call sites que dependem do booleano precisam usar `await` ou tratar explicitamente a Promise; não se pode ignorar falhas.
4. Fluxos de backup/restauração precisam aguardar o commit e manter sua compensação/rollback.
5. Operações de Ponto que combinam estado principal e anexos precisam de protocolo de consistência entre o banco criptografado e os bancos de documentos/holerites.
6. A inicialização deve bloquear interação/gravação até a autenticação, migração e leitura do estado cifrado terminarem.

## 4. Inicialização e ordem dos scripts

A página carrega scripts clássicos nesta ordem: `calculations.js`, `storage.js`, `backup.js`, `dashboard.js`, `ponto.js`, `financas.js`, `documentos.js`, `app.js`. O estado global é criado sincronamente em `storage.js` antes de os módulos seguintes serem avaliados.

Uma leitura assíncrona do IndexedDB não pode ser introduzida apenas trocando `loadState()` por uma Promise: os scripts seguintes esperam o binding global `state`. A futura inicialização precisa de um gate de prontidão, tela de carregamento e bloqueio de gravações até que o estado autenticado esteja disponível. Todos os pontos de renderização e listeners que leem o estado durante a inicialização precisam ser auditados antes da mudança.

## 5. Requisitos de chave e experiência de recuperação

- O PIN atual é um bloqueio de interface; não deve ser tratado como segredo criptográfico de alta entropia.
- A criptografia integral precisa de uma frase-senha mestra independente, com KDF e parâmetros definidos pelo módulo de cofre.
- A frase-senha não pode ser persistida em `localStorage`, IndexedDB, backup ou logs.
- A interface precisa explicar que perder a frase-senha sem backup recuperável significa perder acesso aos dados.
- O fluxo de primeiro uso deve oferecer exportação e verificação de backup MHBK2 antes de qualquer migração destrutiva.
- `lock()`, expiração por inatividade, fechamento da página e falhas de autenticação devem invalidar a sessão e impedir novos commits.

## 6. Estratégia de migração proposta — ainda não implementada

1. **Preflight:** validar estrutura, estimar tamanho/quantidade de registros e anexos, verificar espaço disponível e exigir backup MHBK2 validado.
2. **Staging isolado:** criar um banco de produção separado do namespace `mh_vault_test_*`; não relaxar a restrição do adaptador de teste diretamente.
3. **Cópia criptografada:** copiar estado principal e cada registro de documento/holerite para staging, autenticando IDs, contagens, tamanhos e bytes de anexos.
4. **Verificação integral:** reler e autenticar todos os registros; comparar com a origem sem normalizar ou arredondar valores históricos.
5. **Commit de ativação:** gravar um marcador de versão/ativação não sensível somente após a verificação completa.
6. **Recuperação de interrupção:** se a migração parar antes da ativação, preservar a origem em claro e permitir retomar ou descartar o staging; nunca escolher automaticamente um conjunto parcial.
7. **Limpeza da origem:** somente após ativação e nova verificação, remover os dados em claro de localStorage e dos bancos IndexedDB antigos, com confirmação e evidência de backup.

A migração atravessa localStorage e múltiplos bancos IndexedDB; não existe transação atômica única entre todos eles. Staging, manifesto de progresso autenticado e recuperação idempotente são obrigatórios.

## 7. Testes obrigatórios antes de integrar

- Estado vazio, estado atual 3.8 e backups legados 3.7/sem schema.
- Falha injetada em cada escrita de staging, manifesto, marcador de ativação e limpeza.
- Quota realista, IndexedDB bloqueado, aba fechada, reload, crash do renderer e duas abas concorrentes.
- Frase-senha incorreta, corrupção de envelope, catálogo/revisão divergentes e rollback.
- Comparação integral de todas as coleções, IDs, datas, valores, blobs, anexos e metadados.
- Recuperação de migração interrompida sem perda nem seleção ambígua da fonte.
- Ensaios em Android físico, incluindo desempenho PBKDF2, suspensão/retorno e espaço limitado.

## 8. Decisão desta auditoria

**Não integrar ainda.** A camada criptográfica experimental tem testes fortes de primitivas, transações, revisão autenticada, catálogo, coordenação multiaba e inatividade, mas a aplicação operacional ainda depende de persistência síncrona e de vários fluxos compensatórios entre bancos.

A próxima etapa segura é refatorar a persistência para uma API assíncrona com testes de regressão, sem ativar criptografia nem migrar dados. Depois, integrar primeiro em uma cópia de teste e só então desenvolver o fluxo de migração com staging. Nenhum dado real deve ser usado nesta fase.


## 9. Primeira camada assíncrona de estado — protótipo não integrado

Foi criado `encrypted_state_repository.js`, um wrapper assíncrono sobre a API do adaptador, que trata `app_state/root` como snapshot único. Ele captura cópia JSON no instante da chamada, serializa commits em fila e só avança a revisão depois de o adaptador confirmar exatamente a próxima revisão. Conflito CAS, corrupção, falha de leitura e lock exigem novo `load()`; falha de armazenamento não retorna sucesso. A API inclui `lock()` e `close()`, bloqueia novas operações assim que o bloqueio/fechamento é solicitado e permite que gravações já aceitas sejam ordenadas antes da barreira.

O wrapper não foi conectado a `storage.js`, não lê dados reais e não altera o fluxo atual. É uma etapa intermediária para testar a semântica assíncrona antes da refatoração dos handlers. O snapshot principal não inclui anexos de documentos/holerites; estes permanecem uma migração coordenada separada.


### Refinamentos de segurança do wrapper

O repositório assíncrono agora invalida a revisão local após qualquer falha de leitura, exige `found` booleano, verifica que cada commit confirmado avance exatamente uma revisão e expõe `lock()` para descartar imediatamente o snapshot/revision local. A fila aguarda operações anteriores, mas a camada de aplicação deverá bloquear novas mutações e chamar também `adapter.lock()` para abortar transações criptográficas ativas.


**Testes automatizados:** CI 52031458104 e CodeQL 52031458171 aprovados no commit dcd0a9136f8ddfe85cd2e718da06a426b4b82253. A suíte cobre snapshot capturado no momento da chamada, ordenação de saves concorrentes, falha de armazenamento, conflito externo, falha de leitura, revisão inconsistente, bloqueio durante leitura/gravação pendente e fechamento. Continua sem integração ao aplicativo.
