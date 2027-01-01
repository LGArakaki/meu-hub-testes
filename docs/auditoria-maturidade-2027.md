# Matriz inicial de auditoria — Meu Hub 2027

**Status:** primeira rodada documental; não é certificação de segurança nem validação manual.
**Repositório:** `LGArakaki/meu-hub-testes`
**Branch:** `work/evolucao-visual-seguranca-2027-01`
**Regra:** manter a branch `main` e o repositório oficial intactos; nenhum dado real, custo ou deploy de produção.

## 1. Legenda

- **Implementado:** existe no fluxo principal ou na interface atual, conforme evidência inspecionada.
- **Parcial / limitado:** existe, mas há lacuna conhecida ou cobertura incompleta.
- **Isolado / não integrado:** existe código ou teste, mas não participa do fluxo normal do aplicativo.
- **Pendente de validação manual:** automatização não substitui teste no Android/desktop.
- **Não auditado:** ainda não há evidência suficiente nesta rodada.

## 2. Matriz resumida

| Domínio | Estado observado | Evidência / limitação | Prioridade |
|---|---|---|---|
| Persistência do estado principal | Implementado | `storage.js` mantém estado estruturado em localStorage; schema atual declarado como 3.8. | Alta |
| Documentos e holerites | Implementado | Stores IndexedDB separados; existem caminhos de degradação/fallback em memória. É preciso auditar recuperação e sincronização desses fallbacks. | Alta |
| PIN | Implementado como bloqueio de interface | PIN e contadores são armazenados em chaves próprias; não criptografa estado principal nem anexos. | Crítica |
| Criptografia de backup | Implementado | `backup.js` usa AES-GCM, MHBK1/MHBK2 e validação de integridade no MHBK2. | Alta |
| Restauração e rollback | Implementado com validações | Valida árvore JSON, documentos, holerites, blobs e verifica conteúdo após gravação; rollback existe. Prévia de impacto antes de substituir dados ainda não foi confirmada. | Alta |
| Cofre local em repouso | Isolado / não integrado | `vault.js`, codec e infraestrutura criptográfica têm testes próprios, mas não são carregados pelo HTML nem usados por `storage.js`; dados normais continuam em localStorage/IndexedDB sem criptografia em repouso. | Crítica |
| Integridade e coordenação de gravação | Parcial / em evolução | Existem módulos de commit verificado, snapshot writer, repositório de estado e coordenador assíncrono; confirmar quais caminhos do app os utilizam e quais ainda chamam diretamente o armazenamento legado. | Alta |
| Segurança de renderização | Parcialmente coberta | Há CSP e testes de regressão; revisão estática não prova ausência de XSS. Validar todos os sinks, URLs, SVG, importações e fluxos em navegador. | Alta |
| Investimentos | Em evolução | Núcleo de operações/cotações e replay de eventos corporativos está em desenvolvimento. Replay é derivado e ainda não deve ser integrado à UI/persistência antes dos testes de sequência, vendas e frações. | Alta |
| Ponto → Holerites | Implementado em MVP | Importação opcional, proveniência e snapshot do período. Requer auditoria de semântica de cálculos, dias trabalhados, moeda e reimportação. | Alta |
| Painel e alertas | Implementado | Já existem indicadores, alertas e atividades recentes. Central de Atenção deve consolidar, não duplicar. | Média |
| Calendário | Implementado | Calendário financeiro reúne eventos de origens diversas; recorrência, fusos, deduplicação e estados ainda precisam de auditoria. | Média |
| Relatórios e comparações | Parcial / não auditado | Há relatórios e gráficos em vários módulos; falta verificar comparabilidade, origem, períodos e moedas. | Média |
| Configurações e acessibilidade | Não auditado | Inventariar preferências existentes e testar teclado, leitores de tela, contraste, toque e telas pequenas. | Média |
| Experiência Android | Pendente de validação manual | CI E2E em Chromium não substitui conferência de toque, impressão/PDF, teclado virtual, popups e navegação no Android real. | Alta |

## 3. Achados prioritários confirmados

### MH-01 — dados pessoais não estão criptografados em repouso
O PIN é um bloqueio de interface. O estado principal está em localStorage e documentos/holerites em IndexedDB. Os módulos de cofre local têm primitives criptográficos, codec e testes, mas não estão conectados ao fluxo normal da aplicação.

**Consequência:** um dispositivo ou perfil de navegador comprometido pode expor dados locais mesmo que a interface esteja bloqueada. A criptografia do arquivo de backup protege o arquivo exportado, não os dados enquanto permanecem no armazenamento do navegador.

**Direção:** manter o cofre como projeto separado até haver desenho completo de migração assíncrona, recuperação, rollback, compatibilidade com backups antigos, calibração em Android e teste com dados sintéticos. Não ativar criptografia parcial nem migrar dados reais nesta etapa.

### MH-02 — restauração tem proteções relevantes, mas a prévia de impacto não foi confirmada
O fluxo MHBK valida a estrutura, confere metadados e conteúdo binário, tira snapshots dos dados atuais e usa rollback em caso de falha. A interface ainda precisa ser inspecionada para confirmar se apresenta ao usuário uma prévia clara de contagens, substituições e conflitos antes de iniciar a restauração.

**Direção:** auditar o fluxo visual e o caminho JSON legado. Não substituir o mecanismo existente sem uma lacuna reproduzível.

### MH-03 — documentação geral está desatualizada
O README ainda informa scripts/cache em versões antigas e 46 cenários E2E. A documentação de segurança menciona 48 cenários em uma revisão anterior. O workflow atual executa uma lista mais ampla de suítes, incluindo cofre isolado, integridade de revisão, persistência, finanças, backup e E2E.

**Direção:** gerar números e versões a partir da configuração atual, ou evitar números frágeis no README. Reconciliar documentação de segurança, arquitetura, README e workflow antes de declarar a documentação como fonte de verdade.

### MH-04 — módulos de infraestrutura avançada precisam de mapa de integração
Existem módulos de armazenamento verificado, repositório criptografado e coordenação assíncrona. A presença dos arquivos e seus testes não demonstra que todos os caminhos de gravação da interface passam por eles.

**Direção:** construir mapa de chamadas desde ações de UI até persistência; classificar cada caminho como legado, verificado, experimental ou não utilizado. Não trocar o fluxo principal até fechar essa matriz.

## 4. CI e limites de evidência

A execução GitHub Actions **run 53024581215** foi consultada. O job “Syntax and regression tests” terminou com conclusão `success`; as etapas listadas incluem sintaxe, testes de cofre/codec/registros, integridade, cálculos, investimentos, persistência, coordenação, backup, regressões de segurança e E2E offline.

Isto comprova que as etapas desse workflow passaram para o commit ao qual a execução está associada. Não comprova:
- que o mesmo CI executou no commit documental mais recente;
- que o aplicativo foi testado manualmente no Android;
- que o cofre local esteja integrado;
- ausência de vulnerabilidades;
- equivalência funcional com o repositório oficial;
- prontidão para produção.

## 5. Próximas tarefas da auditoria

1. Mapear os caminhos de leitura/gravação do estado e verificar uso real dos módulos de persistência verificada.
2. Auditar backup/restauração visualmente e tecnicamente, incluindo o caminho JSON legado e a prévia de impacto.
3. Atualizar README e documentação de segurança/arquitetura com versões e capacidades atuais, sem números desnecessários.
4. Mapear os fluxos Ponto, Holerites, Pagamentos e Finanças para localizar dupla contagem, valores estimados e snapshots.
5. Auditar o painel e calendário para deduplicação e estados de alertas/eventos.
6. Preparar roteiro curto de validação Android, sem usar dados reais.

## 6. Critério de avanço

Não implementar uma nova Central de Atenção nem ampliar relatórios antes de concluir o mapa de integração e confirmar a qualidade das fontes de dados. A prioridade é corrigir riscos confirmados, não adicionar complexidade.

**Estado desta entrega:** documentação de auditoria criada com achados sustentados por leitura de arquivos e configuração de CI. Nenhuma alteração funcional, migração de dados ou publicação foi realizada.


## 7. Mapa inicial dos caminhos de persistência

### 7.1 Estado principal

O HTML carrega `verified_storage_commit.js?v=2` antes de `storage.js?v=52`. A função global `saveState()` serializa e valida a estrutura, verifica conflito com o último valor conhecido e delega a gravação a `MeuHubVerifiedStorageCommit.commit()`. O primitive faz escrita, leitura de confirmação e rollback condicional quando a gravação falha.

**Classificação:** caminho principal de gravação é verificado por read-back e rollback condicional. Isto não é criptografia em repouso e não fornece compare-and-swap atômico entre abas; o próprio módulo documenta a janela de corrida residual do localStorage.

### 7.2 Infraestrutura presente, mas não ligada ao aplicativo

- `encrypted_state_repository.js`: implementa repositório assíncrono versionado, com fila e revisão esperada; não aparece entre os scripts carregados no trecho final de `index.html`.
- `async_state_coordinator.js`: implementa transação sobre draft, persistência antes de publicar estado e bloqueio após falha; o cabeçalho do módulo declara expressamente que não está ligado à UI.
- `vault.js` e `vault_codec.js`: infraestrutura criptográfica e codec isolados, sem migração dos stores atuais.

**Classificação:** experimental/não integrado. Não contar esses módulos como proteção ativa do usuário.

### 7.3 Chamadores de `saveState()`

A inspeção encontrou uma mistura de padrões:

- **Verifica o resultado e trata falha:** cadastro/edição de empresa em `ponto.js` (trecho em torno da linha 1493); restauração/reset protegido em `storage.js`; `atomicStateUpdate()` restaura o snapshot em memória quando `saveState()` falha.
- **Usa `atomicStateUpdate()`:** cadastro de holerite manual em `financas.js` (em torno da linha 3770), entre outros fluxos que precisam ser inventariados.
- **Chama e ignora o retorno:** configurações gerais, carregamento de dados de demonstração e reset de Finanças em `app.js` (em torno das linhas 197, 226, 240 e 261); início/fim de ponto e duplicação de registro em `ponto.js` (exemplos em torno das linhas 1049, 1104, 1596 e 1612); alteração do prazo de alertas de documentos em `documentos.js` (em torno da linha 946).

Nos casos da terceira categoria, a interface pode continuar a renderização ou exibir mensagem de sucesso mesmo se `saveState()` retornar `false`. Isto é uma lacuna de feedback/consistência a corrigir. O risco concreto é informar que uma ação foi salva quando a gravação foi bloqueada por conflito, estado corrompido ou falha de armazenamento. A inspeção estática ainda não demonstra perda permanente: em alguns fluxos o estado modificado pode continuar apenas em memória até recarregar.

**Ação recomendada:** padronizar os chamadores para verificar o retorno e só exibir sucesso/fechar formulário depois de confirmação. Em fluxos que alteram estado antes de salvar, restaurar snapshot ou usar `atomicStateUpdate()` quando a semântica permitir. Não fazer substituição global automática: ações complexas e mutações com efeitos secundários exigem revisão individual.

### 7.4 Stores IndexedDB

`storage.js` implementa stores separados para anexos de holerites e documentos, transações IndexedDB e flags de armazenamento degradado. Existem caminhos de fallback em memória para indisponibilidade temporária. Os chamadores de anexos de holerites em `ponto.js` e `documentos.js` verificam `saveResult.ok` e sinalizam quando o registro ficou temporário.

**Pendente:** mapear todas as operações de documentos/holerites (criar, editar, excluir, mover para lixeira, restaurar e backup) e comprovar que cada chamada aguarda a transação e diferencia persistência durável de fallback temporário. O levantamento atual não é suficiente para declarar cobertura integral.

## 8. Próximo lote de correções proposto

1. Corrigir primeiro os chamadores de `saveState()` que ignoram o retorno e exibem sucesso prematuro.
2. Acrescentar testes de regressão que simulem `saveState() === false` e verifiquem que não há toast de sucesso, fechamento indevido do formulário ou estado inconsistente.
3. Revisar as mutações de Ponto para confirmar rollback em falha, priorizando entrada/saída e duplicação.
4. Depois, concluir o mapa de IndexedDB e a auditoria visual de backup/restauração.

Nenhuma dessas correções funcionais foi aplicada nesta revisão. A mudança desta seção é documental e baseada nos trechos de código inspecionados.


## 9. Backup em nuvem — decisão arquitetural inicial (2027-01-01)

### 9.1 Estado atual confirmado por leitura estática
- O backup unificado criptografado é montado em `createUnifiedEncryptedBackup()`, com AES-GCM, derivação PBKDF2 e formato MHBK2.
- Após gerar o arquivo, o fluxo cria um `Blob` e aciona o download local com nome `.mhbk`.
- O fluxo bloqueia a geração quando documentos ou holerites estão em armazenamento temporário, evitando declarar backup completo sem incluir esses dados.
- O HTML carrega `backup.js` diretamente; não foi encontrado provedor Google Drive nem fluxo OAuth na lista de scripts inspecionada.
- Portanto, a integração de nuvem não está implementada nesta revisão. A decisão é acrescentá-la como destino opcional do mesmo arquivo criptografado, sem retirar download/restauração local.

### 9.2 Direção técnica aprovada para protótipo
- Google Drive como primeiro provedor candidato, sem habilitar billing ou contratar serviços.
- Começar por sincronização iniciada pelo usuário com sessão presente, evitando guardar refresh tokens no navegador.
- Solicitar somente escopo OAuth mínimo compatível com criar/listar/baixar os arquivos próprios do aplicativo; avaliar `drive.file` e validar seu comportamento para pasta visível.
- Preferir uma pasta visível no Meu Drive para que o usuário possa localizar e baixar manualmente os backups. `appDataFolder` é alternativa oculta e não oferece administração direta pela interface do Drive.
- Upload somente do arquivo MHBK já criptografado; senha e chave não são enviadas à nuvem.
- Confirmar o resultado do upload antes de atualizar estado para sincronizado; falhas não podem invalidar nem apagar a cópia local.
- Manter histórico de versões e evitar substituir o único backup remoto íntegro.

### 9.3 Limite de arquitetura que precisa permanecer explícito
O fluxo web de autorização simples depende da presença/ação do usuário e de tokens de acesso temporários. A documentação atual do Google recomenda Authorization Code para maior segurança e acesso offline, mas esse fluxo requer endpoint backend e armazenamento seguro de refresh tokens. Logo, sincronização agendada quando o Meu Hub está fechado não integra o protótipo sem backend. Qualquer infraestrutura adicional deve passar por avaliação de custo, segurança e autorização explícita.

### 9.4 Próximos passos técnicos
1. Fechar auditoria do caminho local de backup/restauração, incluindo prévia de impacto e cobertura de stores.
2. Definir uma interface de provedor de armazenamento independente de Google Drive.
3. Prototipar OAuth e upload/download com dados sintéticos e conta de teste.
4. Testar expiração/revogação de token, quota, falta de rede, duplicidade, integridade e recuperação em outro navegador.
5. Rever CSP e política de armazenamento de tokens antes de integrar a UI.
6. Não publicar nem habilitar integração para dados reais até revisão de segurança e autorização do usuário.

**Status:** decisão e requisitos documentados; nenhuma chamada OAuth, upload remoto, criação de projeto Google Cloud ou alteração funcional foi realizada.


## 10. Revisão do fluxo de restauração criptografada e proteção contra armazenamento temporário

### 10.1 Comportamento confirmado
- A interface apresenta uma confirmação informando que o arquivo substituirá os dados e documentos atuais.
- A confirmação não é uma prévia de impacto: não mostra contagens do backup versus contagens atuais, diferenças, conflitos ou dados que serão substituídos.
- O fluxo MHBK valida senha/autenticidade AES-GCM, SHA-256 do conteúdo MHBK2, estrutura JSON, IDs/arrays, metadados de páginas, bytes de anexos, contagens do manifesto e conteúdo após gravação.
- Antes da gravação, captura snapshots estritos do estado principal, documentos e holerites para tentar rollback.
- Em caso de falha, o rollback pode ser incompleto se o estado anterior já estava corrompido ou se uma store falhar durante a reversão; o código registra e comunica esse estado explicitamente.
- A restauração unificada substitui o estado principal e as stores de documentos e holerites; não é mesclagem.

### 10.2 Lacuna corrigida nesta revisão
A restauração MHBK não verificava explicitamente os indicadores persistentes de degradação do IndexedDB antes de iniciar a substituição. Como snapshots estritos leem somente dados persistidos, registros mantidos apenas em fallback temporário poderiam não fazer parte do snapshot confiável.

Correção aplicada:
- `restoreUnifiedEncryptedBackup()` agora interrompe a restauração antes de qualquer escrita se `idbDocsTemporary` ou `idbPayslipsTemporary` estiver ativo.
- A mensagem orienta a recuperar/exportar os registros temporários antes de tentar restaurar outro backup.
- Foram adicionados dois casos de regressão ao `test_backup_restore_faults.js`: fallback temporário de documentos e fallback temporário de holerites.
- Os testes verificam ausência de gravações e preservação dos arrays de fallback.

Commits:
- `4bbd747d37bad79bb01bae0ac792a09cc1517b0b` — bloqueio preventivo em `backup.js`.
- `fd82a0502a07ada7d5d35238bb8b1000cfaf62b2` — testes de regressão.

**Status de validação:** GitHub Actions foi iniciado para o commit `fd82a0502a07ada7d5d35238bb8b1000cfaf62b2`; resultado ainda pendente nesta atualização. Não há validação manual Android desta alteração.

### 10.3 Próximas lacunas
1. Implementar prévia de restauração com contagens, categorias, anexos, conflitos e consequência de cada modo.
2. Criar modo de mesclagem separado, com regras específicas por tipo de dado e tratamento de exclusões/tombstones; não concatenar listas genericamente.
3. Definir cópia de segurança do estado atual antes da restauração, com recuperação testada e sem depender apenas do rollback em memória.
4. Revisar o fluxo de restauração JSON legado para garantir que a interface também explique claramente seu alcance e risco de substituição.
5. Verificar a relação entre fallbacks em memória, indicadores persistentes de degradação e snapshots em todos os caminhos de falha/recuperação.
