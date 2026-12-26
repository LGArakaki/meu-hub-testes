# Política de bloqueio automático por inatividade do cofre

**Status:** especificação técnica; ainda não implementada.  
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

Testes de tempo devem usar relógio injetável interno ou mecanismo controlado no harness, sem adicionar parâmetro público que permita desabilitar o timeout em produção. Incluir pelo menos um ensaio com Chromium em segundo plano para avaliar suspensão real de timers.

## 8. Critérios de aceitação

- Expiração não depende exclusivamente de `setTimeout`.
- Nenhuma operação protegida começa depois do limite calculado.
- A sessão expirada perde a senha em memória (referência JavaScript), invalida geração, aborta transações e libera Web Lock.
- Eventos sintéticos e atividade não humana não mantêm sessão aberta.
- Não há persistência de histórico de atividade.
- Callbacks antigos não afetam sessões novas.
- Todos os E2E 91–100 e CI/CodeQL passam antes de considerar a política apta a seguir.

## 9. Limites residuais

O navegador não garante apagamento físico de strings da memória. Um dispositivo comprometido, extensão maliciosa, XSS ou depurador com acesso ao contexto pode comprometer uma sessão ainda desbloqueada. Os tempos definidos reduzem exposição, mas não substituem proteção do dispositivo, CSP, segurança da origem, criptografia dos dados e backups íntegros.

A política ainda não foi implementada. O adaptador continua isolado e não deve receber dados pessoais reais.
