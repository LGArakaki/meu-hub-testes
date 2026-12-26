# Coordenação de sessão do cofre entre abas

**Status:** especificação de implementação e testes; ainda não implementada.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Escopo:** somente o protótipo isolado `encrypted_storage.js`.  
**Não autorizado por este documento:** integração com o aplicativo, migração, alteração de dados reais ou modificação da branch principal.

## 1. Problema comprovado

O E2E 68 abre duas abas Chromium reais no mesmo banco IndexedDB. As duas instâncias conseguem desbloquear o mesmo cofre. O teste também comprova que o `lock()` de uma instância não invalida a sessão da outra.

O CAS transacional do IndexedDB impede que duas gravações baseadas na mesma revisão sejam confirmadas simultaneamente, mas não coordena o estado de sessão nem a retenção da frase-senha em memória entre abas.

## 2. Decisão arquitetural proposta

Usar a **Web Locks API** como exclusão mútua de sessão, com um lock exclusivo e não enfileirado por banco de cofre.

- Nome determinístico e namespaced, derivado do nome isolado do banco, por exemplo `meuhub:vault-session:<dbName>`.
- Modo `exclusive`.
- Opção `ifAvailable: true`: uma segunda aba recebe imediatamente um resultado de sessão em uso, em vez de aguardar silenciosamente.
- O lock permanece adquirido durante toda a sessão desbloqueada, não apenas durante `unlock()` ou uma operação IndexedDB.
- A API de lock não substitui autenticação criptográfica, revisão autenticada, manifesto, transações ou CAS. Essas proteções continuam obrigatórias.
- A Web Locks API coordena contextos da mesma origem e perfil do navegador; não é coordenação entre dispositivos, perfis ou origens.

## 3. Regras de ciclo de vida

### Aquisição

1. Validar o formato da frase-senha e o estado do adaptador.
2. Exigir `navigator.locks.request` disponível em contexto seguro.
3. Solicitar o lock exclusivo com `ifAvailable: true`.
4. Se o lock não for concedido, retornar `SESSION_IN_USE`, sem abrir uma sessão nem manter a frase-senha.
5. Se a API estiver ausente ou indisponível, retornar `COORDINATION_UNAVAILABLE`; não degradar silenciosamente para sessões concorrentes.
6. Só depois de obter o lock, ler e autenticar o verificador, a revisão e o manifesto.

### Inicialização

- `initialize()` também precisa adquirir o lock antes de consultar ou criar metadados.
- Se o banco já estiver inicializado, a autenticação deve ocorrer por uma rotina interna que reutilize o lock já adquirido; não chamar a API pública `unlock()` de dentro de `initialize()`, pois isso tentaria adquirir o mesmo lock novamente.
- Se qualquer etapa falhar, se houver corrupção ou se a geração da sessão mudar, liberar o lock e não reter a frase-senha.
- Duas inicializações concorrentes não podem criar sessões simultâneas; a segunda deve receber `SESSION_IN_USE` ou tentar novamente após a primeira liberar.

### Bloqueio e encerramento

- `lock()` invalida a geração local, remove a referência à frase-senha, aborta transações ativas e sinaliza a liberação do lock.
- `close()` deve executar o mesmo bloqueio antes de fechar a conexão IndexedDB.
- Se `lock()` ocorrer enquanto a aquisição estiver pendente, a aquisição tardia deve ser liberada imediatamente, sem reativar a sessão.
- Falha de autenticação, corrupção, exceção de armazenamento e cancelamento devem liberar o lock.
- O encerramento abrupto do contexto deve permitir que o navegador libere o lock automaticamente.
- Não instalar bloqueio automático por mudança de visibilidade nesta etapa. Política de inatividade será especificada e testada separadamente.

## 4. Códigos de resultado

| Código | Significado |
|---|---|
| `SESSION_IN_USE` | Outra aba/contexto da mesma origem já mantém o cofre desbloqueado. |
| `COORDINATION_UNAVAILABLE` | Web Locks API indisponível ou contexto sem suporte seguro; desbloqueio recusado. |
| `LOCKED` | Sessão local bloqueada, encerrada ou invalidada durante a operação. |
| `BAD_PASSPHRASE_OR_CORRUPT` | Verificador não autenticável; a tentativa não mantém a sessão. |
| `CORRUPT` | Estrutura ou dado autenticado inconsistente; sessão invalidada e lock liberado. |
| `STORAGE` | Falha de armazenamento; tentativa encerrada e lock liberado. |

## 5. Plano mínimo de testes E2E

1. **E2E 81 — exclusividade:** aba A desbloqueia; aba B tenta desbloquear o mesmo banco e recebe `SESSION_IN_USE`. B não pode ler nem gravar.
2. **E2E 82 — transferência:** A executa `lock()`; B consegue desbloquear depois da liberação e autentica os dados persistidos.
3. **E2E 83 — bancos distintos:** A e B desbloqueiam bancos diferentes simultaneamente.
4. **E2E 84 — API ausente:** simular ausência de `navigator.locks`; inicialização/desbloqueio falham fechados, sem criar metadados nem manter frase-senha.
5. **E2E 85 — aquisição cancelada:** chamar `lock()` enquanto a aquisição está pendente; se o lock for concedido tardiamente, deve ser liberado sem ativar sessão.
6. **E2E 86 — erro de autenticação:** senha incorreta libera o lock; a segunda aba pode então tentar a senha correta.
7. **E2E 87 — fechamento:** `close()` libera o lock e a segunda aba pode adquirir a sessão.
8. **E2E 88 — encerramento abrupto:** fechar/crash da aba proprietária libera o lock para nova aba, que recupera o último commit confirmado.
9. **E2E 89 — inicialização concorrente:** duas abas tentam inicializar o mesmo banco vazio; apenas uma mantém a sessão e não há metadados parciais.
10. **E2E 90 — regressão de concorrência:** manter o E2E 68 de CAS e confirmar que a exclusão de sessão não remove a proteção transacional.

## 6. Critérios de aceitação

- Nenhuma instância mantém frase-senha ativa sem possuir o lock de sessão.
- Uma segunda aba não consegue desbloquear o mesmo cofre enquanto o lock estiver retido.
- Toda saída de falha libera o lock e invalida qualquer tentativa tardia.
- O lock de um banco não impede o uso de outro banco.
- O mecanismo não substitui nem enfraquece autenticação, CAS, atomicidade ou catálogo autenticado.
- Ausência de suporte resulta em falha fechada, nunca em fallback concorrente.
- Todos os novos E2E passam no CI e CodeQL antes de considerar o desenho apto a seguir.
- A implementação permanece isolada e não altera HTML, módulos de produção, dados reais ou `main`.

## 7. Limites residuais

Web Locks não resolve sessão compartilhada entre perfis/dispositivos, rollback de cópia antiga do IndexedDB, comprometimento da origem, extração de memória pelo próprio navegador, nem política de inatividade. O lock também não apaga fisicamente a frase-senha da memória JavaScript. Esses riscos permanecem explicitamente fora da garantia desta etapa.
