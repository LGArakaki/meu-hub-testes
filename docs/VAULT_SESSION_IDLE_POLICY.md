# Política de bloqueio automático por inatividade do cofre

**Status:** implementada no adaptador experimental; E2E 91–100 e CodeQL aprovados em Chromium headless. Validação de visibilidade em segundo plano foi simulada no harness; ensaio real em Android/aba suspensa permanece pendente.  
**Branch:** `audit/consolidacao-documentacao-2026-12-25`  
**Escopo:** adaptador experimental `encrypted_storage.js`; nenhuma integração com o aplicativo ou dados reais.

## 1. Objetivo

Reduzir o tempo em que uma sessão desbloqueada permanece disponível quando o usuário deixa de interagir com o dispositivo, sem depender apenas de timers que podem ser suspensos pelo navegador. O bloqueio automático deve chamar o mesmo caminho seguro de `lock()`, invalidar a geração da sessão, abortar transações ativas, remover a referência à frase-senha e liberar o Web Lock do banco.

O bloqueio automático nunca deve desbloquear novamente o cofre por conta própria.

## 2. Política recomendada para a primeira implementação

| Condição | Comportamento |
|---|---|
| Sem atividade confiável por 5 minutos | Bloquear automaticamente. |
| 30 segundos antes do limite | Mostrar aviso discreto de que a sessão será bloqueada. |
| Página oculta continuamente por 60 segundos | Bloquear ao detectar o retorno à página; não depender do timer em segundo plano. |
| Retorno à página antes de 60 segundos | Recalcular o tempo de inatividade; bloquear se o limite de 5 minutos tiver sido ultrapassado. |
| Relógio do sistema retrocedeu ou a medição temporal ficou inválida | Falhar fechado e bloquear. |
| Atividade do usuário durante o aviso | Cancelar o aviso e reiniciar o período de inatividade. |
| Operação de leitura/gravação após o limite | Recusar com `LOCKED`; não iniciar nova operação. |

Os limites de 5 minutos, 30 segundos e 60 segundos são parâmetros iniciais recomendados para avaliação, não garantias de segurança nem valores já validados em Android. Devem ser configuráveis apenas por constantes internas nesta fase; não expor preferências de usuário antes de testes de usabilidade e segurança.

## 3. O que conta como atividade

Considerar somente eventos confiáveis de interação na janela ativa, como:

- `pointerdown`;
- `keydown`;
- `touchstart`;
- `wheel`.

Requisitos:
- Ignorar eventos sintéticos (`isTrusted !== true`).
- Não considerar polling, timers, requisições, atualizações de tela, eventos de rede, `visibilitychange` ou atividade de outra aba como atividade do usuário.
- Eventos repetidos devem apenas atualizar o último instante de atividade; não devem criar timers ilimitados.
- Não registrar conteúdo digitado, coordenadas, teclas específicas ou outros dados de comportamento.

## 4. Relógio e suspensão do navegador

- Usar uma fonte monotônica quando disponível para medir intervalos durante a vida do documento.
- Registrar também um instante de relógio civil ao ocultar a página, para detectar o tempo decorrido enquanto o navegador pode suspender timers.
- Se o relógio civil retroceder, retornar valor inválido ou não permitir determinar o intervalo com segurança, bloquear ao invés de estender a sessão.
- Ao receber `visibilitychange`, `pageshow` ou `focus`, recalcular imediatamente os limites antes de permitir uma operação protegida.
- Timers são apenas mecanismos de aviso e conveniência; não são a única barreira de segurança.
- Não persistir o instante de atividade no IndexedDB, localStorage, backup ou qualquer dado exportável.

## 5. Integração com a sessão Web Locks

- O bloqueio por inatividade deve chamar a mesma rotina de bloqueio usada por `lock()`.
- O Web Lock precisa ser liberado quando a sessão expirar, permitindo que outra aba solicite uma nova autenticação.
- Nenhuma aba deve herdar ou renovar a sessão de outra aba automaticamente.
- A retomada exige autenticação explícita com a frase-senha.
- O adaptador deve validar expiração antes de iniciar `read`, `commit`, `getRevision` e qualquer outra operação que dependa da sessão.
- Uma operação já iniciada no instante da expiração deve ser abortada ou invalidada por geração; não pode confirmar gravação depois do bloqueio.
- O aviso de expiração não deve revelar dados do cofre nem a frase-senha.

## 6. Regras de implementação

1. Manter um único estado de atividade por instância de adaptador.
2. Instalar e remover listeners de forma idempotente; `close()` deve remover todos os listeners e timers.
3. Não iniciar timers ou listeners antes de a sessão obter o Web Lock.
4. Ao `lock()`, falha de autenticação, corrupção, `close()` ou expiração, limpar timers, avisos e referências temporais.
5. Não permitir que callback atrasado de timer reative sessão ou altere uma geração mais nova.
6. Não usar `BroadcastChannel` como mecanismo de segurança; a exclusividade continua sendo responsabilidade da Web Locks API.
7. Se o ambiente não suportar de forma confiável os mecanismos necessários, manter o comportamento fail-closed já definido para coordenação de sessão.

## 7. Plano de testes E2E 91–100

1. **E2E 91 — timeout:** avançar relógio controlado além de 5 minutos sem atividade e confirmar `LOCKED`.
2. **E2E 92 — aviso:** confirmar aviso aos 4min30s e que o aviso não renova sozinho a sessão.
3. **E2E 93 — atividade confiável:** interação real antes do prazo reinicia o contador.
4. **E2E 94 — evento sintético:** eventos artificiais não renovam a sessão.
5. **E2E 95 — aba oculta:** 60 segundos oculta resultam em bloqueio ao retornar, mesmo com timers suspensos.
6. **E2E 96 — retorno antecipado:** retornar antes de 60 segundos recalcula corretamente o limite total de inatividade.
7. **E2E 97 — relógio inválido:** retrocesso/valor inválido causa bloqueio fail-closed.
8. **E2E 98 — operação protegida:** chamada após expiração não lê nem grava; operação em curso não confirma depois do bloqueio.
9. **E2E 99 — liberação Web Lock:** outra aba recebe acesso somente após a sessão expirada liberar o lock e a nova autenticação ocorrer.
10. **E2E 100 — limpeza:** `close()` e `lock()` removem listeners/timers; callbacks atrasados não afetam uma sessão posterior.

Testes de tempo devem usar relógio injetável interno ou mecanismo controlado no harness, sem adicionar parâmetro público que permita desabilitar o timeout em produção. Os E2E 95–96 exercitam o handler de visibilidade com estado simulado no harness; não comprovam suspensão real de timers por aba em segundo plano. Incluir ensaio com Chromium em segundo plano e Android físico antes de integração.

## 8. Critérios de aceitação

- Expiração não depende exclusivamente de `setTimeout`.
- Nenhuma operação protegida começa depois do limite calculado.
- A sessão expirada perde a senha em memória (referência JavaScript), invalida geração, aborta transações e libera Web Lock.
- Eventos sintéticos e atividade não humana não mantêm sessão aberta.
- Não há persistência de histórico de atividade.
- Callbacks antigos não afetam sessões novas.
- Todos os E2E 91–100 e CI/CodeQL passam antes de considerar a política apta a seguir. O resultado atual atende à validação automatizada em Chromium headless, não à validação em dispositivos físicos.

## 9. Limites residuais

O navegador não garante apagamento físico de strings da memória. Um dispositivo comprometido, extensão maliciosa, XSS ou depurador com acesso ao contexto pode comprometer uma sessão ainda desbloqueada. Os tempos definidos reduzem exposição, mas não substituem proteção do dispositivo, CSP, segurança da origem, criptografia dos dados e backups íntegros.

A política foi implementada no adaptador experimental e validada nos E2E 91–100. O adaptador continua isolado e não deve receber dados pessoais reais. A simulação de visibilidade não substitui testes de suspensão real do navegador/Android.


## 10. Resultado da implementação — 2026-12-26

A política de inatividade foi implementada em `encrypted_storage.js` no adaptador isolado. Os E2E 91–100 passaram na execução CI #51927835236, e o CodeQL #51927835124 também foi concluído com sucesso.

Resultados explícitos registrados no log:
- E2E 91: bloqueio após cinco minutos sem atividade.
- E2E 92: aviso no marco previsto sem bloqueio antecipado.
- E2E 93: interação real de ponteiro reinicia o contador.
- E2E 94: evento sintético não impede a expiração.
- E2E 95: estado oculto por sessenta segundos bloqueia ao retornar.
- E2E 96: retorno antecipado recalcula o limite total de inatividade.
- E2E 97: retrocesso do relógio civil bloqueia a sessão.
- E2E 98: operações de leitura/gravação são recusadas após expiração.
- E2E 99: expiração libera Web Lock e exige autenticação explícita em nova instância.
- E2E 100: `lock()`/`close()` limpam o monitor e callbacks antigos não afetam nova sessão.

Execuções:
- CI: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51927835236
- CodeQL: https://github.com/LGArakaki/meu-hub-testes/actions/runs/51927835124

**Limitação importante de teste:** E2E 95–96 substituem `document.visibilityState` por estado controlado no harness e disparam `visibilitychange`. Portanto, validam a lógica do handler, mas não o comportamento do navegador ao suspender uma aba real. Ainda são necessários testes em Android físico e com aba Chromium realmente em segundo plano. A política não foi integrada à interface; os eventos de aviso/expiração são eventos de domínio para futura integração.
