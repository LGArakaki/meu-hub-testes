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
