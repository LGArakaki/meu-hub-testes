# Plano de Maturidade do Meu Hub — 2027

**Status:** auditoria preliminar em andamento  
**Repositório:** `LGArakaki/meu-hub-testes`  
**Branch:** `work/evolucao-visual-seguranca-2027-01`  
**Escopo:** planejamento e evolução gradual no ambiente de testes. Não autoriza publicação em produção, serviços pagos, uso de dados reais ou migração destrutiva.

## 1. Direção do produto

O Meu Hub deve evoluir como um gerenciador pessoal integrado, com Finanças como uma área central, sem perder sua finalidade mais ampla: organizar informações e rotinas pessoais de forma simples.

Princípios:
- **Integração:** módulos compartilham dados quando isso evita retrabalho e inconsistência.
- **Rastreabilidade:** origem, alterações, cálculos, importações e correções devem ser compreensíveis.
- **Confiabilidade:** preservar dados, detectar falhas e permitir recuperação segura.
- **Simplicidade:** não criar campos, telas, alertas ou módulos sem benefício operacional claro.
- **Privacidade:** minimizar exposição e proteger dados pessoais e financeiros.
- **Custo zero por padrão:** nenhuma dependência paga ou compromisso externo sem autorização explícita.

## 2. Inventário preliminar — recursos já existentes

Esta seção registra recursos identificados na leitura inicial do código e da documentação. A presença de um recurso não significa que todos os seus cenários estejam auditados ou validados manualmente.

### Painel inicial
- Indicadores de renda prevista e recebida, despesas, saldo de contas, patrimônio líquido, valores a receber do Ponto, horas e metas.
- Alertas existentes para jornada em andamento, vencimentos próximos de contas/dívidas e documentos vencidos ou próximos do vencimento.
- Lista de atividades recentes de diferentes módulos.
- Modo de privacidade para ocultar valores.

**Direção:** evoluir o painel e a área atual de alertas; não criar uma segunda central que duplique o que já existe.

### Finanças
- Contas, transações, transferências e suporte multi-moeda.
- Análise de gastos, orçamentos e metas.
- Calendário financeiro com eventos de diferentes origens.
- Carteira de investimentos legada e nova estrutura de operações/cotações/eventos corporativos em evolução.
- Patrimônio líquido e snapshots.

### Ponto e Holerites
- Regras configuráveis de jornada, snapshots históricos de taxas e relatórios.
- Cadastro manual de holerites, edição e PDF.
- Importação opcional de dados do Ponto para holerites, com distinção de origem dos valores e preservação do registro fechado.

### Documentos
- Armazenamento local de documentos e páginas, organização e alertas de validade.
- OCR e recursos auxiliares sujeitos à disponibilidade e às permissões do dispositivo.

### Persistência, backup e segurança
- Persistência local, IndexedDB, mecanismos de recuperação e detecção de conflitos entre abas.
- Backup unificado criptografado, verificação de integridade e rollback em fluxos de restauração.
- Suíte automatizada inclui testes de criptografia/cofre local, persistência, concorrência, backup, segurança, cálculos e E2E offline.

**Nota de documentação:** o README contém descrições e números de versão/cenários que aparentam não acompanhar a implementação atual. Antes de usar o README como fonte de verdade sobre a postura de segurança, reconciliar cada afirmação com o código e os testes atuais.

## 3. Lacunas e perguntas para a auditoria completa

### A. Confiabilidade e proteção dos dados — prioridade máxima
- Confirmar o fluxo real de proteção dos dados em repouso e o papel do PIN, do cofre local e das chaves.
- Verificar cobertura de validação profunda do backup e de todos os tipos de registros.
- Avaliar uma prévia de restauração, com resumo de conteúdo, conflitos e impacto antes de gravar.
- Confirmar recuperação após falhas, armazenamento temporariamente degradado, falta de espaço e encerramento inesperado.
- Verificar consistência entre estado principal, IndexedDB, lixeira, histórico e snapshots.
- Confirmar que exclusões e restaurações relacionadas preservam integridade referencial.
- Documentar claramente o que está implementado, o que foi testado automaticamente e o que ainda depende de validação manual.

### B. Integração entre módulos — prioridade alta
- Mapear os fluxos de dados entre Ponto, Pagamentos, Holerites, Finanças e Calendário.
- Detectar possíveis duplicidades ou divergências entre estimativas, valores recebidos e valores conferidos.
- Verificar se mudanças em dados de origem alteram indevidamente registros históricos ou fechados.
- Padronizar origem e estado dos valores: manual, calculado, importado, confirmado e ajustado.
- Garantir que cada integração possa ser conferida e, quando apropriado, desfeita sem perda de histórico.

### C. Central de Atenção — prioridade alta
- Reutilizar os alertas já existentes no painel.
- Avaliar uma camada comum para prioridade, data, origem, estado, destino e ação sugerida.
- Evitar alertas duplicados, vencidos, falsos positivos ou que não possam ser resolvidos.
- Permitir filtros e dispensar alertas não relevantes, mantendo pendências importantes visíveis.
- Incluir somente pendências verificáveis: ponto aberto, pagamentos a conferir, vencimentos, documentos, metas e integridade/backup quando houver evidência suficiente.

### D. Histórico e rastreabilidade — prioridade alta
- Mapear os históricos existentes: histórico geral, histórico financeiro, snapshots, eventos de investimento e lixeira.
- Identificar quais operações ainda não registram autor/origem, data, valor anterior, valor novo e motivo.
- Definir um padrão de trilha de auditoria para alterações relevantes.
- Evitar armazenar dados sensíveis desnecessários ou criar um histórico impossível de manter.
- Garantir que registros fechados e eventos financeiros relevantes não sejam silenciosamente reescritos.

### E. Calendário e planejamento — prioridade média
- Verificar consistência de datas, recorrências, fusos horários e períodos de fechamento.
- Reunir eventos por origem com filtros, sem misturar categorias de forma confusa.
- Distinguir previsto, realizado, vencido, cancelado e concluído.
- Confirmar que eventos derivados não sejam duplicados quando a origem muda.

### F. Relatórios e evolução — prioridade média
- Validar comparações entre períodos e moedas.
- Separar claramente valores estimados, realizados e ajustados.
- Exibir a origem e a data de atualização dos indicadores.
- Evitar percentuais de rentabilidade quando a base de cálculo estiver incompleta.
- Preservar exportações auditáveis e compatíveis com os dados originais.

### G. Configurações e acessibilidade — prioridade média
- Inventariar configurações existentes antes de criar novas.
- Avaliar moeda base, idioma, formato de data, alertas, acessibilidade e preferências por módulo.
- Verificar navegação por teclado, rótulos acessíveis, contraste, tamanho de toque e comportamento em telas pequenas.
- Manter opções avançadas fora do caminho das tarefas comuns.

## 4. Sequência proposta

### Fase 0 — auditoria e documentação
1. Conferir a estrutura atual e os módulos.
2. Reconciliar README, documentação técnica, assets e testes.
3. Montar matriz de recursos: implementado, testado automaticamente, validado manualmente, parcial ou pendente.
4. Classificar riscos por impacto, probabilidade e esforço.
5. Não alterar fluxos de dados reais nem ampliar escopo funcional antes de concluir o diagnóstico.

### Fase 1 — confiabilidade
1. Fechar lacunas de backup/restauração e recuperação.
2. Confirmar a arquitetura de proteção dos dados em repouso.
3. Validar integridade referencial e operações críticas.
4. Ampliar testes de falha e regressão.
5. Atualizar documentação de segurança.

### Fase 2 — integração e rastreabilidade
1. Mapear fluxos entre módulos.
2. Padronizar proveniência dos dados.
3. Consolidar trilha de alterações relevantes.
4. Corrigir duplicidades e divergências sem reescrever históricos válidos.

### Fase 3 — experiência integrada
1. Evoluir o painel e os alertas existentes para uma Central de Atenção coerente.
2. Melhorar filtros do calendário integrado.
3. Acrescentar comparações e relatórios somente quando a origem dos dados for confiável.

### Fase 4 — acabamento e validação
1. Revisar usabilidade e acessibilidade em celular.
2. Validar fluxos manuais no Android.
3. Atualizar documentação e critérios de aceite.
4. Submeter mudanças relevantes à revisão antes de qualquer publicação oficial.

## 5. Critérios de aceite gerais

Uma evolução só deve ser considerada concluída quando:
- Não houver perda de compatibilidade com dados legados.
- As operações críticas tiverem validação e tratamento de falhas.
- Os testes automatizados relevantes passarem.
- A origem dos valores e o estado de confirmação estiverem claros.
- Não houver dupla contagem entre módulos.
- A interface funcionar em telas pequenas e não esconder ações essenciais.
- A documentação refletir o comportamento real.
- Qualquer validação manual pendente estiver explicitamente identificada.

## 6. Estado inicial desta auditoria

- O painel já contém indicadores, alertas e atividades recentes; a oportunidade é consolidá-los, não duplicá-los.
- O calendário financeiro e vários relatórios já existem; precisam ser avaliados quanto à consistência e à integração.
- Há múltiplas estruturas de histórico; falta confirmar a cobertura e a uniformidade da rastreabilidade.
- Backup criptografado, verificação e rollback já existem; falta auditar a experiência de prévia e a cobertura completa de restauração.
- A documentação geral precisa ser reconciliada com a implementação atual.
- A evolução da carteira de investimentos permanece em trilha própria e deve respeitar seus critérios de integridade, replay cronológico e validação antes de integração visual.

**Próxima entrega da auditoria:** matriz detalhada por módulo com evidências de código/teste, lacunas confirmadas, risco, prioridade e recomendação. Nenhuma funcionalidade nova deve ser implementada apenas com base em hipótese.
