# Meu Hub — Gestão Pessoal Integrada (PWA)

Aplicativo web progressivo (PWA) de gestão pessoal que reúne **Início**, **Meu Ponto**, **Minhas Finanças** e **Meus Documentos**. Os dados principais ficam no armazenamento local do navegador (`localStorage` e `IndexedDB`). O núcleo funciona offline após o carregamento dos recursos; algumas funções opcionais, como OCR sob demanda e busca de imagens de empresas, dependem de conexão externa.

App oficial de referência: **https://lgarakaki.github.io/meu-hub/** (a branch de auditoria deste repositório não é publicada automaticamente).

## Módulos e Funcionalidades

### 1. Início (Painel Geral)
- **Resumo do mês atual**: renda prevista, renda recebida, despesas, saldo das contas, patrimônio líquido consolidado, valores a receber do ponto, horas trabalhadas e progresso das metas.
- **Alertas inteligentes**: ponto em aberto, vencimentos próximos (contas fixas e dívidas) e documentos vencidos ou próximos do vencimento.
- **Atividades recentes** integradas entre Ponto, Finanças e Pagamentos, com **Modo Privacidade** para ocultar valores na tela.

### 2. Meu Ponto
- **Cadastro de múltiplas empresas** com moeda própria (`JPY`, `BRL`, `USD`, `EUR`), valor/hora, bônus por hora e ajudas de custo (aluguel, combustível mensal, combustível por dia trabalhado, assiduidade e outros).
- **Regras de jornada flexíveis**:
  - Hora extra, adicional noturno (aceita percentuais decimais, como `28,5%`), adicionais de sábado e domingo e janela noturna configurável.
  - Escolha da **regra de virada de sábado/domingo**: calcular apenas pelo **dia de entrada** (ex.: turno de sexta à noite não conta sábado) ou **minuto a minuto** após `00:00`.
  - Regra de acúmulo dos percentuais (aplicar apenas o maior `%` ou somar os aplicáveis) e intervalos diurnos/noturnos.
- **Fechamento e pagamento**: dia de fechamento configurável e dia de pagamento (no mesmo mês ou no mês seguinte) com ajuste automático para **sexta-feira anterior**, **segunda-feira seguinte** ou **data exata** quando cair no fim de semana.
- **Preservação histórica (`rateSnapshot`)**: alterações futuras nas taxas da empresa não distorcem cálculos de períodos anteriores já registrados.
- **Conferência de Pagamento**: compare o salário estimado pelo Meu Ponto com o bruto informado no holerite, descontos e valor líquido recebido, anexando o holerite e marcando a situação (`Conferido`, `Divergente` ou `Pendente`).
- **Central de Holerites**: cadastro manual por empresa e mês, com linhas de proventos/descontos, cálculo automático de bruto e líquido, edição e snapshots históricos de modalidade de contratação e empreiteira.
- **Relatórios e exportação**: relatórios individuais por empresa e consolidado geral, gráficos diários e exportação para **Excel (`.xlsx`)**, **CSV** e **PDF**.

### 3. Minhas Finanças
- **Integração com o Meu Ponto**: alternância entre *Estimativa bruta do mês* e *Apenas pagamentos recebidos*, evitando dupla contagem de salários.
- **Contas, lançamentos e transferências**: registro de receitas, despesas, parcelamentos e transferências entre contas (inclusive entre moedas diferentes, sem contabilizar transferências como receita ou despesa).
- **Investimentos e rendimentos rastreáveis**: separação explícita entre despesas de consumo, receitas efetivas, aportes, resgates para conta, retiradas externas confirmadas, rendimentos recebidos, rendimentos reinvestidos e tarifas financeiras.
- **Saldos temporais**: distinção clara entre **Saldo atual (hoje)**, **Fechamento do mês** e **Saldo previsto**.
- **Sistema multi-moeda (`JPY`, `BRL`, `USD`, `EUR`)**: histórico de cotações manuais, alerta para cotações com mais de 30 dias, triangulação rastreável e separação automática de moedas quando não houver cotação válida.
- **Análise de gastos e categorias**: categorias personalizáveis para entradas e saídas, tetos de gastos por categoria, gráfico de distribuição e evolução dos últimos 6 meses.
- **Carteira de Investimentos & Minha Evolução**: acompanhamento de patrimônio líquido (`contas + investimentos + outros ativos - dívidas - parcelas futuras`), registro separado de **Aportes**, **Rendimentos** e **Variação cambial**, fotos patrimoniais mensais e gráficos **Mensal** e **Anual**.
- **Metas Financeiras**: definição de prazo e cálculo automático do valor sugerido por dia, semana ou mês, com histórico de depósitos.
- **Calendário Financeiro**: visão mensal integrada com pagamentos previstos do ponto, salários recebidos, contas fixas, vencimentos, parcelas de dívidas, metas e alertas de documentos.

### 4. Meus Documentos
- Digitalização pela câmera ou envio de imagens e PDFs salvos localmente no `IndexedDB`.
- Organização por pastas, busca rápida, assinatura digital, controle de validade com alertas, exportação em PDF e suporte a OCR.

## Segurança, Privacidade e Backup

- **PIN de 6 dígitos (`PBKDF2`)** com bloqueio automático após inatividade em segundo plano. O PIN bloqueia a interface, mas não criptografa o `localStorage` ou o `IndexedDB`; a criptografia dos dados em repouso permanece como trabalho de segurança pendente.
- **Persistência atômica (`atomicStateUpdate`)**: gravação validada com leitura pós-gravação e rollback automático em caso de erro (`QuotaExceededError`, indisponibilidade de `localStorage` ou divergência).
- **Backup unificado criptografado (`.mhbk`)**: reúne estado, holerites e documentos e os protege com senha (`AES-GCM` + `PBKDF2-SHA-256`); MHBK2 também verifica integridade com `SHA-256`. A restauração possui validações e rollback, mas a validação profunda de todos os campos ainda está em evolução.
- **Recuperação contra corrupção**: caso o armazenamento do navegador falhe na leitura, o conteúdo bruto é preservado em chave de segurança antes de qualquer sobrescrita.

## Procedimento de Backup e Restauração (`.mhbk`)

1. **Exportar backup**: abra o menu **Ajustes** e selecione **Exportar Backup Unificado (`.mhbk`)**. Informe uma senha forte e aguarde a confirmação de integridade (`VALIDADO`). Guarde o arquivo `.mhbk` em local seguro fora do dispositivo.
2. **Restaurar backup**: nos **Ajustes**, selecione **Restaurar Backup (`.mhbk`)**, escolha o arquivo e informe a senha usada na exportação.
3. **Proteções durante a restauração**:
   - Se o arquivo estiver corrompido, truncado, com senha incorreta ou estrutura inválida, a restauração é cancelada antes de alterar os dados atuais.
   - Se ocorrer qualquer erro durante a gravação no `localStorage` ou no `IndexedDB` (holerites e documentos), o sistema restaura automaticamente o estado anterior (rollback).
   - Durante a criação ou restauração do backup, o recarregamento automático do Service Worker fica bloqueado para evitar interrupção no meio da operação.

## Testes Automatizados e Verificação

O projeto utiliza uma suíte permanente em Node.js nativo (sem dependências externas) e testes ponta a ponta (E2E) em navegador Chromium via CDP:

- `test_calculations.js`: testes unitários de investimentos (aportes, resgates para conta, retiradas externas, rendimentos recebidos e reinvestidos, tarifas, câmbio JPY/BRL), relatórios financeiros (`computeFinancialResultSummary`, `computeNetWorthSummary`), compatibilidade com eventos legados e fuso horário `Asia/Tokyo`.
- `test_storage_history.js`: testes unitários de armazenamento e histórico (`localStorage` indisponível, `QuotaExceededError`, JSON corrompido, falha na verificação de gravação, `IndexedDB` indisponível e integridade do `finHistory`).
- `test_backup_sw_concurrency.js`: testes isolados de concorrência entre abas, backup/restauração e ciclo do Service Worker.
- `test_security_rendering.js`: regressões de escapamento HTML, política CSP, isolamento de armazenamento e validação de backups.
- `e2e_browser_test.py`: suíte E2E no Chromium com 46 cenários, incluindo fluxos completos na interface, backup/restauração `.mhbk`, falhas de persistência, controle de atualização PWA e migração IndexedDB.

Os módulos principais e testes existentes permanecem na raiz para facilitar a manutenção pelo celular. A documentação técnica adicional fica em `docs/`. Execute os comandos a partir da raiz do projeto:

### Comandos de execução

```bash
# 1. Checagem de sintaxe de todos os arquivos JavaScript
for f in *.js; do node --check "$f"; done

# 2. Testes unitários financeiros e de cálculo (fuso Asia/Tokyo)
TZ=Asia/Tokyo node test_calculations.js

# 3. Testes unitários de armazenamento, falhas de persistência e histórico
node test_storage_history.js

# 3b. Testes isolados de concorrência, backup (.mhbk) e Service Worker
node test_backup_sw_concurrency.js

# 4. Testes E2E completos no navegador (requer Python 3 + websockets + Chromium)
python3 e2e_browser_test.py
```

## Atualização do PWA e Fluxo de Publicação

- **Controle de atualização no dispositivo**: quando uma nova versão do Service Worker (`sw.js`) é detectada, o aplicativo exibe o banner **Nova versão disponível**. Os scripts da aplicação usam parâmetro de cache `?v=49`; bibliotecas e CSS mantêm seus próprios parâmetros. O cache desta branch usa namespace separado (`meu-hub-testes-v54`) para não apagar caches do app oficial. O usuário pode clicar em **Atualizar agora** ou **Depois**; se uma operação crítica (como backup ou restauração) estiver em andamento, o recarregamento é bloqueado até a conclusão.
- **Fluxo recomendado de branches e revisão**:
  1. Crie uma branch dedicada a partir da `main` (ex.: `git checkout -b fix/v3.7-estabilizacao`).
  2. Aplique as alterações, atualize a versão do cache em `sw.js` e `index.html` de forma idêntica quando houver mudança de arquivos estáticos, e execute toda a suíte de testes (`node --check`, `test_calculations.js`, `test_storage_history.js` e `e2e_browser_test.py`).
  3. Abra um Pull Request para revisão das alterações e conferência dos resultados antes da publicação.
  4. **Não faça push nem publique diretamente na branch `main` sem revisão prévia**, pois o GitHub Pages publica imediatamente o conteúdo da `main` para os usuários finais.

## Documentação técnica

- `docs/ARCHITECTURE.md`: arquitetura, módulos, persistência e fluxos atuais.
- `docs/DATA_MODEL.md`: modelo de dados e estrutura dos holerites manuais.
- `docs/SECURITY_AUDIT.md`: achados, correções aplicadas e riscos ainda abertos.
- `docs/LOCAL_VAULT_DESIGN.md`: plano técnico para criptografia dos dados em repouso e migração segura.

## Proteção contra conflitos entre abas (limitações conhecidas)

- O aplicativo de testes monitora alterações externas na chave `meu_hub_testes_state_v1` via evento `storage` e compara o conteúdo salvo antes de gravar novamente em `saveState()`.
- Quando outra aba salva dados mais recentes, a aba atual exibe um aviso e **pausa novas gravações** sem fechar formulários nem recarregar a página automaticamente.
- **Limitações:** o evento `storage` atua apenas entre abas da mesma origem no mesmo navegador. Ele **não substitui um lock distribuído**, não sincroniza alterações offline feitas em dispositivos diferentes e não bloqueia alterações diretas via DevTools ou gravações simultâneas em microssegundos no mesmo tick.

## Procedimento para testar no celular sem comprometer dados reais

1. Antes de qualquer teste, exporte um **Backup Unificado Criptografado (`.mhbk`)** nos **Ajustes** e salve o arquivo em outro local (ex.: nuvem ou computador).
2. Utilize uma **aba anônima** ou um perfil/navegador secundário para testar a nova versão (com dados fictícios).
3. Só após confirmar o funcionamento (incluindo restauração de um `.mhbk` de teste no ambiente isolado) instale/atualize o aplicativo principal.
